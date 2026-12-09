// Partes del plano .md que describen DATOS (T14): sección "Fuentes de datos", la línea "Datos:" de cada elemento y la
// tabla de valores de ejemplo (FALSOS). Puro y determinista; los textos salen del diccionario en el idioma del documento.
import type { ComponentElement, DataBinding, DataField, DataSource, Lang, MMDDocument } from '../types/document';
import { dataViewOf, seriesOf } from '../render/dataView';
import { effectivePattern } from './format';

type T = (key: string, vars?: Record<string, string | number>) => string;

const cell = (s: string) => s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
const fieldName = (f: Pick<DataField, 'name' | 'label'>) => (f.label && f.label.trim() ? f.label.trim() : f.name);

export const hasDataSources = (doc: MMDDocument): boolean => doc.dataSources.length > 0;
export const hasBinding = (e: { data?: DataBinding }): boolean => !!e.data;

const pluralWord = (w: string, lang: Lang): string => {
  if (lang === 'en') return /(s|x|z|ch|sh)$/i.test(w) ? `${w}es` : /[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
  if (/z$/i.test(w)) return `${w.slice(0, -1)}ces`;
  if (/[aeiouáéíóú]$/i.test(w)) return `${w}s`;
  if (/^mes$/i.test(w)) return `${w}es`;
  if (/^pa[ií]s$/i.test(w)) return 'países';
  return /s$/i.test(w) ? w : `${w}es`;
};

/** "una fila por venta" → "ventas"; "una fila por línea de factura" → "líneas de factura". null si no tiene esa forma. */
export function grainNoun(grain: string | undefined, lang: Lang): string | null {
  if (!grain) return null;
  const m = grain.trim().match(/^(?:una|un|uno|1|one|a|each)\s+(?:fila|registro|renglón|renglon|row|record)\s+(?:por|de cada|per|for each|by)\s+(.+?)[.\s]*$/i);
  if (!m) return null;
  const noun = m[1].trim().toLowerCase();
  const cut = noun.search(/\s(?:de|del|of)\s/);
  const first = cut > 0 ? noun.slice(0, cut) : noun;
  const rest = cut > 0 ? noun.slice(cut) : '';
  if (!/^\p{L}+$/u.test(first)) return noun;
  return `${pluralWord(first, lang)}${rest}`;
}

/** Una medida en palabras: "suma de Importe (MXN, $#,##0.00)"; "número de ventas"; "número de Cliente distintos". */
function measureText(m: DataBinding['measures'][number], src: DataSource | undefined, t: T, lang: Lang): string {
  const f = src?.fields.find((x) => x.name === m.field);
  const star = m.field === '*' || m.field === '';
  const what = star ? t('editor.data.rows') : f ? fieldName(f) : m.field;
  const noun = grainNoun(src?.grain, lang);
  let base = t(`editor.data.agg.${m.agg}.of`, { f: what });
  const countBits: string[] = [];
  if (m.agg === 'count') {
    if (noun) base = t('export.md.agg.count.grain', { what: noun });
    else {
      base = t('export.md.agg.count.rows');
      countBits.push(src?.grain?.trim() ? src.grain.trim().replace(/[.\s]+$/, '') : t('export.md.agg.count.records'));
    }
  } else if (m.agg === 'count-distinct') {
    base = t('export.md.agg.distinct', { f: what });
  }
  const eff = effectivePattern(f, { format: m.format, agg: m.agg });
  const bits: string[] = [...countBits];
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
  const meas = b.measures.map((m) => measureText(m, src, t, doc.lang));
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

// ---------------------------------------------------------------------------------------------
// «Contenido de ejemplo» coherente con los datos (T21): si el elemento tiene datos, el valor, las filas, las series y la
// leyenda salen del snapshot con el formato de la medida/columna (un solo formato), y no de las props de adorno.
// ---------------------------------------------------------------------------------------------
export interface ContentOverrides {
  /** Props que no se imprimen (p. ej. la variación de adorno). */
  drop: Set<string>;
  /** Props que se imprimen con otro texto (ya traducido). */
  replace: Map<string, string>;
  /** Props que no están en el elemento pero hay que imprimir (su valor no importa: se usa `replace`). */
  seed: string[];
}

const COMPARISON = /\bvs\.?\b|versus|contra|compar|anterior|previo|previous|prior|prev\b|cambio|change|crecim|growth|variaci|difer|delta|yoy|mom|%/i;
/** ¿El cálculo en texto describe una comparación (variación)? */
export const isComparison = (calc: string | undefined): boolean => !!calc && COMPARISON.test(calc);

/** Nombre visible de cada medida del elemento: nombre propio, si no el visible de la columna, si no el nombre exacto. */
export function measureNames(e: ComponentElement, doc: MMDDocument): string[] {
  const b = e.data;
  if (!b) return [];
  const src = doc.dataSources.find((s) => s.id === b.sourceId);
  return b.measures.map((m) => {
    if (m.label?.trim()) return m.label.trim();
    const f = src?.fields.find((x) => x.name === m.field);
    return f ? fieldName(f) : m.field === '*' || m.field === '' ? '#' : m.field;
  });
}

/** Columna de fecha de la fuente con la que se arma la minigráfica (la primera de tipo fecha / fecha y hora). */
export function sparkDateField(e: ComponentElement, doc: MMDDocument): DataField | null {
  const b = e.data;
  const src = b && doc.dataSources.find((s) => s.id === b.sourceId);
  if (!src) return null;
  return src.fields.find((f) => f.type === 'date' || f.type === 'datetime') ?? null;
}

export function contentOverrides(e: ComponentElement, doc: MMDDocument, lang: Lang, t: T): ContentOverrides | null {
  const b = e.data;
  if (!b) return null;
  const o: ContentOverrides = { drop: new Set(), replace: new Map(), seed: [] };
  const props = e.props ?? {};
  const view = dataViewOf(e, doc.dataSources, lang);
  const q = (v: string) => `"${v}"`;
  const plural = (key: string, n: number) => t(n === 1 ? `${key}.one` : key, { n });
  const names = view && view.nMeas > 0 ? view.cols.slice(view.nDim).map((c) => c.name) : measureNames(e, doc);

  if (e.componentType === 'kpi') {
    // valor: el del snapshot con el formato de la medida (si no hay snapshot, el de props como siempre)
    if (view && view.rows[0] && view.nMeas > 0) {
      o.replace.set('value', `${t('export.md.p.value')} ${q(view.fmt(view.nDim, view.rows[0][view.nDim]))}`);
      if (!('value' in props)) o.seed.push('value');
    }
    // variación: nunca la de adorno; solo si el cálculo en texto describe una comparación
    o.drop.add('delta');
    o.drop.add('deltaDirection');
    if (isComparison(b.calc)) {
      const gr = b.timeGrain ?? 'month';
      const per = t(`export.md.data.lastVs.${gr}`);
      o.replace.set('delta', t('export.md.data.delta', { calc: b.calc!.trim(), per }));
      o.drop.delete('delta');
      if (!('delta' in props)) o.seed.push('delta');
    }
    // minigráfica: de qué sale
    if (props.sparkline === true) {
      const df = sparkDateField(e, doc);
      if (df) {
        const gr = b.timeGrain ?? 'month';
        o.replace.set('sparkline', t('export.md.data.spark', { col: fieldName(df), grain: t(`editor.data.grain.${gr}`).toLowerCase() }));
      } else o.replace.set('sparkline', t('export.md.data.noSpark'));
    }
  }

  if (view && e.componentType === 'table') {
    if ('rows' in props || 'columns' in props) {
      o.replace.set('rows', `${plural('export.md.p.rowsN', view.rows.length)} × ${plural('export.md.p.colsN', view.cols.length)}`);
      o.drop.add('columns');
      if (!('rows' in props)) o.seed.push('rows');
    }
  } else if (view && ('series' in props || 'points' in props)) {
    const sd = e.componentType === 'chart-pie' || e.componentType === 'chart-donut' || e.componentType === 'chart-funnel' ? null : seriesOf(view);
    if (sd) {
      if ('series' in props) o.replace.set('series', plural('export.md.p.seriesN', sd.names.length));
      if ('points' in props) o.replace.set('points', plural('export.md.p.pointsPerSeries', sd.cats.length));
    } else if ('points' in props) {
      o.replace.set('points', plural('export.md.p.pointsN', view.rows.length));
    }
  }

  // leyenda: el nombre de cada serie
  if (props.showLegend === true) {
    let legend = names;
    if (view && e.componentType !== 'kpi') {
      const sd = e.componentType === 'chart-pie' || e.componentType === 'chart-donut' || e.componentType === 'chart-funnel' ? null : seriesOf(view);
      if (sd) legend = sd.names;
    }
    if (legend.length > 0) {
      const text = legend.map((n) => `«${n}»`).join(', ');
      o.replace.set('showLegend', `${t('export.md.p.showLegend')}: ${t('export.md.yes')} (${t(legend.length === 1 ? 'export.md.data.legendOne' : 'export.md.data.legendMany', { names: text })})`);
    }
  }
  return o;
}
