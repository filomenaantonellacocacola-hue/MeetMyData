// Formato de valores (PURO, sin React ni store): números, moneda, porcentajes y fechas con patrones tipo Excel
// ("$#,##0.00", "0.0%", "#.##0,00", "dd/mm/yyyy"), en el idioma del documento. Lo usan los moldes de la app
// (src/render), el .md exportado (src/export/markdown.ts) y, a futuro, el MCP / HTML final. DUEÑA: Astra (T14).
import type { DataField, Lang, TimeGrain } from '../types/document';

// ------------------------------------------------------------------------------------------ números
export interface NumPattern {
  prefix: string;
  suffix: string;
  /** Separador de miles ('' = sin separar). */
  thousands: string;
  decimal: string;
  decimals: number;
  /** El patrón lleva "%": el valor es una fracción (0.153 → 15.3%). */
  pct: boolean;
}

const CORE = /[#0](?:[#0.,]*[#0])?/;

/** Interpreta un patrón numérico. Devuelve null si no tiene ningún "#" o "0". */
export function parseNumberPattern(pattern: string): NumPattern | null {
  const m = CORE.exec(pattern);
  if (!m) return null;
  const core = m[0];
  const prefix = pattern.slice(0, m.index);
  const suffix = pattern.slice(m.index + core.length);
  const pct = prefix.includes('%') || suffix.includes('%'); // el "%" se imprime donde el patrón lo puso
  const dots = (core.match(/\./g) ?? []).length;
  const commas = (core.match(/,/g) ?? []).length;
  let thousands = '';
  let decimal = '.';
  let decimals = 0;
  const after = (idx: number) => core.length - idx - 1;
  if (dots && commas) {
    const last = Math.max(core.lastIndexOf('.'), core.lastIndexOf(','));
    decimal = core[last];
    thousands = decimal === '.' ? ',' : '.';
    decimals = after(last);
  } else if (dots || commas) {
    const ch = dots ? '.' : ',';
    const count = dots || commas;
    const last = core.lastIndexOf(ch);
    const len = after(last);
    const before = core.slice(0, last);
    if (count > 1) {
      thousands = ch; // 1.234.567 → miles
    } else if (len === 3 && before.includes('#')) {
      thousands = ch; // "#,##0" / "#.##0": miles, sin decimales
    } else {
      decimal = ch; // "0.0" / "0,00" / "#.##": decimales
      decimals = len;
    }
  }
  return { prefix, suffix, thousands, decimal, decimals, pct };
}

export function buildNumberPattern(p: NumPattern): string {
  const th = p.thousands ? `#${p.thousands}##0` : '0';
  return `${p.prefix}${th}${p.decimals > 0 ? p.decimal + '0'.repeat(p.decimals) : ''}${p.suffix}`;
}

const group = (int: string, sep: string) => (sep ? int.replace(/\B(?=(\d{3})+(?!\d))/g, sep) : int);

/** Convierte un número con un patrón ya interpretado. */
export function applyNumberPattern(v: number, p: NumPattern): string {
  if (!Number.isFinite(v)) return '';
  const x = p.pct ? v * 100 : v;
  const fixed = Math.abs(x).toFixed(Math.min(20, Math.max(0, p.decimals)));
  const [ip, fp] = fixed.split('.');
  const body = group(ip, p.thousands) + (fp ? p.decimal + fp : '');
  const neg = x < 0 && Number(fixed) !== 0;
  return `${neg ? '-' : ''}${p.prefix}${body}${p.suffix}`;
}

export interface FormatOpts {
  lang?: Lang;
  /** Tipo de la columna (cuando no hay patrón). */
  type?: DataField['type'];
  /** Unidad o moneda ("MXN", "kg"). */
  unit?: string;
}

const CURRENCY_SYMBOL: Record<string, string> = { MXN: '$', USD: '$', ARS: '$', CLP: '$', COP: '$', EUR: '€', GBP: '£', JPY: '¥', BRL: 'R$' };

/** Patrón por omisión de un tipo (cuando la columna no trae `format`). */
export function defaultNumberPattern(type: DataField['type'] | undefined, unit?: string): NumPattern {
  const base: NumPattern = { prefix: '', suffix: '', thousands: ',', decimal: '.', decimals: 0, pct: false };
  switch (type) {
    case 'currency': {
      const sym = unit ? CURRENCY_SYMBOL[unit.toUpperCase()] : '$';
      return { ...base, prefix: sym ?? '$', suffix: unit && !sym ? ` ${unit}` : '', decimals: 2 };
    }
    case 'percent':
      return { ...base, suffix: '%', decimals: 1, pct: true, thousands: '' };
    case 'integer':
    case 'id':
      return { ...base, thousands: type === 'id' ? '' : ',' };
    case 'number':
      return { ...base, decimals: 2 };
    default:
      return { ...base, decimals: 2 };
  }
}

/** Número con patrón ("$#,##0.00") o, sin patrón, con el formato por omisión del tipo. */
export function formatNumber(value: number | null | undefined, pattern?: string, o: FormatOpts = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  const parsed = pattern ? parseNumberPattern(pattern) : null;
  const p = parsed ?? defaultNumberPattern(o.type, o.unit);
  const out = applyNumberPattern(value, p);
  // unidad que no es moneda (kg, piezas) cuando el patrón no la trae
  if (o.unit && !CURRENCY_SYMBOL[o.unit.toUpperCase()] && o.type !== 'currency' && !p.suffix && !p.prefix && o.type !== 'percent') return `${out} ${o.unit}`;
  return out;
}

/** 48 871 923 → "48.9M" (con el prefijo/sufijo y los separadores del patrón). Para ejes y etiquetas chicas. */
export function compactNumber(value: number | null | undefined, pattern?: string, o: FormatOpts = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  const p = (pattern ? parseNumberPattern(pattern) : null) ?? defaultNumberPattern(o.type, o.unit);
  const x = p.pct ? value * 100 : value;
  const a = Math.abs(x);
  const [letter, div] = a >= 1e9 ? ['B', 1e9] : a >= 1e6 ? ['M', 1e6] : a >= 1e3 ? ['K', 1e3] : ['', 1];
  const scaled = x / (div as number);
  const maxDec = letter ? 1 : Math.min(2, p.decimals);
  let body = Math.abs(scaled).toFixed(maxDec);
  if (body.includes('.')) body = body.replace(/0+$/, '').replace(/\.$/, '');
  const [ip, fp] = body.split('.');
  const neg = scaled < 0 && Number(body) !== 0;
  const num = ip + (fp ? p.decimal + fp : '');
  return `${neg ? '-' : ''}${p.prefix}${num}${letter}${p.suffix}`;
}

// ------------------------------------------------------------------------------------------- fechas
const MONTHS: Record<Lang, string[]> = {
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
const MONTHS_SHORT: Record<Lang, string[]> = {
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

export interface DateParts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mi: number;
  ss: number;
  hasTime: boolean;
}

/** Lee "2026-03-05", "2026-03-05T14:30:00", "2026-03-05 14:30" (ISO). Devuelve null si no es una fecha completa. */
export function parseIsoDate(s: string): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s.trim());
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d, hh: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, ss: m[6] ? +m[6] : 0, hasTime: m[4] !== undefined };
}

const p2 = (n: number) => String(n).padStart(2, '0');

/** Fecha con patrón tipo Excel: dd, d, mm, m, mmm, mmmm, yyyy, yy, hh, h, ss (mm junto a hh o ss = minutos). */
export function formatDate(value: string | null | undefined, pattern?: string, lang: Lang = 'es'): string {
  if (!value) return '';
  const dt = parseIsoDate(value);
  if (!dt) return String(value);
  const pat = pattern && /[dmyhs]/i.test(pattern) ? pattern : lang === 'en' ? 'mm/dd/yyyy' : 'dd/mm/yyyy';
  const re = /"[^"]*"|yyyy|yy|mmmm|mmm|mm|m|dd|d|hh|h|ss|s|AM\/PM|am\/pm/g;
  const toks: { t: string; i: number }[] = [];
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(pat))) toks.push({ t: mm[0], i: mm.index });
  let out = '';
  let pos = 0;
  const ampm = /AM\/PM/i.test(pat);
  toks.forEach((tk, k) => {
    out += pat.slice(pos, tk.i);
    pos = tk.i + tk.t.length;
    const prev = toks[k - 1]?.t;
    const next = toks[k + 1]?.t;
    const minutes = (tk.t === 'mm' || tk.t === 'm') && (prev === 'hh' || prev === 'h' || next === 'ss' || next === 's');
    switch (tk.t) {
      case 'yyyy': out += String(dt.y).padStart(4, '0'); break;
      case 'yy': out += p2(dt.y % 100); break;
      case 'mmmm': out += MONTHS[lang][dt.m - 1]; break;
      case 'mmm': out += MONTHS_SHORT[lang][dt.m - 1]; break;
      case 'mm': out += minutes ? p2(dt.mi) : p2(dt.m); break;
      case 'm': out += minutes ? String(dt.mi) : String(dt.m); break;
      case 'dd': out += p2(dt.d); break;
      case 'd': out += String(dt.d); break;
      case 'hh': out += p2(ampm ? dt.hh % 12 || 12 : dt.hh); break;
      case 'h': out += String(ampm ? dt.hh % 12 || 12 : dt.hh); break;
      case 'ss': out += p2(dt.ss); break;
      case 's': out += String(dt.ss); break;
      default: out += tk.t.startsWith('"') ? tk.t.slice(1, -1) : dt.hh >= 12 ? 'PM' : 'AM';
    }
  });
  return out + pat.slice(pos);
}

/** Periodo ya agrupado por el MCP ("2026-03", "2026-Q1", "2026-W07", "2026") → texto corto del idioma. null si no lo es. */
export function formatPeriod(value: string, lang: Lang = 'es'): string | null {
  let m = /^(\d{4})-(\d{2})$/.exec(value);
  if (m && +m[2] >= 1 && +m[2] <= 12) return `${MONTHS_SHORT[lang][+m[2] - 1]} ${m[1]}`;
  m = /^(\d{4})-Q([1-4])$/.exec(value);
  if (m) return `${lang === 'es' ? 'T' : 'Q'}${m[2]} ${m[1]}`;
  m = /^(\d{4})-W(\d{2})$/.exec(value);
  if (m) return `${lang === 'es' ? 'S' : 'W'}${+m[2]} ${m[1]}`;
  return null;
}

/** Valor de una columna de fecha: periodo agrupado, fecha completa con el patrón, o el texto tal cual. */
export function formatTemporal(value: string | number | null | undefined, pattern?: string, lang: Lang = 'es', grain?: TimeGrain): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (grain && grain !== 'day') return formatPeriod(s, lang) ?? s;
  const per = /^\d{4}-(?:\d{2}|Q\d|W\d{2})$/.test(s) ? formatPeriod(s, lang) : null;
  if (per) return per;
  return formatDate(s, pattern, lang);
}

// -------------------------------------------------------------------------------- valor de una columna
export interface ValueOpts {
  lang?: Lang;
  /** Formato propio de la medida (manda sobre el de la columna). */
  format?: string;
  /** Cálculo de la medida: count / count-distinct dan enteros; avg de enteros da decimales. */
  agg?: string;
  grain?: TimeGrain;
}

/** Formato efectivo de una columna para un valor numérico (resuelve count/avg/format propio). */
export function effectivePattern(field: Pick<DataField, 'type' | 'format' | 'unit'> | undefined, o: ValueOpts = {}): { pattern?: string; type?: DataField['type']; unit?: string } {
  const type = field?.type;
  if (o.format) return { pattern: o.format, type, unit: field?.unit };
  const base = field?.format ? parseNumberPattern(field.format) : null;
  if (o.agg === 'count' || o.agg === 'count-distinct') {
    return { pattern: buildNumberPattern({ prefix: '', suffix: '', thousands: base?.thousands ?? ',', decimal: base?.decimal ?? '.', decimals: 0, pct: false }), type: 'integer' };
  }
  if (o.agg === 'avg' && (type === 'integer' || (base && base.decimals === 0 && !base.pct))) {
    const b = base ?? defaultNumberPattern(type, field?.unit);
    return { pattern: buildNumberPattern({ ...b, decimals: 2 }), type: 'number', unit: field?.unit };
  }
  return { pattern: field?.format, type, unit: field?.unit };
}

/** Un valor de la tabla de ejemplo, con el formato de su columna y el idioma del documento. */
export function formatValue(value: string | number | boolean | null | undefined, field: Pick<DataField, 'type' | 'format' | 'unit'> | undefined, o: ValueOpts = {}): string {
  const lang = o.lang ?? 'es';
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? (lang === 'es' ? 'Sí' : 'Yes') : 'No';
  const t = field?.type;
  if (typeof value === 'number') {
    const e = effectivePattern(field, o);
    if (t === 'date' || t === 'datetime') return String(value);
    return formatNumber(value, e.pattern, { lang, type: e.type, unit: e.unit });
  }
  if (t === 'date' || t === 'datetime') return formatTemporal(value, o.format ?? field?.format, lang, o.grain);
  if (t === 'time') return String(value);
  if (t === 'boolean') return /^(true|1|si|sí|yes)$/i.test(value) ? (lang === 'es' ? 'Sí' : 'Yes') : /^(false|0|no)$/i.test(value) ? 'No' : value;
  if (!t && /^\d{4}-(?:\d{2}|Q\d|W\d{2})/.test(value) && o.grain) return formatTemporal(value, undefined, lang, o.grain);
  return value;
}
