// Guía de estilo: sección "Estilo visual" (compartida con el plano para IA), variables CSS y
// el .md / .css descargables de un estilo. Todo puro: la UI solo junta y guarda.
import type { Lang } from '../types/document';
import type { StyleTokens } from '../types/style';
import { translate } from '../i18n';
import { fontStack } from '../styles/fontStack';
import { shadowCss } from '../render/paint';
import { isMixTokens, mixSummary, parseSelectionId } from '../styles/catalog';
import { slugify } from './slug';

/** Nombre base de los archivos de una guía: el id del estilo, o el nombre (slug) si es una combinación. */
export function guideSlug(t: StyleTokens, lang: Lang): string {
  return isMixTokens(t) ? slugify(t.name[lang], 'estilo-combinado', 110) : t.id;
}

type T = (key: string, vars?: Record<string, string | number>) => string;
const mk = (lang: Lang): T => (key, vars) => translate(lang, key, vars);

const hex = (c: string) => c.toLowerCase();
const num = (n: number) => String(Math.round(n * 100) / 100);

/** Variables CSS sugeridas, en orden estable. */
export function cssVars(t: StyleTokens): [string, string][] {
  const p = t.palette;
  const ty = t.typography;
  const vars: [string, string][] = [
    ['--bg', hex(p.background)],
    ['--surface', hex(p.surface)],
    ['--surface-alt', hex(p.surfaceAlt)],
    ['--border', hex(p.border)],
    ['--text', hex(p.text)],
    ['--text-muted', hex(p.textMuted)],
    ['--primary', hex(p.primary)],
    ['--accent', hex(p.accent)],
    ['--positive', hex(p.positive)],
    ['--negative', hex(p.negative)],
    ['--warning', hex(p.warning)],
  ];
  p.series.forEach((c, i) => vars.push([`--series-${i + 1}`, hex(c)]));
  vars.push(
    ['--font-heading', fontStack(ty.headingFamily)],
    ['--font-body', fontStack(ty.bodyFamily)],
    ['--font-number', fontStack(ty.numberFamily)],
    ['--heading-weight', String(ty.headingWeight)],
    ['--number-weight', String(ty.numberWeight)],
    ['--base-size', `${num(ty.baseSize)}px`],
    ['--kpi-size', `${num(ty.kpiSize)}px`],
    ['--label-transform', ty.uppercaseLabels ? 'uppercase' : 'none'],
    ['--letter-spacing', `${num(ty.letterSpacing)}px`],
    ['--radius', `${num(t.shape.radius)}px`],
    ['--border-width', `${num(t.shape.borderWidth)}px`],
    ['--shadow', shadowCss(t)],
    ['--gap', `${num(t.layout.gap)}px`],
    ['--padding', `${num(t.layout.padding)}px`],
    ['--line-width', `${num(t.charts.lineWidth)}px`],
    ['--bar-radius', `${num(t.charts.barRadius)}px`],
    ['--area-opacity', num(t.charts.areaOpacity)],
    ['--donut-thickness', num(t.charts.donutThickness)],
  );
  return vars;
}

/** Contenido del .css descargable: solo el bloque :root { ... }. */
export function styleCss(t: StyleTokens): string {
  return `:root {\n${cssVars(t).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}\n`;
}

/** Familias distintas del estilo, en orden de aparición. */
export function fontFamilies(t: StyleTokens): string[] {
  return [...new Set([t.typography.headingFamily, t.typography.bodyFamily, t.typography.numberFamily])];
}

/** Enlace de Google Fonts con los pesos que usa el estilo. */
export function googleFontsUrl(t: StyleTokens): string {
  const ty = t.typography;
  const weightsFor = (fam: string) => {
    const w = new Set<number>([400]);
    if (ty.headingFamily === fam) w.add(ty.headingWeight);
    if (ty.numberFamily === fam) w.add(ty.numberWeight);
    if (ty.bodyFamily === fam) w.add(500);
    return [...w].sort((a, b) => a - b);
  };
  const parts = fontFamilies(t).map((f) => `family=${f.replace(/ /g, '+')}:wght@${weightsFor(f).join(';')}`);
  return `https://fonts.googleapis.com/css2?${parts.join('&')}&display=swap`;
}

const PALETTE_ORDER = ['background', 'surface', 'surfaceAlt', 'border', 'text', 'textMuted', 'primary', 'accent', 'positive', 'negative', 'warning'] as const;

/** Sección "2. Estilo visual" completa (paleta, tipografía, forma, gráficas y variables CSS). */
export function styleSectionMarkdown(t: StyleTokens, lang: Lang): string {
  const tr = mk(lang);
  const p = t.palette;
  const ty = t.typography;
  const yes = tr('export.md.yes');
  const no = tr('export.md.no');
  const out: string[] = [];
  out.push(`## ${tr('export.md.s2.title')}`);
  out.push(`### ${tr('export.md.s2.palette')}`);
  out.push(`| ${tr('export.md.s2.token')} | ${tr('export.md.s2.color')} | ${tr('export.md.s2.use')} |`);
  out.push('|---|---|---|');
  for (const k of PALETTE_ORDER) out.push(`| ${k} | ${hex(p[k])} | ${tr(`export.md.pal.${k}`)} |`);
  out.push(`| series | ${p.series.map(hex).join(', ')} | ${tr('export.md.pal.series')} |`);
  out.push('');
  out.push(`### ${tr('export.md.s2.typography')}`);
  out.push(
    `- ${tr('export.md.ty.fonts', {
      heading: ty.headingFamily,
      hw: ty.headingWeight,
      body: ty.bodyFamily,
      number: ty.numberFamily,
      nw: ty.numberWeight,
    })}`,
  );
  out.push(
    `- ${tr('export.md.ty.sizes', {
      base: num(ty.baseSize),
      kpi: num(ty.kpiSize),
      upper: ty.uppercaseLabels ? yes : no,
      ls: num(ty.letterSpacing),
    })}`,
  );
  out.push(`- ${tr('export.md.ty.google', { families: fontFamilies(t).join(', ') })}`);
  out.push('  ```html');
  out.push(`  <link rel="stylesheet" href="${googleFontsUrl(t)}">`);
  out.push('  ```');
  out.push('');
  out.push(`### ${tr('export.md.s2.shape')}`);
  out.push(
    `- ${tr('export.md.sh.cards', {
      card: tr(`export.md.cardStyle.${t.shape.cardStyle}`),
      radius: num(t.shape.radius),
      bw: num(t.shape.borderWidth),
      shadow: tr(`export.md.shadow.${t.shape.shadow}`),
    })}`,
  );
  out.push(
    `- ${tr('export.md.sh.density', {
      density: tr(`export.md.density.${t.layout.density}`),
      gap: num(t.layout.gap),
      padding: num(t.layout.padding),
    })}`,
  );
  out.push('');
  out.push(`### ${tr('export.md.s2.charts')}`);
  out.push(
    `- ${tr('export.md.ch.line', {
      lw: num(t.charts.lineWidth),
      curve: tr(`export.md.curve.${t.charts.curve}`),
      grid: tr(`export.md.grid.${t.charts.gridLines}`),
      br: num(t.charts.barRadius),
      area: num(t.charts.areaOpacity),
      donut: num(t.charts.donutThickness),
    })}`,
  );
  out.push('');
  out.push(`### ${tr('export.md.s2.css')}`);
  out.push('```css');
  out.push(styleCss(t).trimEnd());
  out.push('```');
  return out.join('\n');
}

/** Guía de estilo descargable (para quien solo quiere aplicar un estilo a su dashboard). */
export function styleGuideMarkdown(t: StyleTokens, lang: Lang, opts?: { cssName?: string }): string {
  const tr = mk(lang);
  const out: string[] = [];
  out.push(`# ${tr('export.guide.title', { name: t.name[lang] })}`);
  out.push('');
  out.push(`## ${tr('export.md.s0.title')}`);
  out.push(tr('export.guide.instructions'));
  if (opts?.cssName) out.push('', tr('export.guide.cssNote', { css: opts.cssName }));
  out.push('');
  out.push(`## ${tr('export.md.s1.title')}`);
  out.push(`- ${tr('export.guide.name')}: ${t.name[lang]}`);
  out.push(`- ${tr('export.guide.family')}: ${translate(lang, `family.${t.family}`)} (${t.mode === 'dark' ? tr('export.md.mode.dark') : tr('export.md.mode.light')})`);
  out.push(`- ${tr('export.guide.description')}: ${t.description[lang]}`);
  if (isMixTokens(t)) {
    const sel = parseSelectionId(t.id);
    if (sel) out.push(`- ${tr('export.guide.mix')}: ${mixSummary(sel, lang)}`);
  }
  out.push(`- ${tr('export.guide.uses')}: ${t.uses.map((u) => translate(lang, `use.${u}`)).join(', ')}`);
  out.push('');
  out.push(styleSectionMarkdown(t, lang));
  out.push('');
  return out.join('\n');
}
