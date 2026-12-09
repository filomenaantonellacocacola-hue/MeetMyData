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
  min: number;
  max: number;
  negShare: number;
  /** pendiente relativa de la media mensual (−0.6…0.6) */
  slope: number;
}

function numStats(table: Table, ci: number, dateIdx: number): NumStats {
  let sumAbs = 0;
  let n = 0;
  let min = Infinity;
  let max = -Infinity;
  let neg = 0;
  const months = new Map<string, [number, number]>();
  for (const r of table.rows) {
    const v = r[ci];
    if (typeof v !== 'number') continue;
    sumAbs += Math.abs(v);
    n++;
    if (v < min) min = v;
    if (v > max) max = v;
    if (v < 0) neg++;
    if (dateIdx >= 0 && typeof r[dateIdx] === 'string') {
      const k = (r[dateIdx] as string).slice(0, 7);
      const m = months.get(k) ?? [0, 0];
      m[0] += v;
      m[1]++;
      months.set(k, m);
    }
  }
  let slope = 0;
  if (months.size >= 4) {
    const keys = [...months.keys()].sort();
    const ys = keys.map((k) => months.get(k)![0] / months.get(k)![1]);
    const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
    if (mean !== 0) {
      const xs = ys.map((_, i) => i / (ys.length - 1) - 0.5);
      const num = xs.reduce((a, x, i) => a + x * (ys[i] - mean), 0);
      const den = xs.reduce((a, x) => a + x * x, 0);
      slope = Math.max(-0.6, Math.min(0.6, den ? num / den / Math.abs(mean) : 0));
    }
  }
  return { meanAbs: n ? sumAbs / n : 0, min: n ? min : 0, max: n ? max : 0, negShare: n ? neg / n : 0, slope };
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
  const rndRows = mulberry32(hashStr(seedBase + 'sample'));
  const picks: number[] = [];
  for (let i = 0; i < n; i++) picks.push(Math.min(realN - 1, Math.floor(((i + rndRows()) * realN) / n)));

  const dateIdx = real.columns.findIndex((c) => isDateType(c.type));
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
      const st = numStats(real, ci, dateIdx);
      const u = rnd() < 0.5 ? 0.65 + rnd() * 0.2 : 1.15 + rnd() * 0.25;
      const mu = st.meanAbs * u;
      const allNeg = st.max <= 0 && st.min < 0;
      const mixed = st.min < 0 && st.max > 0;
      const slope = st.slope * 0.8;
      const months = dateIdx >= 0 ? picks.map((p) => real.rows[p]?.[dateIdx]) : [];
      const firstM = typeof months[0] === 'string' ? (months[0] as string).slice(0, 7) : '';
      const lastM = typeof months[n - 1] === 'string' ? (months[n - 1] as string).slice(0, 7) : '';
      const monthPos = (k: string) => {
        if (!firstM || firstM === lastM) return 0;
        const y = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7));
        return (y(k) - y(firstM)) / (y(lastM) - y(firstM)) - 0.5;
      };
      for (let i = 0; i < n; i++) {
        if (real.rows[picks[i]]?.[ci] === null) {
          out[i] = null;
          continue;
        }
        let v = mu * Math.exp(0.45 * gauss(rnd) - 0.1);
        const dk = months[i];
        if (typeof dk === 'string') {
          const k = dk.slice(0, 7);
          const fm = 1 + 0.3 * (2 * hash01(`${seedBase}${c.name}|${k}`) - 1);
          const ft = Math.max(0.25, 1 + slope * monthPos(k) * 2);
          v *= fm * ft;
        }
        if (allNeg || (mixed && rnd() < st.negShare)) v = -v;
        if (c.type === 'percent') {
          v = Math.min(0.99, Math.max(0.005, Math.abs(v)));
          out[i] = Number(v.toFixed(c.decimals + 2));
        } else if (c.type === 'integer') {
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
