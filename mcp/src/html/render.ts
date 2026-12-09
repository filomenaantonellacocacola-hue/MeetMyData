// T18 · Dibujo de cada elemento y de cada página como texto HTML (Node y navegador usan este mismo código).
import { cardPaintFor, shadowFor } from '../../../src/render/paint';
import type { Lang } from '../../../src/types/document';
import type { StyleTokens } from '../../../src/types/style';
import { readableOn } from '../../../src/render/color';
import { cartesian, funnel, gauge, ghostModel, heatmap, pie, progress, scatter, sparkSvg, sparkline, tileMap } from './charts';
import { labelSize, mkCx, type Cx } from './cx';
import { attr, clip, compact, esc, f2, fmtCell, tx } from './fmt';
import type { ElModel, HtmlModel, PageModel } from './model';

/** Moldes que dibujan su contenido a todo el tamaño (sin título arriba). */
const SELF = new Set<string>(['header', 'sidebar', 'tabs', 'filter-dropdown', 'filter-date', 'legend', 'button', 'search']);
const CHARTS = new Set<string>(['chart-bar', 'chart-column-stacked', 'chart-line', 'chart-area', 'chart-scatter', 'chart-pie', 'chart-donut', 'chart-gauge', 'chart-progress', 'chart-funnel', 'chart-heatmap', 'chart-map', 'sparkline']);

export const isSelf = (type: string): boolean => SELF.has(type);
export const isChart = (type: string): boolean => CHARTS.has(type);

const u = (n: number): string => `calc(var(--u)*${f2(n)})`;

export interface Layout {
  pad: number;
  titleH: number;
  /** Tamaño lógico de la zona de contenido. */
  bw: number;
  bh: number;
  showTitle: boolean;
}

export function layoutOf(el: ElModel, t: StyleTokens, w = el.w, h = el.h): Layout {
  const s = el.style ?? {};
  const base = s.fontSize ?? t.typography.baseSize;
  const pad = Math.max(4, Math.min(t.layout.padding, Math.floor(Math.min(w, h) / 6)));
  const showTitle = el.kind === 'component' && !SELF.has(el.type) && el.type !== 'card' && !!el.label && h >= 58 && w >= 70;
  const titleH = showTitle ? base + 10 : 0;
  return { pad, titleH, showTitle, bw: Math.max(1, w - pad * 2), bh: Math.max(1, h - pad * 2 - titleH) };
}

// ---------------------------------------------------------------- cuerpo de cada molde

function emptyBody(cx: Cx, kind: 'noData' | 'noRows' | 'err'): string {
  const msg = kind === 'err' ? (cx.el.err ?? '') : tx(cx.lang, kind === 'noRows' ? 'noRows' : 'noData');
  return `<div class="empty" style="font-size:${u(labelSize(cx))}">${esc(clip(msg, 90))}${cx.el.note && kind === 'noData' ? `<small>${esc(clip(cx.el.note, 140))}</small>` : ''}</div>`;
}

function chartBody(cx: Cx): string {
  const type = cx.el.type;
  const run = (c: Cx): string => {
    switch (type) {
      case 'chart-bar': return cartesian(c, 'bar');
      case 'chart-column-stacked': return cartesian(c, 'stacked');
      case 'chart-line': return cartesian(c, 'line');
      case 'chart-area': return cartesian(c, 'area');
      case 'chart-scatter': return scatter(c);
      case 'chart-pie': return pie(c, false);
      case 'chart-donut': return pie(c, true);
      case 'chart-gauge': return gauge(c);
      case 'chart-progress': return progress(c);
      case 'chart-funnel': return funnel(c);
      case 'chart-heatmap': return heatmap(c);
      case 'chart-map': return tileMap(c);
      case 'sparkline': return sparkline(c);
      default: return '';
    }
  };
  if (!cx.el.bind) {
    if (type === 'chart-gauge' || type === 'chart-progress' || type === 'sparkline') return emptyBody(cx, 'noData');
    const g: Cx = { ...cx, el: ghostModel(cx.el) };
    return `<div class="ghost">${run(g)}</div>${emptyBody(cx, 'noData')}`;
  }
  if (cx.el.err) return emptyBody(cx, 'err');
  if (!cx.el.result || !cx.el.result.rows.length) return emptyBody(cx, 'noRows');
  return run(cx) || emptyBody(cx, 'noRows');
}

function kpiBody(cx: Cx): string {
  const el = cx.el;
  const { w, h, c, t } = cx;
  const res = el.result;
  const nd = el.bind?.dimensions.length ?? 0;
  const f = el.fmts?.[nd];
  const raw = res?.rows[0]?.[nd];
  const hasVal = typeof raw === 'number' || (typeof raw === 'string' && raw !== '');
  const fullTxt = !el.bind ? '—' : hasVal ? fmtCell(raw as number, f, cx.lang) : '—';
  const forceCompact = el.props.compact === true || el.props.compact === 'true';
  const forceFull = el.props.compact === false || el.props.compact === 'false';
  const kpi = t.typography.kpiSize;
  const delta = el.delta;
  const spark = el.spark && el.spark.length >= 2 && w >= 150 && h >= 60 ? el.spark : null;
  const sparkW = spark ? Math.min(w * 0.4, 150) : 0;
  const avail = w - (sparkW ? sparkW + 8 : 0);
  const lines = delta ? 1 : 0;
  const chipH = labelSize(cx) + 9;
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  let shown = fullTxt;
  let vs = clamp(Math.min(kpi, (h - lines * (chipH + 6)) * 0.85), 12, kpi);
  if (typeof raw === 'number' && !forceFull && (forceCompact || fullTxt.length * 0.58 * vs > avail)) {
    const short = compact(raw, f, false);
    if (short.length < fullTxt.length) shown = short;
  }
  vs = clamp(Math.min(vs, avail / Math.max(3, shown.length * 0.58 + 0.4)), 12, kpi);
  const tipTxt = shown !== fullTxt ? fullTxt : '';
  let out = `<div class="kpi"><div class="kmain"><div class="kv" style="font-size:${u(vs)};font-family:var(--font-number);font-weight:${cx.nw}"${tipTxt ? ` data-tip="${attr(tipTxt)}"` : ''}>${esc(shown)}</div>`;
  if (delta) {
    const col = delta.dir === 'up' ? c.pos : delta.dir === 'down' ? c.neg : c.muted;
    const tri = delta.dir === 'up' ? 'M0,7L5,0L10,7Z' : delta.dir === 'down' ? 'M0,0L10,0L5,7Z' : 'M0,2H10V5H0Z';
    const ds = labelSize(cx) + 1;
    out += `<div class="kd" style="color:${col};font-size:${u(ds)};font-family:var(--font-number)" data-tip="${attr(delta.tip)}"><svg viewBox="0 0 10 7" aria-hidden="true" style="width:${u(ds * 0.8)};height:${u(ds * 0.56)}"><path d="${tri}" fill="${col}"/></svg><b>${esc(delta.text)}</b><span style="color:${c.muted};font-family:var(--font-body)">${esc(delta.label)}</span></div>`;
  }
  out += '</div>';
  if (spark && sparkW) {
    const hh = Math.min(h * 0.5, 56);
    out += `<div class="ksp" style="width:${u(sparkW)};height:${u(hh)}">${sparkSvg(cx, spark.map((p) => p[1]), sparkW, hh, delta?.dir === 'down' ? c.neg : c.primary, el.label)}</div>`;
  }
  return out + '</div>';
}

function tableBody(cx: Cx): string {
  const el = cx.el;
  const res = el.result;
  if (!el.bind) return emptyBody(cx, 'noData');
  if (el.err) return emptyBody(cx, 'err');
  if (!res || !res.rows.length) return emptyBody(cx, 'noRows');
  const fm = el.fmts ?? [];
  const nd = el.bind.dimensions.length;
  const rows = res.rows.slice(0, 300);
  const ls = labelSize(cx) + 1;
  let out = `<div class="tw" style="font-size:${u(ls)}"><table class="tb"><thead><tr>`;
  res.columns.forEach((name, i) => {
    const numeric = i >= nd;
    out += `<th scope="col" data-c="${i}" class="${numeric ? 'num' : ''}" tabindex="0" title="${attr(tx(cx.lang, 'sortBy', { c: name }))}"><span>${esc(clip(name, 28))}</span></th>`;
  });
  out += '</tr></thead><tbody>';
  for (const r of rows) {
    out += '<tr>';
    r.forEach((v, i) => {
      const s = fmtCell(v, fm[i], cx.lang);
      const sv = typeof v === 'number' ? ` data-v="${v}"` : v === null ? '' : ` data-v="${attr(String(v))}"`;
      out += `<td class="${i >= nd ? 'num' : ''}"${sv} title="${attr(s)}">${esc(s)}</td>`;
    });
    out += '</tr>';
  }
  out += '</tbody></table></div>';
  if (res.totalRows > rows.length) out += `<div class="tn" style="font-size:${u(ls - 1)}">${esc(tx(cx.lang, 'showing', { n: rows.length, m: res.totalRows }))}</div>`;
  return out;
}

function navItems(el: ElModel, pages: { id: string; name: string }[]): { label: string; page: string }[] {
  const raw = String(el.props.items ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const ids = el.itemPageIds ?? [];
  if (!raw.length && ids.some(Boolean)) return ids.map((id) => ({ label: pages.find((p) => p.id === id)?.name ?? id, page: id })).filter((x) => x.page);
  return raw.map((label, i) => ({ label, page: ids[i] ?? '' }));
}

function controlBody(cx: Cx, model: Pick<HtmlModel, 'pages'>, pageId: string): string {
  const el = cx.el;
  const ls = labelSize(cx) + 1;
  const type = el.type;
  const fs = `font-size:${u(ls)}`;
  switch (type) {
    case 'header':
      return `<div class="hd" style="font-size:${u(cx.base + 8)};font-family:var(--font-heading);font-weight:${cx.hw}"><span class="ht" title="${attr(el.label)}">${esc(el.label)}</span></div>`;
    case 'tabs':
    case 'sidebar': {
      const items = navItems(el, model.pages);
      const vertical = type === 'sidebar';
      return `<nav class="nav ${vertical ? 'v' : 'h'}" aria-label="${attr(tx(cx.lang, 'pageNav'))}" style="${fs}">${items
        .map((it, i) => {
          const on = it.page ? it.page === pageId : el.props.active === i;
          return it.page ? `<a class="tab${on ? ' on' : ''}" href="#${esc(it.page)}" data-go="${esc(it.page)}"${on ? ' aria-current="page"' : ''}>${esc(clip(it.label, 26))}</a>` : `<span class="tab${on ? ' on' : ''}">${esc(clip(it.label, 26))}</span>`;
        })
        .join('')}</nav>`;
    }
    case 'filter-dropdown': {
      const ctl = el.ctl;
      const caption = el.label && !/^(filtro|filter|desplegable|dropdown)/i.test(el.label) ? el.label : (ctl?.field ?? el.label);
      if (!ctl) return `<label class="fc" style="${fs}"><span class="fl">${esc(clip(caption, 24))}</span><select disabled aria-label="${attr(caption)}"><option>${esc(String(el.props.value ?? tx(cx.lang, 'all')))}</option></select></label>`;
      return `<label class="fc" style="${fs}"><span class="fl">${esc(clip(caption, 24))}</span><select data-f="${esc(ctl.key)}" aria-label="${attr(caption)}"><option value="">${esc(tx(cx.lang, 'all'))}</option>${(ctl.options ?? []).map((o) => `<option value="${attr(o)}">${esc(clip(o, 40))}</option>`).join('')}</select></label>`;
    }
    case 'filter-date': {
      const ctl = el.ctl;
      const caption = el.label && !/^(fecha|date|filtro|filter)/i.test(el.label) ? el.label : (ctl?.field ?? el.label);
      const dis = ctl ? '' : ' disabled';
      const k = ctl ? ` data-f="${esc(ctl.key)}"` : '';
      const lim = ctl?.min ? ` min="${esc(ctl.min)}" max="${esc(ctl.max ?? '')}"` : '';
      return `<div class="fc fd" style="${fs}"><span class="fl">${esc(clip(caption, 20))}</span><input type="date"${k}${dis} data-r="min" aria-label="${attr(tx(cx.lang, 'from'))}"${lim}${ctl?.min ? ` value="${esc(ctl.min)}"` : ''}><span class="fs">–</span><input type="date"${k}${dis} data-r="max" aria-label="${attr(tx(cx.lang, 'to'))}"${lim}${ctl?.max ? ` value="${esc(ctl.max)}"` : ''}></div>`;
    }
    case 'legend': {
      let names: string[];
      if (el.result && el.bind) names = el.result.rows.slice(0, 12).map((r) => fmtCell(r[0], el.fmts?.[0], cx.lang));
      else names = String(el.props.items ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      const horizontal = String(el.props.orientation) === 'horizontal';
      return `<ul class="lg${horizontal ? ' hz' : ''}" style="${fs}">${names.map((n, i) => `<li><i style="background:${cx.c.series[i % cx.c.series.length]}"></i>${esc(clip(n, 26))}</li>`).join('')}</ul>`;
    }
    case 'button': {
      const target = el.link;
      const label = el.label || 'Botón';
      const col = readableOn(el.style?.fill ?? cx.t.palette.primary);
      return target ? `<a class="btn" href="#${esc(target)}" data-go="${esc(target)}" style="${fs};color:${col}">${esc(clip(label, 28))}</a>` : `<span class="btn" style="${fs};color:${col}">${esc(clip(label, 28))}</span>`;
    }
    case 'search':
      return `<label class="sb" style="${fs}"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><input type="search" data-search placeholder="${attr(el.label && !/^(buscar|search)/i.test(el.label) ? el.label : tx(cx.lang, 'search'))}" aria-label="${attr(tx(cx.lang, 'search'))}"></label>`;
    default:
      return '';
  }
}

/** Contenido de un elemento (lo que va dentro de .cb) para un tamaño lógico dado. */
export function renderBody(el: ElModel, t: StyleTokens, lang: Lang, bw: number, bh: number, model: Pick<HtmlModel, 'pages'>, pageId: string): string {
  const cx = mkCx(el, t, lang, bw, bh);
  const type = el.type;
  if (type === 'kpi') return kpiBody(cx);
  if (type === 'table') return tableBody(cx);
  if (CHARTS.has(type)) return chartBody(cx);
  if (SELF.has(type)) return controlBody(cx, model, pageId);
  return '';
}

// ---------------------------------------------------------------- elemento completo

function cardCss(el: ElModel, t: StyleTokens, isButton: boolean): string {
  const card = cardPaintFor(el.style ?? {}, t);
  const sh = card.shadow ?? shadowFor(t);
  const parts: string[] = [];
  parts.push(`background:${isButton ? (el.style?.fill ?? t.palette.primary) : card.fill}`);
  parts.push(card.strokeWidth > 0 ? `border:${u(card.strokeWidth)} solid ${card.stroke}` : 'border:0');
  parts.push(`border-radius:${u(isButton ? Math.min(card.radius, el.h / 2) : card.radius)}`);
  if (sh && el.type !== 'image') {
    const col = sh.blur === 0 ? sh.color : `rgba(0,0,0,${sh.opacity})`;
    parts.push(`box-shadow:${u(sh.offsetX)} ${u(sh.offsetY)} ${u(sh.blur)} ${col}`);
  }
  if (t.shape.cardStyle === 'glass') parts.push('backdrop-filter:blur(10px)');
  if (card.opacity < 1) parts.push(`opacity:${card.opacity}`);
  return parts.join(';');
}

const geo = (el: ElModel, W: number, H: number): string =>
  `--x:${f2((el.x / W) * 100)}%;--y:${f2((el.y / H) * 100)}%;--w:${f2((el.w / W) * 100)}%;--h:${f2((el.h / H) * 100)}%;--o:${el.ord ?? 0}${el.rotation ? `;transform:rotate(${f2(el.rotation)}deg);transform-origin:0 0` : ''}`;

const kindClass = (el: ElModel): string => {
  const t = el.type;
  if (t === 'kpi') return 'k-kpi';
  if (CHARTS.has(t)) return 'k-chart';
  if (t === 'table') return 'k-table';
  if (t === 'header') return 'k-header';
  if (t === 'tabs' || t === 'sidebar') return 'k-nav';
  if (SELF.has(t)) return 'k-ctl';
  if (el.kind === 'text') return 'k-text';
  if (el.kind === 'image') return 'k-image';
  return 'k-shape';
};

function arrowHead(pts: number[], sw: number, col: string): string {
  const n = pts.length;
  const x2 = pts[n - 2];
  const y2 = pts[n - 1];
  const x1 = pts[n - 4];
  const y1 = pts[n - 3];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const L = Math.max(10, sw * 4);
  const p = (ang: number) => `${f2(x2 - L * Math.cos(a + ang))},${f2(y2 - L * Math.sin(a + ang))}`;
  return `<polyline points="${p(0.45)} ${f2(x2)},${f2(y2)} ${p(-0.45)}" fill="none" stroke="${col}" stroke-width="${f2(sw)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export function renderElement(el: ElModel, page: PageModel, model: HtmlModel): string {
  const t = model.tokens;
  const lang = model.lang;
  const W = model.canvas.w;
  const H = page.h;
  const attrs = (extra: string, cls: string): string => `class="el ${cls}${el.link ? ' lk' : ''}" id="e-${esc(el.id)}" data-id="${esc(el.id)}" data-type="${esc(el.type)}"${el.link ? ` data-link="${esc(el.link)}" tabindex="0" role="link"` : ''} style="${geo(el, W, H)}${extra}"`;

  if (el.kind === 'text') {
    const s = el.style ?? {};
    const size = s.fontSize ?? t.typography.baseSize + 3;
    const heading = size >= t.typography.baseSize * 1.5;
    const lines = Math.max(1, Math.floor(el.h / (size * 1.3)));
    return `<div ${attrs(`;color:${s.textColor ?? t.palette.text};font-size:${u(size)};font-weight:${s.fontWeight ?? (heading ? t.typography.headingWeight : 400)};font-family:var(${heading ? '--font-heading' : '--font-body'});text-align:${el.align ?? 'left'};-webkit-line-clamp:${lines}`, 'k-text')} title="${attr(el.label)}"><span>${esc(el.label)}</span></div>`;
  }
  if (el.kind === 'image') return `<div ${attrs('', 'k-image')}><img src="${esc(el.src ?? '')}" alt="${attr(el.label || el.note || 'imagen')}"></div>`;
  if (el.kind === 'line' || el.kind === 'arrow' || el.kind === 'freehand') {
    const pts = el.points ?? [];
    const s = el.style ?? {};
    const sw = s.strokeWidth ?? Math.max(2, t.charts.lineWidth);
    const col = s.stroke ?? s.textColor ?? t.palette.text;
    const poly: string[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) poly.push(`${f2(pts[i])},${f2(pts[i + 1])}`);
    const closed = el.kind === 'freehand' && el.closed;
    const fill = closed ? (s.fill ?? t.palette.surface) : 'none';
    const head = el.kind === 'arrow' && pts.length >= 4 ? arrowHead(pts, sw, col) : '';
    return `<div ${attrs('', 'k-line')}><svg viewBox="0 0 ${f2(Math.max(1, el.w))} ${f2(Math.max(1, el.h))}" width="100%" height="100%" overflow="visible" aria-hidden="true">${closed ? `<polygon points="${poly.join(' ')}" fill="${fill}" stroke="${col}" stroke-width="${f2(sw)}" stroke-linejoin="round"/>` : `<polyline points="${poly.join(' ')}" fill="none" stroke="${col}" stroke-width="${f2(sw)}" stroke-linecap="round" stroke-linejoin="round"/>`}${head}</svg></div>`;
  }
  if (el.kind === 'rect' || el.kind === 'ellipse') {
    const css = cardCss(el, t, false) + (el.kind === 'ellipse' ? ';border-radius:50%' : '');
    const hasLabel = el.label ? `<div class="ct" style="font-size:${u(t.typography.baseSize + 1)}"><span title="${attr(el.label)}">${esc(el.label)}</span></div>` : '';
    return `<div ${attrs(`;${css};padding:${u(t.layout.padding)}`, 'k-shape')}>${hasLabel}</div>`;
  }
  // molde de componente
  const isButton = el.type === 'button';
  const css = cardCss(el, t, isButton);
  const lay = layoutOf(el, t);
  const self = SELF.has(el.type);
  const pad = self ? Math.min(lay.pad, 10) : lay.pad;
  const base = el.style?.fontSize ?? t.typography.baseSize;
  const tc = mkCx(el, t, lang, 1, 1).c;
  const title = lay.showTitle ? `<div class="ct" style="font-size:${u(el.type === 'kpi' ? base : base + 1)};height:${u(lay.titleH)};color:${el.type === 'kpi' ? tc.muted : tc.text}" title="${attr(el.label)}"><span>${esc(el.label)}</span></div>` : '';
  const body = renderBody(el, t, lang, lay.bw, lay.bh, model, page.id);
  const textColor = el.style?.textColor ?? t.palette.text;
  return `<div ${attrs(`;${css};padding:${u(pad)};color:${textColor}`, kindClass(el))} data-bw="${f2(lay.bw)}" data-bh="${f2(lay.bh)}">${title}<div class="cb">${body}</div></div>`;
}

export function renderPage(page: PageModel, model: HtmlModel, active: boolean): string {
  const W = model.canvas.w;
  return `<section class="page" id="pg-${esc(page.id)}" data-page="${esc(page.id)}" aria-label="${attr(page.name)}"${active ? '' : ' hidden'}><div class="stage" style="--ar:${f2(W)}/${f2(page.h)}">${page.els.map((e) => renderElement(e, page, model)).join('')}</div></section>`;
}
