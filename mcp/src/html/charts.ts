// T18 · Gráficas en SVG propio (sin librerías): usan palette.series y charts.* del estilo. Puro: devuelve texto.
import { alpha, mix, readableOn } from '../../../src/render/color';
import type { Cell } from '../data/types';
import { isNumericType } from '../data/types';
import { labelSize, type Cx } from './cx';
import { attr, clip, compact, esc, f2, fmtCell, niceTicks, r2, textW, tx } from './fmt';
import type { ColFmt, ElModel } from './model';

/** Recorta un texto para que quepa en `avail` px (con …), probando el ancho real y no un número de letras. */
function fitText(s: string, avail: number, size: number): string {
  if (textW(s, size) <= avail) return s;
  let n = [...s].length - 1;
  while (n > 1 && textW(clip(s, n), size) > avail) n--;
  return clip(s, Math.max(2, n));
}

/** Etiqueta de categoría que se abrevia solo si no cabe; si se abrevia lleva el nombre completo como tooltip. */
function labelTxt(x: number, y: number, full: string, avail: number, size: number, color: string, anchor: 'start' | 'middle' | 'end'): string {
  const shown = fitText(full, avail, size);
  const t = txt(x, y, shown, size, color, anchor);
  return shown === full ? t : `<g data-tip="${attr(full)}">${t}</g>`;
}

// ---------------------------------------------------------------- datos → series

export interface Series {
  name: string;
  color: string;
  values: (number | null)[];
  fmt?: ColFmt;
}

export interface Pivot {
  cats: string[];
  catFull: string[];
  catShort: string[];
  series: Series[];
  /** Formato de la primera medida (ejes). */
  vf?: ColFmt;
}

const num = (v: Cell | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function pivotOf(cx: Cx): Pivot | null {
  const el = cx.el;
  const res = el.result;
  if (!res || !res.rows.length) return null;
  const fm = el.fmts ?? [];
  const nd = el.bind?.dimensions.length ?? 0;
  const colors = cx.c.series;
  const color = (i: number) => colors[i % colors.length];
  const lang = cx.lang;
  if (nd === 0) {
    const row = res.rows[0];
    const names = res.columns.slice(0);
    return {
      cats: names,
      catFull: names,
      catShort: names,
      series: [{ name: names.length === 1 ? names[0] : 'valor', color: color(0), values: names.map((_, i) => num(row[i])), fmt: fm[0] }],
      vf: fm[0],
    };
  }
  const label = (v: Cell, short: boolean) => fmtCell(v, fm[0], lang, short);
  if (nd === 1) {
    const cats = res.rows.map((r) => String(r[0] ?? ''));
    const series: Series[] = res.columns.slice(1).map((name, j) => ({ name, color: color(j), values: res.rows.map((r) => num(r[1 + j])), fmt: fm[1 + j] }));
    return { cats, catFull: res.rows.map((r) => label(r[0], false)), catShort: res.rows.map((r) => label(r[0], true)), series, vf: fm[1] };
  }
  // 2+ dimensiones: categorías = dim0, series = dim1, valor = primera medida
  const catKeys: string[] = [];
  const serKeys: string[] = [];
  const sums = new Map<string, number>();
  const cell = new Map<string, number>();
  const cats0: Cell[] = [];
  for (const r of res.rows) {
    const c = String(r[0] ?? '');
    const s = String(r[1] ?? '');
    if (!catKeys.includes(c)) {
      catKeys.push(c);
      cats0.push(r[0]);
    }
    if (!serKeys.includes(s)) serKeys.push(s);
    const v = num(r[nd]) ?? 0;
    cell.set(c + '\u0001' + s, (cell.get(c + '\u0001' + s) ?? 0) + v);
    sums.set(s, (sums.get(s) ?? 0) + v);
  }
  const top = [...serKeys].sort((a, b) => (sums.get(b) ?? 0) - (sums.get(a) ?? 0)).slice(0, 8);
  const series: Series[] = top.map((s, j) => ({
    name: fmtCell(s, fm[1], lang),
    color: color(j),
    values: catKeys.map((c) => (cell.has(c + '\u0001' + s) ? cell.get(c + '\u0001' + s)! : null)),
    fmt: fm[nd],
  }));
  return { cats: catKeys, catFull: cats0.map((v) => label(v, false)), catShort: cats0.map((v) => label(v, true)), series, vf: fm[nd] };
}

const full = (v: number | null, f: ColFmt | undefined, lang: Cx['lang']): string => (v === null ? '—' : f ? fmtCell(v, f, lang) : String(r2(v)));

// ---------------------------------------------------------------- piezas SVG

export const svgOpen = (w: number, h: number, label: string, extra = ''): string =>
  `<svg class="ch" viewBox="0 0 ${f2(w)} ${f2(h)}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${attr(label)}"${extra}>`;

const txt = (x: number, y: number, s: string, size: number, fill: string, anchor: 'start' | 'middle' | 'end' = 'start', weight = 400, extra = ''): string =>
  `<text x="${f2(x)}" y="${f2(y)}" font-size="${f2(size)}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}"${extra}>${esc(s)}</text>`;

/** Curva monótona (sin sobreimpulsos) o escalonada o recta. */
function linePath(pts: [number, number][], curve: 'linear' | 'smooth' | 'step'): string {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${f2(pts[0][0])},${f2(pts[0][1])}`;
  if (curve === 'step') {
    let d = `M${f2(pts[0][0])},${f2(pts[0][1])}`;
    for (let i = 1; i < pts.length; i++) d += `H${f2(pts[i][0])}V${f2(pts[i][1])}`;
    return d;
  }
  if (curve === 'linear' || pts.length < 3) return 'M' + pts.map((p) => `${f2(p[0])},${f2(p[1])}`).join('L');
  const n = pts.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0] || 1e-6);
    m.push((pts[i + 1][1] - pts[i][1]) / dx[i]);
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M${f2(pts[0][0])},${f2(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${f2(pts[i][0] + h)},${f2(pts[i][1] + t[i] * h)} ${f2(pts[i + 1][0] - h)},${f2(pts[i + 1][1] - t[i + 1] * h)} ${f2(pts[i + 1][0])},${f2(pts[i + 1][1])}`;
  }
  return d;
}

/** Barra con las esquinas del extremo libre redondeadas. dir: 1 = crece hacia arriba/derecha. */
function barPath(x: number, y: number, w: number, h: number, r: number, vertical: boolean, positive: boolean): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2, vertical ? w / 2 : h / 2));
  if (r < 0.5) return `M${f2(x)},${f2(y)}h${f2(w)}v${f2(h)}h${f2(-w)}z`;
  if (vertical) {
    if (positive) return `M${f2(x)},${f2(y + h)}V${f2(y + r)}Q${f2(x)},${f2(y)} ${f2(x + r)},${f2(y)}H${f2(x + w - r)}Q${f2(x + w)},${f2(y)} ${f2(x + w)},${f2(y + r)}V${f2(y + h)}z`;
    return `M${f2(x)},${f2(y)}V${f2(y + h - r)}Q${f2(x)},${f2(y + h)} ${f2(x + r)},${f2(y + h)}H${f2(x + w - r)}Q${f2(x + w)},${f2(y + h)} ${f2(x + w)},${f2(y + h - r)}V${f2(y)}z`;
  }
  if (positive) return `M${f2(x)},${f2(y)}H${f2(x + w - r)}Q${f2(x + w)},${f2(y)} ${f2(x + w)},${f2(y + r)}V${f2(y + h - r)}Q${f2(x + w)},${f2(y + h)} ${f2(x + w - r)},${f2(y + h)}H${f2(x)}z`;
  return `M${f2(x + w)},${f2(y)}H${f2(x + r)}Q${f2(x)},${f2(y)} ${f2(x)},${f2(y + r)}V${f2(y + h - r)}Q${f2(x)},${f2(y + h)} ${f2(x + r)},${f2(y + h)}H${f2(x + w)}z`;
}

function legendRow(cx: Cx, items: { name: string; color: string }[], x: number, y: number, maxW: number): { svg: string; h: number } {
  const ls = labelSize(cx);
  let cur = x;
  let out = '';
  for (const it of items) {
    const name = clip(it.name, 22);
    const wItem = 14 + textW(name, ls) + 14;
    if (cur + wItem > x + maxW && cur > x) break;
    out += `<rect x="${f2(cur)}" y="${f2(y - ls + 2)}" width="${ls - 2}" height="${ls - 2}" rx="2" fill="${it.color}"/>` + txt(cur + ls + 2, y, name, ls, cx.c.muted);
    cur += wItem;
  }
  return { svg: out, h: ls + 8 };
}

const gridOn = (cx: Cx) => cx.t.charts.gridLines !== 'none' && cx.el.props.showGrid !== false && cx.el.props.showGrid !== 'false';
const legendOn = (cx: Cx, n: number) => n > 1 && cx.el.props.showLegend !== false && cx.el.props.showLegend !== 'false';

// ---------------------------------------------------------------- barras, líneas, áreas

export function cartesian(cx: Cx, kind: 'bar' | 'stacked' | 'line' | 'area'): string {
  const pv = pivotOf(cx);
  if (!pv) return '';
  const { w, h, c, t } = cx;
  const ls = labelSize(cx);
  const n = pv.cats.length;
  const S = pv.series;
  const horizontal = (kind === 'bar' || kind === 'stacked') && String(cx.el.props.orientation) === 'horizontal';
  const stacked = kind === 'stacked';
  const lang = cx.lang;
  let out = svgOpen(w, h, `${cx.el.label}: ${S.map((s) => s.name).join(', ')}`, ` font-family="var(--font-body)"`);

  // dominio (con dos series de magnitudes muy distintas, la segunda va en un eje propio a la derecha)
  let dual = false;
  if ((kind === 'line' || kind === 'area') && S.length === 2) {
    const m0 = Math.max(0, ...S[0].values.map((v) => Math.abs(v ?? 0)));
    const m1 = Math.max(0, ...S[1].values.map((v) => Math.abs(v ?? 0)));
    dual = m0 > 0 && m1 > 0 && (m1 / m0 > 12 || m0 / m1 > 12);
  }
  const dom = dual ? [S[0]] : S;
  let lo = 0;
  let hi = 0;
  let allMin = Infinity;
  let allMax = -Infinity;
  for (let i = 0; i < n; i++) {
    let pos = 0;
    let neg = 0;
    for (const s of dom) {
      const v = s.values[i];
      if (v === null) continue;
      allMin = Math.min(allMin, v);
      allMax = Math.max(allMax, v);
      if (stacked) v >= 0 ? (pos += v) : (neg += v);
      else {
        hi = Math.max(hi, v);
        lo = Math.min(lo, v);
      }
    }
    if (stacked) {
      hi = Math.max(hi, pos);
      lo = Math.min(lo, neg);
    }
  }
  if (!Number.isFinite(allMin)) {
    allMin = 0;
    allMax = 0;
  }
  if (kind === 'line' && allMin > 0 && (allMax - allMin) / allMax < 0.4) lo = Math.max(0, allMin - (allMax - allMin) * 0.4);
  if (hi === 0 && lo === 0) hi = 1;
  const ticks = niceTicks(lo, hi, h < 190 ? 3 : 5);
  const dLo = Math.min(lo, ticks[0]);
  const dHi = Math.max(hi, ticks[ticks.length - 1]);
  const tickTxt = ticks.map((v) => compact(v, pv.vf, true));
  const yLabW = Math.min(76, Math.max(...tickTxt.map((s) => textW(s, ls))) + 10);
  // eje derecho (solo si hay dos escalas)
  let ticks2: number[] = [];
  let tickTxt2: string[] = [];
  let dLo2 = 0;
  let dHi2 = 1;
  let yLabW2 = 0;
  if (dual) {
    let l2 = 0;
    let h2 = 0;
    for (const v of S[1].values) if (v !== null) (l2 = Math.min(l2, v)), (h2 = Math.max(h2, v));
    ticks2 = niceTicks(l2, h2, h < 190 ? 3 : 5);
    dLo2 = Math.min(l2, ticks2[0]);
    dHi2 = Math.max(h2, ticks2[ticks2.length - 1]);
    tickTxt2 = ticks2.map((v) => compact(v, S[1].fmt, true));
    yLabW2 = Math.min(76, Math.max(...tickTxt2.map((s) => textW(s, ls))) + 10);
  }

  const legend = legendOn(cx, S.length) ? legendRow(cx, S, 0, ls + 2, w) : null;
  const top = (legend ? legend.h + 4 : 6) + 4;

  // etiquetas de categoría
  const catW = horizontal ? Math.min(w * 0.4, Math.max(...pv.catShort.map((s) => textW(clip(s, 48), ls))) + 10) : 0;
  const x0 = horizontal ? catW : yLabW;
  const x1 = w - 8 - (dual ? yLabW2 - 2 : 0);
  const y0 = top;
  const y1 = horizontal ? h - ls - 10 : h - ls - 12;
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 20 || ph < 20) return out + '</svg>';
  if (legend) out += legend.svg;

  const bandN = n;
  const val = (v: number): number => (horizontal ? x0 + ((v - dLo) / (dHi - dLo)) * pw : y1 - ((v - dLo) / (dHi - dLo)) * ph);
  const val2 = (v: number): number => y1 - ((v - dLo2) / (dHi2 - dLo2)) * ph;
  const valOf = (j: number): ((v: number) => number) => (dual && j === 1 ? val2 : val);
  const catPos = (i: number): number => (horizontal ? y0 + ((i + 0.5) * ph) / bandN : x0 + ((i + 0.5) * pw) / bandN);
  const band = (horizontal ? ph : pw) / bandN;
  const zero = val(0);

  // rejilla y ejes de valores
  const showGrid = gridOn(cx);
  ticks.forEach((tv, k) => {
    const p = val(tv);
    if (showGrid) out += horizontal ? `<line x1="${f2(p)}" y1="${f2(y0)}" x2="${f2(p)}" y2="${f2(y1)}" stroke="${c.grid}" stroke-width="1"/>` : `<line x1="${f2(x0)}" y1="${f2(p)}" x2="${f2(x1)}" y2="${f2(p)}" stroke="${c.grid}" stroke-width="1"/>`;
    out += horizontal ? txt(p, y1 + ls + 4, tickTxt[k], ls, c.muted, 'middle') : txt(x0 - 6, p + ls * 0.35, tickTxt[k], ls, dual ? S[0].color : c.muted, 'end');
  });
  if (dual) ticks2.forEach((tv, k) => (out += txt(x1 + 6, val2(tv) + ls * 0.35, tickTxt2[k], ls, S[1].color, 'start')));
  out += horizontal ? `<line x1="${f2(zero)}" y1="${f2(y0)}" x2="${f2(zero)}" y2="${f2(y1)}" stroke="${c.border}" stroke-width="1"/>` : `<line x1="${f2(x0)}" y1="${f2(zero)}" x2="${f2(x1)}" y2="${f2(zero)}" stroke="${c.border}" stroke-width="1"/>`;
  if (t.charts.gridLines === 'both' && showGrid && !horizontal) for (let i = 0; i <= bandN; i++) out += `<line x1="${f2(x0 + (i * pw) / bandN)}" y1="${f2(y0)}" x2="${f2(x0 + (i * pw) / bandN)}" y2="${f2(y1)}" stroke="${c.grid}" stroke-width="1" stroke-dasharray="2 3"/>`;

  // etiquetas de categoría (se aclaran si no caben)
  if (horizontal) {
    const every = Math.max(1, Math.ceil((ls + 4) / band));
    for (let i = 0; i < n; i += every) out += labelTxt(x0 - 6, catPos(i) + ls * 0.35, pv.catShort[i], catW - 8, ls, c.muted, 'end');
  } else {
    const maxCh = Math.floor((band - 6) / (ls * 0.55));
    if (maxCh >= 5) {
      for (let i = 0; i < n; i++) out += txt(catPos(i), y1 + ls + 6, clip(pv.catShort[i], Math.min(16, maxCh)), ls, c.muted, 'middle');
    } else {
      const widest = Math.max(...pv.catShort.map((s) => textW(clip(s, 14), ls)));
      const every = Math.max(1, Math.ceil((widest + 8) / band));
      for (let i = 0; i < n; i += every) out += txt(catPos(i), y1 + ls + 6, clip(pv.catShort[i], 14), ls, c.muted, 'middle');
    }
  }

  const tipFor = (i: number): string => {
    const head = pv.catFull[i];
    const lines = S.filter((s) => s.values[i] !== null).map((s) => (S.length > 1 ? `${s.name}: ${full(s.values[i], s.fmt, lang)}` : full(s.values[i], s.fmt, lang)));
    if (stacked && S.length > 1) lines.push(`${tx(lang, 'total')}: ${full(S.reduce((a, s) => a + (s.values[i] ?? 0), 0), pv.vf, lang)}`);
    return [head, ...lines].join('\n');
  };

  if (kind === 'bar' || kind === 'stacked') {
    const slots = stacked ? 1 : S.length;
    const inner = band * (n > 24 ? 0.8 : 0.66);
    const bw = Math.max(1, inner / slots);
    const labelsOk = !stacked && n * slots <= 14 && (horizontal ? bw >= ls + 2 : band / slots >= 46);
    for (let i = 0; i < n; i++) {
      let posAcc = 0;
      let negAcc = 0;
      S.forEach((s, j) => {
        const v = s.values[i];
        if (v === null) return;
        let a: number;
        let b: number;
        if (stacked) {
          if (v >= 0) {
            a = posAcc;
            b = posAcc + v;
            posAcc = b;
          } else {
            a = negAcc;
            b = negAcc + v;
            negAcc = b;
          }
        } else {
          a = 0;
          b = v;
        }
        const pa = val(a);
        const pb = val(b);
        const len = Math.abs(pb - pa);
        if (len < 0.3) return;
        const start = catPos(i) - inner / 2 + (stacked ? 0 : j * bw);
        const posi = v >= 0;
        // la barra de abajo en una pila queda con las esquinas rectas salvo la última
        const round = stacked ? (v >= 0 ? b === posAcc && j === lastIdx(S, i, true) : j === lastIdx(S, i, false)) : true;
        const r = round ? t.charts.barRadius : 0;
        if (horizontal) out += `<path d="${barPath(Math.min(pa, pb), start, len, bw - (slots > 1 ? 1 : 0), r, false, posi)}" fill="${s.color}"/>`;
        else out += `<path d="${barPath(start, Math.min(pa, pb), bw - (slots > 1 ? 1 : 0), len, r, true, posi)}" fill="${s.color}"/>`;
        if (labelsOk) {
          const lab = compact(v, s.fmt, true);
          out += horizontal ? txt(posi ? pb + 4 : pb - 4, start + bw / 2 + ls * 0.35, lab, ls, c.text, posi ? 'start' : 'end', 500) : txt(start + bw / 2, posi ? pb - 4 : pb + ls + 2, lab, ls, c.text, 'middle', 500);
        }
      });
      out += hit(i, horizontal, x0, y0, pw, ph, band, tipFor(i), 'bar');
    }
  } else {
    const curve = t.charts.curve;
    const lw = t.charts.lineWidth;
    const gid = (j: number) => `ga-${cx.el.id}-${j}`;
    if (kind === 'area') {
      out += '<defs>' + S.map((s, j) => `<linearGradient id="${gid(j)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity="${f2(Math.min(1, t.charts.areaOpacity * 1.6))}"/><stop offset="1" stop-color="${s.color}" stop-opacity="0.02"/></linearGradient>`).join('') + '</defs>';
    }
    S.forEach((s, j) => {
      // tramos continuos (los vacíos cortan la línea)
      const segs: [number, number][][] = [];
      let cur: [number, number][] = [];
      s.values.forEach((v, i) => {
        if (v === null) {
          if (cur.length) segs.push(cur);
          cur = [];
        } else cur.push([catPos(i), valOf(j)(v)]);
      });
      if (cur.length) segs.push(cur);
      for (const seg of segs) {
        const d = linePath(seg, curve);
        if (kind === 'area' && seg.length > 1) out += `<path d="${d}L${f2(seg[seg.length - 1][0])},${f2(zero)}L${f2(seg[0][0])},${f2(zero)}Z" fill="url(#${gid(j)})"/>`;
        out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${f2(lw)}" stroke-linejoin="round" stroke-linecap="round"/>`;
        if (seg.length === 1) out += `<circle cx="${f2(seg[0][0])}" cy="${f2(seg[0][1])}" r="${f2(lw * 1.8)}" fill="${s.color}"/>`;
      }
      if (n <= 24) s.values.forEach((v, i) => {
        if (v !== null) out += `<circle cx="${f2(catPos(i))}" cy="${f2(valOf(j)(v))}" r="${f2(lw * 1.5)}" fill="${c.surface}" stroke="${s.color}" stroke-width="${f2(Math.max(1.2, lw * 0.8))}"/>`;
      });
    });
    for (let i = 0; i < n; i++) out += hit(i, false, x0, y0, pw, ph, band, tipFor(i), 'line', S, i, catPos(i), valOf, c.text);
  }
  return out + '</svg>';
}

const lastIdx = (S: Series[], i: number, pos: boolean): number => {
  let k = -1;
  S.forEach((s, j) => {
    const v = s.values[i];
    if (v !== null && (pos ? v >= 0 : v < 0)) k = j;
  });
  return k;
};

/** Zona sensible de una categoría: muestra la guía y el tooltip. */
function hit(i: number, horizontal: boolean, x0: number, y0: number, pw: number, ph: number, band: number, tip: string, mode: 'bar' | 'line', S?: Series[], idx?: number, cxp?: number, valOf?: (j: number) => (v: number) => number, guide?: string): string {
  const bx = horizontal ? x0 : x0 + i * band;
  const by = horizontal ? y0 + i * band : y0;
  const bw = horizontal ? pw : band;
  const bh = horizontal ? band : ph;
  let g = `<g class="hg"><rect class="hit" x="${f2(bx)}" y="${f2(by)}" width="${f2(bw)}" height="${f2(bh)}" fill="transparent" data-tip="${attr(tip)}" tabindex="-1"/>`;
  if (mode === 'line' && S && cxp !== undefined && valOf && idx !== undefined) {
    g += `<line class="hl" x1="${f2(cxp)}" y1="${f2(y0)}" x2="${f2(cxp)}" y2="${f2(y0 + ph)}" stroke="${alpha(guide ?? '#888888', 0.35)}" stroke-width="1" pointer-events="none"/>`;
    S.forEach((s, j) => {
      if (s.values[idx] !== null) g += `<circle class="hp" cx="${f2(cxp)}" cy="${f2(valOf(j)(s.values[idx]!))}" r="5" fill="${s.color}" pointer-events="none"/>`;
    });
  } else g += `<rect class="hl" x="${f2(bx)}" y="${f2(by)}" width="${f2(bw)}" height="${f2(bh)}" fill="${alpha('#888888', 0.12)}" pointer-events="none"/>`;
  return g + '</g>';
}

// ---------------------------------------------------------------- dispersión

export function scatter(cx: Cx): string {
  const el = cx.el;
  const res = el.result;
  if (!res || !res.rows.length) return '';
  const fm = el.fmts ?? [];
  const nd = el.bind?.dimensions.length ?? 0;
  const { w, h, c } = cx;
  const ls = labelSize(cx);
  const mi = res.columns.map((_, i) => i).filter((i) => i >= nd);
  const xi = mi.length >= 2 ? mi[0] : -1;
  const yi = mi.length >= 2 ? mi[1] : mi[0];
  const pts = res.rows.map((r, i) => ({ x: xi >= 0 ? num(r[xi]) : i, y: num(r[yi]), name: nd ? fmtCell(r[0], fm[0], cx.lang) : '' })).filter((p): p is { x: number; y: number; name: string } => p.x !== null && p.y !== null);
  if (!pts.length) return '';
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const xt = niceTicks(Math.min(...xs), Math.max(...xs), 5);
  const yt = niceTicks(Math.min(0, ...ys), Math.max(...ys), 4);
  const xf = xi >= 0 ? fm[xi] : undefined;
  const yf = fm[yi];
  const yTxt = yt.map((v) => compact(v, yf, true));
  const x0 = Math.min(76, Math.max(...yTxt.map((s) => textW(s, ls))) + 10);
  const x1 = w - 12;
  const y0 = 8;
  const y1 = h - ls - 14;
  const sx = (v: number) => x0 + ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * (x1 - x0);
  const sy = (v: number) => y1 - ((v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1)) * (y1 - y0);
  let out = svgOpen(w, h, el.label, ` font-family="var(--font-body)"`);
  if (gridOn(cx)) for (const v of yt) out += `<line x1="${f2(x0)}" y1="${f2(sy(v))}" x2="${f2(x1)}" y2="${f2(sy(v))}" stroke="${c.grid}"/>`;
  yt.forEach((v, k) => (out += txt(x0 - 6, sy(v) + ls * 0.35, yTxt[k], ls, c.muted, 'end')));
  xt.forEach((v) => (out += txt(sx(v), y1 + ls + 6, xi >= 0 ? compact(v, xf, true) : String(v + 1), ls, c.muted, 'middle')));
  out += `<line x1="${f2(x0)}" y1="${f2(y1)}" x2="${f2(x1)}" y2="${f2(y1)}" stroke="${c.border}"/>`;
  const col = c.series[0];
  const r = pts.length > 80 ? 3 : 4.5;
  for (const p of pts) {
    const tip = [p.name, `${xi >= 0 ? res.columns[xi] : '#'}: ${xi >= 0 ? full(p.x, xf, cx.lang) : p.x + 1}`, `${res.columns[yi]}: ${full(p.y, yf, cx.lang)}`].filter(Boolean).join('\n');
    out += `<circle class="dot" cx="${f2(sx(p.x))}" cy="${f2(sy(p.y))}" r="${r}" fill="${alpha(col, 0.78)}" stroke="${col}" stroke-width="1" data-tip="${attr(tip)}"/>`;
  }
  return out + '</svg>';
}

// ---------------------------------------------------------------- pastel y dona

interface Slice {
  label: string;
  value: number;
  color: string;
  tip: string;
}

function slicesOf(cx: Cx): { slices: Slice[]; total: number; vf?: ColFmt } | null {
  const el = cx.el;
  const res = el.result;
  if (!res || !res.rows.length) return null;
  const fm = el.fmts ?? [];
  const nd = el.bind?.dimensions.length ?? 0;
  let raw: { label: string; value: number }[];
  if (nd === 0) raw = res.columns.map((name, i) => ({ label: name, value: num(res.rows[0][i]) ?? 0 }));
  else raw = res.rows.map((r) => ({ label: fmtCell(r[0], fm[0], cx.lang), value: num(r[nd]) ?? 0 }));
  raw = raw.filter((x) => x.value > 0);
  if (!raw.length) return null;
  const vf = fm[nd];
  const total = raw.reduce((a, x) => a + x.value, 0);
  let list = raw;
  if (raw.length > 8) {
    const head = raw.slice(0, 7);
    list = [...head, { label: tx(cx.lang, 'others'), value: raw.slice(7).reduce((a, x) => a + x.value, 0) }];
  }
  const colors = cx.c.series;
  const slices = list.map((x, i) => ({
    ...x,
    color: i === 7 && raw.length > 8 ? cx.c.muted : colors[i % colors.length],
    tip: `${x.label}\n${full(x.value, vf, cx.lang)} · ${((x.value / total) * 100).toFixed(1)}%`,
  }));
  return { slices, total, vf };
}

function arcPath(cx0: number, cy0: number, r: number, ri: number, a0: number, a1: number): string {
  const p = (rad: number, a: number) => `${f2(cx0 + rad * Math.cos(a))},${f2(cy0 + rad * Math.sin(a))}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  if (ri <= 0.5) return `M${f2(cx0)},${f2(cy0)}L${p(r, a0)}A${f2(r)},${f2(r)} 0 ${large} 1 ${p(r, a1)}Z`;
  return `M${p(r, a0)}A${f2(r)},${f2(r)} 0 ${large} 1 ${p(r, a1)}L${p(ri, a1)}A${f2(ri)},${f2(ri)} 0 ${large} 0 ${p(ri, a0)}Z`;
}

export function pie(cx: Cx, donut: boolean): string {
  const d = slicesOf(cx);
  if (!d) return '';
  const { w, h, c, t } = cx;
  const ls = labelSize(cx);
  const side = w >= h * 1.15;
  const showLegend = cx.el.props.showLegend !== false && cx.el.props.showLegend !== 'false';
  const legW = showLegend ? (side ? Math.min(w * 0.46, 200) : 0) : 0;
  const rowH = ls + 7;
  const legH = showLegend && !side ? Math.min(d.slices.length, 8) * rowH + 4 : 0;
  const areaW = w - legW;
  const areaH = h - legH;
  const r = Math.max(10, Math.min(areaW, areaH) / 2 - 4);
  const ox = areaW / 2;
  const oy = areaH / 2;
  const ri = donut ? r * (1 - Math.min(0.85, Math.max(0.12, t.charts.donutThickness))) : 0;
  let out = svgOpen(w, h, `${cx.el.label}: ${d.slices.map((s) => s.label).join(', ')}`, ` font-family="var(--font-body)"`);
  let a = -Math.PI / 2;
  const single = d.slices.length === 1;
  for (const s of d.slices) {
    const sweep = (s.value / d.total) * Math.PI * 2;
    if (single) out += donut ? `<path d="${arcPath(ox, oy, r, ri, -Math.PI / 2, Math.PI * 1.4999)}${arcPath(ox, oy, r, ri, Math.PI * 1.4999, Math.PI * 1.5)}" fill="${s.color}" data-tip="${attr(s.tip)}" class="sl"/>` : `<circle cx="${f2(ox)}" cy="${f2(oy)}" r="${f2(r)}" fill="${s.color}" data-tip="${attr(s.tip)}" class="sl"/>`;
    else out += `<path class="sl" d="${arcPath(ox, oy, r, ri, a, a + sweep)}" fill="${s.color}" stroke="${c.surface}" stroke-width="${f2(Math.max(1, t.shape.borderWidth > 1 ? 2 : 1.5))}" stroke-linejoin="round" data-tip="${attr(s.tip)}"/>`;
    a += sweep;
  }
  if (donut && ri > 18) {
    const big = compact(d.total, d.vf, false);
    const fs = Math.max(11, Math.min(ri * 0.42, (ri * 1.7) / Math.max(3, big.length * 0.58), 30));
    out += txt(ox, oy + fs * 0.1, big, fs, c.text, 'middle', cx.nw, ` font-family="var(--font-number)"`) + txt(ox, oy + fs * 0.1 + ls + 4, tx(cx.lang, 'total'), ls, c.muted, 'middle');
  }
  if (showLegend) {
    const lx = side ? areaW + 8 : 6;
    const startY = side ? Math.max(ls + 4, (h - d.slices.length * rowH) / 2 + ls) : areaH + ls + 2;
    const avail = side ? legW - 12 : w - 12;
    d.slices.slice(0, side ? 12 : 8).forEach((s, i) => {
      const y = startY + i * rowH;
      if (y > h) return;
      const pct = `${((s.value / d.total) * 100).toFixed(s.value / d.total < 0.1 ? 1 : 0)}%`;
      out += `<g data-tip="${attr(s.tip)}"><rect x="${f2(lx)}" y="${f2(y - ls + 2)}" width="${ls - 2}" height="${ls - 2}" rx="2" fill="${s.color}"/>`;
      out += txt(lx + ls + 3, y, clip(s.label, Math.max(4, Math.floor((avail - ls - 3 - textW(pct, ls) - 8) / (ls * 0.55)))), ls, c.text);
      out += txt(lx + avail, y, pct, ls, c.muted, 'end') + '</g>';
    });
  }
  return out + '</svg>';
}

// ---------------------------------------------------------------- velocímetro y avance

/** Cuánto de la meta se lleva: porcentaje, relación entre dos medidas o la escala 0–máximo bonito. */
export function ratioOf(cx: Cx): { ratio: number; text: string; caption: string } | null {
  const el = cx.el;
  const res = el.result;
  if (!res || !res.rows.length) return null;
  const fm = el.fmts ?? [];
  const nd = el.bind?.dimensions.length ?? 0;
  const row = res.rows[0];
  const v = num(row[nd]);
  if (v === null) return null;
  const f = fm[nd];
  if (f && f.meta.type === 'percent') return { ratio: v, text: fmtCell(v, f, cx.lang), caption: '' };
  const goal = num(row[nd + 1]);
  if (goal !== null && goal !== 0) return { ratio: v / goal, text: `${Math.round((v / goal) * 100)}%`, caption: `${fmtCell(v, f, cx.lang)} / ${fmtCell(goal, fm[nd + 1], cx.lang)}` };
  const max = niceTicks(0, Math.max(v, 1), 4).slice(-1)[0];
  return { ratio: v / max, text: compact(v, f, false), caption: `0 – ${compact(max, f, true)}` };
}

export function gauge(cx: Cx): string {
  const r = ratioOf(cx);
  if (!r) return '';
  const { w, h, c, t } = cx;
  const ls = labelSize(cx);
  const R = Math.max(20, Math.min(w / 2 - 8, h - ls * 3 - 6));
  const ox = w / 2;
  const oy = Math.min(h - ls * 2.4, R + 10);
  const th = Math.max(8, R * Math.min(0.4, Math.max(0.16, t.charts.donutThickness * 0.6)));
  const clamp = Math.max(0, Math.min(1, r.ratio));
  const a0 = Math.PI;
  const arc = (from: number, to: number, col: string) => (to - from < 0.001 ? '' : `<path d="${arcPath(ox, oy, R, R - th, from, to)}" fill="${col}"/>`);
  const col = r.ratio > 1.0001 ? c.pos : c.primary;
  const big = Math.max(14, Math.min(R * 0.5, 36));
  let out = svgOpen(w, h, `${cx.el.label}: ${r.text}`, ` font-family="var(--font-body)"`);
  out += arc(a0, a0 + Math.PI, c.track) + arc(a0, a0 + Math.PI * clamp, col);
  out += txt(ox, oy - th * 0.1, r.text, big, c.text, 'middle', cx.nw, ` font-family="var(--font-number)"`);
  if (r.caption) out += txt(ox, oy + ls + 4, r.caption, ls, c.muted, 'middle');
  return out + '</svg>';
}

export function progress(cx: Cx): string {
  const r = ratioOf(cx);
  if (!r) return '';
  const { w, h, c, t } = cx;
  const ls = labelSize(cx);
  const clamp = Math.max(0, Math.min(1, r.ratio));
  const ring = Math.min(w, h) >= 90 && w / h < 1.8;
  let out = svgOpen(w, h, `${cx.el.label}: ${r.text}`, ` font-family="var(--font-body)"`);
  if (ring) {
    const R = Math.min(w, h) / 2 - 8;
    const th = Math.max(7, R * 0.2);
    const ox = w / 2;
    const oy = h / 2;
    out += `<circle cx="${f2(ox)}" cy="${f2(oy)}" r="${f2(R - th / 2)}" fill="none" stroke="${c.track}" stroke-width="${f2(th)}"/>`;
    if (clamp > 0.001) {
      const circ = 2 * Math.PI * (R - th / 2);
      out += `<circle cx="${f2(ox)}" cy="${f2(oy)}" r="${f2(R - th / 2)}" fill="none" stroke="${c.primary}" stroke-width="${f2(th)}" stroke-linecap="${t.shape.radius > 3 ? 'round' : 'butt'}" stroke-dasharray="${f2(circ * clamp)} ${f2(circ)}" transform="rotate(-90 ${f2(ox)} ${f2(oy)})"/>`;
    }
    const big = Math.max(13, Math.min(R * 0.55, 34));
    out += txt(ox, oy + big * 0.35, r.text, big, c.text, 'middle', cx.nw, ` font-family="var(--font-number)"`);
    if (r.caption && R > 44) out += txt(ox, oy + big * 0.35 + ls + 6, clip(r.caption, 22), ls, c.muted, 'middle');
  } else {
    const bh = Math.max(8, Math.min(22, h * 0.28));
    const by = h / 2 - bh / 2 + ls * 0.6;
    const rad = Math.min(t.shape.radius, bh / 2);
    out += `<rect x="4" y="${f2(by)}" width="${f2(w - 8)}" height="${f2(bh)}" rx="${f2(rad)}" fill="${c.track}"/>`;
    if (clamp > 0.001) out += `<rect x="4" y="${f2(by)}" width="${f2(Math.max(rad * 2, (w - 8) * clamp))}" height="${f2(bh)}" rx="${f2(rad)}" fill="${c.primary}"/>`;
    out += txt(4, by - 8, r.text, Math.max(14, Math.min(28, h * 0.3)), c.text, 'start', cx.nw, ` font-family="var(--font-number)"`);
    if (r.caption) out += txt(w - 4, by - 8, clip(r.caption, 26), ls, c.muted, 'end');
  }
  return out + '</svg>';
}

// ---------------------------------------------------------------- embudo

export function funnel(cx: Cx): string {
  const d = slicesOf(cx);
  if (!d) return '';
  const { w, h, c } = cx;
  const ls = labelSize(cx);
  const n = d.slices.length;
  const gap = 3;
  const sh = Math.max(10, (h - 4 - gap * (n - 1)) / n);
  const max = Math.max(...d.slices.map((s) => s.value));
  const pad = 4;
  const maxW = w - pad * 2;
  let out = svgOpen(w, h, `${cx.el.label}: ${d.slices.map((s) => s.label).join(', ')}`, ` font-family="var(--font-body)"`);
  d.slices.forEach((s, i) => {
    const wi = Math.max(12, (s.value / max) * maxW);
    const wn = i < n - 1 ? Math.max(8, (d.slices[i + 1].value / max) * maxW) : wi * 0.82;
    const y = 2 + i * (sh + gap);
    const xa = (w - wi) / 2;
    const xb = (w - wn) / 2;
    const col = n > 1 ? mix(c.primary, c.surface, (i / Math.max(1, n)) * 0.55) : c.primary;
    out += `<polygon class="sl" points="${f2(xa)},${f2(y)} ${f2(xa + wi)},${f2(y)} ${f2(xb + wn)},${f2(y + sh)} ${f2(xb)},${f2(y + sh)}" fill="${col}" data-tip="${attr(s.tip)}"/>`;
    const label = `${s.label} · ${compact(s.value, d.vf, false)}`;
    const fits = textW(label, ls) + 8 < Math.min(wi, wn) && sh >= ls + 4;
    if (fits) out += txt(w / 2, y + sh / 2 + ls * 0.35, label, ls, readableOn(col), 'middle', 600, ' pointer-events="none"');
    else if (sh >= ls + 2) out += txt(Math.min(w - 2, xa + wi + 6) > w - 60 ? w / 2 : xa + wi + 6, y + sh / 2 + ls * 0.35, clip(label, 26), ls, c.text, Math.min(w - 2, xa + wi + 6) > w - 60 ? 'middle' : 'start', 500, ' pointer-events="none"');
  });
  return out + '</svg>';
}

// ---------------------------------------------------------------- mapa de calor y mosaico (mapa)

const ramp = (cx: Cx, t: number): string => mix(mix(cx.c.surface, cx.c.primary, 0.1), cx.c.primary, Math.max(0, Math.min(1, t)));

export function heatmap(cx: Cx): string {
  const el = cx.el;
  const res = el.result;
  if (!res || !res.rows.length) return '';
  const fm = el.fmts ?? [];
  const nd = el.bind?.dimensions.length ?? 0;
  const { w, h, c } = cx;
  const ls = labelSize(cx);
  const rowKeys: string[] = [];
  const colKeys: string[] = [];
  const rowLab = new Map<string, string>();
  const colLab = new Map<string, string>();
  const cells = new Map<string, number>();
  for (const r of res.rows) {
    const rk = String(r[0] ?? '');
    const ck = nd >= 2 ? String(r[1] ?? '') : '';
    if (!rowKeys.includes(rk)) {
      rowKeys.push(rk);
      rowLab.set(rk, fmtCell(r[0], fm[0], cx.lang, true));
    }
    if (nd >= 2 && !colKeys.includes(ck)) {
      colKeys.push(ck);
      colLab.set(ck, fmtCell(r[1], fm[1], cx.lang, true));
    }
    cells.set(rk + '\u0001' + ck, (cells.get(rk + '\u0001' + ck) ?? 0) + (num(r[nd]) ?? 0));
  }
  // periodos (2025-01, 2025-Q3, 2025-W07, fechas): en orden cronológico y no en el orden en que aparecen
  const chrono = (keys: string[], idx: number): void => {
    const raw = new Map<string, string>();
    for (const r of res.rows) raw.set(String(r[idx] ?? ''), String(r[idx] ?? ''));
    if (keys.length > 1 && keys.every((k) => /^\d{4}(-|$)/.test(raw.get(k) ?? ''))) keys.sort((a, b) => ((raw.get(a) ?? '') < (raw.get(b) ?? '') ? -1 : 1));
  };
  if (nd >= 2) {
    chrono(colKeys, 1);
    chrono(rowKeys, 0);
  }
  if (nd < 2) colKeys.push('');
  const rows = rowKeys.slice(0, 14);
  const cols = colKeys.slice(0, 26);
  const vals = [...cells.values()];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const labW = Math.min(w * 0.4, Math.max(...rows.map((k) => textW(clip(rowLab.get(k) ?? '', 48), ls))) + 10);
  const headH = nd >= 2 ? ls + 8 : 0;
  const x0 = labW;
  const y0 = headH;
  const cw = (w - x0 - 2) / cols.length;
  const chh = (h - y0 - 2) / rows.length;
  const vf = fm[nd];
  let out = svgOpen(w, h, el.label, ` font-family="var(--font-body)"`);
  const every = Math.max(1, Math.ceil((textW('MMM 00', ls) + 4) / cw));
  if (nd >= 2) cols.forEach((k, j) => { if (j % every === 0) out += labelTxt(x0 + j * cw + cw / 2, ls + 2, colLab.get(k) ?? '', cw * every - 4, ls, c.muted, 'middle'); });
  rows.forEach((rk, i) => {
    out += labelTxt(x0 - 6, y0 + i * chh + chh / 2 + ls * 0.35, rowLab.get(rk) ?? '', labW - 8, ls, c.muted, 'end');
    cols.forEach((ck, j) => {
      const v = cells.get(rk + '\u0001' + ck);
      if (v === undefined) return;
      const col = ramp(cx, hi === lo ? 0.6 : (v - lo) / (hi - lo));
      const tip = [rowLab.get(rk), nd >= 2 ? colLab.get(ck) : '', full(v, vf, cx.lang)].filter(Boolean).join('\n');
      out += `<rect class="sl" x="${f2(x0 + j * cw + 1)}" y="${f2(y0 + i * chh + 1)}" width="${f2(Math.max(1, cw - 2))}" height="${f2(Math.max(1, chh - 2))}" rx="${f2(Math.min(cx.t.shape.radius, 4))}" fill="${col}" data-tip="${attr(tip)}"/>`;
      const lab = compact(v, vf, true);
      if (cw - 2 >= textW(lab, ls) + 6 && chh - 2 >= ls + 4) out += txt(x0 + j * cw + cw / 2, y0 + i * chh + chh / 2 + ls * 0.35, lab, ls, readableOn(col), 'middle', 500, ' pointer-events="none"');
    });
  });
  return out + '</svg>';
}

/** "Mapa": mosaico de regiones (sin geografía real) sombreado por valor. */
export function tileMap(cx: Cx): string {
  const d = slicesOf(cx);
  if (!d) return '';
  const { w, h, c } = cx;
  const ls = labelSize(cx);
  const n = d.slices.length;
  const all = (() => {
    const res = cx.el.result!;
    const nd = cx.el.bind?.dimensions.length ?? 0;
    return res.rows.slice(0, 48).map((r) => ({ label: fmtCell(r[0], cx.el.fmts?.[0], cx.lang), value: num(r[nd]) ?? 0 }));
  })();
  void n;
  const k = all.length;
  const cols = Math.max(1, Math.min(k, Math.round(Math.sqrt((k * w) / Math.max(h - ls * 2, 40)))));
  const rows = Math.ceil(k / cols);
  const barH = h > 130 ? ls + 10 : 0;
  const cw = (w - 2) / cols;
  const chh = (h - barH - 2) / rows;
  const vals = all.map((x) => x.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  let out = svgOpen(w, h, cx.el.label, ` font-family="var(--font-body)"`);
  all.forEach((x, i) => {
    const col = ramp(cx, hi === lo ? 0.6 : (x.value - lo) / (hi - lo));
    const rx = (i % cols) * cw + 1;
    const ry = Math.floor(i / cols) * chh + 1;
    const tip = `${x.label}\n${full(x.value, d.vf, cx.lang)}`;
    out += `<rect class="sl" x="${f2(rx)}" y="${f2(ry)}" width="${f2(Math.max(1, cw - 2))}" height="${f2(Math.max(1, chh - 2))}" rx="${f2(Math.min(cx.t.shape.radius, 6))}" fill="${col}" data-tip="${attr(tip)}"/>`;
    if (cw >= 46 && chh >= ls * 2 + 6) out += txt(rx + cw / 2 - 1, ry + chh / 2 - 1, clip(x.label, Math.floor((cw - 8) / (ls * 0.55))), ls, readableOn(col), 'middle', 600, ' pointer-events="none"') + txt(rx + cw / 2 - 1, ry + chh / 2 + ls + 1, compact(x.value, d.vf, true), ls, readableOn(col), 'middle', 400, ' pointer-events="none"');
    else if (cw >= 30 && chh >= ls + 4) out += txt(rx + cw / 2 - 1, ry + chh / 2 + ls * 0.35, clip(x.label, 6), ls - 1, readableOn(col), 'middle', 500, ' pointer-events="none"');
  });
  if (barH) {
    const sw = 18;
    const bx = (w - (sw * 5 + 70)) / 2;
    const by = h - barH + 4;
    out += txt(bx, by + ls - 2, tx(cx.lang, 'low'), ls, c.muted) + [0, 1, 2, 3, 4].map((i) => `<rect x="${f2(bx + 34 + i * sw)}" y="${f2(by)}" width="${sw}" height="${ls - 1}" fill="${ramp(cx, i / 4)}"/>`).join('') + txt(bx + 38 + sw * 5, by + ls - 2, tx(cx.lang, 'high'), ls, c.muted);
  }
  return out + '</svg>';
}

// ---------------------------------------------------------------- minigráfica

export function sparkSvg(cx: Cx, values: number[], w: number, h: number, color: string, label: string): string {
  if (values.length < 2) return '';
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const pad = 3;
  const pts: [number, number][] = values.map((v, i) => [pad + (i * (w - pad * 2)) / (values.length - 1), h - pad - ((v - lo) / span) * (h - pad * 2)]);
  const gid = `gs-${cx.el.id}`;
  const d = linePath(pts, cx.t.charts.curve === 'step' ? 'step' : 'smooth');
  const last = pts[pts.length - 1];
  return (
    svgOpen(w, h, label) +
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="${f2(Math.min(1, cx.t.charts.areaOpacity * 1.4))}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>` +
    `<path d="${d}L${f2(last[0])},${f2(h)}L${f2(pts[0][0])},${f2(h)}Z" fill="url(#${gid})"/>` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f2(Math.max(1.4, cx.t.charts.lineWidth * 0.8))}" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<circle cx="${f2(last[0])}" cy="${f2(last[1])}" r="2.6" fill="${color}"/></svg>`
  );
}

/** Minigráfica de un elemento `sparkline` con datos (dim + medida). */
export function sparkline(cx: Cx): string {
  const el = cx.el;
  const res = el.result;
  if (!res || res.rows.length < 2) return '';
  const nd = el.bind?.dimensions.length ?? 0;
  const vals = res.rows.map((r) => num(r[nd]) ?? 0);
  return sparkSvg(cx, vals, cx.w, cx.h, cx.c.primary, el.label);
}

/** Datos de muestra de un molde sin datos (se dibujan atenuados). */
export function ghostModel(el: ElModel): ElModel {
  const vals = [5, 8, 6, 9, 7, 11, 9, 12];
  const type = el.type;
  const cats = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const two = type === 'chart-heatmap';
  const rows: Cell[][] = two ? cats.slice(0, 5).flatMap((a, i) => cats.slice(0, 6).map((b, j) => [a, b, 3 + ((i * 7 + j * 5) % 9)])) : cats.map((a, i) => [a, vals[i]]);
  const nd = two ? 2 : 1;
  const meta = { name: 'v', type: 'number' as const, decimals: 0, decimalSep: '.' as const, thousandsSep: '' as const };
  return { ...el, bind: { sourceId: '', measures: [{ field: 'v', agg: 'sum' }], dimensions: nd === 2 ? ['a', 'b'] : ['a'], sort: [], filters: [] }, fmts: [{ role: 'dim', meta: { ...meta, type: 'text' } }, ...(nd === 2 ? [{ role: 'dim' as const, meta: { ...meta, type: 'text' as const } }] : []), { role: 'measure', meta }], result: { columns: nd === 2 ? ['a', 'b', 'v'] : ['a', 'v'], rows, totalRows: rows.length } };
}

export { isNumericType };
