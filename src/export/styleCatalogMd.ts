// "Exportar catálogo de estilos": un .md con todos los estilos (de fábrica + Mis estilos) para que la
// persona escoja uno y le diga su id a la skill. Puro: la UI solo junta y guarda.
import type { Lang } from '../types/document';
import type { StyleTokens } from '../types/style';
import { FAMILY_ORDER } from '../types/style';
import { translate } from '../i18n';

type T = (key: string, vars?: Record<string, string | number>) => string;
const mk = (lang: Lang): T => (key, vars) => translate(lang, key, vars);

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
const hex = (c: string) => `\`${c.toLowerCase()}\``;

function details(s: StyleTokens, lang: Lang, t: T, own: boolean): string[] {
  const p = s.palette;
  const other: Lang = lang === 'es' ? 'en' : 'es';
  return [
    `### ${s.name[lang]} / ${s.name[other]}${own ? ` — ${t('export.catalog.mine')}` : ''}`,
    '',
    `- ${t('export.catalog.id')}: \`${s.id}\``,
    `- ${t('export.guide.family')}: ${t(`family.${s.family}`)} · ${s.mode === 'dark' ? t('export.md.mode.dark') : t('export.md.mode.light')}`,
    `- ${t('export.guide.uses')}: ${s.uses.map((u) => t(`use.${u}`)).join(', ')}`,
    `- ${t('export.guide.description')}: ${s.description[lang]}`,
    `- ${t('export.catalog.colors')}: ${t('export.catalog.c.bg')} ${hex(p.background)} · ${t('export.catalog.c.card')} ${hex(p.surface)} · ${t('export.catalog.c.text')} ${hex(p.text)} · ${t('export.catalog.c.primary')} ${hex(p.primary)} · ${t('export.catalog.c.accent')} ${hex(p.accent)}`,
    `- ${t('export.catalog.series')}: ${p.series.map(hex).join(' ')}`,
    `- ${t('export.catalog.fonts')}: ${s.typography.headingFamily}${s.typography.bodyFamily !== s.typography.headingFamily ? ` / ${s.typography.bodyFamily}` : ''}`,
    '',
  ];
}

/** .md con todos los estilos. `mine` = Mis estilos (van primero). */
export function styleCatalogMarkdown(catalog: readonly StyleTokens[], mine: readonly StyleTokens[], lang: Lang, meta: { appVersion: string; date: string }): string {
  const t = mk(lang);
  const all = [...mine, ...catalog];
  const L: string[] = [];
  L.push(`# ${t('export.catalog.title')}`, '');
  L.push(`> ${t('export.md.generated', { version: meta.appVersion, date: meta.date })}`, '');
  L.push(t('export.catalog.intro'), '');
  L.push(`**${t('export.catalog.count', { n: all.length, mine: mine.length })}**`, '');

  L.push(`## ${t('export.catalog.summary')}`, '');
  L.push(`| ${t('export.catalog.id')} | ${t('export.guide.name')} (ES / EN) | ${t('export.guide.family')} | ${t('export.catalog.mode')} | ${t('export.guide.uses')} |`);
  L.push('|---|---|---|---|---|');
  const row = (s: StyleTokens, own: boolean) =>
    `| \`${s.id}\`${own ? ' ★' : ''} | ${cell(s.name.es)} / ${cell(s.name.en)} | ${t(`family.${s.family}`)} | ${s.mode === 'dark' ? t('export.md.mode.dark') : t('export.md.mode.light')} | ${s.uses.map((u) => t(`use.${u}`)).join(', ')} |`;
  for (const s of mine) L.push(row(s, true));
  for (const s of catalog) L.push(row(s, false));
  L.push('');
  if (mine.length) L.push(`★ ${t('export.catalog.mineNote')}`, '');

  L.push(`## ${t('styles.mine.title')}`, '');
  if (mine.length === 0) L.push(`_${t('export.catalog.noMine')}_`, '');
  for (const s of mine) L.push(...details(s, lang, t, true));

  for (const f of FAMILY_ORDER) {
    const items = catalog.filter((s) => s.family === f);
    if (!items.length) continue;
    L.push(`## ${t(`family.${f}`)}`, '');
    for (const s of items) L.push(...details(s, lang, t, false));
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** Nombre de archivo sugerido. */
export const styleCatalogFileName = (lang: Lang): string => (lang === 'es' ? 'catalogo-de-estilos.md' : 'style-catalog.md');
