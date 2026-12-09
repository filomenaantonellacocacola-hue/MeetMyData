// Detección de tipos y formatos por columna (moneda, %, miles, fechas, booleanos, ids). Puro.
import type { Cell, ColumnMeta } from './types';
import { formatPattern, isoDate } from './types';
import { excelSerialToIso } from './xlsx';

const NULL_WORDS = new Set(['', 'null', 'nan', 'n/a', '#n/a', '-', '--', 's/d', 'nd', '#valor!', '#div/0!', '#ref!']);
const BOOL_TRUE = new Set(['true', 'verdadero', 'si', 'sí', 'yes', 'y']);
const BOOL_FALSE = new Set(['false', 'falso', 'no', 'n']);

const MONTHS: Record<string, number> = {
  ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, sept: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12,
};

const ID_NAME = /(^|[\s_\-.])(id|folio|clave|codigo|código|code|sku|uuid|guid|ref|referencia|n[uú]mero de)([\s_\-.]|$)|^id|id$/i;
const DATE_NAME = /fecha|date|d[ií]a|periodo|per[ií]odo|mes\b|month|time/i;
const GEO_NAME = /^(estado|state|pa[ií]s|country|provincia|province|entidad)$/i;

export const cleanName = (s: string): string => s.replace(/^\uFEFF/, '').replace(/\s+/g, ' ').trim();

function norm(v: Cell): Cell {
  if (typeof v === 'string') {
    const t = v.trim();
    return NULL_WORDS.has(t.toLowerCase()) ? null : t;
  }
  if (typeof v === 'number' && !Number.isFinite(v)) return null;
  return v;
}

// ---- fechas ---------------------------------------------------------------------------------

interface DatePieces {
  a: number;
  b: number;
  y: number;
  time?: [number, number, number];
  shape: 'ymd' | 'abY' | 'text';
  sep: string;
  month?: number;
}

const RE_YMD = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?)?\s*(?:Z|[+-]\d{2}:?\d{2})?$/;
const RE_ABY = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{2}|\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const RE_TXT = /^(\d{1,2})[\s\-/](?:de\s+)?([a-záéíóú]{3,10})\.?[\s\-/,]+(?:de\s+)?(\d{2}|\d{4})$/i;

function pieces(s: string): DatePieces | null {
  let m = RE_YMD.exec(s);
  if (m) {
    const time: [number, number, number] | undefined = m[5] !== undefined ? [Number(m[5]), Number(m[6]), Number(m[7] ?? 0)] : undefined;
    return { a: Number(m[3]), b: Number(m[4]), y: Number(m[1]), time, shape: 'ymd', sep: m[2] };
  }
  m = RE_ABY.exec(s);
  if (m) {
    let y = Number(m[4]);
    if (m[4].length === 2) y += y < 70 ? 2000 : 1900;
    const time: [number, number, number] | undefined = m[5] !== undefined ? [Number(m[5]), Number(m[6]), Number(m[7] ?? 0)] : undefined;
    return { a: Number(m[1]), b: Number(m[3]), y, time, shape: 'abY', sep: m[2] };
  }
  m = RE_TXT.exec(s);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (!mon) return null;
    let y = Number(m[3]);
    if (m[3].length === 2) y += y < 70 ? 2000 : 1900;
    return { a: Number(m[1]), b: mon, y, shape: 'text', sep: ' ', month: mon };
  }
  return null;
}

function toIso(p: DatePieces, order: 'dmy' | 'mdy' | 'ymd'): string | null {
  const t = p.time;
  if (p.shape === 'ymd') return isoDate(p.y, p.a, p.b, t?.[0], t?.[1], t?.[2]);
  if (p.shape === 'text') return isoDate(p.y, p.month!, p.a, t?.[0], t?.[1], t?.[2]);
  return order === 'mdy' ? isoDate(p.y, p.a, p.b, t?.[0], t?.[1], t?.[2]) : isoDate(p.y, p.b, p.a, t?.[0], t?.[1], t?.[2]);
}

interface DateGuess {
  order: 'dmy' | 'mdy' | 'ymd';
  sep: string;
  hasTime: boolean;
  guessed: boolean;
  values: (string | null)[];
}

function detectDates(strs: (string | null)[]): DateGuess | null {
  const nonNull = strs.filter((s): s is string => s !== null);
  if (!nonNull.length) return null;
  const parsed = nonNull.map(pieces);
  const ok = parsed.filter((p): p is DatePieces => p !== null);
  if (ok.length / nonNull.length < 0.95) return null;
  let dmyEvidence = false;
  let mdyEvidence = false;
  for (const p of ok) if (p.shape === 'abY') (p.a > 12 ? (dmyEvidence = true) : p.b > 12 ? (mdyEvidence = true) : void 0);
  const shapes = new Set(ok.map((p) => p.shape));
  let order: 'dmy' | 'mdy' | 'ymd' = shapes.has('ymd') && shapes.size === 1 ? 'ymd' : 'dmy';
  let guessed = false;
  if (shapes.has('abY')) {
    if (mdyEvidence && !dmyEvidence) order = 'mdy';
    else if (!dmyEvidence && !mdyEvidence) guessed = true;
    else if (dmyEvidence && mdyEvidence) return null;
  } else if (shapes.has('text')) order = 'dmy';
  const sep = ok[0].sep;
  const hasTime = ok.some((p) => p.time);
  const values = strs.map((s) => {
    if (s === null) return null;
    const p = pieces(s);
    return p ? toIso(p, order) : null;
  });
  if (values.filter((v, i) => v === null && strs[i] !== null).length / nonNull.length > 0.05) return null;
  return { order, sep, hasTime, guessed, values };
}

// ---- números en texto -----------------------------------------------------------------------

interface NumShape {
  neg: boolean;
  core: string;
  pct: boolean;
  sym?: string;
  unit?: string;
}

function numShape(s: string): NumShape | null {
  let t = s.trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1).trim();
  }
  t = t.replace(/[\u2212\u2013]/g, '-');
  if (t.startsWith('-')) {
    neg = !neg;
    t = t.slice(1).trim();
  } else if (t.startsWith('+')) t = t.slice(1).trim();
  let pct = false;
  if (t.endsWith('%')) {
    pct = true;
    t = t.slice(0, -1).trim();
  }
  let sym: string | undefined;
  let unit: string | undefined;
  const tok = /(US\$|U\.S\.\$|USD|MXN|M\.?N\.?|EUR|\$|€|£)/gi;
  const found = t.match(tok);
  if (found) {
    for (const f of found) {
      const u = f.toUpperCase();
      if (u === '$' || u === 'US$') sym = sym ?? '$';
      else if (u === '€' || u === 'EUR') {
        sym = '€';
        unit = 'EUR';
      } else if (u === '£') sym = '£';
      if (u === 'USD' || u === 'US$' || u === 'U.S.$') unit = 'USD';
      if (u === 'MXN' || u === 'MN' || u === 'M.N.') unit = 'MXN';
    }
    t = t.replace(tok, '').trim();
    if (t.startsWith('-')) {
      neg = !neg;
      t = t.slice(1).trim();
    }
  }
  t = t.replace(/(?<=\d)[\s\u00a0\u202f'](?=\d{3}\b)/g, '');
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(t)) return null;
  return { neg, core: t, pct, sym, unit };
}

type Locale = 'en' | 'es';

function coreVote(core: string): { vote: Locale | 'amb' | 'none'; decimals: Record<Locale, number>; thousands: boolean } | null {
  const dec = (s: string) => s.length;
  if (/^\d+$/.test(core)) return { vote: 'none', decimals: { en: 0, es: 0 }, thousands: false };
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(core)) return { vote: 'en', decimals: { en: dec(core.split('.')[1]), es: 0 }, thousands: true };
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(core)) return { vote: 'es', decimals: { es: dec(core.split(',')[1]), en: 0 }, thousands: true };
  if (/^\d{1,3}(,\d{3}){2,}$/.test(core)) return { vote: 'en', decimals: { en: 0, es: 0 }, thousands: true };
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(core)) return { vote: 'es', decimals: { en: 0, es: 0 }, thousands: true };
  if (/^\d{1,3},\d{3}$/.test(core)) return { vote: 'amb', decimals: { en: 0, es: 3 }, thousands: true };
  if (/^\d{1,3}\.\d{3}$/.test(core)) return { vote: 'amb', decimals: { en: 3, es: 0 }, thousands: true };
  if (/^\d*\.\d+$/.test(core)) return { vote: 'en', decimals: { en: dec(core.split('.')[1]), es: 0 }, thousands: false };
  if (/^\d*,\d+$/.test(core)) return { vote: 'es', decimals: { es: dec(core.split(',')[1]), en: 0 }, thousands: false };
  return null;
}

function parseCore(core: string, loc: Locale): number {
  return loc === 'en' ? Number(core.replace(/,/g, '')) : Number(core.replace(/\./g, '').replace(',', '.'));
}

interface NumGuess {
  values: (number | null)[];
  locale: Locale;
  decimals: number;
  thousands: boolean;
  pctShare: number;
  sym?: string;
  unit?: string;
  symShare: number;
}

function detectNumbers(strs: (string | null)[]): NumGuess | null {
  const nonNull = strs.filter((s): s is string => s !== null);
  if (!nonNull.length) return null;
  const shapes = strs.map((s) => (s === null ? null : numShape(s)));
  const okCount = shapes.filter((s) => s !== null).length;
  if (okCount / nonNull.length < 0.95) return null;
  const votes = { en: 0, es: 0 };
  const info = shapes.map((s) => (s ? coreVote(s.core) : null));
  if (info.some((v, i) => shapes[i] && v === null)) {
    // alguna forma rara (p. ej. "1,2,3"): no es número
    if (info.filter((v, i) => shapes[i] && v === null).length / nonNull.length > 0.05) return null;
  }
  for (const v of info) if (v && (v.vote === 'en' || v.vote === 'es')) votes[v.vote]++;
  if (votes.en > 0 && votes.es > 0) return null;
  const locale: Locale = votes.es > 0 ? 'es' : 'en';
  let decimals = 0;
  let thousands = false;
  let pct = 0;
  let sym: string | undefined;
  let unit: string | undefined;
  let symCount = 0;
  const values = shapes.map((s, i) => {
    if (!s) return null;
    const inf = info[i];
    if (!inf) return null;
    decimals = Math.max(decimals, inf.decimals[locale]);
    const thou = inf.thousands && (inf.vote !== 'amb' || (locale === 'en' ? s.core.includes(',') : s.core.includes('.')));
    if (thou) thousands = true;
    if (s.pct) pct++;
    if (s.sym) {
      sym = sym ?? s.sym;
      symCount++;
    }
    unit = unit ?? s.unit;
    let n = parseCore(s.core, locale);
    if (!Number.isFinite(n)) return null;
    if (s.neg) n = -n;
    return n;
  });
  const pctShare = pct / nonNull.length;
  const vals = values.map((v, i) => (v !== null && shapes[i]?.pct && pctShare >= 0.5 ? v / 100 : v));
  if (pctShare >= 0.5) {
    // en % los decimales que se muestran son los del número tal como se escribió
    decimals = shapes.reduce<number>((a, s, i) => (s && info[i] ? Math.max(a, info[i]!.decimals[locale]) : a), 0);
  }
  return { values: vals, locale, decimals, thousands, pctShare, sym, unit, symShare: symCount / nonNull.length };
}

// ---- inferencia por columna -----------------------------------------------------------------

export interface InferResult {
  meta: ColumnMeta;
  values: Cell[];
}

const baseMeta = (name: string, type: ColumnMeta['type']): ColumnMeta => ({ name, type, decimals: 0, decimalSep: '.', thousandsSep: '' });

function countDecimals(n: number): number {
  if (Number.isInteger(n)) return 0;
  const s = String(n);
  if (s.includes('e')) return 6;
  return s.split('.')[1]?.length ?? 0;
}

function fromExcelFormat(code: string | undefined): { pct: boolean; cur?: string; unit?: string; decimals: number; thousands: boolean } {
  if (!code) return { pct: false, decimals: 0, thousands: false };
  const first = code.split(';')[0];
  const dec = /\.(0+)/.exec(first.replace(/"[^"]*"/g, ''))?.[1].length ?? 0;
  const cur = /[€]/.test(first) ? '€' : /\$/.test(first) ? '$' : /£/.test(first) ? '£' : undefined;
  const unit = /MXN/.test(first) ? 'MXN' : /USD/.test(first) ? 'USD' : /EUR/.test(first) ? 'EUR' : undefined;
  return { pct: first.includes('%'), cur, unit, decimals: dec, thousands: /#,##/.test(first) || /,\d{3}/.test(first) };
}

/** Interpreta una columna de celdas crudas: devuelve sus metadatos y los valores ya tipados. */
export function inferColumn(rawName: string, rawCells: Cell[], excelFmt?: string): InferResult {
  const name = cleanName(rawName) || 'columna';
  const cells = rawCells.map(norm);
  const nonNull = cells.filter((c): c is string | number | boolean => c !== null);
  const total = cells.length;
  if (!nonNull.length) return { meta: baseMeta(name, 'text'), values: cells };

  // booleanos
  if (nonNull.every((c) => typeof c === 'boolean')) return { meta: baseMeta(name, 'boolean'), values: cells };
  const distinctLower = [...new Set(nonNull.filter((c): c is string => typeof c === 'string').map((s) => s.toLowerCase()))];
  if (
    nonNull.every((c) => typeof c === 'string') &&
    distinctLower.length === 2 &&
    distinctLower.some((w) => BOOL_TRUE.has(w)) &&
    distinctLower.some((w) => BOOL_FALSE.has(w))
  ) {
    return { meta: baseMeta(name, 'boolean'), values: cells.map((c) => (c === null ? null : BOOL_TRUE.has(String(c).toLowerCase()))) };
  }

  // números nativos (xlsx / json)
  if (nonNull.every((c) => typeof c === 'number')) {
    const nums = cells as (number | null)[];
    const ints = nums.every((n) => n === null || Number.isInteger(n));
    // serie de fecha de Excel guardada como número en una columna "fecha"
    if (DATE_NAME.test(name) && ints && nums.every((n) => n === null || (n >= 20000 && n <= 80000))) {
      const meta = { ...baseMeta(name, 'date'), dateOrder: 'ymd' as const, dateSep: '-' };
      meta.format = formatPattern(meta);
      return { meta, values: nums.map((n) => (n === null ? null : excelSerialToIso(n))) };
    }
    const f = fromExcelFormat(excelFmt);
    const uniq = new Set(nums.filter((n) => n !== null)).size;
    if (ints && ID_NAME.test(name) && uniq / nonNull.length > 0.9 && !f.pct && !f.cur) {
      return { meta: baseMeta(name, 'id'), values: nums };
    }
    const type: ColumnMeta['type'] = f.pct ? 'percent' : f.cur ? 'currency' : ints && !(f.decimals > 0) ? 'integer' : 'number';
    const observed = nums.reduce<number>((a, n) => (n === null ? a : Math.max(a, countDecimals(n))), 0);
    const decimals = f.pct ? f.decimals : excelFmt ? f.decimals : Math.min(observed, 6);
    const maxAbs = nums.reduce<number>((a, n) => Math.max(a, Math.abs(n ?? 0)), 0);
    const meta: ColumnMeta = {
      ...baseMeta(name, type),
      decimals: type === 'integer' ? 0 : decimals,
      thousandsSep: f.thousands || (!excelFmt && maxAbs >= 10000 && type !== 'percent') ? ',' : '',
      currencySymbol: f.cur,
      unit: f.unit,
    };
    meta.format = formatPattern(meta);
    return { meta, values: nums };
  }

  // textos (o mezcla): todo a texto
  const strs = cells.map((c) => (c === null ? null : String(c)));
  const dates = detectDates(strs);
  if (dates) {
    const meta: ColumnMeta = { ...baseMeta(name, dates.hasTime ? 'datetime' : 'date'), dateOrder: dates.order, dateSep: dates.sep, hasTime: dates.hasTime, dateOrderGuessed: dates.guessed || undefined };
    meta.format = formatPattern(meta);
    return { meta, values: dates.values };
  }
  const nums = detectNumbers(strs);
  if (nums) {
    const vals = nums.values;
    const ints = vals.every((v) => v === null || Number.isInteger(v));
    const uniq = new Set(vals.filter((v) => v !== null)).size;
    const nn = vals.filter((v) => v !== null).length;
    if (!nums.pctShare && !nums.sym && nums.decimals === 0 && ints && ID_NAME.test(name) && uniq / Math.max(1, nn) > 0.9) {
      return { meta: baseMeta(name, 'id'), values: strs };
    }
    // un código con ceros a la izquierda ("00123") es texto, no número
    if (strs.some((s) => s !== null && /^0\d+$/.test(s))) return categorical(name, strs, total);
    const isPct = nums.pctShare >= 0.5;
    const isCur = !isPct && (nums.symShare >= 0.5 || (!!nums.unit && !!nums.sym));
    const type: ColumnMeta['type'] = isPct ? 'percent' : isCur ? 'currency' : ints && nums.decimals === 0 ? 'integer' : 'number';
    const meta: ColumnMeta = {
      ...baseMeta(name, type),
      decimals: nums.decimals,
      decimalSep: nums.locale === 'es' ? ',' : '.',
      thousandsSep: nums.thousands ? (nums.locale === 'es' ? '.' : ',') : '',
      currencySymbol: isCur ? (nums.sym ?? '$') : undefined,
      unit: nums.unit,
    };
    meta.format = formatPattern(meta);
    return { meta, values: vals };
  }
  return categorical(name, strs, total);
}

function categorical(name: string, strs: (string | null)[], total: number): InferResult {
  const nonNull = strs.filter((s): s is string => s !== null);
  const distinct = new Set(nonNull).size;
  const ratio = distinct / Math.max(1, nonNull.length);
  const avgLen = nonNull.reduce((a, s) => a + s.length, 0) / Math.max(1, nonNull.length);
  let type: ColumnMeta['type'];
  if (GEO_NAME.test(name) && distinct <= 300) type = 'geo';
  else if (ID_NAME.test(name) && ratio > 0.5) type = 'id';
  else if (distinct <= 200 && (ratio <= 0.5 || total <= 20)) type = 'category';
  else if (ratio > 0.9 && avgLen <= 24 && /^[\w\-./#]+$/.test(nonNull[0] ?? '') && distinct > 200) type = 'id';
  else if (avgLen > 40 || ratio > 0.5) type = 'text';
  else type = 'category';
  return { meta: baseMeta(name, type), values: strs };
}

/** Fecha suelta (filtros): texto → ISO, con el orden de la columna para dd/mm vs mm/dd. */
export function parseDateLoose(s: string, order: 'dmy' | 'mdy' | 'ymd'): string | null {
  const p = pieces(s.trim());
  return p ? toIso(p, order) : null;
}
