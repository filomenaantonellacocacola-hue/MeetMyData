// Plano para IA (.md) según notas/formato-md.md v1. Función PURA y determinista:
// el mismo documento + opciones produce exactamente el mismo texto.
import type { ComponentElement, DashElement, MMDDocument } from '../types/document';
import type { StyleTokens } from '../types/style';
import { translate } from '../i18n';
import { asciiMap } from './ascii';
import { boxOf, canvasOverflow, clipToCanvas, containment, gridColumns, pct, readingRows, visibleElements } from './layout';
import { safeFileName, slugify, uniqueName } from './slug';
import { styleSectionMarkdown } from './styleGuide';
import { componentStyleLines } from './planStyle';
import { contentOverrides, dataLine, hasDataSources, sampleLines, sourcesSection, type ContentOverrides } from './planData';
import { hasMix, mixSummary, resolveTokens } from '../styles/catalog';

export interface PlanOptions {
  appVersion: string;
  /** Fecha ISO corta (la única parte variable del documento). */
  date: string;
  /** Nombre del archivo de la imagen del plano, p. ej. "mi-dashboard.png". Con varias páginas se ignora a favor de
   *  `imageNames` (o, si no viene, de `<slug>-p1.png`, `<slug>-p2.png`… a partir de este nombre). */
  imageName: string;
  /** Una imagen por página (mismo orden que doc.pages). Ver `pageImageNames`. */
  imageNames?: string[];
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
  /** Orden de lectura: id interno del elemento → "E1", "E2"… (siguen corriendo entre páginas: únicos en todo el plano). */
  ids: { id: string; ref: string }[];
  /** Imágenes del plano, una por página, en el orden de doc.pages. */
  pageImages: { pageId: string; fileName: string }[];
}

/** Nombres de las imágenes del plano: una página → `<slug>.png`; varias → `<slug>-p1.png`, `<slug>-p2.png`… */
export function pageImageNames(doc: Pick<MMDDocument, 'pages'>, slug: string): string[] {
  return doc.pages.length <= 1 ? [`${slug}.png`] : doc.pages.map((_, i) => `${slug}-p${i + 1}.png`);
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

const PROP_ORDER = ['title', 'value', 'unit', 'delta', 'deltaDirection', 'progress', 'series', 'points', 'rows', 'columns', 'items', 'active', 'orientation', 'showLegend', 'showGrid', 'sparkline'];

export function planMarkdown(doc: MMDDocument, givenTokens: StyleTokens, opts: PlanOptions): PlanResult {
  const lang = doc.lang;
  // Si el documento tiene una combinación y quien llama pasó solo el estilo base, se usa la combinación.
  const tokens = hasMix(doc.style) && givenTokens.id === doc.style.baseStyleId ? resolveTokens(doc.style) : givenTokens;
  const t = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  const yes = t('export.md.yes');
  const no = t('export.md.no');

  // Cada página tiene sus elementos en orden de lectura; los ids E1, E2… siguen corriendo entre páginas (únicos en todo el plano).
  const multi = doc.pages.length > 1;
  const pageData = doc.pages.map((page, i) => {
    const visible = visibleElements(doc, page.id);
    const rows = readingRows(visible);
    return { page, n: i + 1, visible, rows, ordered: rows.flatMap((r) => r.members) };
  });
  type PageData = (typeof pageData)[number];
  const ordered = pageData.flatMap((p) => p.ordered);
  const refOf = new Map<string, string>();
  ordered.forEach((e, i) => refOf.set(e.id, `E${i + 1}`));
  const pageOf = new Map<string, PageData>();
  for (const p of pageData) for (const e of p.ordered) pageOf.set(e.id, p);
  const pageById = new Map(pageData.map((p) => [p.page.id, p]));
  const parent = new Map<string, string>();
  for (const p of pageData) for (const [k, v] of containment(p.visible)) parent.set(k, v);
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
  const imageNames = multi
    ? opts.imageNames && opts.imageNames.length === doc.pages.length
      ? opts.imageNames
      : pageImageNames(doc, opts.imageName.replace(/\.png$/i, ''))
    : [opts.imageName];
  const pageImages = doc.pages.map((p, i) => ({ pageId: p.id, fileName: imageNames[i] }));
  const withData = hasDataSources(doc) || ordered.some((e) => e.kind === 'component' && e.data);
  const pageTitle = (p: PageData) => t('export.md.page.title', { n: p.n, name: p.page.name });
  /** "Página 2 — Proveedores" para los enlaces. */
  const pageRef = (id: string) => {
    const p = pageById.get(id);
    return p ? pageTitle(p) : null;
  };
  /** Opciones de un molde enlazado a páginas: nombre de la opción + página a la que lleva. */
  const navTargets = (e: ComponentElement): { label: string; page: PageData }[] => {
    const ids = e.itemPageIds;
    if (!ids || ids.length === 0) return [];
    const items = String(e.props?.items ?? '').split(',').map((x) => x.trim());
    const res: { label: string; page: PageData }[] = [];
    ids.forEach((id, i) => {
      const p = pageById.get(id);
      if (p) res.push({ label: items[i] || p.page.name, page: p });
    });
    return res;
  };
  /** Cómo se navega entre páginas: pestañas, menú lateral y/o enlaces al hacer clic (con los ids de los elementos). */
  const navLists = () => {
    const tabs: string[] = [];
    const side: string[] = [];
    const links: string[] = [];
    for (const e of ordered) {
      if (e.kind === 'component' && (e.componentType === 'tabs' || e.componentType === 'sidebar') && navTargets(e).length) {
        (e.componentType === 'tabs' ? tabs : side).push(`${refOf.get(e.id)} (${t('export.md.page.short', { n: pageOf.get(e.id)!.n })})`);
      }
      if (e.linkPageId && pageById.has(e.linkPageId)) links.push(`${refOf.get(e.id)} → ${t('export.md.page.short', { n: pageById.get(e.linkPageId)!.n })}`);
    }
    return { tabs, side, links };
  };
  /** Solo la navegación que EXISTE en el plano: «pestañas», «menú lateral», «enlaces al hacer clic» (o un selector sencillo). */
  const navKindsText = (): string => {
    const { tabs, side, links } = navLists();
    const kinds = [tabs.length ? t('export.md.nav.tabs') : '', side.length ? t('export.md.nav.sidebar') : '', links.length ? t('export.md.nav.links') : ''].filter(Boolean);
    if (kinds.length === 0) return t('export.md.nav.selector');
    return kinds.length === 1 ? kinds[0] : `${kinds.slice(0, -1).join(', ')} ${t('export.md.data.and')} ${kinds[kinds.length - 1]}`;
  };
  const hasMenus = (): boolean => {
    const { tabs, side } = navLists();
    return tabs.length + side.length > 0;
  };
  const navSummary = (): string => {
    const { tabs, side, links } = navLists();
    const bits: string[] = [];
    if (tabs.length) bits.push(`${t('export.md.nav.tabs')}: ${tabs.join(', ')}`);
    if (side.length) bits.push(`${t('export.md.nav.sidebar')}: ${side.join(', ')}`);
    if (links.length) bits.push(`${t('export.md.nav.links')}: ${links.join(', ')}`);
    return bits.length ? bits.join(' · ') : t('export.md.nav.none');
  };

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
  if (multi) out.push(`- ${t('export.md.s0.b8', { n: doc.pages.length, nav: navKindsText() })}`);
  if (multi && hasMenus()) out.push(`- ${t('export.md.s0.b8a')}`);
  if (withData) out.push(`- ${t('export.md.s0.b9')}`);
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
  if (multi) {
    out.push(`- ${t('export.md.s1.pages')}: ${t('export.md.s1.pagesValue', { n: doc.pages.length, names: pageData.map((p) => `${p.n}. ${p.page.name}`).join(' · ') })}`);
    out.push(`- ${t('export.md.s1.nav')}: ${navSummary()}`);
    out.push(`- ${t('export.md.s1.images')}: ${pageData.map((p) => `\`${imageNames[p.n - 1]}\` (${t('export.md.page.short', { n: p.n })})`).join(' · ')}`);
  } else {
    out.push(`- ${t('export.md.s1.image')}: \`${opts.imageName}\``);
  }
  out.push('');

  // ---- 2. estilo visual ----
  out.push(styleSectionMarkdown(tokens, lang));
  {
    const cs = componentStyleLines(tokens, lang, {
      tabs: ordered.some((e) => e.kind === 'component' && e.componentType === 'tabs'),
      sidebar: ordered.some((e) => e.kind === 'component' && e.componentType === 'sidebar'),
      header: ordered.some((e) => e.kind === 'component' && e.componentType === 'header'),
    });
    if (cs.length) out.push('', ...cs);
  }
  out.push('');

  // ---- mapa del layout (de una página) ----
  const mapLines = (p: PageData): string[] => {
    const out: string[] = [];
    out.push('```text');
    out.push(asciiMap(doc, p.visible, refOf, (e) => labelOf(e) || typeName(e)));
    out.push('```');
    out.push('');
    if (p.rows.length === 0) out.push(`- ${t('export.md.noElements')}`);
    p.rows.forEach((r, i) => {
      const parts = r.members.map((m) => {
        const b = clippedBox(m);
        const [a, z] = gridColumns(doc, b.x, b.w);
        return `${refOf.get(m.id)} ${titleOf(m)} (${colsShort(a, z)})`;
      });
      out.push(`- **${t('export.md.row', { n: i + 1 })}** ${parts.join(' · ')}`);
    });
    return out;
  };

  // ---- fuentes de datos (antes del layout, para que los elementos las puedan citar) ----
  if (hasDataSources(doc)) {
    const usedBy = new Map<string, string[]>();
    for (const e of ordered) if (e.kind === 'component' && e.data) usedBy.set(e.data.sourceId, [...(usedBy.get(e.data.sourceId) ?? []), refOf.get(e.id)!]);
    out.push(`## ${t('export.md.ds.title')}`);
    out.push(...sourcesSection(doc, t, usedBy));
    out.push('');
  }

  // ---- elementos (van en la sección 4, o dentro de cada página) ----
  const groupNo = new Map<string, number>();
  for (const e of ordered) if (e.groupId && !groupNo.has(e.groupId)) groupNo.set(e.groupId, groupNo.size + 1);

  const elementLines = (e: DashElement): string[] => {
    const out: string[] = [];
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
      const content = componentContent(e, t, yes, no, contentOverrides(e, doc, lang, t));
      if (content) out.push(`- ${t('export.md.f.content')}: ${content}`);
      const dl = dataLine(e, doc, t);
      if (dl) {
        out.push(`- ${t('export.md.f.data')}: ${dl}`);
        const sample = sampleLines(e, doc, lang, t);
        if (sample) out.push(...sample);
      }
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
    if (e.linkPageId && pageRef(e.linkPageId)) out.push(`- ${t('export.md.f.link')}: ${pageRef(e.linkPageId)}`);
    if (e.kind === 'component' && (e.componentType === 'tabs' || e.componentType === 'sidebar')) {
      const targets = navTargets(e);
      if (targets.length) {
        const own = pageOf.get(e.id)!;
        const act = Math.round(Number(e.props?.active ?? NaN));
        const idx = Number.isFinite(act) && act >= 0 && act < targets.length ? act : targets.findIndex((x) => x.page === own);
        const options = targets.map((x) => `${x.label} → ${t('export.md.page.short', { n: x.page.n })}`).join(' · ');
        out.push(`- ${t('export.md.f.nav')}: ${t('export.md.f.navValue', { options, active: (targets[idx] ?? targets[0]).label })}`);
      }
    }
    if (e.kind === 'image') {
      const a = assetOf.get(e.id);
      out.push(`- ${t('export.md.f.image')}: ${a ? `\`${a.relPath}\`` : t('export.md.f.imageMissing', { file: e.fileName || '?' })}`);
    }
    if (e.note && e.note.trim()) {
      out.push(`- ${t('export.md.f.note')}:`);
      for (const line of e.note.replace(/\r\n/g, '\n').split('\n')) out.push(`  > ${line}`);
    }
    return out;
  };

  if (!multi) {
    // ---- 3. mapa del layout ----
    out.push(`## ${t('export.md.s3.title')}`);
    out.push(t('export.md.s3.intro', { cols: 96 }));
    out.push(...mapLines(pageData[0]));
    out.push('');
    // ---- 4. elementos ----
    out.push(`## ${t('export.md.s4.title')}`);
    if (ordered.length === 0) out.push(`- ${t('export.md.noElements')}`);
    for (const e of ordered) out.push(...elementLines(e));
    out.push('');
  } else {
    // ---- 3. páginas y navegación, y una sección por página (mapa + elementos) ----
    out.push(`## ${t('export.md.s3p.title')}`);
    out.push(t('export.md.s3p.intro', { n: doc.pages.length, cols: 96 }));
    out.push('');
    for (const p of pageData) {
      const first = p.ordered[0] ? refOf.get(p.ordered[0].id) : null;
      const last = p.ordered.length ? refOf.get(p.ordered[p.ordered.length - 1].id) : null;
      out.push(`- **${pageTitle(p)}** — ${first ? (first === last ? first : `${first}–${last}`) : t('export.md.noElements')} · \`${imageNames[p.n - 1]}\``);
    }
    out.push('');
    out.push(t('export.md.s3p.ids'));
    out.push('');
    for (const p of pageData) {
      out.push(`## ${pageTitle(p)}`);
      if (p.page.note && p.page.note.trim()) for (const line of p.page.note.replace(/\r\n/g, '\n').split('\n')) out.push(`> ${line}`);
      out.push(`- ${t('export.md.page.image')}: \`${imageNames[p.n - 1]}\``);
      out.push('');
      out.push(`**${t('export.md.page.map')}**`);
      out.push('');
      out.push(...mapLines(p));
      out.push('');
      out.push(`**${t('export.md.page.elements')}**`);
      if (p.ordered.length === 0) out.push('', `- ${t('export.md.noElements')}`);
      for (const e of p.ordered) out.push(...elementLines(e));
      out.push('');
    }
  }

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
  if (multi) out.push(`- [ ] ${t('export.md.s5.pages', { n: doc.pages.length, nav: navKindsText() })}`);
  if (withData) out.push(`- [ ] ${t('export.md.s5.connect')}`);
  out.push(`- [ ] ${t('export.md.s5.data')}`);
  out.push(`- [ ] ${t('export.md.s5.responsive')}`);
  out.push('');

  return {
    markdown: out.join('\n'),
    assets,
    ids: ordered.map((e) => ({ id: e.id, ref: refOf.get(e.id)! })),
    pageImages,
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

function componentContent(e: ComponentElement, t: (k: string, v?: Record<string, string | number>) => string, yes: string, no: string, over: ContentOverrides | null = null): string {
  const props = { ...(e.props ?? {}) };
  for (const k of over?.seed ?? []) if (!(k in props)) props[k] = '';
  const keys = Object.keys(props);
  const parts: string[] = [];
  const done = new Set<string>();
  const q = (v: string | number | boolean) => `"${String(v)}"`;
  const plural = (key: string, n: number) => t(n === 1 ? `${key}.one` : key, { n });
  for (const k of PROP_ORDER) {
    if (!(k in props) || done.has(k)) continue;
    const v = props[k];
    done.add(k);
    if (over?.drop.has(k)) continue;
    const rep = over?.replace.get(k);
    if (rep !== undefined) {
      parts.push(rep);
      continue;
    }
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
    if (k === 'active' && typeof v === 'number') {
      parts.push(t('export.md.p.activeOption', { n: v + 1 }));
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
  for (const k of keys.filter((x) => !done.has(x) && !over?.drop.has(x)).sort()) {
    const v = props[k];
    if (typeof v === 'boolean') parts.push(`${k}: ${v ? yes : no}`);
    else if (typeof v === 'number') parts.push(`${k} ${v}`);
    else parts.push(`${k} ${q(v)}`);
  }
  return parts.join(' · ');
}
