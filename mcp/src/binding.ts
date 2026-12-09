// Enlace de datos de un elemento: consulta REAL (para la respuesta / el HTML) + consulta FALSA (para el .mmd).
import type { Aggregation, ComponentProps, ComponentType, DataBinding, DataField, DataSnapshot, DataSource, Lang, TimeGrain } from '../../src/types/document';
import type { FakeData } from './data/fake';
import { fakeFor } from './data/fake';
import type { FilterSpec, MeasureSpec, QueryResult, QuerySpec, SortSpec } from './data/query';
import { findColumn, normText, runQuery } from './data/query';
import type { Cell, ColumnMeta, Table } from './data/types';
import { formatPattern, formatValue, isCategoricalType, isDateType, isNumericType } from './data/types';
import { loadTable } from './data/load';
import { applyCurrencySuggestions, undoCurrencySuggestion } from './data/suggest';
import { DATA_NEEDS } from './components';
import { compareGrain } from './html/compute';
import { niceTicks } from './html/fmt';

export const SNAPSHOT_MAX_ROWS = 200;

export interface DataSpec {
  sourceId: string;
  measures: MeasureSpec[];
  dimensions?: string[];
  timeGrain?: TimeGrain;
  calc?: string;
  filters?: string | FilterSpec[];
  sort?: string | SortSpec[];
  limit?: number;
  note?: string;
}

export interface Source {
  id: string;
  name: string;
  /** Ruta tal como la dio el usuario. */
  path: string;
  sheet?: string;
  note?: string;
  table: Table;
  fake: FakeData;
}

export function openSource(spec: { id: string; path: string; sheet?: string; name?: string; note?: string }, cwd: string, lang: Lang = 'es'): Source {
  const table = applyCurrencySuggestions(loadTable(spec.path, { sheet: spec.sheet, cwd }), lang);
  return { id: spec.id, name: spec.name ?? spec.id, path: spec.path, sheet: spec.sheet ?? (table.kind === 'excel' ? table.sheet : undefined), note: spec.note, table, fake: fakeFor(table, spec.id) };
}

// ---- texto de filtros / orden -----------------------------------------------------------------

const valText = (v: unknown): string => (Array.isArray(v) ? `[${v.map(String).join(', ')}]` : String(v));

export const filtersToText = (f: FilterSpec[]): string => f.map((x) => `${x.field} ${x.op} ${valText(x.value)}`).join('; ');

export const sortToText = (s: SortSpec[]): string => s.map((x) => `${x.by} ${x.dir ?? 'asc'}`).join('; ');

/** "ventas desc; región asc" → estructura (formato que escribe sortToText; el usuario puede escribirlo igual). */
export function parseSortText(text: string | undefined): SortSpec[] {
  if (!text) return [];
  const out: SortSpec[] = [];
  for (const part of text.split(/[;,]/)) {
    const m = /^\s*(.+?)(?:\s+(asc|desc|ascendente|descendente))?\s*$/i.exec(part);
    if (!m || !m[1]) continue;
    out.push({ by: m[1], dir: m[2] && m[2].toLowerCase().startsWith('desc') ? 'desc' : 'asc' });
  }
  return out;
}

// ---- medidas ---------------------------------------------------------------------------------

/** Metadatos (formato) de cada columna de medida del resultado. */
export function measureMetas(table: Table, measures: MeasureSpec[]): ColumnMeta[] {
  return measures.map((m): ColumnMeta => {
    const col = m.field === '*' || m.field === '' ? undefined : table.columns[findColumn(table, m.field)];
    const base: ColumnMeta = { name: m.label ?? m.field, type: 'integer', decimals: 0, decimalSep: '.', thousandsSep: ',' };
    if (m.agg === 'count' || m.agg === 'count-distinct') {
      // un conteo no tiene formato propio: usa la convención de miles/decimales de los datos (si la tabla escribe 1.234,50, el conteo es 2.111)
      const ref = table.columns.find((c) => isNumericType(c.type));
      if (ref) {
        base.decimalSep = ref.decimalSep;
        base.thousandsSep = ref.thousandsSep || (ref.decimalSep === ',' ? '.' : ',');
      }
      base.format = m.format ?? formatPattern(base);
      return base;
    }
    if (!col) return base;
    const meta: ColumnMeta = { ...(m.format && m.format !== col.format ? undoCurrencySuggestion(col) : col), name: m.label ?? col.name };
    if (m.agg === 'avg' && col.type === 'integer') {
      meta.type = 'number';
      meta.decimals = 2;
    }
    if (isNumericType(meta.type) && !meta.thousandsSep) meta.thousandsSep = meta.decimalSep === ',' ? '.' : ',';
    if (m.format) meta.format = m.format;
    else if (isNumericType(meta.type)) meta.format = formatPattern(meta); // al día aunque cambiaran decimales o separadores
    return meta;
  });
}

/** Ajusta el resultado FALSO cuando la tabla falsa se recortó: las sumas y los conteos se escalan. */
function scaleFake(res: QueryResult, nDims: number, measures: MeasureSpec[], scale: number): QueryResult {
  if (Math.abs(scale - 1) < 1e-9) return res;
  const rows = res.rows.map((r) =>
    r.map((v, i) => {
      const m = measures[i - nDims];
      if (i >= nDims && typeof v === 'number' && m && (m.agg === 'sum' || m.agg === 'count')) {
        const x = v * scale;
        return m.agg === 'count' ? Math.round(x) : Math.round(x * 100) / 100;
      }
      return v;
    }),
  );
  return { ...res, rows };
}

/** Garantía de privacidad: ningún número (≥ 10) del resultado falso coincide con uno real de la misma columna. */
function avoidRealValues(fake: QueryResult, real: QueryResult, nDims: number, metas: ColumnMeta[]): QueryResult {
  const sets = metas.map((_, j) => new Set(real.rows.map((r) => r[nDims + j]).filter((v): v is number => typeof v === 'number' && Math.abs(v) >= 10)));
  const rows = fake.rows.map((r) =>
    r.map((v, i) => {
      if (i < nDims || typeof v !== 'number' || Math.abs(v) < 10) return v;
      const j = i - nDims;
      const set = sets[j];
      if (!set?.has(v)) return v;
      const m = metas[j];
      const dec = m.type === 'integer' ? 0 : m.type === 'percent' ? m.decimals + 2 : m.decimals;
      let x = v;
      for (let k = 0; k < 8 && set.has(x); k++) {
        x = Number((x * (1.037 + k * 0.013)).toFixed(dec));
        if (set.has(x) || x === v) x = Number((x + 10 ** -dec * (k + 1)).toFixed(dec));
      }
      return x;
    }),
  );
  return { ...fake, rows };
}

/** Los filtros de la consulta FALSA: los valores reales de categorías se traducen a sus falsos. */
export function fakeFilters(src: Source, filters: FilterSpec[]): FilterSpec[] {
  return filters.map((f) => {
    const ci = findColumn(src.table, f.field);
    const col = src.table.columns[ci];
    if (!isCategoricalType(col.type)) return { ...f, field: col.name };
    if (f.op === 'contains') {
      const needle = normText(String(f.value ?? ''));
      const hits = new Set<string>();
      for (const r of src.table.rows) if (r[ci] !== null && normText(String(r[ci])).includes(needle)) hits.add(String(r[ci]));
      return { field: col.name, op: 'in', value: [...hits].map((h) => src.fake.map(col.name, h)) };
    }
    if (Array.isArray(f.value)) return { ...f, field: col.name, value: f.value.map((x) => src.fake.map(col.name, x)) };
    return { ...f, field: col.name, value: src.fake.map(col.name, f.value) };
  });
}

export interface BoundData {
  binding: DataBinding;
  real: DataSnapshot;
  fakeResult: QueryResult;
  metas: ColumnMeta[];
  /** Filtros estructurales con valores REALES (solo van al archivo local de datos, nunca al .mmd). */
  realFilters: FilterSpec[];
  /** Variación FALSA del último periodo contra el anterior (solo si el cálculo pide comparar: "vs. mes anterior"). */
  fakeDelta?: { text: string; dir: 'up' | 'down' | 'flat' };
  /** Rango de fechas de la primera dimensión si es fecha (las fechas son estructura y se conservan), ya con el formato de la columna. */
  dateRange?: string;
}

/** Variación porcentual FALSA entre los dos últimos periodos de la tabla falsa. */
function fakeDeltaOf(src: Source, spec: DataSpec, filters: FilterSpec[]): BoundData['fakeDelta'] {
  const grain = compareGrain(spec.calc);
  const dc = src.fake.table.columns.find((c) => isDateType(c.type));
  if (!grain || !dc || !spec.measures.length) return undefined;
  try {
    const r = runQuery(src.fake.table, { measures: [spec.measures[0]], dimensions: [dc.name], timeGrain: grain, filters: fakeFilters(src, filters) });
    const n = r.rows.length;
    const cur = r.rows[n - 1]?.[1];
    const prev = r.rows[n - 2]?.[1];
    if (n < 2 || typeof cur !== 'number' || typeof prev !== 'number' || prev === 0) return undefined;
    const pct = ((cur - prev) / Math.abs(prev)) * 100;
    const dir = Math.abs(pct) < 0.05 ? 'flat' : pct > 0 ? 'up' : 'down';
    const sep = src.table.columns.find((c) => isNumericType(c.type))?.decimalSep ?? '.';
    return { text: `${pct > 0 ? '+' : pct < 0 ? '-' : ''}${Math.abs(pct).toFixed(1).replace('.', sep)}%`, dir };
  } catch {
    return undefined;
  }
}

function dateRangeOf(src: Source, dims: string[]): string | undefined {
  const d0 = dims[0];
  if (!d0) return undefined;
  const ci = findColumn(src.table, d0);
  const col = src.table.columns[ci];
  if (!isDateType(col.type)) return undefined;
  let lo: string | undefined;
  let hi: string | undefined;
  for (const r of src.table.rows) {
    const v = r[ci];
    if (typeof v !== 'string') continue;
    if (lo === undefined || v < lo) lo = v;
    if (hi === undefined || v > hi) hi = v;
  }
  return lo && hi ? `${formatValue(lo, col)} – ${formatValue(hi, col)}` : undefined;
}

const now = () => new Date().toISOString();

/** Las celdas del snapshot son texto, número o null: los booleanos pasan a "true"/"false". */
const snapRows = (rows: Cell[][]): (string | number | null)[][] => rows.map((r) => r.map((v) => (typeof v === 'boolean' ? String(v) : v)));

function structured(spec: DataSpec): { filters: FilterSpec[]; sort: SortSpec[]; warn: string[] } {
  const warn: string[] = [];
  let filters: FilterSpec[] = [];
  if (Array.isArray(spec.filters)) filters = spec.filters;
  else if (typeof spec.filters === 'string' && spec.filters.trim()) warn.push('filtersText');
  const sort = Array.isArray(spec.sort) ? spec.sort : parseSortText(spec.sort);
  return { filters, sort, warn };
}

/** Calcula lo REAL y lo FALSO de un elemento y arma su `DataBinding` (con snapshot falso). */
export function bindData(src: Source, spec: DataSpec, opts: { realFilters?: FilterSpec[] } = {}): BoundData & { warn: string[] } {
  const { filters: specFilters, sort, warn } = structured(spec);
  const filters = opts.realFilters ?? specFilters;
  const dims = spec.dimensions ?? [];
  const q: QuerySpec = { measures: spec.measures, dimensions: dims, timeGrain: spec.timeGrain, filters, sort, limit: spec.limit };
  const realRes = runQuery(src.table, q);
  const fq: QuerySpec = { ...q, filters: fakeFilters(src, filters) };
  let fakeRes = runQuery(src.fake.table, fq);
  fakeRes = scaleFake(fakeRes, dims.length, spec.measures, src.fake.scale);
  const metas = measureMetas(src.table, spec.measures);
  fakeRes = avoidRealValues(fakeRes, realRes, dims.length, metas);
  const real: DataSnapshot = {
    columns: realRes.columns,
    rows: snapRows(realRes.rows.slice(0, SNAPSHOT_MAX_ROWS)),
    totalRows: realRes.totalRows,
    computedAt: now(),
    synthetic: false,
  };
  const fakeRows = fakeRes.rows.slice(0, SNAPSHOT_MAX_ROWS);
  const fakeSnap: DataSnapshot = { columns: fakeRes.columns, rows: snapRows(fakeRows), totalRows: fakeRows.length, computedAt: now(), synthetic: true };
  const fts = filters.length ? filtersToText(fakeFilters(src, filters)) : typeof spec.filters === 'string' ? spec.filters : undefined;
  const binding: DataBinding = {
    sourceId: src.id,
    measures: spec.measures.map((m, j) => {
      // medida sin formato propio sobre una columna que parece dinero: el .mmd lleva el formato de moneda
      const isCount = m.agg === 'count' || m.agg === 'count-distinct';
      // el .mmd lleva el formato explícito cuando difiere del que la app asumiría con el de la columna: moneda sugerida, sumas de enteros con
      // separador de miles, promedios con decimales, o conteos con la convención de los datos (1.234 en vez de 1,234)
      const colFormat = m.field === '*' || m.field === '' ? undefined : src.table.columns[findColumn(src.table, m.field)]?.format;
      const fmt = m.format ?? (isCount ? (metas[j].decimalSep === ',' ? metas[j].format : undefined) : metas[j].suggestedCurrency || (isNumericType(metas[j].type) && metas[j].format !== colFormat) ? metas[j].format : undefined);
      return { field: m.field, agg: m.agg, ...(m.label ? { label: m.label } : {}), ...(fmt ? { format: fmt } : {}) };
    }),
    dimensions: dims,
    ...(spec.timeGrain ? { timeGrain: spec.timeGrain } : {}),
    ...(spec.calc ? { calc: spec.calc } : {}),
    ...(fts ? { filters: fts } : {}),
    ...(sort.length ? { sort: sortToText(sort) } : {}),
    ...(spec.limit ? { limit: spec.limit } : {}),
    ...(spec.note ? { note: spec.note } : {}),
    snapshot: fakeSnap,
  };
  const fakeDelta = fakeDeltaOf(src, spec, filters);
  const dateRange = dateRangeOf(src, dims);
  return { binding, real, fakeResult: { ...fakeRes, rows: fakeRows }, metas, realFilters: filters, warn, ...(fakeDelta ? { fakeDelta } : {}), ...(dateRange ? { dateRange } : {}) };
}

/** Columnas que debe tener el snapshot de un enlace (dimensiones y luego medidas). */
export function expectedColumns(src: Source, b: Pick<DataBinding, 'measures' | 'dimensions'>): string[] {
  const dims = b.dimensions.map((d) => src.table.columns[findColumn(src.table, d)].name);
  return runQuery({ ...src.table, rows: [] }, { measures: b.measures as MeasureSpec[], dimensions: dims }).columns;
}

// ---- props de los moldes según los datos --------------------------------------------------------

const cap = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Completa las props del molde con lo que dicen los datos (valores FALSOS) para que la app dibuje algo con sentido. */
export function propsFromData(type: ComponentType, base: ComponentProps, bound: BoundData, dims: string[], elementId: string): ComponentProps {
  const props: ComponentProps = { ...base };
  const res = bound.fakeResult;
  const nDims = dims.length;
  const nMeas = res.columns.length - nDims;
  const rows = res.rows;
  const labels = (col: number, n: number): string[] => {
    const seen: string[] = [];
    for (const r of rows) {
      const s = String(r[col] ?? '');
      if (s && !seen.includes(s)) seen.push(s);
      if (seen.length >= n) break;
    }
    return seen;
  };
  // porcentaje del velocímetro / avance, calculado con los valores FALSOS (mismo criterio que el HTML: % tal cual, valor/meta o 0–máximo bonito)
  const gaugePct = (): number => {
    const v = rows[0]?.[nDims];
    if (typeof v !== 'number') return 0;
    const goal = rows[0]?.[nDims + 1];
    let ratio: number;
    if (bound.metas[0]?.type === 'percent') ratio = v;
    else if (typeof goal === 'number' && goal !== 0) ratio = v / goal;
    else ratio = v / (niceTicks(0, Math.max(v, 1), 4).slice(-1)[0] || 1);
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  };
  void elementId;
  switch (type) {
    case 'kpi': {
      const v = rows[0]?.[nDims];
      if (v !== null && v !== undefined) props.value = formatValue(v as Cell, bound.metas[0]);
      // la variación de ejemplo del molde (+8.4 %) no es de estos datos: sin comparación pedida no se muestra; con ella, una falsa coherente
      props.delta = bound.fakeDelta?.text ?? '';
      if (bound.fakeDelta) props.deltaDirection = bound.fakeDelta.dir;
      break;
    }
    case 'chart-bar':
    case 'chart-column-stacked':
    case 'chart-line':
    case 'chart-area':
    case 'chart-scatter': {
      if (nDims >= 2) {
        const second = new Set(rows.map((r) => String(r[1])));
        const first = new Set(rows.map((r) => String(r[0])));
        props.series = cap(second.size, 1, 8);
        props.points = cap(first.size, 1, 36);
      } else {
        props.series = cap(nMeas, 1, 8);
        props.points = cap(rows.length, 1, 36);
      }
      break;
    }
    case 'chart-pie':
    case 'chart-donut':
    case 'chart-funnel': {
      const items = labels(0, 8);
      if (items.length) props.items = items.join(',');
      if (type === 'chart-donut') {
        const total = rows.reduce((a, r) => a + (typeof r[nDims] === 'number' ? (r[nDims] as number) : 0), 0);
        props.value = formatValue(total, bound.metas[0]);
      }
      break;
    }
    case 'chart-gauge':
    case 'chart-progress':
      props.progress = gaugePct();
      if (type === 'chart-gauge') props.value = `${props.progress}%`;
      break;
    case 'chart-heatmap': {
      if (nDims >= 2) {
        props.rows = cap(new Set(rows.map((r) => String(r[0]))).size, 2, 10);
        props.columns = cap(new Set(rows.map((r) => String(r[1]))).size, 2, 14);
      }
      break;
    }
    case 'sparkline':
      props.points = cap(rows.length, 2, 40);
      props.series = 1;
      break;
    case 'table':
      props.rows = cap(rows.length, 1, 12);
      props.columns = cap(res.columns.length, 1, 8);
      break;
    case 'filter-date':
      if (bound.dateRange) props.value = bound.dateRange;
      break;
    case 'filter-dropdown':
    case 'legend': {
      const items = labels(0, 10);
      if (items.length && type === 'legend') props.items = items.join(',');
      break;
    }
    default:
      break;
  }
  return props;
}

/** Revisa que el elemento tenga sentido (medidas/dimensiones que pide el molde). Devuelve avisos en texto. */
export function checkBindingShape(type: ComponentType, spec: DataSpec, lang: Lang): string[] {
  const need = DATA_NEEDS[type];
  const out: string[] = [];
  const nm = spec.measures.length;
  const nd = (spec.dimensions ?? []).length;
  const t = (es: string, en: string) => out.push(lang === 'en' ? en : es);
  if (need.measures === '1' && nm !== 1) t(`El molde ${type} usa 1 medida (recibió ${nm}); se usa la primera.`, `${type} uses 1 measure (got ${nm}); the first is used.`);
  if (need.measures === 'n' && nm === 0 && nd === 0) t(`El molde ${type} necesita al menos una medida.`, `${type} needs at least one measure.`);
  if (need.dimensions === '0' && nd > 0) t(`El molde ${type} no usa dimensiones (recibió ${nd}).`, `${type} does not use dimensions (got ${nd}).`);
  if (need.dimensions === '1' && nd !== 1 && !(type === 'chart-scatter' && nd === 0)) t(`El molde ${type} usa 1 dimensión (recibió ${nd}).`, `${type} uses 1 dimension (got ${nd}).`);
  if (need.dimensions === '1-2' && (nd < 1 || nd > 2)) t(`El molde ${type} usa 1 o 2 dimensiones (recibió ${nd}).`, `${type} uses 1 or 2 dimensions (got ${nd}).`);
  if (spec.timeGrain && !need.timeGrainOk) t(`El molde ${type} no agrupa por fechas; se ignora timeGrain.`, `${type} does not group by dates; timeGrain is ignored.`);
  return out;
}

// ---- campos de la fuente (DataSource) --------------------------------------------------------

export function dataSourceFor(src: Source, lang: Lang): DataSource {
  const t = src.table;
  const fields: DataField[] = t.columns.map((c, i) => {
    const row = src.fake.table.rows.find((r) => r[i] !== null);
    return {
      name: c.name,
      type: c.type,
      ...(c.format ? { format: c.format } : {}),
      ...(c.unit ? { unit: c.unit } : {}),
      ...(row ? { example: formatValue(row[i], c) } : {}),
    };
  });
  const sheetTxt = src.sheet ? (lang === 'en' ? ` · sheet "${src.sheet}"` : ` · hoja «${src.sheet}»`) : '';
  return {
    id: src.id,
    name: src.name,
    kind: t.kind === 'excel' ? 'excel' : t.kind === 'json' ? 'json' : 'csv',
    connection: (lang === 'en' ? 'local file' : 'archivo local') + sheetTxt,
    rows: src.fake.table.rows.length,
    location: src.path,
    fields,
    note: src.note ?? '',
  };
}

export const aggLabel = (a: Aggregation): string => a;
export { isDateType };

/** Para el aviso de privacidad: valores de texto reales que no deberían aparecer en el .mmd. */
export function realTextValues(src: Source): Set<string> {
  const out = new Set<string>();
  src.table.columns.forEach((c, i) => {
    if (!isCategoricalType(c.type)) return;
    const seen = new Set<string>();
    for (const r of src.table.rows) {
      if (r[i] === null) continue;
      seen.add(String(r[i]));
      if (seen.size > 5000) break;
    }
    for (const v of seen) if (v.length >= 3 && !/^[\d.,\s]+$/.test(v)) out.add(v);
  });
  return out;
}
