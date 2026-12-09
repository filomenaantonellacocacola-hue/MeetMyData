// Archivo de proyecto .mmd: JSON de MMDDocument con las imágenes dentro (data URL).
// v2 (T9, Lead): páginas, fuentes de datos y estilos propios incrustados; lee también v1.
// serialize / parse puros, con validación: un archivo ajeno nunca se carga.
import type { DashElement, DashPage, DataSource, MMDDocument } from '../types/document';
import { AGGREGATIONS, COMPONENT_TYPES, DATA_FIELD_TYPES, DATA_SOURCE_KINDS, DOC_VERSION } from '../types/document';
import type { StyleTokens } from '../types/style';

export type ProjectErrorCode = 'notJson' | 'notObject' | 'notMmd' | 'badVersion' | 'badField' | 'badElement';

export interface ProjectError {
  code: ProjectErrorCode;
  /** Detalle técnico (qué campo falló) para mostrar debajo del mensaje claro. */
  detail?: string;
}

export type ParseResult = { ok: true; doc: MMDDocument } | { ok: false; error: ProjectError };

export function serializeProject(doc: MMDDocument): string {
  return JSON.stringify(doc, null, 2);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

const KINDS = ['rect', 'ellipse', 'line', 'arrow', 'text', 'image', 'freehand', 'component'];

function fail(code: ProjectErrorCode, detail?: string): ParseResult {
  return { ok: false, error: { code, detail } };
}

function checkElement(raw: unknown, i: number): string | null {
  if (!isObj(raw)) return `elements[${i}]`;
  const at = (k: string) => `elements[${i}].${k}`;
  if (!isStr(raw.id) || !raw.id) return at('id');
  if (!isStr(raw.kind) || !KINDS.includes(raw.kind)) return at('kind');
  for (const k of ['x', 'y', 'width', 'height']) if (!isNum(raw[k])) return at(k);
  if (raw.rotation !== undefined && !isNum(raw.rotation)) return at('rotation');
  if (raw.label !== undefined && !isStr(raw.label)) return at('label');
  if (raw.note !== undefined && !isStr(raw.note)) return at('note');
  if (raw.style !== undefined && !isObj(raw.style)) return at('style');
  if (raw.kind === 'component') {
    if (!isStr(raw.componentType) || !(COMPONENT_TYPES as string[]).includes(raw.componentType)) return at('componentType');
    if (raw.props !== undefined && !isObj(raw.props)) return at('props');
  }
  if (raw.kind === 'image' && !isStr(raw.src)) return at('src');
  if ((raw.kind === 'line' || raw.kind === 'arrow' || raw.kind === 'freehand') && !(Array.isArray(raw.points) && raw.points.every(isNum))) return at('points');
  if (raw.kind === 'text' && raw.align !== undefined && !['left', 'center', 'right'].includes(String(raw.align))) return at('align');
  return null;
}

const FIELD_TYPES = DATA_FIELD_TYPES as string[];
const AGGS = AGGREGATIONS as string[];
const SOURCE_KINDS = DATA_SOURCE_KINDS as string[];

/** Valida la descripción de datos de un elemento (opcional). Devuelve la ruta del campo que falla. */
function checkBinding(raw: unknown, at: string): string | null {
  if (raw === undefined) return null;
  if (!isObj(raw)) return at;
  if (!isStr(raw.sourceId)) return `${at}.sourceId`;
  if (!Array.isArray(raw.measures)) return `${at}.measures`;
  for (let i = 0; i < raw.measures.length; i++) {
    const m = raw.measures[i];
    if (!isObj(m) || !isStr(m.field) || !isStr(m.agg) || !AGGS.includes(m.agg)) return `${at}.measures[${i}]`;
  }
  if (!Array.isArray(raw.dimensions) || !raw.dimensions.every(isStr)) return `${at}.dimensions`;
  if (raw.limit !== undefined && !isNum(raw.limit)) return `${at}.limit`;
  const snap = raw.snapshot;
  if (snap !== undefined) {
    if (!isObj(snap) || !Array.isArray(snap.columns) || !snap.columns.every(isStr) || !Array.isArray(snap.rows)) return `${at}.snapshot`;
    if (snap.synthetic !== undefined && typeof snap.synthetic !== 'boolean') return `${at}.snapshot`;
    const n = snap.columns.length;
    for (let i = 0; i < snap.rows.length; i++) {
      const r = snap.rows[i];
      if (!Array.isArray(r) || r.length !== n || !r.every((v) => v === null || isStr(v) || isNum(v))) return `${at}.snapshot.rows[${i}]`;
    }
  }
  return null;
}

function checkSource(raw: unknown, i: number): string | null {
  const at = `dataSources[${i}]`;
  if (!isObj(raw)) return at;
  if (!isStr(raw.id) || !raw.id) return `${at}.id`;
  if (!isStr(raw.name)) return `${at}.name`;
  if (!isStr(raw.kind) || !SOURCE_KINDS.includes(raw.kind)) return `${at}.kind`;
  if (!Array.isArray(raw.fields)) return `${at}.fields`;
  for (let j = 0; j < raw.fields.length; j++) {
    const f = raw.fields[j];
    if (!isObj(f) || !isStr(f.name) || !f.name || !isStr(f.type) || !FIELD_TYPES.includes(f.type)) return `${at}.fields[${j}]`;
  }
  return null;
}

/** Revisión mínima de un estilo incrustado; la validación completa de tokens es de styles/ (Mez). */
function checkEmbeddedStyle(raw: unknown, i: number): string | null {
  const at = `embeddedStyles[${i}]`;
  if (!isObj(raw) || !isStr(raw.id) || !raw.id) return at;
  for (const k of ['palette', 'typography', 'shape', 'layout', 'charts']) if (!isObj(raw[k])) return `${at}.${k}`;
  return null;
}

function cleanElements(list: Record<string, unknown>[]): DashElement[] {
  // Completa solo lo que falte de lo opcional; un elemento completo queda idéntico.
  return list.map((e) => {
    const out: Record<string, unknown> = { ...e };
    if (out.rotation === undefined) out.rotation = 0;
    if (out.label === undefined) out.label = '';
    if (out.note === undefined) out.note = '';
    if (out.style === undefined) out.style = {};
    if (out.kind === 'component' && out.props === undefined) out.props = {};
    return out as unknown as DashElement;
  });
}

/** Valida un texto .mmd (v1 o v2). Si todo está bien devuelve el documento v2; si no, un error
 *  claro y nada se carga. Un .mmd v1 se convierte a v2 con una sola página. */
export function parseProject(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return fail('notJson');
  }
  if (!isObj(raw)) return fail('notObject');
  if (raw.app !== 'meet-my-data') return fail('notMmd');
  if (raw.version !== 1 && raw.version !== 2) return fail('badVersion', String(raw.version));
  if (!isStr(raw.name)) return fail('badField', 'name');
  if (raw.description !== undefined && !isStr(raw.description)) return fail('badField', 'description');
  if (raw.lang !== 'es' && raw.lang !== 'en') return fail('badField', 'lang');
  const canvas = raw.canvas;
  if (!isObj(canvas) || !isNum(canvas.width) || !isNum(canvas.height) || canvas.width <= 0 || canvas.height <= 0) return fail('badField', 'canvas');
  const grid = raw.grid;
  if (!isObj(grid) || !isNum(grid.columns) || grid.columns < 1 || !isNum(grid.gutter) || !isNum(grid.margin)) return fail('badField', 'grid');
  const style = raw.style;
  if (!isObj(style) || !isStr(style.baseStyleId)) return fail('badField', 'style');
  // Combinación de estilos (opcional): solo se conservan partes con texto; el resto lo resuelve el catálogo.
  const cleanStyle: Record<string, unknown> = { baseStyleId: style.baseStyleId };
  if (isObj(style.mix)) {
    const mix: Record<string, string> = {};
    for (const [k, v] of Object.entries(style.mix)) if (isStr(v)) mix[k] = v;
    if (Object.keys(mix).length) cleanStyle.mix = mix;
  }

  // v1: una sola lista de elementos → una página.
  let rawPages: unknown;
  if (raw.version === 1) {
    if (!Array.isArray(raw.elements)) return fail('badField', 'elements');
    rawPages = [{ id: 'p1', name: raw.lang === 'es' ? 'Página 1' : 'Page 1', note: '', elements: raw.elements }];
  } else {
    rawPages = raw.pages;
  }
  if (!Array.isArray(rawPages) || rawPages.length === 0) return fail('badField', 'pages');

  const pageIds = new Set<string>();
  const ids = new Set<string>();
  for (let pi = 0; pi < rawPages.length; pi++) {
    const pg = rawPages[pi];
    const pat = raw.version === 1 ? '' : `pages[${pi}].`;
    if (!isObj(pg) || !isStr(pg.id) || !pg.id) return fail('badField', `pages[${pi}]`);
    if (pageIds.has(pg.id)) return fail('badField', `pages[${pi}].id (duplicado)`);
    pageIds.add(pg.id);
    if (!isStr(pg.name)) return fail('badField', `pages[${pi}].name`);
    if (!Array.isArray(pg.elements)) return fail('badField', `${pat}elements`);
    for (let i = 0; i < pg.elements.length; i++) {
      const bad = checkElement(pg.elements[i], i);
      if (bad) return fail('badElement', pat + bad);
      const el = pg.elements[i] as Record<string, unknown>;
      const badData = checkBinding(el.data, `${pat}elements[${i}].data`);
      if (badData) return fail('badElement', badData);
      if (ids.has(el.id as string)) return fail('badElement', `${pat}elements[${i}].id (duplicado)`);
      ids.add(el.id as string);
    }
  }

  const rawSources = raw.version === 1 || raw.dataSources === undefined ? [] : raw.dataSources;
  if (!Array.isArray(rawSources)) return fail('badField', 'dataSources');
  for (let i = 0; i < rawSources.length; i++) {
    const bad = checkSource(rawSources[i], i);
    if (bad) return fail('badField', bad);
  }
  const rawEmbedded = raw.version === 1 || raw.embeddedStyles === undefined ? [] : raw.embeddedStyles;
  if (!Array.isArray(rawEmbedded)) return fail('badField', 'embeddedStyles');
  for (let i = 0; i < rawEmbedded.length; i++) {
    const bad = checkEmbeddedStyle(rawEmbedded[i], i);
    if (bad) return fail('badField', bad);
  }

  const pages: DashPage[] = (rawPages as Record<string, unknown>[]).map((pg) => ({
    id: pg.id as string,
    name: pg.name as string,
    note: isStr(pg.note) ? pg.note : '',
    elements: cleanElements(pg.elements as Record<string, unknown>[]),
  }));
  const sources = (rawSources as Record<string, unknown>[]).map((src) => ({
    ...src,
    connection: isStr(src.connection) ? src.connection : '',
    note: isStr(src.note) ? src.note : '',
  })) as unknown as DataSource[];

  const now = new Date().toISOString();
  const { elements: _v1Elements, ...rest } = raw;
  const doc = {
    ...rest,
    version: DOC_VERSION,
    description: raw.description ?? '',
    style: cleanStyle,
    pages,
    dataSources: sources,
    embeddedStyles: rawEmbedded as StyleTokens[],
    createdAt: isStr(raw.createdAt) ? raw.createdAt : now,
    updatedAt: isStr(raw.updatedAt) ? raw.updatedAt : now,
  } as unknown as MMDDocument;
  return { ok: true, doc };
}
