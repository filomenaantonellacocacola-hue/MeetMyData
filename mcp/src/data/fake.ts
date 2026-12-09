// Generador de datos FALSOS: misma forma, formato y escala que los reales, nunca los valores.
// Se construye una tabla falsa completa (semilla estable) y se consulta con el MISMO motor que los datos reales,
// así los totales y porcentajes salen coherentes entre elementos (las partes suman el total).
import type { Cell, ColumnMeta, Table } from './types';
import { isCategoricalType, isDateType, isNumericType } from './types';

// ---- aleatoriedad con semilla -----------------------------------------------------------------

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash01 = (s: string): number => hashStr(s) / 4294967296;

function gauss(rnd: () => number): number {
  const u = Math.max(rnd(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

export const MAX_FAKE_ROWS = 100_000;

export interface FakeData {
  table: Table;
  /** Para sumas y conteos: cuánto escalar el resultado si se recortó la tabla falsa (1 si no). */
  scale: number;
  /** Valor real → valor falso (categorías, textos, ids). Números y fechas no cambian de columna a columna. */
  map(colName: string, real: unknown): unknown;
  /** Categorías falsas de una columna, de más a menos frecuentes. */
  categories(colName: string, n: number): string[];
}

const humanize = (name: string): string => {
  const t = name.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : 'Categoría';
};

const letters = (i: number): string => {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
};

interface NumStats {
  meanAbs: number;
  /** Suma de valores absolutos de la columna real (para fijar el total falso respecto al real). */
  sumAbs: number;
  min: number;
  max: number;
  negShare: number;
}

function numStats(table: Table, ci: number): NumStats {
  let sumAbs = 0;
  let n = 0;
  let min = Infinity;
  let max = -Infinity;
  let neg = 0;
  for (const r of table.rows) {
    const v = r[ci];
    if (typeof v !== 'number') continue;
    sumAbs += Math.abs(v);
    n++;
    if (v < min) min = v;
    if (v > max) max = v;
    if (v < 0) neg++;
  }
  return { meanAbs: n ? sumAbs / n : 0, sumAbs, min: n ? min : 0, max: n ? max : 0, negShare: n ? neg / n : 0 };
}

/** Caminata aleatoria suave por periodo (mes a mes entre −12 % y +12 %; entre 50 % y 160 % del promedio, que vale 1).
 *  No depende de la forma real: solo de la semilla. */
export function smoothWalk(len: number, seed: string): number[] {
  if (len <= 1) return new Array(Math.max(0, len)).fill(1);
  for (let attempt = 0; attempt < 40; attempt++) {
    const rnd = mulberry32(hashStr(`${seed}|walk|${attempt}`));
    const raw: number[] = [0.85 + rnd() * 0.3];
    let prev = 0;
    for (let k = 1; k < len; k++) {
      // con algo de inercia, siempre dentro de ±12 %
      let step = Math.max(-0.12, Math.min(0.12, prev * 0.4 + (rnd() * 2 - 1) * 0.11));
      const next = raw[k - 1] * (1 + step);
      if (next < 0.66 || next > 1.4) step = -step; // rebote: se queda en una banda razonable
      prev = step;
      raw.push(raw[k - 1] * (1 + step));
    }
    const mean = raw.reduce((a, b) => a + b, 0) / len;
    const out = raw.map((v) => v / mean);
    if (Math.min(...out) >= 0.52 && Math.max(...out) <= 1.58) return out;
  }
  return new Array(len).fill(1);
}

export function makeFake(real: Table, sourceId: string): FakeData {
  const realN = real.rows.length;
  const seedBase = `${sourceId}|`;
  const f0 = hash01(seedBase + 'rows');
  const factor = f0 < 0.5 ? 0.55 + f0 * 0.4 : 1.2 + (f0 - 0.5) * 0.6;
  const wanted = Math.max(realN ? 1 : 0, Math.round(realN * factor));
  const n = Math.min(wanted, MAX_FAKE_ROWS);
  const scale = n > 0 ? wanted / n : 1;

  // filas reales de las que se copian fechas y categorías (muestreo estratificado → conserva el orden)
  const dateIdx = real.columns.findIndex((c) => isDateType(c.type));
  const picks: number[] = [];
  // con una columna de fecha, las filas falsas se reparten por igual entre los meses: así ni el número de filas de cada
  // mes (que también cuenta la tendencia del negocio) se copia. Dentro de cada mes se toman filas reales al azar
  // (días y categorías), y la serie de valores la fija la caminata de cada columna.
  let monthOf: string[] | null = null;
  if (dateIdx >= 0) {
    const byMonth = new Map<string, number[]>();
    let dated = 0;
    real.rows.forEach((r, i) => {
      const d = r[dateIdx];
      if (typeof d !== 'string') return;
      dated++;
      const k = d.slice(0, 7);
      const arr = byMonth.get(k);
      if (arr) arr.push(i);
      else byMonth.set(k, [i]);
    });
    const keys = [...byMonth.keys()].sort();
    if (keys.length >= 2 && dated >= 0.8 * realN && n >= keys.length) {
      monthOf = [];
      keys.forEach((k, j) => {
        const cnt = Math.floor(n / keys.length) + (j < n % keys.length ? 1 : 0);
        const idxs = byMonth.get(k)!;
        const rr = mulberry32(hashStr(seedBase + 'm|' + k));
        const chosen = Array.from({ length: cnt }, () => idxs[Math.floor(rr() * idxs.length)]).sort((a, b) => a - b);
        for (const p of chosen) {
          picks.push(p);
          monthOf!.push(k);
        }
      });
    }
  }
  if (!monthOf) {
    const rndRows = mulberry32(hashStr(seedBase + 'sample'));
    for (let i = 0; i < n; i++) picks.push(Math.min(realN - 1, Math.floor(((i + rndRows()) * realN) / n)));
  }

  const maps = new Map<string, Map<string, string>>();
  const mapCats = (c: ColumnMeta, ci: number): Map<string, string> => {
    const distinct = new Set<string>();
    for (const r of real.rows) if (r[ci] !== null) distinct.add(String(r[ci]));
    const arr = [...distinct].sort((a, b) => hashStr(seedBase + c.name + '|' + a) - hashStr(seedBase + c.name + '|' + b) || (a < b ? -1 : 1));
    // con muchas categorías se reparten en MENOS etiquetas falsas: así ni siquiera el número de distintos es el real
    const K = arr.length >= 10 ? Math.max(3, Math.min(arr.length - 1, Math.round(arr.length * (0.6 + 0.25 * hash01(seedBase + c.name + '|k'))))) : arr.length;
    const prefix = humanize(c.name);
    const useLetters = K <= 26 && (c.type === 'category' || c.type === 'geo');
    const width = Math.max(3, String(K).length);
    const label = (i: number, mode: 'l' | 'n') => (mode === 'l' ? `${prefix} ${letters(i)}` : `${prefix} ${String(i + 1).padStart(width, '0')}`);
    let mode: 'l' | 'n' = useLetters ? 'l' : 'n';
    const collides = () => Array.from({ length: K }, (_, i) => i).some((i) => distinct.has(label(i, mode)));
    if (collides() && mode === 'l') mode = 'n';
    let tag = '';
    if (collides()) tag = ' (muestra)';
    const m = new Map<string, string>();
    arr.forEach((v, i) => m.set(v, label(i % K, mode) + tag));
    return m;
  };

  const colData: Cell[][] = real.columns.map((c, ci) => {
    const out: Cell[] = new Array(n);
    if (isCategoricalType(c.type)) {
      const m = mapCats(c, ci);
      maps.set(c.name, m);
      for (let i = 0; i < n; i++) {
        const v = real.rows[picks[i]]?.[ci];
        out[i] = v === null || v === undefined ? null : (m.get(String(v)) ?? null);
      }
      return out;
    }
    if (isDateType(c.type) || c.type === 'time') {
      for (let i = 0; i < n; i++) out[i] = real.rows[picks[i]]?.[ci] ?? null;
      return out;
    }
    const rnd = mulberry32(hashStr(seedBase + c.name));
    if (c.type === 'boolean') {
      for (let i = 0; i < n; i++) out[i] = real.rows[picks[i]]?.[ci] === null ? null : rnd() < 0.5;
      return out;
    }
    if (isNumericType(c.type)) {
      const st = numStats(real, ci);
      const allNeg = st.max <= 0 && st.min < 0;
      const mixed = st.min < 0 && st.max > 0;
      if (c.type === 'percent') {
        // porcentajes: al azar por fila (el promedio mensual casi no se mueve); nunca la tendencia real
        const u = rnd() < 0.5 ? 0.65 + rnd() * 0.2 : 1.15 + rnd() * 0.25;
        for (let i = 0; i < n; i++) {
          if (real.rows[picks[i]]?.[ci] === null) {
            out[i] = null;
            continue;
          }
          const v = Math.min(0.99, Math.max(0.005, Math.abs(st.meanAbs * u * Math.exp(0.45 * gauss(rnd) - 0.1))));
          out[i] = Number(v.toFixed(c.decimals + 2));
        }
        return out;
      }
      // total falso entre 0.6× y 1.6× el real (nunca igual): 0.65–0.8× o 1.2–1.5×
      const R = rnd() < 0.5 ? 0.65 + rnd() * 0.15 : 1.2 + rnd() * 0.3;
      const total = (st.sumAbs * R) / scale; // sobre las filas de la tabla falsa (scale compensa si se recortó)
      const mag: (number | null)[] = new Array(n);
      for (let i = 0; i < n; i++) mag[i] = real.rows[picks[i]]?.[ci] === null ? null : Math.exp(0.45 * gauss(rnd));
      // fija la suma de cada mes (o la de toda la tabla si no hay fechas) en el objetivo de la caminata suave
      const groups = new Map<string, number[]>();
      for (let i = 0; i < n; i++) {
        if (mag[i] === null) continue;
        const k = monthOf ? monthOf[i] : '';
        const g = groups.get(k);
        if (g) g.push(i);
        else groups.set(k, [i]);
      }
      const keys = [...groups.keys()].sort();
      const walk = monthOf ? smoothWalk(keys.length, seedBase + c.name) : [1];
      const wsum = walk.reduce((x, y) => x + y, 0);
      keys.forEach((k, j) => {
        const idxs = groups.get(k)!;
        const have = idxs.reduce((x, i) => x + (mag[i] as number), 0);
        const target = total * (walk[j] / wsum);
        const f = have > 0 ? target / have : 0;
        for (const i of idxs) mag[i] = (mag[i] as number) * f;
      });
      for (let i = 0; i < n; i++) {
        const m = mag[i];
        if (m === null) {
          out[i] = null;
          continue;
        }
        let v = m;
        if (allNeg || (mixed && rnd() < st.negShare)) v = -v;
        if (c.type === 'integer') {
          const r = Math.round(v);
          out[i] = st.min >= 1 && r < 1 ? 1 : r;
        } else {
          out[i] = Number(v.toFixed(c.decimals));
        }
      }
      return out;
    }
    for (let i = 0; i < n; i++) out[i] = null;
    return out;
  });

  const rows: Cell[][] = new Array(n);
  for (let i = 0; i < n; i++) rows[i] = colData.map((c) => c[i]);
  const table: Table = { ...real, rows, totalRows: n, truncated: undefined };
  const cache = new Map<string, string[]>();
  return {
    table,
    scale,
    map(colName, v) {
      const m = maps.get(colName);
      if (!m || v === null || v === undefined) return v;
      return m.get(String(v)) ?? `${humanize(colName)} ·`;
    },
    categories(colName, k) {
      const key = `${colName}|${k}`;
      const hit = cache.get(key);
      if (hit) return hit;
      const ci = table.columns.findIndex((c) => c.name === colName);
      const counts = new Map<string, number>();
      if (ci >= 0) for (const r of rows) if (typeof r[ci] === 'string') counts.set(r[ci] as string, (counts.get(r[ci] as string) ?? 0) + 1);
      const list = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, k).map((x) => x[0]);
      cache.set(key, list);
      return list;
    },
  };
}

const fakeCache = new WeakMap<Table, Map<string, FakeData>>();

export function fakeFor(real: Table, sourceId: string): FakeData {
  let per = fakeCache.get(real);
  if (!per) fakeCache.set(real, (per = new Map()));
  let f = per.get(sourceId);
  if (!f) per.set(sourceId, (f = makeFake(real, sourceId)));
  return f;
}
