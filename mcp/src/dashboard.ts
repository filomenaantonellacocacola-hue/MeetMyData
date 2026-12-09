// create_dashboard, rebuild_dashboard, set_element_data y validate_project.
import fs from 'node:fs';
import path from 'node:path';
import type { ComponentElement, ComponentProps, ComponentType, DashElement, DashPage, DataSnapshot, Lang, MMDDocument, StyleSelection } from '../../src/types/document';
import { CANVAS_PRESETS, COMPONENT_TYPES, DOC_VERSION } from '../../src/types/document';
import type { StyleTokens } from '../../src/types/style';
import { parseProject, serializeProject } from '../../src/export/project';
import { parseStyleFile } from '../../src/export/styleFile';
import { slugify } from '../../src/export/slug';
import { defaultComponent } from '../../src/render/defaults';
import { embeddedStylesFor, lookupStyle, setExtraStyles } from '../../src/styles/catalog';
import { UserError, pick } from './errors';
import { assertWritable, homeProjectsDir, mmdRoot, readText, writeFileSafe, type Env } from './env';
import { DATA_TYPES } from './components';
import { colWidth, defaultCols, flowLayout, resolveHeight, spanWidth, type FlowItem, type GridSpec, type HeightSpec, type Placed } from './layout';
import { bindData, checkBindingShape, dataSourceFor, expectedColumns, openSource, propsFromData, realTextValues, type BoundData, type DataSpec, type Source } from './binding';
import { registerUserStyles, suggestStyleIds } from './styles';
import { findColumn } from './data/query';
import { isDateType } from './data/types';
import { allElements, bindingFingerprint, loadMmd, newSidecar, readSidecar, sidecarPath, sourceFromDoc, specFromBinding, type Sidecar } from './project';
import { buildHtml } from './html/build';
import { resolveUserPath } from './paths';

export const GENERATOR = 'meet-my-data-mcp 1.0';
export const DEFAULT_GRID: GridSpec = { columns: 12, gutter: 16, margin: 24 };

export interface ElementSpec {
  type: string;
  title?: string;
  width?: number;
  height?: HeightSpec;
  data?: DataSpec;
  props?: Record<string, unknown>;
  note?: string;
  src?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** Nombre de la página a la que lleva este elemento al hacer clic. */
  linkPage?: string;
}

export interface DashboardSpec {
  name: string;
  description?: string;
  lang?: Lang;
  style?: StyleSelection;
  styleFile?: string;
  canvas?: 'desktop-hd' | 'desktop' | 'laptop' | 'tablet' | 'mobile';
  nav?: 'tabs' | 'sidebar' | 'none';
  header?: boolean;
  logo?: string;
  sources?: { id: string; path: string; sheet?: string; name?: string; note?: string }[];
  pages: { name: string; note?: string; elements: ElementSpec[] }[];
  outDir?: string;
}

export interface CreateResult {
  mmdPath: string;
  sharedCopy?: string;
  /** Archivo local con los filtros y hojas REALES, para poder recalcular (nunca va dentro del .mmd). */
  dataFile?: string;
  slug: string;
  pages: { id: string; name: string; elements: { id: string; type: string; title: string; cols: number; rows: number; x: number; y: number; w: number; h: number }[] }[];
  realData: Record<string, DataSnapshot>;
  warnings: string[];
  /** Dashboard final con datos REALES (<slug>.html, junto al .mmd). Va solo a la carpeta de trabajo. */
  htmlPath?: string;
}

const iso = () => new Date().toISOString();

export { sidecarPath };

// ---- estilo ------------------------------------------------------------------------------------

function resolveStyle(env: Env, spec: DashboardSpec, lang: Lang): { selection: StyleSelection; embedded: StyleTokens[] } {
  registerUserStyles(env);
  let selection: StyleSelection;
  if (spec.styleFile) {
    const { text, abs } = readText(spec.styleFile, env);
    const res = parseStyleFile(text);
    if (!res.ok || !res.tokens) throw new UserError(`El archivo de estilo «${abs}» no es válido (faltan colores esenciales). Usa create_style para crearlo bien.`, `Style file "${abs}" is not valid (essential colors missing). Use create_style to create it properly.`, 'badStyle');
    setExtraStyles('doc', [res.tokens]);
    selection = { baseStyleId: res.tokens.id };
  } else {
    selection = spec.style ?? { baseStyleId: 'saas-limpio' };
  }
  const ids = [selection.baseStyleId, ...Object.values(selection.mix ?? {})].filter((x): x is string => typeof x === 'string');
  for (const id of ids) {
    if (!lookupStyle(id)) {
      const near = suggestStyleIds(id);
      throw new UserError(
        `No existe el estilo «${id}».${near.length ? ` ¿Quisiste decir: ${near.join(', ')}?` : ''} Usa list_styles para ver los disponibles.`,
        `Style "${id}" does not exist.${near.length ? ` Did you mean: ${near.join(', ')}?` : ''} Use list_styles to see the available ones.`,
        'noStyle',
      );
    }
  }
  void lang;
  return { selection, embedded: embeddedStylesFor(selection) };
}

// ---- imágenes ---------------------------------------------------------------------------------

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' };

function imageData(env: Env, file: string): { src: string; fileName: string } {
  const abs = resolveUserPath(file, env.cwd);
  const mime = MIME[path.extname(abs).toLowerCase()];
  if (!mime) throw new UserError(`La imagen «${file}» debe ser png, jpg, webp, gif o svg. Cambia el archivo por uno de esos formatos.`, `Image "${file}" must be png, jpg, webp, gif or svg. Use a file in one of those formats.`, 'badImage');
  let buf: Buffer;
  try {
    buf = fs.readFileSync(abs);
  } catch {
    throw new UserError(`No encuentro la imagen: ${abs}. Revisa la ruta (absoluta o relativa a la carpeta de trabajo).`, `Image not found: ${abs}. Check the path (absolute or relative to the working folder).`, 'notFound');
  }
  if (buf.length > 3 * 1024 * 1024) throw new UserError(`La imagen «${file}» pesa más de 3 MB; reduce su tamaño.`, `Image "${file}" is larger than 3 MB; make it smaller.`, 'badImage');
  return { src: `data:${mime};base64,${buf.toString('base64')}`, fileName: path.basename(abs) };
}

// ---- elementos --------------------------------------------------------------------------------

const baseEl = (id: string, kind: DashElement['kind'], label: string, note: string) => ({ id, kind, x: 0, y: 0, width: 0, height: 0, rotation: 0, label, note, style: {} });

const TEXT_BASE_H = 56;
const RECT_BASE_H = 160;
const IMAGE_BASE_H = 160;

function cleanProps(raw: Record<string, unknown> | undefined, warnings: string[], where: string): ComponentProps {
  const out: ComponentProps = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else warnings.push(`${where}: props.${k} se ignoró (solo texto, número o true/false).`);
  }
  return out;
}

interface Built {
  el: DashElement;
  item: FlowItem;
  bound?: BoundData;
  spec: ElementSpec;
}

class Ids {
  n = 0;
  next(type: string): string {
    this.n++;
    return `${type.replace(/^chart-/, '')}-${this.n}`;
  }
}

function wrap<T>(where: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof UserError) throw new UserError(`${where}: ${e.es}`, `${where}: ${e.en}`, e.code);
    throw e;
  }
}

function buildElement(spec: ElementSpec, ctx: { env: Env; lang: Lang; canvasW: number; grid: GridSpec; sources: Map<string, Source>; ids: Ids; warnings: string[]; sidecar: Sidecar; pageName: string }): Built {
  const { lang, canvasW, grid } = ctx;
  const type = spec.type;
  const where = `${pick(lang, 'Página', 'Page')} «${ctx.pageName}», ${pick(lang, 'elemento', 'element')} «${spec.title ?? type}»`;
  const isComp = (COMPONENT_TYPES as string[]).includes(type);
  if (!isComp && type !== 'text' && type !== 'rect' && type !== 'image') {
    throw new UserError(
      `${where}: el tipo «${type}» no existe. Tipos: ${COMPONENT_TYPES.join(', ')}, text, rect, image (usa list_components).`,
      `${where}: type "${type}" does not exist. Types: ${COMPONENT_TYPES.join(', ')}, text, rect, image (use list_components).`,
      'badType',
    );
  }
  const id = ctx.ids.next(type);
  const cols = Math.max(1, Math.min(grid.columns, Math.round(spec.width ?? defaultCols(type as ComponentType, canvasW, grid.columns))));
  const fixed = spec.w !== undefined && spec.h !== undefined && spec.x !== undefined && spec.y !== undefined ? { x: spec.x, y: spec.y, w: spec.w, h: spec.h } : undefined;
  const note = spec.note ?? '';
  const label = spec.title ?? '';

  if (type === 'text') {
    const el = { ...baseEl(id, 'text', label, note), align: 'left' as const, style: { fontSize: 18 } };
    return { el: el as DashElement, item: { cols, height: resolveHeight(spec.height, TEXT_BASE_H), fixed }, spec };
  }
  if (type === 'rect') {
    return { el: baseEl(id, 'rect', label, note) as DashElement, item: { cols, height: resolveHeight(spec.height, RECT_BASE_H), fixed }, spec };
  }
  if (type === 'image') {
    if (!spec.src) throw new UserError(`${where}: un elemento «image» necesita "src" (ruta de la imagen). Agrégalo o usa otro tipo de elemento.`, `${where}: an "image" element needs "src" (image path). Add it or use another element type.`, 'badImage');
    const img = imageData(ctx.env, spec.src);
    return { el: { ...baseEl(id, 'image', label, note), ...img } as DashElement, item: { cols, height: resolveHeight(spec.height, IMAGE_BASE_H), fixed }, spec };
  }

  const ctype = type as ComponentType;
  const def = defaultComponent(ctype, lang);
  const props: ComponentProps = { ...def.props, ...cleanProps(spec.props, ctx.warnings, where) };
  const el: ComponentElement = { ...baseEl(id, 'component', label || def.label, note), kind: 'component', componentType: ctype, props } as ComponentElement;
  let bound: BoundData | undefined;
  if (spec.data) {
    const data = spec.data;
    const src = ctx.sources.get(data.sourceId);
    if (!src) {
      const ids = [...ctx.sources.keys()];
      throw new UserError(`${where}: la fuente «${data.sourceId}» no existe en "sources"${ids.length ? ` (hay: ${ids.join(', ')})` : ''}. Corrige el sourceId o agrega la fuente en "sources".`, `${where}: source "${data.sourceId}" is not in "sources"${ids.length ? ` (available: ${ids.join(', ')})` : ''}. Fix the sourceId or add the source to "sources".`, 'noSource');
    }
    for (const w of checkBindingShape(ctype, data, lang)) ctx.warnings.push(`${where}: ${w}`);
    const out = wrap(where, () => bindData(src, data));
    if (out.warn.includes('filtersText')) ctx.warnings.push(pick(lang, `${where}: "filters" en texto no se puede aplicar a los datos; usa filtros estructurados [{field, op, value}].`, `${where}: text "filters" cannot be applied to the data; use structured filters [{field, op, value}].`));
    bound = out;
    el.data = out.binding;
    el.props = { ...propsFromData(ctype, props, out, data.dimensions ?? [], id), ...cleanProps(spec.props, [], where) };
    ctx.sidecar.elements[id] = { ...(out.realFilters.length ? { filters: out.realFilters } : {}), spec: bindingFingerprint(out.binding) };
    // si la dimensión es fecha y no hay timeGrain en un gráfico de tiempo, se avisa
    const d0 = data.dimensions?.[0];
    if (d0 && !data.timeGrain && ['chart-line', 'chart-area', 'sparkline'].includes(type)) {
      const col = src.table.columns[findColumn(src.table, d0)];
      if (isDateType(col.type)) ctx.warnings.push(pick(lang, `${where}: la dimensión de fecha «${d0}» no tiene timeGrain; saldrá un punto por día. Usa timeGrain: "month" para ver por mes.`, `${where}: date dimension "${d0}" has no timeGrain; there will be one point per day. Use timeGrain: "month" for monthly.`));
    }
  }
  return { el: el as DashElement, item: { cols, height: resolveHeight(spec.height, def.height), kpi: ctype === 'kpi', fixed }, bound, spec };
}

// ---- crear -------------------------------------------------------------------------------------

export function createDashboard(env: Env, spec: DashboardSpec): CreateResult {
  const lang: Lang = spec.lang ?? 'es';
  const warnings: string[] = [];
  if (!spec.name || !spec.name.trim()) throw new UserError('Falta el nombre del dashboard: agrega "name" (p. ej. "Ventas 2026").', 'The dashboard name is missing: add "name" (e.g. "Sales 2026").', 'badSpec');
  if (!spec.pages?.length) throw new UserError('Falta al menos una página: agrega una en "pages" con su "name" y sus "elements".', 'At least one page is needed: add one to "pages" with its "name" and "elements".', 'badSpec');
  const { selection, embedded } = resolveStyle(env, spec, lang);

  const preset = spec.canvas ?? 'desktop';
  const size = CANVAS_PRESETS[preset];
  if (!size) throw new UserError(`Lienzo desconocido «${preset}». Opciones: ${Object.keys(CANVAS_PRESETS).join(', ')}.`, `Unknown canvas "${preset}". Options: ${Object.keys(CANVAS_PRESETS).join(', ')}.`, 'badSpec');

  const sources = new Map<string, Source>();
  const sidecar = newSidecar();
  for (const s of spec.sources ?? []) {
    if (sources.has(s.id)) throw new UserError(`La fuente «${s.id}» está repetida. Usa un id distinto para cada fuente.`, `Source "${s.id}" is repeated. Use a different id for each source.`, 'badSpec');
    const opened = openSource(s, env.cwd, lang);
    sources.set(s.id, opened);
    for (const n of opened.table.notes ?? []) warnings.push(`${s.id}: ${pick(lang, n.es, n.en)}`);
    if (opened.sheet) sidecar.sources[s.id] = { sheet: opened.sheet };
  }

  const grid = DEFAULT_GRID;
  const pageIds = spec.pages.map((_, i) => `p${i + 1}`);
  const pageNames = spec.pages.map((p) => p.name);
  const nameToId = new Map(pageNames.map((n, i) => [n, pageIds[i]]));
  const nav = spec.nav ?? 'none';
  const useNav = nav !== 'none' && spec.pages.length > 1;
  if (nav !== 'none' && !useNav) warnings.push(pick(lang, 'Solo hay una página: no se agregó navegación.', 'There is only one page: navigation was not added.'));
  const ids = new Ids();
  const cw = colWidth(size.width, grid);
  const logo = spec.logo ? imageData(env, spec.logo) : null;

  interface PageBuild { id: string; name: string; note: string; built: Built[]; placed: Placed[]; bottom: number; extra: DashElement[]; sidebarY: number | null }
  const pages: PageBuild[] = [];
  const realData: Record<string, DataSnapshot> = {};

  spec.pages.forEach((pg, pi) => {
    const built = pg.elements.map((es) => buildElement(es, { env, lang, canvasW: size.width, grid, sources, ids, warnings, sidecar, pageName: pg.name }));
    const extra: DashElement[] = [];
    let y = grid.margin;
    if (spec.header) {
      const hid = `header-${pi + 1}`;
      extra.push({ ...baseEl(hid, 'component', spec.name, ''), kind: 'component', componentType: 'header', props: {}, x: grid.margin, y, width: size.width - 2 * grid.margin, height: 64 } as ComponentElement);
      if (logo) extra.push({ ...baseEl(`logo-${pi + 1}`, 'image', 'Logo', ''), ...logo, x: grid.margin + 12, y: y + 8, width: 48, height: 48 } as DashElement);
      y += 64 + grid.gutter;
    }
    let startCol = 0;
    let sidebarY: number | null = null;
    if (useNav && nav === 'tabs') {
      const w = Math.round(spanWidth(Math.min(6, grid.columns), cw, grid.gutter));
      extra.push({ ...baseEl(`nav-${pi + 1}`, 'component', pick(lang, 'Navegación', 'Navigation'), ''), kind: 'component', componentType: 'tabs', props: { items: pageNames.join(','), active: pi }, itemPageIds: [...pageIds], x: grid.margin, y, width: w, height: 48 } as ComponentElement);
      y += 48 + grid.gutter;
    } else if (useNav && nav === 'sidebar') {
      sidebarY = y;
      const w = Math.round(spanWidth(2, cw, grid.gutter));
      extra.push({ ...baseEl(`nav-${pi + 1}`, 'component', pick(lang, 'Menú', 'Menu'), ''), kind: 'component', componentType: 'sidebar', props: { items: pageNames.join(','), active: pi }, itemPageIds: [...pageIds], x: grid.margin, y, width: w, height: 100 } as ComponentElement);
      startCol = 2;
    }
    const { placed, bottom } = flowLayout(built.map((b) => b.item), { canvasWidth: size.width, grid, startY: y, startCol, maxCols: grid.columns - startCol });
    built.forEach((b, i) => {
      const p = placed[i];
      Object.assign(b.el, { x: p.x, y: p.y, width: p.w, height: p.h });
      if (b.spec.linkPage) {
        const target = nameToId.get(b.spec.linkPage);
        if (!target) throw new UserError(`linkPage «${b.spec.linkPage}» no es una página (páginas: ${pageNames.join(', ')}). Usa el nombre exacto de una de ellas.`, `linkPage "${b.spec.linkPage}" is not a page (pages: ${pageNames.join(', ')}). Use the exact name of one of them.`, 'badSpec');
        b.el.linkPageId = target;
      }
      if (b.bound) realData[b.el.id] = b.bound.real;
    });
    pages.push({ id: pageIds[pi], name: pg.name, note: pg.note ?? '', built, placed, bottom, extra, sidebarY });
  });

  // el lienzo crece en alto si hace falta (mismo ancho, preset "custom")
  const needed = Math.max(...pages.map((p) => Math.max(p.bottom, ...p.extra.map((e) => e.y + e.height)))) + grid.margin;
  const height = Math.max(size.height, Math.ceil(needed));
  const canvas = height > size.height ? { preset: 'custom' as const, width: size.width, height } : { preset, width: size.width, height: size.height };
  if (height > size.height) warnings.push(pick(lang, `El contenido no cabe en ${size.width}×${size.height}: el lienzo creció a ${size.width}×${height} (preset "custom").`, `The content does not fit in ${size.width}×${size.height}: the canvas grew to ${size.width}×${height} ("custom" preset).`));
  for (const p of pages) {
    if (p.sidebarY !== null) {
      const sb = p.extra.find((e) => e.id.startsWith('nav-'));
      if (sb) sb.height = height - p.sidebarY - grid.margin;
    }
  }

  const now = iso();
  const docPages: DashPage[] = pages.map((p) => ({ id: p.id, name: p.name, note: p.note, elements: [...p.extra.filter((e) => e.kind === 'component' && (e as ComponentElement).componentType === 'header'), ...p.extra.filter((e) => e.kind === 'image'), ...p.extra.filter((e) => e.kind === 'component' && (e as ComponentElement).componentType !== 'header'), ...p.built.map((b) => b.el)] }));
  const doc: MMDDocument = {
    app: 'meet-my-data',
    version: DOC_VERSION,
    name: spec.name.trim(),
    description: spec.description ?? '',
    lang,
    canvas,
    grid: { ...grid, snap: true, show: true },
    style: selection,
    pages: docPages,
    dataSources: [...sources.values()].map((s) => dataSourceFor(s, lang)),
    embeddedStyles: embedded,
    generator: GENERATOR,
    createdAt: now,
    updatedAt: now,
  };

  warnings.push(...leakWarnings(doc, [...sources.values()], lang));

  const text = serializeProject(doc);
  const back = parseProject(text);
  if (!back.ok) throw new Error(`El .mmd generado no pasa parseProject: ${back.error.code} ${back.error.detail ?? ''}`);

  const slug = slugify(doc.name);
  const outDir = assertWritable(env, spec.outDir ?? path.join(mmdRoot(env), slug));
  const mmdPath = writeFileSafe(env, path.join(outDir, `${slug}.mmd`), text);
  let dataFile: string | undefined;
  if (Object.keys(sidecar.elements).length || Object.keys(sidecar.sources).length) dataFile = writeFileSafe(env, sidecarPath(mmdPath), JSON.stringify(sidecar, null, 2));
  let sharedCopy: string | undefined;
  const hp = homeProjectsDir(env);
  if (hp) sharedCopy = writeFileSafe(env, path.join(hp, `${slug}.mmd`), text);
  const html = tryBuildHtml(env, mmdPath, lang, undefined, warnings);

  const rowIdx = (p: PageBuild, y: number) => [...new Set([...p.placed.map((q) => q.y)])].sort((a, b) => a - b).indexOf(y) + 1;
  return {
    mmdPath,
    sharedCopy,
    dataFile,
    slug,
    pages: pages.map((p, pi) => ({
      id: p.id,
      name: p.name,
      elements: docPages[pi].elements.map((e) => ({
        id: e.id,
        type: e.kind === 'component' ? (e as ComponentElement).componentType : e.kind,
        title: e.label,
        cols: Math.max(1, Math.round((e.width + grid.gutter) / (cw + grid.gutter))),
        rows: rowIdx(p, e.y) || 1,
        x: e.x,
        y: e.y,
        w: e.width,
        h: e.height,
      })),
    })),
    realData,
    warnings,
    htmlPath: html?.htmlPath,
  };
}

/** El HTML final se genera al terminar create/rebuild; si falla, el resto del trabajo se entrega igual y se avisa. */
function tryBuildHtml(env: Env, mmdPath: string, lang: Lang, outPath: string | undefined, warnings: string[]): { htmlPath: string } | undefined {
  try {
    const r = buildHtml(env, { mmdPath, outPath, lang });
    warnings.push(...r.warnings);
    return { htmlPath: r.htmlPath };
  } catch (e) {
    if (e instanceof UserError) warnings.push(pick(lang, `No se pudo generar el HTML: ${e.es}`, `The HTML could not be generated: ${e.en}`));
    else throw e;
    return undefined;
  }
}
/** Busca valores reales (de columnas de texto) que hayan quedado escritos dentro del .mmd. */
export function findLeaks(doc: MMDDocument, sources: Source[]): { path: string; value: string }[] {
  const reals = new Set<string>();
  for (const s of sources) for (const v of realTextValues(s)) reals.add(v);
  if (!reals.size) return [];
  const list = [...reals].map((v) => ({ v, re: new RegExp(`(?<![\\p{L}\\d])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d])`, 'iu') }));
  const hits: { path: string; value: string }[] = [];
  const walk = (node: unknown, p: string) => {
    if (typeof node === 'string') {
      if (/\.location$|\.fields\[\d+\]\.name$|^dataSources\[\d+\]\.name$|\.src$|\.fileName$|\.dimensions\[\d+\]$|\.field$|\.by$/.test(p) || /^(measures|dimensions)/.test(p)) return;
      if (/\.snapshot\.columns\[\d+\]$/.test(p) || /\.label$/.test(p) && /measures/.test(p)) return;
      for (const { v, re } of list) if (re.test(node)) hits.push({ path: p, value: v });
    } else if (Array.isArray(node)) node.forEach((x, i) => walk(x, `${p}[${i}]`));
    else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, p ? `${p}.${k}` : k);
  };
  walk({ ...doc, embeddedStyles: [] }, '');
  return hits;
}

function leakWarnings(doc: MMDDocument, sources: Source[], lang: Lang): string[] {
  return findLeaks(doc, sources)
    .slice(0, 8)
    .map((h) => pick(lang, `Posible dato real en el .mmd: «${h.value}» aparece en ${h.path}. El .mmd debe llevar solo datos falsos: reescribe ese texto de forma genérica.`, `Possible real data in the .mmd: "${h.value}" appears in ${h.path}. The .mmd must contain fake data only: rewrite that text generically.`));
}

// ---- abrir un .mmd existente -------------------------------------------------------------------


export interface RebuildResult {
  realData: Record<string, DataSnapshot>;
  missingData: { elementId: string; page: string; type: string; title: string }[];
  changed: boolean;
  /** Elementos cuyo snapshot FALSO se regeneró (stale, cambió el enlace, faltaba o cambiaron las columnas). */
  refreshed: { elementId: string; page: string; reason: 'sinSnapshot' | 'stale' | 'columnas' | 'enlaceCambio' }[];
  warnings: string[];
  htmlPath?: string;
}

export function rebuildDashboard(env: Env, a: { mmdPath: string; outDir?: string; lang?: Lang }): RebuildResult {
  const lang = a.lang ?? 'es';
  const { doc, abs } = loadMmd(env, a.mmdPath, lang);
  if (a.outDir) assertWritable(env, a.outDir);
  const side = readSidecar(abs);
  const sideNew: Sidecar = side ? { ...side, elements: { ...side.elements } } : newSidecar();
  let sideChanged = false;
  const refreshed: RebuildResult['refreshed'] = [];
  const cache = new Map<string, Source>();
  const warnings: string[] = [];
  const realData: Record<string, DataSnapshot> = {};
  const missingData: RebuildResult['missingData'] = [];
  let changed = false;
  registerUserStyles(env);
  for (const { page, el } of allElements(doc)) {
    const isComp = el.kind === 'component';
    if (!el.data) {
      if (isComp && (DATA_TYPES as string[]).includes((el as ComponentElement).componentType)) missingData.push({ elementId: el.id, page: page.name, type: (el as ComponentElement).componentType, title: el.label });
      continue;
    }
    const b = el.data;
    const ds = doc.dataSources.find((d) => d.id === b.sourceId);
    if (!ds) {
      warnings.push(pick(lang, `${page.name} · ${el.label || el.id}: la fuente «${b.sourceId}» no está en dataSources.`, `${page.name} · ${el.label || el.id}: source "${b.sourceId}" is not in dataSources.`));
      continue;
    }
    try {
      const had = cache.has(ds.id);
      const src = sourceFromDoc(env, ds, side, path.dirname(abs), cache, doc.lang);
      if (!had) for (const n of src.table.notes ?? []) warnings.push(`${ds.id}: ${pick(lang, n.es, n.en)}`);
      const filters = side?.elements?.[el.id]?.filters;
      if (!filters && b.filters) warnings.push(pick(lang, `${page.name} · ${el.label || el.id}: tiene filtros en texto («${b.filters}») que no se pueden recalcular; vuelve a definirlos con set_element_data.`, `${page.name} · ${el.label || el.id}: has text filters ("${b.filters}") that cannot be recomputed; set them again with set_element_data.`));
      const bound = bindData(src, specFromBinding(b), { realFilters: filters ?? [] });
      realData[el.id] = bound.real;
      // ¿El snapshot falso ya no corresponde al enlace? (la app lo marca con stale; además se compara con la huella con que se generó)
      const fp = bindingFingerprint(b);
      const known = side?.elements?.[el.id]?.spec;
      const why = !b.snapshot ? 'sinSnapshot' : b.snapshot.stale ? 'stale' : b.snapshot.columns.join('\u0001') !== bound.real.columns.join('\u0001') ? 'columnas' : known !== undefined && known !== fp ? 'enlaceCambio' : '';
      if (why) {
        const fresh = { ...bound.binding.snapshot! };
        delete fresh.stale;
        el.data = { ...b, snapshot: fresh };
        if (isComp) (el as ComponentElement).props = propsFromData((el as ComponentElement).componentType, (el as ComponentElement).props, bound, b.dimensions, el.id);
        refreshed.push({ elementId: el.id, page: page.name, reason: why });
        changed = true;
      }
      if (sideNew) {
        const prev = sideNew.elements[el.id];
        const fpNow = bindingFingerprint(el.data!);
        if (!prev || prev.spec !== fpNow) {
          sideNew.elements[el.id] = { ...(prev?.filters ? { filters: prev.filters } : {}), spec: fpNow };
          sideChanged = true;
        }
      }
    } catch (e) {
      if (e instanceof UserError) warnings.push(`${page.name} · ${el.label || el.id}: ${e.text(lang)}`);
      else throw e;
    }
  }
  if (changed) {
    doc.updatedAt = iso();
    writeFileSafe(env, abs, serializeProject(doc));
  }
  // los elementos que ya no existen salen de la huella
  const ids = new Set(allElements(doc).map((x) => x.el.id));
  for (const k of Object.keys(sideNew.elements)) if (!ids.has(k)) (delete sideNew.elements[k], (sideChanged = true));
  if (sideChanged) writeFileSafe(env, sidecarPath(abs), JSON.stringify(sideNew, null, 2));
  const html = tryBuildHtml(env, abs, lang, a.outDir ? path.join(a.outDir, path.basename(abs).replace(/\.mmd$/i, '.html')) : undefined, warnings);
  return { realData, missingData, changed, refreshed, warnings, htmlPath: html?.htmlPath };
}

export function setElementData(env: Env, a: { mmdPath: string; elementId: string; data: DataSpec; lang?: Lang }) {
  const lang = a.lang ?? 'es';
  const { doc, abs } = loadMmd(env, a.mmdPath, lang);
  const found = allElements(doc).find((x) => x.el.id === a.elementId);
  if (!found) {
    const ids = allElements(doc).map((x) => x.el.id).slice(0, 30).join(', ');
    throw new UserError(`No existe el elemento «${a.elementId}» en el proyecto. Elementos: ${ids}. Usa uno de esos ids (los ves en missingData de rebuild_dashboard).`, `Element "${a.elementId}" does not exist in the project. Elements: ${ids}. Use one of those ids (see missingData from rebuild_dashboard).`, 'noElement');
  }
  const ds = doc.dataSources.find((d) => d.id === a.data.sourceId);
  if (!ds) throw new UserError(`La fuente «${a.data.sourceId}» no está en el proyecto (fuentes: ${doc.dataSources.map((d) => d.id).join(', ') || 'ninguna'}). Agrégala primero con create_dashboard.`, `Source "${a.data.sourceId}" is not in the project (sources: ${doc.dataSources.map((d) => d.id).join(', ') || 'none'}). Add it first with create_dashboard.`, 'noSource');
  const side = readSidecar(abs) ?? newSidecar();
  const src = sourceFromDoc(env, ds, side, path.dirname(abs), new Map(), doc.lang);
  const el = found.el;
  const warnings: string[] = [];
  if (el.kind === 'component') warnings.push(...checkBindingShape((el as ComponentElement).componentType, a.data, lang));
  const bound = wrap(`${found.page.name} · ${el.label || el.id}`, () => bindData(src, a.data));
  if (bound.warn.includes('filtersText')) warnings.push(pick(lang, '"filters" en texto no se aplica; usa filtros estructurados [{field, op, value}].', 'text "filters" is not applied; use structured filters [{field, op, value}].'));
  el.data = bound.binding;
  if (el.kind === 'component') (el as ComponentElement).props = propsFromData((el as ComponentElement).componentType, (el as ComponentElement).props, bound, a.data.dimensions ?? [], el.id);
  side.elements[el.id] = { ...(bound.realFilters.length ? { filters: bound.realFilters } : {}), spec: bindingFingerprint(bound.binding) };
  doc.updatedAt = iso();
  writeFileSafe(env, abs, serializeProject(doc));
  writeFileSafe(env, sidecarPath(abs), JSON.stringify(side, null, 2));
  warnings.push(...leakWarnings(doc, [src], lang));
  return { elementId: el.id, realData: bound.real, warnings };
}

// ---- validar -----------------------------------------------------------------------------------

export interface Issue {
  code: string;
  path?: string;
  message: string;
}

export function validateProject(env: Env, a: { path: string; lang?: Lang }): { ok: boolean; errors: Issue[]; warnings: Issue[] } {
  const lang = a.lang ?? 'es';
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const { text } = readText(a.path, env);
  const res = parseProject(text);
  if (!res.ok) {
    errors.push({ code: res.error.code, path: res.error.detail, message: pick(lang, `El archivo no es un .mmd válido (${res.error.code}${res.error.detail ? `: ${res.error.detail}` : ''}).`, `The file is not a valid .mmd (${res.error.code}${res.error.detail ? `: ${res.error.detail}` : ''}).`) });
    return { ok: false, errors, warnings };
  }
  const doc = res.doc;
  const pageIds = new Set(doc.pages.map((p) => p.id));
  const embeddedIds = new Set(doc.embeddedStyles.map((s) => s.id));
  registerUserStyles(env);
  if (!lookupStyle(doc.style.baseStyleId) && !embeddedIds.has(doc.style.baseStyleId)) warnings.push({ code: 'styleMissing', path: 'style.baseStyleId', message: pick(lang, `El estilo «${doc.style.baseStyleId}» no está en el catálogo ni incrustado; se usará el de respaldo.`, `Style "${doc.style.baseStyleId}" is neither in the catalog nor embedded; the fallback will be used.`) });
  for (const { page, el } of allElements(doc)) {
    const at = `pages[${doc.pages.indexOf(page)}].elements[${page.elements.indexOf(el)}]`;
    const name = `${page.name} · ${el.label || el.id}`;
    if (el.data) {
      const ds = doc.dataSources.find((d) => d.id === el.data!.sourceId);
      if (!ds) errors.push({ code: 'noSource', path: `${at}.data.sourceId`, message: pick(lang, `${name}: la fuente «${el.data.sourceId}» no existe en dataSources.`, `${name}: source "${el.data.sourceId}" does not exist in dataSources.`) });
      else {
        const names = new Set(ds.fields.map((f) => f.name.toLowerCase()));
        for (const m of el.data.measures) if (m.field && m.field !== '*' && !names.has(m.field.toLowerCase())) errors.push({ code: 'noField', path: `${at}.data.measures`, message: pick(lang, `${name}: el campo «${m.field}» no existe en la fuente «${ds.id}» (campos: ${ds.fields.map((f) => f.name).join(', ')}).`, `${name}: field "${m.field}" does not exist in source "${ds.id}" (fields: ${ds.fields.map((f) => f.name).join(', ')}).`) });
        for (const d of el.data.dimensions) if (!names.has(d.toLowerCase())) errors.push({ code: 'noField', path: `${at}.data.dimensions`, message: pick(lang, `${name}: la dimensión «${d}» no existe en la fuente «${ds.id}».`, `${name}: dimension "${d}" does not exist in source "${ds.id}".`) });
      }
      if (el.data.snapshot && el.data.snapshot.synthetic === false) warnings.push({ code: 'realInMmd', path: `${at}.data.snapshot`, message: pick(lang, `${name}: el snapshot trae datos REALES (synthetic=false). El .mmd debe llevar solo datos falsos.`, `${name}: the snapshot holds REAL data (synthetic=false). The .mmd must hold fake data only.`) });
    } else if (el.kind === 'component' && (DATA_TYPES as string[]).includes((el as ComponentElement).componentType)) {
      warnings.push({ code: 'noData', path: at, message: pick(lang, `${name}: es un molde de datos y no tiene "data" (la skill no sabrá qué mostrar).`, `${name}: it is a data component with no "data" (the skill will not know what to show).`) });
    }
    if (el.linkPageId && !pageIds.has(el.linkPageId)) errors.push({ code: 'badLink', path: `${at}.linkPageId`, message: pick(lang, `${name}: linkPageId «${el.linkPageId}» no es una página.`, `${name}: linkPageId "${el.linkPageId}" is not a page.`) });
    if (el.kind === 'component') for (const pid of (el as ComponentElement).itemPageIds ?? []) if (pid && !pageIds.has(pid)) errors.push({ code: 'badLink', path: `${at}.itemPageIds`, message: pick(lang, `${name}: itemPageIds apunta a una página que no existe («${pid}»).`, `${name}: itemPageIds points to a missing page ("${pid}").`) });
    const out = { l: el.x < -0.5, t: el.y < -0.5, r: el.x + el.width > doc.canvas.width + 0.5, b: el.y + el.height > doc.canvas.height + 0.5 };
    if (out.l || out.t || out.r || out.b) warnings.push({ code: 'outOfCanvas', path: at, message: pick(lang, `${name}: se sale del lienzo (${doc.canvas.width}×${doc.canvas.height}).`, `${name}: extends beyond the canvas (${doc.canvas.width}×${doc.canvas.height}).`) });
  }
  return { ok: errors.length === 0, errors, warnings };
}

export { expectedColumns };
