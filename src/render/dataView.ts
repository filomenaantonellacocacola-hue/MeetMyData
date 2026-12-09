// Modelo de datos para dibujar un `snapshot` en los moldes (PURO, sin Konva): columnas con su formato, series ya
// ordenadas, escalas "bonitas". Se calcula UNA vez por enlace (memoizado) y no al arrastrar el elemento. DUEÑA: Astra (T14).
import type { ComponentElement, DataBinding, DataField, DataSource, Lang } from '../types/document';
import { compactNumber, effectivePattern, formatNumber, formatValue } from '../export/format';

export type Cell = string | number | null;

export interface ColView {
  name: string;
  isDim: boolean;
  isDate: boolean;
  field?: DataField;
  agg?: string;
  /** Patrón numérico efectivo (resuelve count/avg/format de la medida). */
  pattern?: string;
  type?: DataField['type'];
  unit?: string;
}

export interface DataView {
  cols: ColView[];
  nDim: number;
  nMeas: number;
  rows: Cell[][];
  /** Filas totales antes de recortar (≥ rows.length). */
  total: number;
  lang: Lang;
  grain?: DataBinding['timeGrain'];
  /** Texto de la celda (con el formato de su columna). */
  fmt(col: number, v: Cell): string;
  /** Texto corto para ejes y etiquetas chicas ("$48.9M"). */
  compact(col: number, v: Cell): string;
}

const PERIOD = /^\d{4}-(?:\d{2}|Q\d|W\d{2})/;

const isNum = (v: Cell): v is number => typeof v === 'number' && Number.isFinite(v);

/** Columnas y filas del snapshot de un elemento con su formato. null si no hay snapshot. */
function build(b: DataBinding, sources: DataSource[], lang: Lang): DataView | null {
  const snap = b.snapshot;
  if (!snap || !Array.isArray(snap.columns)) return null;
  const src = sources.find((s) => s.id === b.sourceId);
  const nCols = snap.columns.length;
  const nDim = Math.min(b.dimensions.length, nCols);
  const rows = (snap.rows ?? []).filter((r) => Array.isArray(r)).map((r) => Array.from({ length: nCols }, (_, i) => (r[i] === undefined ? null : r[i])));
  const cols: ColView[] = snap.columns.map((name, i) => {
    const isDim = i < nDim;
    const meas = isDim ? undefined : b.measures[i - nDim];
    const fieldName = isDim ? b.dimensions[i] : meas?.field;
    const field = src?.fields.find((f) => f.name === fieldName);
    if (isDim) {
      const sample = rows.find((r) => typeof r[i] === 'string')?.[i];
      const isDate = field ? field.type === 'date' || field.type === 'datetime' : typeof sample === 'string' && PERIOD.test(sample);
      return { name, isDim, isDate, field };
    }
    const eff = effectivePattern(field, { format: meas?.format, agg: meas?.agg });
    return { name, isDim, isDate: false, field, agg: meas?.agg, pattern: eff.pattern, type: eff.type, unit: eff.unit };
  });

  const fmt = (i: number, v: Cell): string => {
    if (v === null || v === undefined) return '';
    const c = cols[i];
    if (!c) return String(v);
    if (typeof v === 'number') {
      // columna sin descripción en la fuente: enteros sin decimales, el resto con 2
      if (!c.pattern && !c.type) return formatNumber(v, Number.isInteger(v) ? '#,##0' : '#,##0.00');
      return formatNumber(v, c.pattern, { lang, type: c.type, unit: c.unit });
    }
    return formatValue(v, c.field, { lang, grain: c.isDate ? b.timeGrain : undefined });
  };
  const compact = (i: number, v: Cell): string => {
    if (typeof v !== 'number') return fmt(i, v);
    const c = cols[i];
    if (!c) return compactNumber(v);
    if (!c.pattern && !c.type) return compactNumber(v, '#,##0');
    return compactNumber(v, c.pattern, { lang, type: c.type, unit: c.unit });
  };
  return { cols, nDim, nMeas: nCols - nDim, rows, total: Math.max(snap.totalRows ?? 0, rows.length), lang, grain: b.timeGrain, fmt, compact };
}

const cache = new WeakMap<DataBinding, { sources: DataSource[]; lang: Lang; view: DataView | null }>();

/** Vista de datos del elemento (null si no tiene snapshot). Memoizada por enlace + fuentes + idioma. */
export function dataViewOf(el: ComponentElement, sources: DataSource[], lang: Lang): DataView | null {
  const b = el.data;
  if (!b || !b.snapshot) return null;
  const hit = cache.get(b);
  if (hit && hit.sources === sources && hit.lang === lang) return hit.view;
  const view = build(b, sources, lang);
  cache.set(b, { sources, lang, view });
  return view;
}

// ---------------------------------------------------------------------------------------------- series
export interface SeriesData {
  /** Etiquetas de las categorías (eje X) ya formateadas. */
  cats: string[];
  /** Nombres de las series. */
  names: string[];
  /** values[serie][categoría]; NaN = sin dato. */
  values: number[][];
  /** Columna cuyo formato usan los valores (la primera medida). */
  fmtCol: number;
  /** Las categorías son fechas / periodos (para unir con línea). */
  temporal: boolean;
}

const MAX_SERIES = 6;

/** Categorías × series para barras, líneas, áreas y apiladas. null si no hay con qué dibujar. */
export function seriesOf(v: DataView): SeriesData | null {
  if (v.nMeas < 1 || v.cols.length === 0) return null;
  const m0 = v.nDim;
  if (v.nDim === 0) {
    const row = v.rows[0];
    if (!row) return null;
    const names = v.cols.map((c) => c.name);
    return { cats: names, names: [names[0]], values: [row.map((x) => (isNum(x) ? x : NaN))], fmtCol: 0, temporal: false };
  }
  if (v.nDim >= 2) {
    const catKeys: string[] = [];
    const serKeys: string[] = [];
    const cell = new Map<string, number>();
    for (const r of v.rows) {
      const ck = v.fmt(0, r[0]);
      const sk = v.fmt(1, r[1]);
      if (!catKeys.includes(ck)) catKeys.push(ck);
      if (!serKeys.includes(sk) && serKeys.length < MAX_SERIES) serKeys.push(sk);
      const val = r[m0];
      if (isNum(val)) cell.set(ck + '\u0001' + sk, (cell.get(ck + '\u0001' + sk) ?? 0) + val);
    }
    return {
      cats: catKeys,
      names: serKeys,
      values: serKeys.map((sk) => catKeys.map((ck) => cell.get(ck + '\u0001' + sk) ?? NaN)),
      fmtCol: m0,
      temporal: v.cols[0].isDate,
    };
  }
  const cats = v.rows.map((r) => v.fmt(0, r[0]));
  const k = Math.min(MAX_SERIES, v.nMeas);
  return {
    cats,
    names: v.cols.slice(m0, m0 + k).map((c) => c.name),
    values: Array.from({ length: k }, (_, s) => v.rows.map((r) => (isNum(r[m0 + s]) ? (r[m0 + s] as number) : NaN))),
    fmtCol: m0,
    temporal: v.cols[0].isDate,
  };
}

// ------------------------------------------------------------------------------------------------ escalas
export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

/** Escala con marcas "bonitas" (1, 2, 2.5, 5 × 10^n). Siempre devuelve min < max, aunque no haya datos. */
export function niceScale(lo: number, hi: number, maxTicks = 5, includeZero = true): Scale {
  let a = Number.isFinite(lo) ? lo : 0;
  let b = Number.isFinite(hi) ? hi : 1;
  if (includeZero) {
    a = Math.min(a, 0);
    b = Math.max(b, 0);
  }
  if (a === b) {
    if (a === 0) b = 1;
    else {
      a -= Math.abs(a) * 0.1;
      b += Math.abs(b) * 0.1;
    }
  }
  const span = b - a;
  const rough = span / Math.max(1, maxTicks);
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const f = rough / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  const min = Math.floor(a / step + 1e-9) * step;
  const max = Math.ceil(b / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let t = min; t <= max + step * 1e-6 && ticks.length < 12; t += step) ticks.push(Math.abs(t) < step * 1e-9 ? 0 : t);
  return { min, max: max === min ? min + step : max, ticks };
}

/** Rango de los valores finitos de varias series. */
export function extent(values: number[][]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const row of values) for (const x of row) if (Number.isFinite(x)) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  return lo === Infinity ? [0, 1] : [lo, hi];
}

/** Reduce una serie larga a ~`max` puntos conservando el primero, el último y los picos de cada tramo. */
export function sampleIndexes(n: number, max: number): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < max; i++) out.push(Math.round((i * (n - 1)) / (max - 1)));
  return out.filter((x, i) => i === 0 || x !== out[i - 1]);
}

/** Fracción 0..1 de avance para velocímetro / completitud a partir del primer valor (y de una meta si hay 2 medidas). */
export function progressOf(v: DataView): { p: number; value: number; max: number } | null {
  const row = v.rows[0];
  if (!row || v.nMeas < 1) return null;
  const i = v.nDim;
  const val = row[i];
  if (!isNum(val)) return null;
  const col = v.cols[i];
  const isPct = col.type === 'percent' || /%/.test(col.pattern ?? '');
  const target = v.nMeas >= 2 && isNum(row[i + 1]) && (row[i + 1] as number) > 0 ? (row[i + 1] as number) : null;
  if (target) return { p: clamp01(val / target), value: val, max: target };
  if (isPct) return { p: clamp01(val), value: val, max: 1 };
  const max = niceScale(0, Math.max(val, 1), 4).max;
  return { p: clamp01(val / max), value: val, max };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Nivel de intensidad 0..4 de cada región del mapa (la silueta es genérica; los valores se reparten de mayor a menor). */
export function levelsFromView(view: DataView, nCells: number): number[] {
  const m0 = view.nDim;
  const vals = view.rows.map((r) => (typeof r[m0] === 'number' ? (r[m0] as number) : NaN)).filter((x) => Number.isFinite(x));
  if (vals.length === 0 || nCells === 0) return Array.from({ length: nCells }, () => 0);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return Array.from({ length: nCells }, (_, i) => Math.min(4, Math.max(0, Math.floor(((vals[i % vals.length] - lo) / (hi - lo || 1)) * 4.999))));
}
