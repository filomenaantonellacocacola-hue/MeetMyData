// profile_data: resumen de un archivo de datos (tipos, formatos, estadísticas, tendencias mensuales, muestra).
import type { Cell, ColumnMeta, Table } from './types';
import { formatValue, isCategoricalType, isDateType, isNumericType } from './types';
import { loadTable } from './load';
import { suggestCurrency } from './suggest';
import { resolveUserPath } from '../paths';

export interface ProfileColumn {
  name: string;
  type: ColumnMeta['type'];
  format?: string;
  unit?: string;
  nulls: number;
  distinct: number;
  min?: Cell;
  max?: Cell;
  mean?: number;
  sum?: number;
  dateRange?: [string, string];
  top?: { value: Cell; count: number }[];
  example: string;
  /** Sugerencia (no cambia `type`): la columna se llama como un importe y tiene 2 decimales. */
  suggestedType?: 'currency';
  /** "MXN" si los datos traen "$" o el idioma es español. */
  suggestedUnit?: string;
  /** Aviso de formato (p. ej. fechas dd/mm vs mm/dd sin evidencia). */
  note?: string;
}

export interface Profile {
  path: string;
  kind: Table['kind'];
  sheets?: string[];
  sheet?: string;
  encoding?: string;
  /** Excel con varias hojas: filas y columnas de cada una. */
  sheetsInfo?: { name: string; rows: number; columns: number }[];
  /** Fila donde se encontraron los encabezados (si no fue la primera). */
  headerRow?: number;
  /** Avisos de lectura (hoja elegida, fila de encabezados): léelos y confirma con el usuario si algo no cuadra. */
  notes?: string[];
  delimiter?: string;
  rows: number;
  analyzedRows: number;
  columns: ProfileColumn[];
  trends: { measure: string; byMonth: [string, number][] }[];
  sample: Record<string, Cell>[];
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function profileTable(table: Table, filePath: string, lang: 'es' | 'en' = 'es'): Profile {
  const cols: ProfileColumn[] = table.columns.map((c, ci) => {
    let nulls = 0;
    const counts = new Map<Cell, number>();
    let min: Cell = null;
    let max: Cell = null;
    let sum = 0;
    let n = 0;
    let example: Cell = null;
    for (const r of table.rows) {
      const v = r[ci];
      if (v === null) {
        nulls++;
        continue;
      }
      if (example === null) example = v;
      counts.set(v, (counts.get(v) ?? 0) + 1);
      if (min === null || v < min) min = v;
      if (max === null || v > max) max = v;
      if (typeof v === 'number') {
        sum += v;
        n++;
      }
    }
    const out: ProfileColumn = { name: c.name, type: c.type, format: c.format, unit: c.unit, nulls, distinct: counts.size, example: example === null ? '' : formatValue(example, c) };
    if (isNumericType(c.type) && n) {
      out.min = min;
      out.max = max;
      out.mean = r6(sum / n);
      out.sum = r6(sum);
    } else if (isDateType(c.type) && min !== null && max !== null) {
      out.dateRange = [String(min), String(max)];
    }
    if (isCategoricalType(c.type) || c.type === 'boolean') {
      out.top = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        .slice(0, 10)
        .map(([value, count]) => ({ value, count }));
    }
    if (c.dateOrderGuessed) out.note = 'dd/mm vs mm/dd ambiguous: assumed day first (no value had a day > 12)';
    const sug = suggestCurrency(table, ci, lang);
    if (sug) {
      out.suggestedType = sug.suggestedType;
      if (sug.suggestedUnit) out.suggestedUnit = sug.suggestedUnit;
    }
    return out;
  });

  const trends: Profile['trends'] = [];
  const dateIdx = table.columns.findIndex((c) => isDateType(c.type));
  if (dateIdx >= 0) {
    const rank = (c: ColumnMeta) => (c.type === 'currency' ? 0 : c.type === 'number' ? 1 : c.type === 'integer' ? 2 : 9);
    const measures = table.columns
      .map((c, i) => ({ c, i }))
      .filter((x) => rank(x.c) < 9)
      .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
      .slice(0, 3);
    for (const { c, i } of measures) {
      const byMonth = new Map<string, number>();
      for (const r of table.rows) {
        const d = r[dateIdx];
        const v = r[i];
        if (typeof d === 'string' && typeof v === 'number') byMonth.set(d.slice(0, 7), (byMonth.get(d.slice(0, 7)) ?? 0) + v);
      }
      const arr = [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-36).map(([m, s]) => [m, r6(s)] as [string, number]);
      trends.push({ measure: c.name, byMonth: arr });
    }
  }
  const sample = table.rows.slice(0, 5).map((r) => Object.fromEntries(table.columns.map((c, i) => [c.name, r[i]])));
  return {
    path: filePath,
    kind: table.kind,
    sheets: table.sheets,
    sheet: table.sheet,
    ...(table.sheetsInfo ? { sheetsInfo: table.sheetsInfo } : {}),
    ...(table.headerRow ? { headerRow: table.headerRow } : {}),
    ...(table.notes?.length ? { notes: table.notes.map((n) => (lang === 'en' ? n.en : n.es)) } : {}),
    encoding: table.encoding,
    delimiter: table.delimiter,
    rows: table.totalRows,
    analyzedRows: table.rows.length,
    columns: cols,
    trends,
    sample,
  };
}

export function profileFile(file: string, opts: { sheet?: string; maxRows?: number; cwd?: string; lang?: 'es' | 'en' } = {}): Profile {
  const table = loadTable(file, opts);
  return profileTable(table, resolveUserPath(file, opts.cwd ?? process.cwd()), opts.lang);
}
