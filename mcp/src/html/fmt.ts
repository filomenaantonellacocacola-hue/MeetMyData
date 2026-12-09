// T18 · Formato de valores y textos del HTML final (puro; se usa en Node y en el navegador).
import type { Lang, TimeGrain } from '../../../src/types/document';
import type { Cell } from '../data/types';
import type { ColumnMeta } from '../data/types';
import { formatPattern, isDateType, isNumericType } from '../data/types';
// Un solo formateador para app y HTML: el de src/export/format.ts (patrones tipo Excel, lo mismo que dibuja la app y que sale en el .md).
import { buildNumberPattern, formatDate as formatDatePattern, formatNumber as formatNumberPattern, parseNumberPattern } from '../../../src/export/format';
import type { ColFmt } from './model';

/** Número con el patrón de la columna (o de la medida). `decimals` fuerza otro número de decimales (ejes, etiquetas chicas). */
export function numFmt(v: number, m: ColumnMeta, decimals?: number, lang: Lang = 'es'): string {
  let pat = m.format ?? formatPattern(m);
  if (decimals !== undefined && pat) {
    const p = parseNumberPattern(pat);
    if (p) pat = buildNumberPattern({ ...p, decimals });
  }
  return formatNumberPattern(v, pat, { lang, type: m.type, unit: m.unit });
}

const dateFmt = (v: string, m: ColumnMeta, lang: Lang): string => formatDatePattern(v, m.format ?? formatPattern(m), lang);

export const esc = (s: unknown): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Texto para un atributo data-tip (los saltos de línea se conservan). */
export const attr = (s: string): string => esc(s).replace(/\n/g, '&#10;');

export const r2 = (n: number): number => Math.round(n * 100) / 100;
export const f2 = (n: number): string => String(r2(n));

const STR: Record<string, [string, string]> = {
  noData: ['Sin datos enlazados', 'No data linked'],
  noRows: ['Sin datos para este filtro', 'No data for this filter'],
  all: ['Todos', 'All'],
  from: ['Desde', 'From'],
  to: ['Hasta', 'To'],
  total: ['Total', 'Total'],
  others: ['Otros', 'Others'],
  yes: ['Sí', 'Yes'],
  no: ['No', 'No'],
  search: ['Buscar…', 'Search…'],
  showing: ['Mostrando {n} de {m} filas', 'Showing {n} of {m} rows'],
  madeWith: ['Hecho con Meet my data', 'Made with Meet my data'],
  dataAt: ['datos al {d}', 'data as of {d}'],
  filtersOff: ['Filtros solo visuales: los datos son demasiado grandes para incrustarlos', 'Visual-only filters: the data is too large to embed'],
  low: ['Bajo', 'Low'],
  high: ['Alto', 'High'],
  sortBy: ['Ordenar por {c}', 'Sort by {c}'],
  pageNav: ['Páginas', 'Pages'],
  skip: ['Ir al contenido', 'Skip to content'],
};

export function tx(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const pair = STR[key];
  let s = pair ? pair[lang === 'en' ? 1 : 0] : key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

/** Ancho aproximado de un texto (px) para decidir recortes y márgenes sin medir. */
export const textW = (s: string, size: number, mono = false): number => s.length * size * (mono ? 0.6 : 0.55);

export function clip(s: string, max: number): string {
  const chars = [...s];
  return chars.length > max ? chars.slice(0, Math.max(1, max - 1)).join('').trimEnd() + '…' : s;
}

const MONTHS: Record<Lang, string[]> = {
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

/** "2025-07" → "jul 2025"; short: "jul 25". */
export function periodLabel(v: string, grain: TimeGrain, lang: Lang, short = false): string {
  if (grain === 'month') {
    const y = v.slice(0, 4);
    const m = Number(v.slice(5, 7));
    if (!m) return v;
    return `${MONTHS[lang][m - 1]} ${short ? y.slice(2) : y}`;
  }
  if (grain === 'quarter') {
    const m = /^(\d{4})-Q(\d)$/.exec(v);
    if (!m) return v;
    return `${lang === 'en' ? 'Q' : 'T'}${m[2]} ${short ? m[1].slice(2) : m[1]}`;
  }
  if (grain === 'week') {
    const m = /^(\d{4})-W(\d{2})$/.exec(v);
    if (!m) return v;
    return `${lang === 'en' ? 'W' : 'S'}${Number(m[2])} ${short ? m[1].slice(2) : m[1]}`;
  }
  return v;
}

/** Valor de una celda tal como se ve en pantalla (formato de su columna). */
export function fmtCell(v: Cell, f: ColFmt | undefined, lang: Lang, short = false): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return tx(lang, v ? 'yes' : 'no');
  if (!f) return String(v);
  const m = f.meta;
  if (typeof v === 'number') return isNumericType(m.type) ? numFmt(v, m, undefined, lang) : String(v);
  if (f.role === 'dim' && f.grain && isDateType(m.type)) {
    if (f.grain === 'day') return dateFmt(v, m, lang);
    if (f.grain === 'year') return v;
    return periodLabel(v, f.grain, lang, short);
  }
  if (isDateType(m.type) && /^\d{4}-\d{2}-\d{2}/.test(v)) return dateFmt(v, m, lang);
  return v;
}

/** 1 234 567 → "1.2 M" (con símbolo de moneda; los porcentajes no se compactan). */
export function compact(v: number, f: ColFmt | undefined, tight = false): string {
  if (v === 0) return '0';
  const m = f?.meta;
  const sep = m?.decimalSep ?? '.';
  const sym = m && m.type === 'currency' ? (m.currencySymbol ?? '$') : '';
  const a = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  const sp = tight ? '' : ' ';
  if (m && m.type === 'percent') return numFmt(v, m, a * 100 < 10 ? 1 : 0);
  const num = (x: number): string => {
    const t = x >= 1000 ? x.toFixed(0) : x.toFixed(1);
    return t.replace(/\.0$/, '').replace('.', sep);
  };
  if (a >= 1e12) return `${sign}${sym}${num(a / 1e12)}${sp}T`;
  if (a >= 1e9) return `${sign}${sym}${num(a / 1e9)}${sp}B`;
  if (a >= 1e6) return `${sign}${sym}${num(a / 1e6)}${sp}M`;
  if (a >= 1e4 || (tight && a >= 1e3)) return `${sign}${sym}${num(a / 1e3)}${sp}K`;
  return m ? numFmt(v, m, a >= 100 ? 0 : Math.min(m.decimals, 2)) : String(r2(v));
}

/** Escala "bonita" para ejes: devuelve los valores de las marcas. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo)) {
    if (hi === 0 && lo === 0) return [0, 1];
    hi = hi + Math.abs(hi || 1) * 0.5;
  }
  const raw = (hi - lo) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.floor(lo / step + 1e-9) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.999 && out.length < 12; v += step) out.push(Math.round((v / step) * 1e6) / 1e6 * step);
  return out;
}
