// Partes del plano .md que describen DATOS (T14): sección "Fuentes de datos", la línea "Datos:" de cada elemento y la
// tabla de valores de ejemplo (FALSOS). Puro y determinista; los textos salen del diccionario en el idioma del documento.
import type { ComponentElement, DataBinding, DataField, DataSource, Lang, MMDDocument } from '../types/document';
import { dataViewOf } from '../render/dataView';
import { effectivePattern } from './format';

type T = (key: string, vars?: Record<string, string | number>) => string;

const cell = (s: string) => s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
const fieldName = (f: Pick<DataField, 'name' | 'label'>) => (f.label && f.label.trim() ? f.label.trim() : f.name);

export const hasDataSources = (doc: MMDDocument): boolean => doc.dataSources.length > 0;
export const hasBinding = (e: { data?: DataBinding }): boolean => !!e.data;

/** Una medida en palabras: "suma de Importe (MXN, $#,##0.00)". */
function measureText(m: DataBinding['measures'][number], src: DataSource | undefined, t: T): string {
  const f = src?.fields.find((x) => x.name === m.field);
  const star = m.field === '*' || m.field === '';
  const what = star ? t('editor.data.rows') : f ? fieldName(f) : m.field;
  const base = t(`editor.data.agg.${m.agg}.of`, { f: what });
  const eff = effectivePattern(f, { format: m.format, agg: m.agg });
  const bits: string[] = [];
  if (f?.unit && m.agg !== 'count' && m.agg !== 'count-distinct') bits.push(f.unit);
  if (eff.pattern && !star) bits.push(eff.pattern);
  else if (m.agg === 'count' || m.agg === 'count-distinct') bits.push('#,##0');
  const alias = m.label && m.label.trim() && m.label.trim() !== what ? ` ${t('export.md.data.as', { name: m.label.trim() })}` : '';
  return `${base}${bits.length ? ` (${bits.join(', ')})` : ''}${alias}`;
}

/** "Datos: suma de Importe (MXN, $#,##0.00) por Fecha (mes) · fuente: Ventas · orden: … · top 5 · filtros: …". */
export function dataLine(e: ComponentElement, doc: MMDDocument, t: T): string | null {
  const b = e.data;
  if (!b) return null;
  const src = doc.dataSources.find((s) => s.id === b.sourceId);
  const parts: string[] = [];
  const meas = b.measures.map((m) => measureText(m, src, t));
  const dims = b.dimensions.map((d) => {
    const f = src?.fields.find((x) => x.name === d);
    const grain = b.timeGrain && f && (f.type === 'date' || f.type === 'datetime') ? ` (${t(`editor.data.grain.${b.timeGrain}`).toLowerCase()})` : '';
    return `${f ? fieldName(f) : d}${grain}`;
  });
  let main = meas.join(` ${t('export.md.data.and')} `);
  if (dims.length) main += `${main ? ' ' : ''}${t('editor.data.by')} ${dims.join(` ${t('export.md.data.and')} `)}`;
  if (main) parts.push(main);
  parts.push(src ? `${t('export.md.data.source')}: ${src.name}` : `${t('export.md.data.source')}: ${b.sourceId || '—'} ${t('export.md.data.missing')}`);
  if (b.calc?.trim()) parts.push(`${t('export.md.data.calc')}: ${b.calc.trim()}`);
  if (b.filters?.trim()) parts.push(`${t('export.md.data.filters')}: ${b.filters.trim()}`);
  if (b.sort?.trim()) parts.push(`${t('export.md.data.sort')}: ${b.sort.trim()}`);
  if (b.limit) parts.push(t('export.md.data.top', { n: b.limit }));
  if (b.note?.trim()) parts.push(`${t('export.md.data.note')}: ${b.note.trim().replace(/\r?\n/g, ' ')}`);
  return parts.join(' · ');
}

/** Tabla de valores de ejemplo (máx. 12 filas) con el formato de cada columna, o null si no hay snapshot. */
export function sampleLines(e: ComponentElement, doc: MMDDocument, lang: Lang, t: T, maxRows = 12): string[] | null {
  const b = e.data;
  const snap = b?.snapshot;
  if (!b || !snap) return null;
  const view = dataViewOf(e, doc.dataSources, lang);
  const out: string[] = [];
  const head = snap.synthetic ? t('export.md.data.sample.fake') : t('export.md.data.sample.real');
  out.push(`- ${head}${snap.stale ? ` ${t('export.md.data.stale')}` : ''}`);
  const cols = snap.columns;
  if (!view || cols.length === 0) {
    out.push(`  ${t('export.md.data.sample.empty')}`);
    return out;
  }
  out.push('');
  out.push(`  | ${cols.map((c) => cell(c === '*' ? (lang === 'en' ? 'Rows' : 'Filas') : c)).join(' | ')} |`);
  out.push(`  |${cols.map((_, i) => (i < view.nDim ? '---' : '---:')).join('|')}|`);
  const shown = view.rows.slice(0, maxRows);
  for (const r of shown) out.push(`  | ${r.map((v, i) => cell(view.fmt(i, v))).join(' | ')} |`);
  const more = view.total - shown.length;
  if (view.rows.length === 0) out.push(`  | ${cols.map(() => '').join(' | ')} |`);
  if (more > 0) out.push('', `  ${t('export.md.data.more', { n: more })}`);
  return out;
}

/** Sección "Fuentes de datos" (sin el título numerado: el título lo pone quien llama). `usedBy` = fuente → refs "E2, E3". */
export function sourcesSection(doc: MMDDocument, t: T, usedBy: Map<string, string[]>): string[] {
  const out: string[] = [];
  out.push(t('export.md.ds.intro'));
  for (const s of doc.dataSources) {
    out.push('');
    out.push(`### ${s.name} (\`${s.id}\`)`);
    out.push(`- ${t('export.md.ds.kind')}: ${t(`editor.dse.kind.${s.kind}`)}`);
    if (s.connection.trim()) out.push(`- ${t('export.md.ds.connection')}: ${s.connection.trim().replace(/\r?\n/g, ' ')}`);
    if (s.location?.trim()) out.push(`- ${t('export.md.ds.location')}: \`${s.location.trim()}\``);
    if (s.grain?.trim()) out.push(`- ${t('export.md.ds.grain')}: ${s.grain.trim()}`);
    if (s.refresh?.trim()) out.push(`- ${t('export.md.ds.refresh')}: ${s.refresh.trim()}`);
    if (s.rows !== undefined) out.push(`- ${t('export.md.ds.rows')}: ${s.rows}`);
    if (s.note.trim()) out.push(`- ${t('export.md.ds.note')}: ${s.note.trim().replace(/\r?\n/g, ' ')}`);
    const users = usedBy.get(s.id) ?? [];
    out.push(`- ${t('export.md.ds.usedBy')}: ${users.length ? users.join(', ') : t('export.md.ds.unused')}`);
    out.push('');
    if (s.fields.length === 0) {
      out.push(t('export.md.ds.noColumns'));
      continue;
    }
    out.push(`| ${t('export.md.ds.col.name')} | ${t('export.md.ds.col.label')} | ${t('export.md.ds.col.type')} | ${t('export.md.ds.col.format')} | ${t('export.md.ds.col.unit')} | ${t('export.md.ds.col.example')} | ${t('export.md.ds.col.desc')} |`);
    out.push('|---|---|---|---|---|---|---|');
    for (const f of s.fields) {
      out.push(`| \`${cell(f.name)}\` | ${cell(f.label ?? '')} | ${t(`editor.ftype.${f.type}`)} | ${f.format ? `\`${cell(f.format)}\`` : ''} | ${cell(f.unit ?? '')} | ${cell(f.example ?? '')} | ${cell(f.description ?? '')} |`);
    }
  }
  return out;
}
