// Archivo de proyecto .mmd: JSON de MMDDocument con las imágenes dentro (data URL).
// serialize / parse puros, con validación: un archivo ajeno nunca se carga.
import type { DashElement, MMDDocument } from '../types/document';
import { COMPONENT_TYPES } from '../types/document';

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

/** Valida un texto .mmd. Si todo está bien devuelve el documento; si no, un error claro y nada se carga. */
export function parseProject(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return fail('notJson');
  }
  if (!isObj(raw)) return fail('notObject');
  if (raw.app !== 'meet-my-data') return fail('notMmd');
  if (raw.version !== 1) return fail('badVersion', String(raw.version));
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
  if (!Array.isArray(raw.elements)) return fail('badField', 'elements');
  const ids = new Set<string>();
  for (let i = 0; i < raw.elements.length; i++) {
    const bad = checkElement(raw.elements[i], i);
    if (bad) return fail('badElement', bad);
    const id = (raw.elements[i] as { id: string }).id;
    if (ids.has(id)) return fail('badElement', `elements[${i}].id (duplicado)`);
    ids.add(id);
  }
  // Completa solo lo que falte de lo opcional; un documento completo queda idéntico.
  const elements = (raw.elements as Record<string, unknown>[]).map((e) => {
    const out: Record<string, unknown> = { ...e };
    if (out.rotation === undefined) out.rotation = 0;
    if (out.label === undefined) out.label = '';
    if (out.note === undefined) out.note = '';
    if (out.style === undefined) out.style = {};
    if (out.kind === 'component' && out.props === undefined) out.props = {};
    return out as unknown as DashElement;
  });
  const now = new Date().toISOString();
  const doc = {
    ...raw,
    description: raw.description ?? '',
    style: cleanStyle,
    elements,
    createdAt: isStr(raw.createdAt) ? raw.createdAt : now,
    updatedAt: isStr(raw.updatedAt) ? raw.updatedAt : now,
  } as unknown as MMDDocument;
  return { ok: true, doc };
}
