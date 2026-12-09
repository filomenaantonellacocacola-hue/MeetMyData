// Datos descritos (v2), parte pura: qué moldes llevan datos, validar un enlace contra su fuente, detectar
// "valores de ejemplo desactualizados", propagar el cambio de nombre de una columna, describir un enlace
// en una frase y partir una fila de encabezados pegada de Excel/CSV. Sin React ni store (lo usa doc.ts). DUEÑA: Astra.
import type {
  Aggregation, ComponentType, DashElement, DataBinding, DataField, DataFieldType, DataSnapshot, DataSource, MMDDocument, TimeGrain,
} from '../types/document';

// ---- qué moldes llevan datos ------------------------------------------------------------------------
export interface DataNeeds {
  /** '0' = no lleva medidas · '1' = una · 'n' = varias */
  measures: '0' | '1' | 'n';
  /** '0' = sin dimensiones · '1' = una · '1-2' = una o dos · 'n' = varias */
  dimensions: '0' | '1' | '1-2' | 'n';
  timeGrainOk: boolean;
}

/** Igual que el contrato del MCP (mcp/src/components.ts → list_components). */
export const DATA_NEEDS: Partial<Record<ComponentType, DataNeeds>> = {
  kpi: { measures: '1', dimensions: '0', timeGrainOk: false },
  'chart-bar': { measures: 'n', dimensions: '1-2', timeGrainOk: true },
  'chart-column-stacked': { measures: 'n', dimensions: '1-2', timeGrainOk: true },
  'chart-line': { measures: 'n', dimensions: '1', timeGrainOk: true },
  'chart-area': { measures: 'n', dimensions: '1', timeGrainOk: true },
  'chart-scatter': { measures: 'n', dimensions: '1', timeGrainOk: false },
  'chart-pie': { measures: '1', dimensions: '1', timeGrainOk: false },
  'chart-donut': { measures: '1', dimensions: '1', timeGrainOk: false },
  'chart-gauge': { measures: '1', dimensions: '0', timeGrainOk: false },
  'chart-progress': { measures: '1', dimensions: '0', timeGrainOk: false },
  'chart-funnel': { measures: '1', dimensions: '1', timeGrainOk: false },
  'chart-heatmap': { measures: '1', dimensions: '1-2', timeGrainOk: true },
  'chart-map': { measures: '1', dimensions: '1', timeGrainOk: false },
  sparkline: { measures: '1', dimensions: '1', timeGrainOk: true },
  table: { measures: 'n', dimensions: 'n', timeGrainOk: true },
  'filter-dropdown': { measures: '0', dimensions: '1', timeGrainOk: false },
  'filter-date': { measures: '0', dimensions: '1', timeGrainOk: true },
};

/** Moldes que muestran datos: en ellos se ve la sección "Datos" del inspector. */
export const needsOf = (el: DashElement): DataNeeds | null => (el.kind === 'component' ? DATA_NEEDS[el.componentType] ?? null : null);
export const isDataElement = (el: DashElement): boolean => needsOf(el) !== null;

export const maxMeasures = (n: DataNeeds): number => (n.measures === '0' ? 0 : n.measures === '1' ? 1 : 99);
export const maxDimensions = (n: DataNeeds): number => (n.dimensions === '0' ? 0 : n.dimensions === '1' ? 1 : n.dimensions === '1-2' ? 2 : 99);

// ---- fuentes y columnas -----------------------------------------------------------------------------
export const findSource = (doc: Pick<MMDDocument, 'dataSources'>, id: string): DataSource | undefined => doc.dataSources.find((s) => s.id === id);
export const findField = (src: DataSource | undefined, name: string): DataField | undefined => src?.fields.find((f) => f.name === name);
export const fieldLabel = (f: DataField): string => (f.label && f.label.trim() ? f.label : f.name);

const DATE_TYPES: DataFieldType[] = ['date', 'datetime'];
export const isDateField = (f: DataField | undefined): boolean => !!f && DATE_TYPES.includes(f.type);

/** Cuántos elementos (de todas las páginas) usan esta fuente. */
export function sourceUsers(doc: Pick<MMDDocument, 'pages'>, sourceId: string): { pageId: string; element: DashElement }[] {
  const out: { pageId: string; element: DashElement }[] = [];
  for (const p of doc.pages) for (const e of p.elements) if (e.data?.sourceId === sourceId) out.push({ pageId: p.id, element: e });
  return out;
}

/** Id nuevo para una fuente a partir de su nombre ("Ventas 2026.xlsx" → "ventas-2026-xlsx"), sin repetir. */
export function newSourceId(name: string, taken: string[]): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'fuente';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

export function emptySource(id: string, name: string): DataSource {
  return { id, name, kind: 'csv', connection: '', fields: [], note: '' };
}

// ---- enlace de un elemento ---------------------------------------------------------------------------
/** Los campos del enlace que, al cambiar, hacen que el resultado calculado (snapshot) ya no corresponda. */
const STRUCTURAL: (keyof DataBinding)[] = ['sourceId', 'measures', 'dimensions', 'timeGrain', 'calc', 'filters', 'sort', 'limit'];

/** `snapshot` con la marca de desactualizado. `stale` NO está en el contrato (src/types): es un agregado
 *  tolerado (el lector del .mmd conserva las claves extra) hasta que el Lead decida si pasa a DataSnapshot. */
export type MaybeStale = DataSnapshot & { stale?: boolean };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Enlace con los cambios aplicados. Si había snapshot y cambia algo que lo afecta, queda marcado como desactualizado
 *  (no se borra: la skill lo recalcula). Las claves en undefined se quitan. */
export function nextBinding(prev: DataBinding, patch: Partial<DataBinding>): DataBinding {
  const next: DataBinding = { ...prev, ...patch };
  for (const k of Object.keys(next) as (keyof DataBinding)[]) if (next[k] === undefined) delete next[k];
  if (prev.snapshot && !('snapshot' in patch) && STRUCTURAL.some((k) => !same(prev[k], next[k]))) {
    next.snapshot = { ...prev.snapshot, stale: true } as MaybeStale;
  }
  return next;
}

/** Columnas que debería traer el snapshot: dimensiones y luego medidas (nombre visible o columna). */
export const expectedColumns = (b: DataBinding): string[] => [...b.dimensions, ...b.measures.map((m) => (m.label && m.label.trim() ? m.label : m.field))];

const norm = (s: string) => s.trim().toLowerCase();

/** ¿Los valores de ejemplo ya no corresponden a la consulta? (marcado al editar, o columnas distintas a las esperadas). */
export function snapshotStale(b: DataBinding | undefined): boolean {
  const s = b?.snapshot as MaybeStale | undefined;
  if (!b || !s) return false;
  if (s.stale === true) return true;
  const want = expectedColumns(b).map(norm);
  const got = s.columns.map(norm);
  return want.length !== got.length || want.some((c, i) => c !== got[i]);
}

export type DataIssue = { kind: 'source' } | { kind: 'field'; name: string };

/** Lo que ya no existe: la fuente, o columnas que la fuente ya no tiene. Nunca truena. */
export function bindingIssues(b: DataBinding | undefined, doc: Pick<MMDDocument, 'dataSources'>): DataIssue[] {
  if (!b) return [];
  const src = findSource(doc, b.sourceId);
  if (!src) return [{ kind: 'source' }];
  const names = new Set(src.fields.map((f) => f.name));
  const missing: string[] = [];
  for (const m of b.measures) if (m.field && m.field !== '*' && !names.has(m.field) && !missing.includes(m.field)) missing.push(m.field);
  for (const d of b.dimensions) if (d && !names.has(d) && !missing.includes(d)) missing.push(d);
  return missing.map((name) => ({ kind: 'field', name }));
}

/** Aplica un cambio de nombre de columnas (old → new) a todos los enlaces de la fuente, en todas las páginas.
 *  El snapshot conserva su validez (se renombran también sus columnas). */
export function applyFieldRenames(doc: MMDDocument, sourceId: string, renames: Record<string, string>): MMDDocument {
  const keys = Object.keys(renames);
  if (!keys.length) return doc;
  const ren = (n: string) => (n in renames ? renames[n] : n);
  return {
    ...doc,
    pages: doc.pages.map((p) => ({
      ...p,
      elements: p.elements.map((e) => {
        const b = e.data;
        if (!b || b.sourceId !== sourceId) return e;
        const unlabeled = new Set(b.measures.filter((m) => !(m.label && m.label.trim())).map((m) => m.field));
        const snap = b.snapshot
          ? { ...b.snapshot, columns: b.snapshot.columns.map((c, i) => (i < b.dimensions.length || unlabeled.has(c) ? ren(c) : c)) }
          : undefined;
        const data: DataBinding = {
          ...b,
          measures: b.measures.map((m) => ({ ...m, field: ren(m.field) })),
          dimensions: b.dimensions.map(ren),
          ...(snap ? { snapshot: snap } : {}),
        };
        return { ...e, data } as DashElement;
      }),
    })),
  };
}

// ---- describir un enlace en una frase ----------------------------------------------------------------
type Tr = (key: string, vars?: Record<string, string | number>) => string;

/** "Ventas 2026 · suma de importe por mes" (para el tooltip del icono y de la lista de capas). */
export function describeBinding(b: DataBinding, doc: Pick<MMDDocument, 'dataSources'>, tr: Tr): string {
  const src = findSource(doc, b.sourceId);
  const head = src ? src.name : b.sourceId ? tr('editor.data.sourceGone') : tr('editor.data.noSource');
  const fieldName = (n: string) => (n === '*' || n === '' ? tr('editor.data.rows') : fieldLabel(findField(src, n) ?? { name: n, type: 'text' }));
  const meas = b.measures.map((m) => tr(`editor.data.agg.${m.agg}.of`, { f: fieldName(m.field) }));
  const dims = b.dimensions.map((d, i) => (b.timeGrain && (isDateField(findField(src, d)) || (!src && i === 0)) ? tr(`editor.data.grain.${b.timeGrain}`).toLowerCase() : fieldName(d)));
  const parts: string[] = [];
  if (meas.length) parts.push(meas.join(', ') + (dims.length ? ` ${tr('editor.data.by')} ${dims.join(', ')}` : ''));
  else if (dims.length) parts.push(dims.join(', '));
  return [head, ...parts].join(' · ');
}

// ---- pegar encabezados -------------------------------------------------------------------------------
/** Primera línea de lo pegado → nombres de columna. Separador: tabulador, si no punto y coma, si no coma. */
export function parseHeaderLine(text: string): string[] {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
  const out: string[] = [];
  for (const raw of line.split(sep)) {
    const name = raw.trim().replace(/^["']+|["']+$/g, '').trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

export const FORMAT_SUGGESTIONS: Record<DataFieldType, string[]> = {
  number: ['#,##0.00', '0.0', '#,##0'],
  integer: ['#,##0', '0'],
  currency: ['$#,##0.00', '$#,##0', '€#,##0.00'],
  percent: ['0.0%', '0%', '0.00%'],
  date: ['dd/mm/yyyy', 'yyyy-mm-dd', 'mm/dd/yyyy', 'dd mmm yyyy'],
  datetime: ['dd/mm/yyyy hh:mm', 'yyyy-mm-dd hh:mm:ss'],
  time: ['hh:mm', 'hh:mm:ss'],
  text: [],
  category: [],
  boolean: [],
  id: [],
  geo: [],
};

export const AGG_LIST: Aggregation[] = ['sum', 'avg', 'count', 'count-distinct', 'min', 'max', 'median', 'first', 'last', 'none'];
export const GRAIN_LIST: TimeGrain[] = ['day', 'week', 'month', 'quarter', 'year'];

/** Pistas de que se pegó una contraseña o llave en la conexión (para avisar en rojo). */
export function looksLikeSecret(text: string): boolean {
  return /(password|passwd|pwd|contrase[nñ]a|secret|token|api[-_ ]?key|apikey|access[-_ ]?key|llave)\s*[=:]/i.test(text) || /:\/\/[^/\s:@]+:[^/\s@]+@/.test(text);
}
