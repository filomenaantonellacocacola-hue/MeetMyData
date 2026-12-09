// T18 · build_html: del .mmd + los datos REALES al dashboard final (un solo .html autocontenido, sin red).
import fs from 'node:fs';
import path from 'node:path';
import type { ComponentElement, DashElement, Lang, MMDDocument } from '../../../src/types/document';
import { readingOrder, boxOf } from '../../../src/export/layout';
import { resolveTokens, setExtraStyles } from '../../../src/styles/catalog';
import type { StyleTokens } from '../../../src/types/style';
import { assertWritable, isInside, type Env } from '../env';
import { UserError, pick } from '../errors';
import { measureMetas, parseSortText, type Source } from '../binding';
import { DATA_TYPES } from '../components';
import { dataPathOf, loadMmd, readSidecar, sourceFromDoc } from '../project';
import { registerUserStyles } from '../styles';
import { findColumn, type MeasureSpec } from '../data/query';
import { isDateType, isNumericType, type Cell, type Table } from '../data/types';
import { computeEl, compareGrain } from './compute';
import { pageCss } from './css';
import { esc, tx } from './fmt';
import { fontPlan } from './fonts';
import type { Bind, ColFmt, Control, ElModel, EncodedSource, HtmlModel, PageModel } from './model';
import { renderPage } from './render';
import { RUNTIME_JS } from './runtime.generated';

/** Tope de datos incrustados para que los filtros recalculen en el navegador. */
export const MAX_EMBED_BYTES = 20 * 1024 * 1024;

export interface BuildHtmlResult {
  htmlPath: string;
  pages: number;
  elements: number;
  missingData: { elementId: string; page: string; type: string; title: string }[];
  warnings: string[];
  bytes: number;
  /** ¿Los filtros recalculan en el navegador? */
  filtersLive: boolean;
  fonts: string[];
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

function encodeSource(id: string, table: Table, cols: string[]): EncodedSource {
  const idx = cols.map((c) => findColumn(table, c));
  const columns = idx.map((i) => table.columns[i]);
  const dict: (string[] | null)[] = columns.map((c) => (isNumericType(c.type) || c.type === 'boolean' ? null : []));
  const maps = dict.map((d) => (d ? new Map<string, number>() : null));
  const rows = table.rows.map((r) =>
    idx.map((ci, k) => {
      const v: Cell = r[ci];
      const m = maps[k];
      if (m && typeof v === 'string') {
        let n = m.get(v);
        if (n === undefined) {
          n = dict[k]!.length;
          dict[k]!.push(v);
          m.set(v, n);
        }
        return n;
      }
      return v;
    }),
  );
  return { id, columns, dict: dict.map((d) => (d && d.length ? d : null)), rows };
}

const uniqSorted = (vals: Cell[], lang: Lang, numeric: boolean): string[] => {
  const set = new Set<string>();
  for (const v of vals) if (v !== null && v !== '') set.add(String(v));
  const arr = [...set];
  return numeric ? arr.sort((a, b) => Number(a) - Number(b)) : arr.sort((a, b) => a.localeCompare(b, lang, { numeric: true, sensitivity: 'base' }));
};

export function buildHtml(env: Env, a: { mmdPath: string; outPath?: string; lang?: Lang }): BuildHtmlResult {
  const msgLang: Lang = a.lang ?? 'es';
  const { doc, abs } = loadMmd(env, a.mmdPath, msgLang);
  const warnings: string[] = [];
  const side = readSidecar(abs);
  const mmdDir = path.dirname(abs);
  registerUserStyles(env);
  setExtraStyles('doc', doc.embeddedStyles ?? []);
  const tokens: StyleTokens = resolveTokens(doc.style);
  const lang: Lang = doc.lang === 'en' ? 'en' : 'es';

  // ---- fuentes de datos (con el archivo real)
  const cache = new Map<string, Source>();
  const failed = new Set<string>();
  let newest = 0;
  const srcFor = (id: string): Source | null => {
    if (cache.has(id)) return cache.get(id)!;
    if (failed.has(id)) return null;
    const ds = doc.dataSources.find((d) => d.id === id);
    if (!ds) {
      failed.add(id);
      warnings.push(pick(msgLang, `La fuente «${id}» no está en dataSources: sus elementos salen sin datos.`, `Source "${id}" is not in dataSources: its elements show no data.`));
      return null;
    }
    try {
      const s = sourceFromDoc(env, ds, side, mmdDir, cache, doc.lang);
      try {
        newest = Math.max(newest, fs.statSync(dataPathOf(env, ds, mmdDir)).mtimeMs);
      } catch {
        /* sin fecha de archivo: se usa la de hoy */
      }
      return s;
    } catch (e) {
      failed.add(id);
      if (e instanceof UserError) warnings.push(`${ds.name}: ${e.text(msgLang)}`);
      else throw e;
      return null;
    }
  };

  const used = new Map<string, Set<string>>();
  const useCol = (sourceId: string, table: Table, name: string) => {
    if (!name || name === '*') return;
    try {
      const col = table.columns[findColumn(table, name)].name;
      if (!used.has(sourceId)) used.set(sourceId, new Set());
      used.get(sourceId)!.add(col);
    } catch {
      /* la columna no existe: el error sale al calcular el elemento */
    }
  };

  const pageIds = new Set(doc.pages.map((p) => p.id));
  const missingData: BuildHtmlResult['missingData'] = [];
  let nEls = 0;
  let embeddedAllowed = true;

  const pages: PageModel[] = doc.pages.map((pg) => {
    const visible = pg.elements.filter((e) => !e.hidden);
    const order = new Map(readingOrder(visible).map((e, i) => [e.id, i]));
    const els: ElModel[] = visible.map((el) => {
      nEls++;
      const m = toModel(el, pageIds);
      m.ord = order.get(el.id) ?? 0;
      const where = `${pg.name} · ${el.label || el.id}`;
      const isComp = el.kind === 'component';
      const type = m.type;
      if (!el.data) {
        if (isComp && (DATA_TYPES as string[]).includes(type)) missingData.push({ elementId: el.id, page: pg.name, type, title: el.label });
        // filtro de fecha sin enlace: si hay una sola fuente con una columna de fecha, se usa esa
        if (type === 'filter-date' && doc.dataSources.length === 1) {
          const s = srcFor(doc.dataSources[0].id);
          const dc = s?.table.columns.find((c) => isDateType(c.type));
          if (s && dc) attachControl(m, s, dc.name);
        }
        return m;
      }
      const b = el.data;
      const src = srcFor(b.sourceId);
      if (!src) return m;
      const table = src.table;
      try {
        if (type === 'filter-dropdown' || type === 'filter-date') {
          attachControl(m, src, b.dimensions[0] ?? b.measures[0]?.field ?? '');
          return m;
        }
        const filters = side?.elements?.[el.id]?.filters ?? [];
        if (!filters.length && b.filters) warnings.push(pick(msgLang, `${where}: tiene filtros en texto («${b.filters}») que no se pueden aplicar; vuelve a definirlos con set_element_data.`, `${where}: has text filters ("${b.filters}") that cannot be applied; set them again with set_element_data.`));
        const measures: MeasureSpec[] = b.measures.map((x) => ({ field: x.field, agg: x.agg, ...(x.label ? { label: x.label } : {}), ...(x.format ? { format: x.format } : {}) }));
        const dims = b.dimensions.map((d) => table.columns[findColumn(table, d)].name);
        const dateCol = table.columns.find((c) => isDateType(c.type))?.name;
        const bind: Bind = {
          sourceId: b.sourceId,
          measures,
          dimensions: dims,
          ...(b.timeGrain ? { timeGrain: b.timeGrain } : {}),
          sort: parseSortText(b.sort),
          ...(b.limit ? { limit: b.limit } : {}),
          filters,
          ...(b.calc ? { calc: b.calc } : {}),
          ...(dateCol ? { dateCol } : {}),
          ...(type === 'kpi' && compareGrain(b.calc) ? { compare: compareGrain(b.calc)! } : {}),
        };
        const mm = measureMetas(table, measures).map((meta, i) => {
          // un conteo no tiene formato propio: se muestra con la misma convención de miles/decimales que los datos
          if (measures[i].agg === 'count' || measures[i].agg === 'count-distinct') {
            const ref = table.columns.find((c) => isNumericType(c.type));
            if (ref) return { ...meta, decimalSep: ref.decimalSep, thousandsSep: ref.thousandsSep || (ref.decimalSep === ',' ? '.' : ',') };
          }
          return meta;
        });
        const fmts: ColFmt[] = [
          ...dims.map((d): ColFmt => {
            const col = table.columns[findColumn(table, d)];
            return { role: 'dim', meta: col, grain: isDateType(col.type) ? b.timeGrain : undefined };
          }),
          ...mm.map((meta): ColFmt => ({ role: 'measure', meta })),
        ];
        m.bind = bind;
        m.fmts = fmts;
        for (const d of dims) useCol(b.sourceId, table, d);
        for (const x of measures) useCol(b.sourceId, table, x.field);
        for (const f of filters) useCol(b.sourceId, table, f.field);
        if (type === 'kpi' && dateCol) useCol(b.sourceId, table, dateCol);
        computeEl(m, table, [], lang);
        if (m.err) warnings.push(`${where}: ${m.err}`);
      } catch (e) {
        if (e instanceof UserError) {
          m.err = e.text(lang);
          warnings.push(`${where}: ${e.text(msgLang)}`);
        } else throw e;
      }
      return m;
    });
    const bottom = Math.max(0, ...els.map((e) => e.y + e.h));
    return { id: pg.id, name: pg.name, note: pg.note, h: Math.max(160, Math.ceil(bottom + doc.grid.margin)), els };
  });

  function attachControl(m: ElModel, src: Source, fieldName: string): void {
    const table = src.table;
    let col;
    try {
      col = table.columns[findColumn(table, fieldName)];
    } catch {
      warnings.push(pick(msgLang, `El filtro «${m.label || m.id}» usa la columna «${fieldName}», que no existe en la fuente «${src.id}».`, `Filter "${m.label || m.id}" uses column "${fieldName}", which does not exist in source "${src.id}".`));
      return;
    }
    const ci = table.columns.indexOf(col);
    const key = `${src.id}|${col.name}`;
    const ctl: Control = { type: m.type === 'filter-date' ? 'range' : 'select', sourceId: src.id, field: col.name, key };
    if (ctl.type === 'range') {
      if (!isDateType(col.type)) {
        warnings.push(pick(msgLang, `El filtro de fecha «${m.label || m.id}» apunta a «${col.name}», que no es una columna de fecha.`, `Date filter "${m.label || m.id}" points to "${col.name}", which is not a date column.`));
        return;
      }
      let lo = '';
      let hi = '';
      for (const r of table.rows) {
        const v = r[ci];
        if (typeof v !== 'string') continue;
        const d = v.slice(0, 10);
        if (!lo || d < lo) lo = d;
        if (!hi || d > hi) hi = d;
      }
      ctl.min = lo;
      ctl.max = hi;
    } else {
      let opts = uniqSorted(table.rows.map((r) => r[ci]), lang, isNumericType(col.type));
      if (opts.length > 300) {
        warnings.push(pick(msgLang, `El filtro «${m.label || m.id}» tiene ${opts.length} opciones; se muestran las primeras 300.`, `Filter "${m.label || m.id}" has ${opts.length} options; the first 300 are shown.`));
        opts = opts.slice(0, 300);
      }
      ctl.options = opts;
    }
    m.ctl = ctl;
    useCol(src.id, table, col.name);
  }

  // ---- datos incrustados para que los filtros funcionen sin red
  const hasCtl = pages.some((p) => p.els.some((e) => e.ctl));
  let sources: Record<string, EncodedSource> | null = null;
  if (hasCtl) {
    const enc: Record<string, EncodedSource> = {};
    let bytes = 0;
    for (const [id, cols] of used) {
      const s = cache.get(id);
      if (!s) continue;
      enc[id] = encodeSource(id, s.table, [...cols]);
      bytes += JSON.stringify(enc[id]).length;
    }
    if (bytes > MAX_EMBED_BYTES) {
      embeddedAllowed = false;
      warnings.push(pick(msgLang, `Los datos pesan ${(bytes / 1048576).toFixed(1)} MB (más de ${MAX_EMBED_BYTES / 1048576} MB): los filtros quedan solo visuales y el dashboard no se recalcula en el navegador.`, `The data is ${(bytes / 1048576).toFixed(1)} MB (over ${MAX_EMBED_BYTES / 1048576} MB): filters are visual only and the dashboard does not recompute in the browser.`));
      for (const p of pages) for (const e of p.els) if (e.ctl) e.ctl = undefined;
    } else sources = enc;
  }

  const dataDate = localDate(newest ? new Date(newest) : new Date());
  const model: HtmlModel = {
    v: 1,
    name: doc.name,
    description: doc.description,
    lang,
    canvas: { w: doc.canvas.width, h: doc.canvas.height },
    grid: { columns: doc.grid.columns, gutter: doc.grid.gutter, margin: doc.grid.margin },
    tokens,
    pages,
    sources,
    dataDate,
  };

  // ---- ensamblado
  const fonts = fontPlan(tokens);
  for (const f of fonts.missing) warnings.push(pick(msgLang, `La fuente «${f}» no está empaquetada: se usa una del sistema.`, `Font "${f}" is not bundled: a system font is used.`));
  const activeId = pages[0]?.id;
  const bodyPages = pages.map((p) => renderPage(p, model, p.id === activeId)).join('\n');
  const json = JSON.stringify({ ...model, pages: pages.map((p) => ({ ...p, els: p.els.map((e) => (e.src ? { ...e, src: undefined } : e)) })) })
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const banner = hasCtl && !embeddedAllowed ? `<div class="warn" role="note">${esc(tx(lang, 'filtersOff'))}</div>` : '';
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="Meet my data">
<title>${esc(doc.name)}</title>
<style>${pageCss(tokens, doc.canvas.width, fonts.css)}</style>
</head>
<body>
<a class="skip" href="#main">${esc(tx(lang, 'skip'))}</a>
<main id="main">
${banner}${bodyPages}
</main>
<footer class="foot">${esc(tx(lang, 'madeWith'))} · ${esc(tx(lang, 'dataAt', { d: dataDate }))}</footer>
<div id="tip" role="tooltip"></div>
<script type="application/json" id="mmd-data">${json}</script>
<script>${RUNTIME_JS.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>
`;

  // ---- salida: solo en la carpeta de trabajo (lleva datos reales; nunca a la carpeta compartida)
  const defaultOut = path.join(mmdDir, path.basename(abs).replace(/\.mmd$/i, '') + '.html');
  const target = assertWritable(env, a.outPath ?? defaultOut);
  if (env.home && isInside(target, env.home))
    throw new UserError(
      `El HTML lleva datos reales: no se guarda en la carpeta compartida (${env.home}). Usa una ruta dentro de la carpeta de trabajo.`,
      `The HTML holds real data: it is not saved in the shared folder (${env.home}). Use a path inside the working folder.`,
      'unsafePath',
    );
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
  return { htmlPath: target, pages: pages.length, elements: nEls, missingData, warnings, bytes: Buffer.byteLength(html), filtersLive: !!sources, fonts: fonts.embedded };
}

/** Un elemento del .mmd como modelo del HTML (sin datos todavía). */
function toModel(el: DashElement, pageIds: Set<string>): ElModel {
  const comp = el.kind === 'component' ? (el as ComponentElement) : null;
  const b = boxOf(el);
  const m: ElModel = {
    id: el.id,
    kind: el.kind,
    type: comp ? comp.componentType : el.kind,
    x: b.x,
    y: b.y,
    w: Math.max(1, b.w),
    h: Math.max(1, b.h),
    rotation: el.rotation || 0,
    label: el.label ?? '',
    note: el.note ?? '',
    props: comp ? { ...comp.props } : {},
    style: el.style ?? {},
  };
  if (el.linkPageId && pageIds.has(el.linkPageId)) m.link = el.linkPageId;
  if (comp?.itemPageIds) m.itemPageIds = comp.itemPageIds.map((id) => (id && pageIds.has(id) ? id : ''));
  if (el.kind === 'text') m.align = el.align;
  if (el.kind === 'image') m.src = el.src;
  if (el.kind === 'line' || el.kind === 'arrow' || el.kind === 'freehand') {
    const dx = b.x - el.x;
    const dy = b.y - el.y;
    m.points = el.points.map((v, i) => (i % 2 === 0 ? v - dx : v - dy));
    m.closed = el.kind === 'freehand' ? el.closed : false;
  }
  return m;
}

export type { MMDDocument };
