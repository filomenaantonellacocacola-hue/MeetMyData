// Tipos del motor de datos y utilidades de fecha/formato. Puro (sin disco).
import type { DataFieldType } from '../../../src/types/document';

export type Cell = string | number | boolean | null;

export interface ColumnMeta {
  name: string;
  type: DataFieldType;
  /** Patrón de presentación para el .mmd: "$#,##0.00", "0.0%", "dd/mm/yyyy", "#,##0". */
  format?: string;
  /** Moneda o unidad: "MXN", "USD". */
  unit?: string;
  /** Decimales que se muestran (números, moneda y % — en % son los del número mostrado). */
  decimals: number;
  decimalSep: '.' | ',';
  thousandsSep: '' | ',' | '.';
  currencySymbol?: string;
  /** Fechas: orden del texto original. */
  dateOrder?: 'dmy' | 'mdy' | 'ymd';
  dateSep?: string;
  hasTime?: boolean;
  /** Fechas ambiguas (dd/mm vs mm/dd) sin evidencia: se asumió el orden de `dateOrder`. */
  dateOrderGuessed?: boolean;
  /** La columna se llama como un importe y tiene 2 decimales: se muestra como moneda (ver suggest.ts). */
  suggestedCurrency?: boolean;
}

export interface TableNote {
  code: 'headerRow' | 'sheetAuto' | 'sheets';
  es: string;
  en: string;
}

export interface Table {
  kind: 'csv' | 'excel' | 'json';
  sheets?: string[];
  sheet?: string;
  /** Excel con varias hojas: filas y columnas con datos de cada una (para elegir cuál usar). */
  sheetsInfo?: { name: string; rows: number; columns: number }[];
  /** Fila (1 = la primera de la hoja/archivo) donde se encontraron los encabezados, si no fue la primera. */
  headerRow?: number;
  /** Avisos de lectura: dónde estaban los encabezados, qué hoja se eligió. */
  notes?: TableNote[];
  columns: ColumnMeta[];
  /** Valores ya interpretados: números (el % como fracción), fechas ISO, booleanos, textos. */
  rows: Cell[][];
  /** Número de filas del archivo (puede ser mayor que rows.length si se recortó). */
  totalRows: number;
  truncated?: boolean;
  encoding?: string;
  delimiter?: string;
}

export const NUMERIC_TYPES: DataFieldType[] = ['number', 'integer', 'currency', 'percent'];
export const isNumericType = (t: DataFieldType): boolean => NUMERIC_TYPES.includes(t);
export const isDateType = (t: DataFieldType): boolean => t === 'date' || t === 'datetime';
export const isCategoricalType = (t: DataFieldType): boolean => t === 'category' || t === 'text' || t === 'id' || t === 'geo';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export { pad };

export const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function isoDate(y: number, m: number, d: number, hh?: number, mm?: number, ss?: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m) || y < 1 || y > 9999) return null;
  const day = `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
  if (hh === undefined) return day;
  if (hh > 23 || (mm ?? 0) > 59 || (ss ?? 0) > 59) return null;
  return `${day}T${pad(hh)}:${pad(mm ?? 0)}:${pad(ss ?? 0)}`;
}

/** Semana ISO 8601: devuelve [año ISO, semana]. */
export function isoWeek(y: number, m: number, d: number): [number, number] {
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  return [date.getUTCFullYear(), Math.ceil(((date.getTime() - yearStart) / 86400000 + 1) / 7)];
}

export type TimeGrainName = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** ISO ('YYYY-MM-DD…') → cubeta del periodo: día YYYY-MM-DD, semana YYYY-Www, mes YYYY-MM, trimestre YYYY-Qn, año YYYY. */
export function bucketDate(iso: string, grain: TimeGrainName): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  switch (grain) {
    case 'day':
      return iso.slice(0, 10);
    case 'week': {
      const [wy, w] = isoWeek(y, m, d);
      return `${pad(wy, 4)}-W${pad(w)}`;
    }
    case 'month':
      return iso.slice(0, 7);
    case 'quarter':
      return `${pad(y, 4)}-Q${Math.ceil(m / 3)}`;
    case 'year':
      return pad(y, 4);
  }
}

// ---- formato de valores (para ejemplos, KPIs y textos) --------------------------------------------

function group(intPart: string, sep: string): string {
  if (!sep) return intPart;
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

export function formatNumber(v: number, col: Pick<ColumnMeta, 'decimals' | 'decimalSep' | 'thousandsSep' | 'type' | 'currencySymbol'>): string {
  const pct = col.type === 'percent';
  const x = pct ? v * 100 : v;
  const neg = x < 0;
  const fixed = Math.abs(x).toFixed(col.decimals);
  const [ip, fp] = fixed.split('.');
  const body = group(ip, col.thousandsSep) + (fp ? col.decimalSep + fp : '');
  const sym = col.type === 'currency' ? (col.currencySymbol ?? '$') : '';
  return `${neg ? '-' : ''}${sym}${body}${pct ? '%' : ''}`;
}

export function formatDate(iso: string, col: Pick<ColumnMeta, 'dateOrder' | 'dateSep' | 'hasTime'>): string {
  const [dayPart, timePart] = iso.split('T');
  const [y, m, d] = dayPart.split('-');
  const sep = col.dateSep ?? (col.dateOrder === 'ymd' ? '-' : '/');
  let out: string;
  if (col.dateOrder === 'mdy') out = [m, d, y].join(sep);
  else if (col.dateOrder === 'dmy') out = [d, m, y].join(sep);
  else out = [y, m, d].join(sep);
  if (timePart && col.hasTime) out += ' ' + timePart.slice(0, 5);
  return out;
}

export function formatValue(v: Cell, col: ColumnMeta): string {
  if (v === null || v === undefined) return '';
  if (isNumericType(col.type) && typeof v === 'number') return formatNumber(v, col);
  if (isDateType(col.type) && typeof v === 'string') return formatDate(v, col);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}

/** Patrón de presentación (estilo Excel) de una columna. */
export function formatPattern(col: Pick<ColumnMeta, 'type' | 'decimals' | 'decimalSep' | 'thousandsSep' | 'currencySymbol' | 'dateOrder' | 'dateSep' | 'hasTime'>): string | undefined {
  if (isNumericType(col.type)) {
    const th = col.thousandsSep ? `#${col.thousandsSep}##0` : '0';
    const dec = col.decimals > 0 ? col.decimalSep + '0'.repeat(col.decimals) : '';
    if (col.type === 'percent') return `0${dec}%`;
    return `${col.type === 'currency' ? (col.currencySymbol ?? '$') : ''}${th}${dec}`;
  }
  if (isDateType(col.type)) {
    const sep = col.dateSep ?? (col.dateOrder === 'ymd' ? '-' : '/');
    const base = col.dateOrder === 'mdy' ? ['mm', 'dd', 'yyyy'] : col.dateOrder === 'dmy' ? ['dd', 'mm', 'yyyy'] : ['yyyy', 'mm', 'dd'];
    return base.join(sep) + (col.hasTime ? ' hh:mm' : '');
  }
  return undefined;
}
