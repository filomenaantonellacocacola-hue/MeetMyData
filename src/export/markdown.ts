// Plano para IA (.md) según notas/formato-md.md v1. Función PURA y determinista:
// el mismo documento + opciones produce exactamente el mismo texto.
import type { ComponentElement, DashElement, MMDDocument } from '../types/document';
import type { StyleTokens } from '../types/style';
import { translate } from '../i18n';
import { asciiMap } from './ascii';
import { boxOf, canvasOverflow, clipToCanvas, containment, gridColumns, pct, readingRows, visibleElements } from './layout';
import { safeFileName, slugify, uniqueName } from './slug';
import { styleSectionMarkdown } from './styleGuide';
import { hasMix, mixSummary, resolveTokens } from '../styles/catalog';

export interface PlanOptions {
  appVersion: string;
  /** Fecha ISO corta (la única parte variable del documento). */
  date: string;
  /** Nombre del archivo de la imagen del plano, p. ej. "mi-dashboard.png". */
  imageName: string;
  /** Carpeta de imágenes junto al .md, p. ej. "mi-dashboard_assets". */
  assetsDir: string;
}

export interface PlanAsset {
  /** Ruta relativa al .md: `<assetsDir>/<fileName>`. */
  relPath: string;
  /** Nombre ya sin choques (logo.jpg, logo-2.jpg…). */
  fileName: string;
  mime: string;
  base64: string;
  elementId: string;
}

export interface PlanResult {
  markdown: string;
  assets: PlanAsset[];
  /** Orden de lectura: id interno del elemento → "E1", "E2"… */
  ids: { id: string; ref: string }[];
}

/** Nombre base de archivos de un documento: `<slug>` (vacío → "dashboard"). */
export const docSlug = (doc: MMDDocument): string => slugify(doc.name);

function parseDataUrl(src: string): { mime: string; base64: string } | null {
  const m = /^data:([^;,]+)((?:;[^,]*)?),(.*)$/s.exec(src);
  if (!m) return null;
  const mime = m[1] || 'image/png';
  if (/;base64/i.test(m[2])) return { mime, base64: m[3].replace(/\s+/g, '') };
  // data URL sin base64 (p. ej. SVG en texto): lo convertimos
  const bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return { mime, base64: btoa(bin) };
}

const PROP_ORDER = ['title', 'value', 'unit', 'delta', 'deltaDirection', 'progress', 'series', 'points', 'rows', 'columns', 'items', 'orientation', 'showLegend', 'showGrid', 'sparkline'];

export function planMarkdown(doc: MMDDocument, givenTokens: StyleTokens, opts: PlanOptions): PlanResult {
  const lang = doc.lang;
  // Si el documento tiene una combinación y quien llama pasó solo el estilo base, se usa la combinación.
  const tokens = hasMix(doc.style) && givenTokens.id === doc.style.baseStyleId ? resolveTokens(doc.style) : givenTokens;
  const t = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  const yes = t('export.md.yes');
  const no = t('export.md.no');

  const visible = visibleElements(doc);
  const rows = readingRows(visible);
  const ordered = rows.flatMap((r) => r.members);
  const refOf = new Map<string, string>();
  ordered.forEach((e, i) => refOf.set(e.id, `E${i + 1}`));
  const rowOf = new Map<string, number>();
  rows.forEach((r, ri) => r.members.forEach((m) => rowOf.set(m.id, ri + 1)));
  const parent = containment(visible);
  const children = new Map<string, string[]>();
  for (const e of ordered) {
    const p = parent.get(e.id);
    if (p) children.set(p, [...(children.get(p) ?? []), e.id]);
  }

  // ---- nombres de tipo y etiquetas ----
  const typeName = (e: DashElement) => {
    if (e.kind === 'component') return t(`component.${e.componentType}`);
    if (e.kind === 'freehand') {
      if (e.mergedFrom?.length) return t('kind.merged');
      if (e.recognizedAs === 'triangle') return t('export.md.kind.triangle');
      if (e.recognizedAs === 'rect' || e.recognizedAs === 'ellipse' || e.recognizedAs === 'line') return t(`kind.${e.recognizedAs}`);
      return t(e.closed ? 'export.md.kind.freehandClosed' : 'export.md.kind.freehandOpen');
    }
    return t(`kind.${e.kind}`);
  };
  /** Nombre largo del tipo (la figura fusionada dice de qué figuras viene). */
  const typeDetail = (e: DashElement): string => {
    if (e.kind === 'freehand' && e.mergedFrom?.length) {
      return t('export.md.mergedOf', { name: t('kind.merged'), kinds: e.mergedFrom.map((k) => t(`kind.${k}`).toLowerCase()).join(' + ') });
    }
    return typeName(e);
  };
  const oneLine = (s: string) => s.replace(/\s*\r?\n\s*/g, ' ⏎ ');
  const shownLabel = (e: DashElement): string => e.label ?? '';
  /** Etiqueta mostrable: vacía si no hay o si es igual al nombre del tipo (evita `KPI "KPI"`). */
  const labelOf = (e: DashElement): string => {
    const lab = oneLine(shownLabel(e)).trim();
    return lab.toLowerCase() === typeName(e).toLowerCase() ? '' : lab;
  };
  const titleOf = (e: DashElement): string => (labelOf(e) ? `${typeName(e)} "${labelOf(e)}"` : typeName(e));
  const headingOf = (e: DashElement): string => (labelOf(e) ? `${typeName(e)} — "${labelOf(e)}"` : typeName(e));
  const typeCode = (e: DashElement): string => {
    if (e.kind === 'component') return `component:${e.componentType}`;
    if (e.kind === 'rect' || e.kind === 'ellipse') return `shape:${e.kind}`;
    if (e.kind === 'freehand') {
      if (e.mergedFrom?.length) return 'shape:merged';
      if (e.recognizedAs === 'triangle') return 'shape:triangle';
      if (e.recognizedAs === 'rect' || e.recognizedAs === 'ellipse') return `shape:${e.recognizedAs}`;
      if (e.recognizedAs === 'line') return 'line';
    }
    return e.kind;
  };
  const colsText = (a: number, b: number) => (a === b ? t('export.md.col1', { a }) : t('export.md.cols', { a, b }));
  const colsShort = (a: number, b: number) => (a === b ? `col ${a}` : `col ${a}–${b}`);

  // ---- imágenes (assets) con nombres sin choque ----
  const assets: PlanAsset[] = [];
  const assetOf = new Map<string, PlanAsset>();
  const used = new Set<string>();
  for (const e of ordered) {
    if (e.kind !== 'image') continue;
    const parsed = parseDataUrl(e.src ?? '');
    if (!parsed) continue;
    const fileName = uniqueName(safeFileName(e.fileName, parsed.mime), used);
    const a: PlanAsset = { relPath: `${opts.assetsDir}/${fileName}`, fileName, mime: parsed.mime, base64: parsed.base64, elementId: e.id };
    assets.push(a);
    assetOf.set(e.id, a);
  }

  const out: string[] = [];
  const name = doc.name || t('export.md.untitled');
  const hasImages = assets.length > 0;

  // ---- elementos que se salen del lienzo: todo lo calculado (columnas, %, posición) usa la caja ya recortada ----
  const overflowOf = new Map(ordered.map((e) => [e.id, canvasOverflow(doc, boxOf(e))]));
  const clippedBox = (e: DashElement) => clipToCanvas(doc, boxOf(e));
  const outside = ordered.filter((e) => (overflowOf.get(e.id) ?? []).length > 0);

  // ---- encabezado ----
  out.push(`# ${t('export.md.title', { name })}`);
  out.push('');
  out.push(`> ${t('export.md.generated', { version: opts.appVersion, date: opts.date })}`);
  out.push('');

  // ---- 0. instrucciones ----
  out.push(`## ${t('export.md.s0.title')}`);
  out.push(t('export.md.s0.intro'));
  out.push(`- ${hasImages ? t('export.md.s0.b1.img', { dir: opts.assetsDir }) : t('export.md.s0.b1')}`);
  out.push(`- ${t('export.md.s0.b2', { columns: doc.grid.columns })}`);
  out.push(`- ${t('export.md.s0.b3')}`);
  out.push(`- ${t('export.md.s0.b4')}`);
  out.push(`- ${t('export.md.s0.b5')}`);
  out.push(`- ${t('export.md.s0.b6')}`);
  out.push(`- ${t('export.md.s0.b7')}`);
  out.push('');

  // ---- 1. resumen ----
  const counts = new Map<string, number>();
  for (const e of ordered) counts.set(typeName(e), (counts.get(typeName(e)) ?? 0) + 1);
  const countText = [...counts.entries()].map(([n, c]) => `${c} ${n}`).join(', ');
  const presetName = t(`export.md.preset.${doc.canvas.preset}`);
  const styleLine = hasMix(doc.style)
    ? t('export.md.s1.styleMixed', { summary: mixSummary(doc.style, lang) })
    : `${tokens.name[lang]} (${translate(lang, `family.${tokens.family}`)}, ${tokens.mode === 'dark' ? t('export.md.mode.dark') : t('export.md.mode.light')})`;
  out.push(`## ${t('export.md.s1.title')}`);
  out.push(`- ${t('export.md.s1.purpose')}: ${doc.description?.trim() ? doc.description.trim() : t('export.md.s1.noPurpose')}`);
  out.push(`- ${t('export.md.s1.canvas')}: ${doc.canvas.width}×${doc.canvas.height} px (${presetName})`);
  out.push(`- ${t('export.md.s1.grid')}: ${t('export.md.s1.gridValue', { columns: doc.grid.columns, gutter: doc.grid.gutter, margin: doc.grid.margin })}`);
  out.push(`- ${t('export.md.s1.style')}: ${styleLine}`);
  out.push(`- ${t('export.md.s1.elements')}: ${ordered.length}${countText ? ` (${countText})` : ''}`);
  out.push(`- ${t('export.md.s1.image')}: \`${opts.imageName}\``);
  out.push('');

  // ---- 2. estilo visual ----
  out.push(styleSectionMarkdown(tokens, lang));
  out.push('');

  // ---- 3. mapa del layout ----
  out.push(`## ${t('export.md.s3.title')}`);
  out.push(t('export.md.s3.intro', { cols: 96 }));
  out.push('```text');
  out.push(asciiMap(doc, visible, refOf, (e) => labelOf(e) || typeName(e)));
  out.push('```');
  out.push('');
  if (rows.length === 0) out.push(`- ${t('export.md.noElements')}`);
  rows.forEach((r, i) => {
    const parts = r.members.map((m) => {
      const b = clippedBox(m);
      const [a, z] = gridColumns(doc, b.x, b.w);
      return `${refOf.get(m.id)} ${titleOf(m)} (${colsShort(a, z)})`;
    });
    out.push(`- **${t('export.md.row', { n: i + 1 })}** ${parts.join(' · ')}`);
  });
  out.push('');

  // ---- 4. elementos ----
  out.push(`## ${t('export.md.s4.title')}`);
  if (ordered.length === 0) out.push(`- ${t('export.md.noElements')}`);
  const groupNo = new Map<string, number>();
  for (const e of ordered) if (e.groupId && !groupNo.has(e.groupId)) groupNo.set(e.groupId, groupNo.size + 1);

  for (const e of ordered) {
    const ref = refOf.get(e.id)!;
    const b = clippedBox(e);
    const [ca, cz] = gridColumns(doc, b.x, b.w);
    out.push('');
    out.push(`### ${ref} · ${headingOf(e)}`);
    out.push(`- ${t('export.md.f.type')}: ${typeDetail(e)} (\`${typeCode(e)}\`)`);
    out.push(
      `- ${t('export.md.f.position')}: ${t('export.md.f.positionValue', {
        x: Math.round(b.x),
        y: Math.round(b.y),
        w: Math.round(b.w),
        h: Math.round(b.h),
        cols: colsText(ca, cz),
        pw: pct(b.w, doc.canvas.width),
        ph: pct(b.h, doc.canvas.height),
      })}`,
    );
    const over = overflowOf.get(e.id) ?? [];
    if (over.length) {
      const sides = over.map((o) => t(`export.md.ov.${o.side}`, { n: o.px }));
      out.push(`- ${t('export.md.f.overflow', { sides: sides.join(', ').replace(/, ([^,]*)$/, `${t('export.md.ov.and')}$1`) })}`);
    }
    if (e.rotation) out.push(`- ${t('export.md.f.rotation')}: ${Math.round(e.rotation * 10) / 10}°`);
    if (e.kind === 'line' || e.kind === 'arrow' || e.kind === 'freehand') {
      const pts: string[] = [];
      for (let i = 0; i + 1 < e.points.length; i += 2) pts.push(`(${Math.round(e.x + e.points[i])}, ${Math.round(e.y + e.points[i + 1])})`);
      out.push(`- ${t('export.md.f.points')}: ${pts.join(' → ')}`);
      if (e.kind === 'freehand' && e.rings && e.rings.length > 1) {
        e.rings.slice(1).forEach((ring, ri) => {
          const rp: string[] = [];
          for (let i = 0; i + 1 < ring.length; i += 2) rp.push(`(${Math.round(e.x + ring[i])}, ${Math.round(e.y + ring[i + 1])})`);
          out.push(`- ${t('export.md.f.ring', { n: ri + 2 })}: ${rp.join(' → ')}`);
        });
      }
    }
    if (e.kind === 'component') {
      const content = componentContent(e, t, yes, no);
      if (content) out.push(`- ${t('export.md.f.content')}: ${content}`);
    } else if (e.kind === 'text') {
      if (e.label) out.push(`- ${t('export.md.f.text')}: "${oneLine(e.label)}"`);
      out.push(`- ${t('export.md.f.align')}: ${t(`export.md.align.${e.align ?? 'left'}`)}`);
    } else if (e.kind === 'rect' || e.kind === 'ellipse' || (e.kind === 'freehand' && (e.closed || e.rings?.length))) {
      if (e.label) out.push(`- ${t('export.md.f.text')}: "${oneLine(e.label)}"`);
    }
    const own = ownStyle(e, t);
    if (own) out.push(`- ${t('export.md.f.style')}: ${own}`);
    const inside = parent.get(e.id);
    const kids = children.get(e.id) ?? [];
    if (inside || kids.length) {
      const bits: string[] = [];
      if (inside) bits.push(t('export.md.f.insideOf', { ref: refOf.get(inside)! }));
      if (kids.length) bits.push(t('export.md.f.contains', { refs: kids.map((k) => refOf.get(k)!).join(', ') }));
      out.push(`- ${t('export.md.f.containment')}: ${bits.join(' · ')}`);
    }
    if (e.groupId) {
      const mates = ordered.filter((o) => o.groupId === e.groupId && o.id !== e.id).map((o) => refOf.get(o.id)!);
      out.push(`- ${t('export.md.f.group')}: G${groupNo.get(e.groupId)}${mates.length ? ` (${t('export.md.f.with')} ${mates.join(', ')})` : ''}`);
    }
    if (e.kind === 'image') {
      const a = assetOf.get(e.id);
      out.push(`- ${t('export.md.f.image')}: ${a ? `\`${a.relPath}\`` : t('export.md.f.imageMissing', { file: e.fileName || '?' })}`);
    }
    if (e.note && e.note.trim()) {
      out.push(`- ${t('export.md.f.note')}:`);
      for (const line of e.note.replace(/\r\n/g, '\n').split('\n')) out.push(`  > ${line}`);
    }
  }
  out.push('');

  // ---- 5. checklist ----
  out.push(`## ${t('export.md.s5.title')}`);
  out.push(`- [ ] ${hasImages ? t('export.md.s5.single.img', { dir: opts.assetsDir }) : t('export.md.s5.single')}`);
  out.push(`- [ ] ${t('export.md.s5.grid', { columns: doc.grid.columns })}`);
  out.push(`- [ ] ${t('export.md.s5.vars')}`);
  if (outside.length) out.push(`- [ ] ${t('export.md.s5.fit', { refs: outside.map((e) => refOf.get(e.id)!).join(', ') })}`);
  for (const e of ordered) {
    if (e.note && e.note.trim()) {
      const flat = e.note.replace(/\s+/g, ' ').trim();
      out.push(`- [ ] ${refOf.get(e.id)}: ${flat.length > 80 ? flat.slice(0, 80) : flat}`);
    }
  }
  out.push(`- [ ] ${t('export.md.s5.data')}`);
  out.push(`- [ ] ${t('export.md.s5.responsive')}`);
  out.push('');

  return {
    markdown: out.join('\n'),
    assets,
    ids: ordered.map((e) => ({ id: e.id, ref: refOf.get(e.id)! })),
  };
}

function ownStyle(e: DashElement, t: (k: string, v?: Record<string, string | number>) => string): string {
  const s = e.style ?? {};
  const parts: string[] = [];
  const c = (v: string) => v.toLowerCase();
  if (s.fill) parts.push(`${t('export.md.st.fill')} ${c(s.fill)}`);
  if (s.textColor) parts.push(`${t('export.md.st.text')} ${c(s.textColor)}`);
  if (s.stroke) parts.push(`${t('export.md.st.stroke')} ${c(s.stroke)}`);
  if (s.strokeWidth !== undefined) parts.push(`${t('export.md.st.strokeWidth')} ${s.strokeWidth} px`);
  if (s.cornerRadius !== undefined) parts.push(`${t('export.md.st.radius')} ${s.cornerRadius} px`);
  if (s.opacity !== undefined) parts.push(`${t('export.md.st.opacity')} ${s.opacity}`);
  if (s.fontSize !== undefined) parts.push(`${t('export.md.st.fontSize')} ${s.fontSize} px`);
  if (s.fontWeight !== undefined) parts.push(`${t('export.md.st.fontWeight')} ${s.fontWeight}`);
  if (s.accent) parts.push(`${t('export.md.st.accent')} ${c(s.accent)}`);
  return parts.join(', ');
}

function componentContent(e: ComponentElement, t: (k: string, v?: Record<string, string | number>) => string, yes: string, no: string): string {
  const props = e.props ?? {};
  const keys = Object.keys(props);
  const parts: string[] = [];
  const done = new Set<string>();
  const q = (v: string | number | boolean) => `"${String(v)}"`;
  const plural = (key: string, n: number) => t(n === 1 ? `${key}.one` : key, { n });
  for (const k of PROP_ORDER) {
    if (!(k in props) || done.has(k)) continue;
    const v = props[k];
    done.add(k);
    if (k === 'delta') {
      const dir = props.deltaDirection;
      done.add('deltaDirection');
      const dirText = dir ? ` (${t(`export.md.dir.${String(dir)}`)})` : '';
      parts.push(`${t('export.md.p.delta')} ${q(v)}${dirText}`);
      continue;
    }
    if (k === 'deltaDirection') {
      parts.push(`${t('export.md.p.deltaDirection')}: ${t(`export.md.dir.${String(v)}`)}`);
      continue;
    }
    if (k === 'progress') {
      parts.push(`${t('export.md.p.progress')} ${v} %`);
      continue;
    }
    if (k === 'orientation') {
      parts.push(`${t('export.md.p.orientation')} ${t(`export.md.orient.${String(v)}`)}`);
      continue;
    }
    // Conteos sin ambigüedad: "2 series", "30 puntos por serie", "5 filas × 7 columnas", "elementos "A,B" (2, separados por comas)"
    if (k === 'series' && typeof v === 'number') {
      parts.push(plural('export.md.p.seriesN', v));
      continue;
    }
    if (k === 'points' && typeof v === 'number') {
      parts.push(typeof props.series === 'number' ? plural('export.md.p.pointsPerSeries', v) : plural('export.md.p.pointsN', v));
      continue;
    }
    if (k === 'rows' && typeof v === 'number') {
      if (typeof props.columns === 'number') {
        done.add('columns');
        parts.push(`${plural('export.md.p.rowsN', v)} × ${plural('export.md.p.colsN', props.columns)}`);
      } else parts.push(plural('export.md.p.rowsN', v));
      continue;
    }
    if (k === 'columns' && typeof v === 'number') {
      parts.push(plural('export.md.p.colsN', v));
      continue;
    }
    if (k === 'items' && typeof v === 'string') {
      const n = v.split(',').map((s) => s.trim()).filter(Boolean).length;
      parts.push(t('export.md.p.itemsList', { v, n }));
      continue;
    }
    if (typeof v === 'boolean') parts.push(`${t(`export.md.p.${k}`)}: ${v ? yes : no}`);
    else if (typeof v === 'number') parts.push(`${t(`export.md.p.${k}`)} ${v}`);
    else parts.push(`${t(`export.md.p.${k}`)} ${q(v)}`);
  }
  for (const k of keys.filter((x) => !done.has(x)).sort()) {
    const v = props[k];
    if (typeof v === 'boolean') parts.push(`${k}: ${v ? yes : no}`);
    else if (typeof v === 'number') parts.push(`${k} ${v}`);
    else parts.push(`${k} ${q(v)}`);
  }
  return parts.join(' · ');
}
