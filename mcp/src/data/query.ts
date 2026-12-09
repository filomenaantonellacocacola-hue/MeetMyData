// Motor de consultas: agregaciones exactas, filtros, orden, top N, agrupación de fechas. Puro (sobre una Table).
import type { Aggregation, TimeGrain } from '../../../src/types/document';
import { UserError } from '../errors';
import { parseDateLoose } from './infer';
import type { Cell, ColumnMeta, Table } from './types';
import { bucketDate, isCategoricalType, isDateType, isNumericType } from './types';

export interface MeasureSpec {
  field: string;
  agg: Aggregation;
  label?: string;
  format?: string;
}
export type FilterOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'in' | 'between' | 'contains';
export interface FilterSpec {
  field: string;
  op: FilterOp;
  value: unknown;
}
export interface SortSpec {
  by: string;
  dir?: 'asc' | 'desc';
}
export interface QuerySpec {
  measures: MeasureSpec[];
  dimensions?: string[];
  timeGrain?: TimeGrain;
  filters?: FilterSpec[];
  sort?: SortSpec[];
  limit?: number;
}
export interface QueryResult {
  columns: string[];
  rows: Cell[][];
  totalRows: number;
}

export const normText = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** Busca una columna por nombre exacto, sin mayúsculas ni acentos. Error claro con las columnas disponibles. */
export function findColumn(table: Pick<Table, 'columns'>, name: string): number {
  let i = table.columns.findIndex((c) => c.name === name);
  if (i >= 0) return i;
  const n = normText(name);
  i = table.columns.findIndex((c) => normText(c.name) === n);
  if (i >= 0) return i;
  const names = table.columns.map((c) => c.name).join(', ');
  throw new UserError(`No existe la columna «${name}». Columnas disponibles: ${names}. Usa uno de esos nombres tal cual (con acentos).`, `Column "${name}" does not exist. Available columns: ${names}. Use one of those names exactly (with accents).`, 'noColumn');
}

export const hasColumn = (table: Pick<Table, 'columns'>, name: string): boolean => {
  try {
    findColumn(table, name);
    return true;
  } catch {
    return false;
  }
};

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;

function coerceNumber(v: unknown, col: ColumnMeta): number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  let s = v.trim();
  const pct = s.endsWith('%');
  s = s.replace(/[%$€£\s]|MXN|USD|EUR/gi, '');
  const neg = s.startsWith('-');
  s = s.replace(/^-/, '');
  if (col.decimalSep === ',') s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const x = neg ? -n : n;
  return pct ? x / 100 : x;
}

function coerceValue(v: unknown, col: ColumnMeta): Cell {
  if (v === null || v === undefined) return null;
  if (isNumericType(col.type)) {
    const n = coerceNumber(v, col);
    if (n === null) throw new UserError(`El valor «${String(v)}» no es un número válido para la columna «${col.name}». Usa un número sin símbolos, p. ej. 1500.50.`, `Value "${String(v)}" is not a valid number for column "${col.name}". Use a plain number such as 1500.50.`, 'badFilter');
    return n;
  }
  if (isDateType(col.type)) {
    const s = String(v).trim();
    if (/^\d{4}-\d{2}(-\d{2})?/.test(s)) return s;
    const iso = parseDateLoose(s, col.dateOrder ?? 'dmy');
    if (!iso) throw new UserError(`El valor «${s}» no es una fecha válida para la columna «${col.name}» (usa AAAA-MM-DD).`, `Value "${s}" is not a valid date for column "${col.name}" (use YYYY-MM-DD).`, 'badFilter');
    return iso;
  }
  if (col.type === 'boolean') return typeof v === 'boolean' ? v : ['true', 'si', 'sí', 'yes', '1', 'verdadero'].includes(String(v).toLowerCase());
  return String(v);
}

type Pred = (cell: Cell) => boolean;

function buildPredicate(f: FilterSpec, col: ColumnMeta): Pred {
  const op = f.op;
  const isDate = isDateType(col.type);
  const textual = !isNumericType(col.type) && !isDate && col.type !== 'boolean';
  const cmp = (a: Cell, b: Cell): number => {
    if (isDate && typeof a === 'string' && typeof b === 'string') {
      const x = a.slice(0, b.length);
      return x < b ? -1 : x > b ? 1 : 0;
    }
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a).localeCompare(String(b), 'es', { sensitivity: 'base', numeric: true });
  };
  const eq = (a: Cell, b: Cell): boolean => (textual ? normText(String(a)) === normText(String(b)) : cmp(a, b) === 0);
  if (op === 'in') {
    const list = (Array.isArray(f.value) ? f.value : [f.value]).map((x) => coerceValue(x, col));
    return (c) => c !== null && list.some((x) => eq(c, x));
  }
  if (op === 'between') {
    if (!Array.isArray(f.value) || f.value.length !== 2) throw new UserError('El filtro "between" necesita dos valores: [desde, hasta].', 'The "between" filter needs two values: [from, to].', 'badFilter');
    const lo = coerceValue(f.value[0], col);
    const hi = coerceValue(f.value[1], col);
    return (c) => c !== null && cmp(c, lo) >= 0 && cmp(c, hi) <= 0;
  }
  if (op === 'contains') {
    const needle = normText(String(f.value ?? ''));
    return (c) => c !== null && normText(String(c)).includes(needle);
  }
  const val = coerceValue(f.value, col);
  switch (op) {
    case '=':
      return (c) => (val === null ? c === null : c !== null && eq(c, val));
    case '!=':
      return (c) => (val === null ? c !== null : c === null || !eq(c, val));
    case '>':
      return (c) => c !== null && val !== null && cmp(c, val) > 0;
    case '>=':
      return (c) => c !== null && val !== null && cmp(c, val) >= 0;
    case '<':
      return (c) => c !== null && val !== null && cmp(c, val) < 0;
    case '<=':
      return (c) => c !== null && val !== null && cmp(c, val) <= 0;
    default:
      throw new UserError(`Operador de filtro desconocido: ${String(op)}. Usa: = != > >= < <= in between contains.`, `Unknown filter operator: ${String(op)}. Use: = != > >= < <= in between contains.`, 'badFilter');
  }
}

/** Filas que cumplen todos los filtros (devuelve índices). */
export function filterRows(table: Table, filters: FilterSpec[] = []): Cell[][] {
  if (!filters.length) return table.rows;
  const preds = filters.map((f) => {
    const ci = findColumn(table, f.field);
    return { ci, pred: buildPredicate(f, table.columns[ci]) };
  });
  return table.rows.filter((r) => preds.every((p) => p.pred(r[p.ci])));
}

interface Acc {
  n: number; // filas del grupo
  count: number[]; // no nulos por medida
  sum: number[];
  min: Cell[];
  max: Cell[];
  first: Cell[];
  last: Cell[];
  vals: (Cell[] | Set<string | number | boolean>)[]; // median / count-distinct
}

const cmpCell = (a: Cell, b: Cell): number => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
};

/** Nombre visible de las medidas (único dentro del resultado). */
export function measureNames(measures: MeasureSpec[], dims: string[]): string[] {
  const used = new Set(dims);
  const base = measures.map((m) => m.label ?? m.field);
  const dupBase = (n: string) => base.filter((x) => x === n).length > 1;
  return measures.map((m, i) => {
    let n = base[i];
    if (dupBase(n) || used.has(n)) n = m.label ? `${m.label}_${m.agg}` : `${m.agg}(${m.field})`;
    let k = 2;
    const root = n;
    while (used.has(n)) n = `${root}_${k++}`;
    used.add(n);
    return n;
  });
}

export function runQuery(table: Table, q: QuerySpec): QueryResult {
  const dims = q.dimensions ?? [];
  if (!q.measures.length && !dims.length) throw new UserError('Pide al menos una medida o una dimensión: agrega "measures" (p. ej. [{"field":"importe","agg":"sum"}]) o "dimensions".', 'Ask for at least one measure or one dimension: add "measures" (e.g. [{"field":"amount","agg":"sum"}]) or "dimensions".', 'badQuery');
  const dimIdx = dims.map((d) => findColumn(table, d));
  const dimNames = dimIdx.map((i) => table.columns[i].name);
  const meas = q.measures.map((m) => {
    const star = m.field === '*' || m.field === '';
    if (star && m.agg !== 'count') throw new UserError('Solo la agregación "count" puede usar "*" como campo. Para otras agregaciones escribe el nombre de la columna.', 'Only the "count" aggregation can use "*" as the field. For other aggregations give the column name.', 'badQuery');
    const ci = star ? -1 : findColumn(table, m.field);
    const col = ci >= 0 ? table.columns[ci] : undefined;
    if (col && (m.agg === 'sum' || m.agg === 'avg' || m.agg === 'median') && !isNumericType(col.type)) {
      throw new UserError(`No se puede calcular ${m.agg} de «${col.name}» porque no es numérica (es ${col.type}). Usa count, count-distinct, min o max.`, `Cannot compute ${m.agg} of "${col.name}": it is not numeric (${col.type}). Use count, count-distinct, min or max.`, 'badAgg');
    }
    return { ...m, ci, col };
  });
  const rows = filterRows(table, q.filters);
  const names = measureNames(q.measures, dimNames);
  const outCols = [...dimNames, ...names];
  const grain = q.timeGrain;
  const dimGetter = dimIdx.map((ci) => {
    const col = table.columns[ci];
    return isDateType(col.type) && grain ? (r: Cell[]) => (typeof r[ci] === 'string' ? bucketDate(r[ci] as string, grain) : null) : (r: Cell[]) => r[ci];
  });

  const allNone = meas.length > 0 && meas.every((m) => m.agg === 'none');
  let out: Cell[][];
  if (allNone && !dims.length) {
    out = rows.map((r) => meas.map((m) => (m.ci >= 0 ? r[m.ci] : null)));
  } else {
    const groups = new Map<string, { key: Cell[]; acc: Acc }>();
    const newAcc = (): Acc => ({
      n: 0,
      count: meas.map(() => 0),
      sum: meas.map(() => 0),
      min: meas.map(() => null),
      max: meas.map(() => null),
      first: meas.map(() => null),
      last: meas.map(() => null),
      vals: meas.map((m) => (m.agg === 'median' ? [] : m.agg === 'count-distinct' ? new Set<string | number | boolean>() : [])),
    });
    for (const r of rows) {
      const key = dimGetter.map((g) => g(r));
      const k = dims.length === 0 ? '' : key.length === 1 ? String(key[0]) + '\u0000' + typeof key[0] : key.map((x) => String(x) + typeof x).join('\u0001');
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { key, acc: newAcc() }));
      const a = g.acc;
      a.n++;
      for (let j = 0; j < meas.length; j++) {
        const m = meas[j];
        if (m.ci < 0) {
          a.count[j]++;
          continue;
        }
        const v = r[m.ci];
        if (v === null) continue;
        a.count[j]++;
        switch (m.agg) {
          case 'sum':
          case 'avg':
            a.sum[j] += v as number;
            break;
          case 'min':
            if (a.min[j] === null || cmpCell(v, a.min[j]) < 0) a.min[j] = v;
            break;
          case 'max':
            if (a.max[j] === null || cmpCell(v, a.max[j]) > 0) a.max[j] = v;
            break;
          case 'median':
            (a.vals[j] as Cell[]).push(v);
            break;
          case 'count-distinct':
            (a.vals[j] as Set<string | number | boolean>).add(v);
            break;
          case 'first':
          case 'none':
            if (a.first[j] === null) a.first[j] = v;
            break;
          case 'last':
            a.last[j] = v;
            break;
          default:
            break;
        }
      }
    }
    if (dims.length === 0 && groups.size === 0) groups.set('', { key: [], acc: newAcc() });
    out = [];
    for (const { key, acc: a } of groups.values()) {
      const vals = meas.map((m, j): Cell => {
        switch (m.agg) {
          case 'count':
            return a.count[j];
          case 'count-distinct':
            return (a.vals[j] as Set<unknown>).size;
          case 'sum':
            return a.count[j] ? r6(a.sum[j]) : null;
          case 'avg':
            return a.count[j] ? r6(a.sum[j] / a.count[j]) : null;
          case 'min':
            return a.min[j];
          case 'max':
            return a.max[j];
          case 'median': {
            const arr = (a.vals[j] as number[]).slice().sort((x, y) => x - y);
            if (!arr.length) return null;
            const mid = arr.length >> 1;
            return r6(arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2);
          }
          case 'first':
          case 'none':
            return a.first[j];
          case 'last':
            return a.last[j];
          default:
            return null;
        }
      });
      out.push([...key, ...vals]);
    }
  }

  // orden
  const sorts: { i: number; dir: 1 | -1 }[] = [];
  const colOf = (by: string): number => {
    let i = outCols.indexOf(by);
    if (i < 0) i = outCols.findIndex((c) => normText(c) === normText(by));
    if (i < 0) {
      const mi = q.measures.findIndex((m) => m.field === by || m.label === by);
      if (mi >= 0) i = dimNames.length + mi;
    }
    if (i < 0) throw new UserError(`No puedo ordenar por «${by}»: usa el nombre de una dimensión o el label/field de una medida (${outCols.join(', ')}).`, `Cannot sort by "${by}": use a dimension name or a measure label/field (${outCols.join(', ')}).`, 'badSort');
    return i;
  };
  if (q.sort?.length) for (const s of q.sort) sorts.push({ i: colOf(s.by), dir: s.dir === 'desc' ? -1 : 1 });
  else if (dims.length) {
    if (isDateType(table.columns[dimIdx[0]].type)) sorts.push(...dims.map((_, i) => ({ i, dir: 1 as const })));
    else if (meas.length && meas[0].agg !== 'none') sorts.push({ i: dims.length, dir: -1 });
  }
  if (sorts.length) {
    const idx = out.map((r, i) => ({ r, i }));
    idx.sort((A, B) => {
      for (const s of sorts) {
        const a = A.r[s.i];
        const b = B.r[s.i];
        if (a === b) continue;
        if (a === null) return 1;
        if (b === null) return -1;
        const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'es', { numeric: true });
        if (c !== 0) return c * s.dir;
      }
      return A.i - B.i;
    });
    out = idx.map((x) => x.r);
  }
  const totalRows = out.length;
  if (q.limit && q.limit > 0 && out.length > q.limit) out = out.slice(0, Math.floor(q.limit));
  return { columns: outCols, rows: out, totalRows };
}

export { isCategoricalType };
