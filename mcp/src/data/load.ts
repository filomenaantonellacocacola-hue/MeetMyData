// Carga de archivos de datos (CSV/TSV, XLSX, JSON) a una tabla tipada. Con caché por archivo.
import fs from 'node:fs';
import path from 'node:path';
import { UserError } from '../errors';
import { resolveUserPath } from '../paths';
import { decodeText, parseCsv } from './csv';
import { inferColumn, cleanName } from './infer';
import { detectHeaderRow, tableLike } from './header';
import type { Cell, Table, TableNote } from './types';
import { XlsxError, openXlsx } from './xlsx';

export const MAX_FILE_BYTES = 200 * 1024 * 1024;
export const MAX_ROWS = 2_000_000;

export type DataKind = 'csv' | 'excel' | 'json';

export function resolveDataPath(p: string, cwd = process.cwd()): string {
  return resolveUserPath(p, cwd);
}

function sniffKind(file: string, head: Buffer): DataKind {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.xlsx' || ext === '.xlsm') return 'excel';
  if (ext === '.xls') throw new UserError(
    `«${path.basename(file)}» es un Excel antiguo (.xls) y no lo puedo leer. Ábrelo en Excel y guárdalo como .xlsx o como CSV.`,
    `"${path.basename(file)}" is an old Excel file (.xls) and cannot be read. Open it in Excel and save it as .xlsx or CSV.`,
    'xls',
  );
  if (ext === '.json') return 'json';
  if (ext === '.csv' || ext === '.tsv' || ext === '.txt') return 'csv';
  if (head[0] === 0x50 && head[1] === 0x4b) return 'excel';
  const first = head.toString('utf8').trimStart()[0];
  if (first === '[' || first === '{') return 'json';
  return 'csv';
}

type Raw = { headers: string[]; rows: Cell[][]; colFormats?: (string | undefined)[]; delimiter?: string; encoding?: string; sheets?: string[]; sheet?: string; truncated?: boolean; headerIdx?: number; rowOffset?: number; sheetsInfo?: Table['sheetsInfo']; notes?: TableNote[] };

function dedupeHeaders(h: string[]): string[] {
  const seen = new Map<string, number>();
  return h.map((raw, i) => {
    let n = cleanName(raw) || `columna_${i + 1}`;
    const k = n.toLowerCase();
    const c = (seen.get(k) ?? 0) + 1;
    seen.set(k, c);
    if (c > 1) n = `${n}_${c}`;
    return n;
  });
}

function fromGrid(grid: Cell[][], colFormats?: (string | undefined)[]): Pick<Raw, 'headers' | 'rows' | 'colFormats' | 'headerIdx'> {
  if (!grid.length) return { headers: [], rows: [] };
  // títulos arriba de los encabezados ("Reporte de ventas", "Generado por…"): se salta hasta la fila de encabezados
  const hi = detectHeaderRow(grid);
  const g = hi ? grid.slice(hi) : grid;
  const width = Math.max(...g.slice(0, 50).map((r) => r.length), g[0].length);
  const headers = dedupeHeaders(Array.from({ length: width }, (_, i) => String(g[0][i] ?? '')));
  return { headers, rows: g.slice(1), colFormats, headerIdx: hi };
}

function readJson(text: string): Raw {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new UserError('El archivo JSON no es válido (no se pudo leer). Revisa comas y comillas, o expórtalo de nuevo como JSON o CSV.', 'The JSON file is not valid. Check commas and quotes, or export it again as JSON or CSV.', 'json');
  }
  let arr: unknown = data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const o = data as Record<string, unknown>;
    arr = o.data ?? o.rows ?? o.records ?? o.items ?? Object.values(o).find(Array.isArray);
  }
  if (!Array.isArray(arr)) throw new UserError('El JSON debe ser un arreglo de objetos (o {"data":[...]}). Expórtalo como lista de registros o conviértelo a CSV.', 'The JSON must be an array of objects (or {"data":[...]}). Export it as a list of records or convert it to CSV.', 'json');
  if (arr.length && Array.isArray(arr[0])) return fromGrid(arr as Cell[][]);
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const r of arr) if (r && typeof r === 'object') for (const k of Object.keys(r)) if (!seen.has(k)) (seen.add(k), keys.push(k));
  const rows = arr.map((r) =>
    keys.map((k) => {
      const v = r && typeof r === 'object' ? (r as Record<string, unknown>)[k] : null;
      if (v === null || v === undefined) return null;
      if (typeof v === 'object') return JSON.stringify(v);
      return v as Cell;
    }),
  );
  return { headers: dedupeHeaders(keys), rows };
}

export function tableFromBuffer(buf: Buffer, file: string, opts: { sheet?: string | number; maxRows?: number } = {}): Table {
  const kind = sniffKind(file, buf.subarray(0, 8));
  let raw: Raw;
  if (kind === 'excel') {
    try {
      const wb = openXlsx(new Uint8Array(buf));
      const auto = opts.sheet === undefined || opts.sheet === '';
      let sd = wb.read(opts.sheet);
      const notes: TableNote[] = [];
      let sheetsInfo: Table['sheetsInfo'];
      if (wb.sheets.length > 1 && buf.length < 40 * 1024 * 1024) {
        sheetsInfo = wb.sheets.slice(0, 15).map((name) => {
          try {
            const s = name === sd.name ? sd : wb.read(name);
            return { name, rows: s.rows.length, columns: Math.max(0, ...s.rows.slice(0, 50).map((r) => r.length)) };
          } catch {
            return { name, rows: 0, columns: 0 };
          }
        });
      }
      if (auto && wb.sheets.length > 1 && !tableLike(sd.rows)) {
        // la primera hoja es una portada o notas: se usa la primera que sí parece una tabla
        for (const name of wb.sheets.slice(1)) {
          const cand = wb.read(name);
          if (tableLike(cand.rows)) {
            notes.push({ code: 'sheetAuto', es: `La primera hoja («${sd.name}») no tiene una tabla; se leyó «${cand.name}». Si querías otra hoja, pásala en "sheet". Hojas: ${wb.sheets.join(', ')}.`, en: `The first sheet ("${sd.name}") has no table; "${cand.name}" was read. Pass "sheet" for another one. Sheets: ${wb.sheets.join(', ')}.` });
            sd = cand;
            break;
          }
        }
      }
      if (auto && wb.sheets.length > 1 && !notes.length) {
        notes.push({ code: 'sheets', es: `El libro tiene ${wb.sheets.length} hojas (${wb.sheets.join(', ')}); se leyó «${sd.name}». Si necesitas otra, pásala en "sheet".`, en: `The workbook has ${wb.sheets.length} sheets (${wb.sheets.join(', ')}); "${sd.name}" was read. Pass "sheet" for another one.` });
      }
      raw = { ...fromGrid(sd.rows, sd.colFormats), sheets: wb.sheets, sheet: sd.name, rowOffset: sd.rowOffset ?? 0, sheetsInfo, notes };
    } catch (e) {
      if (e instanceof XlsxError) {
        if (e.code === 'noSheet') {
          const names = (() => { try { return openXlsx(new Uint8Array(buf)).sheets.join(', '); } catch { return ''; } })();
          throw new UserError(`No existe la hoja «${String(opts.sheet)}». Hojas disponibles: ${names}. Elige una y pásala en "sheet".`, `Sheet "${String(opts.sheet)}" does not exist. Available sheets: ${names}. Choose one and pass it in "sheet".`, 'sheet');
        }
        if (e.code === 'xls') throw new UserError(`«${path.basename(file)}» es un Excel antiguo o protegido con contraseña; guárdalo como .xlsx sin contraseña o como CSV.`, `"${path.basename(file)}" is an old or password-protected Excel file; save it as .xlsx without a password, or as CSV.`, 'xls');
        throw new UserError(`«${path.basename(file)}» no parece un .xlsx válido. Ábrelo en Excel y guárdalo de nuevo como .xlsx (o como CSV).`, `"${path.basename(file)}" does not look like a valid .xlsx. Open it in Excel and save it again as .xlsx (or CSV).`, 'xlsx');
      }
      throw e;
    }
  } else if (kind === 'json') {
    const { text, encoding } = decodeText(new Uint8Array(buf));
    raw = { ...readJson(text), encoding };
  } else {
    const { text, encoding } = decodeText(new Uint8Array(buf));
    const parsed = parseCsv(text, { maxRows: MAX_ROWS + 1 });
    if (parsed.truncated || parsed.rows.length > MAX_ROWS + 1) throw new UserError(`El archivo tiene más de ${MAX_ROWS.toLocaleString('es-MX')} filas; divídelo o filtra antes de analizarlo.`, `The file has more than ${MAX_ROWS.toLocaleString('en-US')} rows; split or filter it first.`, 'tooBig');
    raw = { ...fromGrid(parsed.rows), delimiter: parsed.delimiter, encoding };
  }
  if (!raw.headers.length) throw new UserError('El archivo está vacío: no tiene filas con datos. Revisa que sea el archivo correcto (o la hoja correcta con "sheet").', 'The file is empty: it has no rows with data. Check it is the right file (or the right sheet with "sheet").', 'empty');
  if (raw.rows.length > MAX_ROWS) throw new UserError(`El archivo tiene más de ${MAX_ROWS.toLocaleString('es-MX')} filas; divídelo o filtra antes de analizarlo.`, `The file has more than ${MAX_ROWS.toLocaleString('en-US')} rows; split or filter it first.`, 'tooBig');
  const notes: TableNote[] = [...(raw.notes ?? [])];
  let headerRow: number | undefined;
  if (raw.headerIdx) {
    headerRow = (raw.rowOffset ?? 0) + raw.headerIdx + 1;
    const where = kind === 'excel' ? ` de la hoja «${raw.sheet}»` : '';
    const whereEn = kind === 'excel' ? ` of sheet "${raw.sheet}"` : '';
    notes.unshift({ code: 'headerRow', es: `Los encabezados están en la fila ${headerRow}${where}: se ignoraron las ${raw.headerIdx} filas de título de arriba. Revisa que los nombres de columna sean los correctos.`, en: `The headers are in row ${headerRow}${whereEn}: the ${raw.headerIdx} title rows above were ignored. Check that the column names are right.` });
  }

  const totalRows = raw.rows.length;
  const used = opts.maxRows && opts.maxRows > 0 && raw.rows.length > opts.maxRows ? raw.rows.slice(0, opts.maxRows) : raw.rows;
  const nCols = raw.headers.length;
  const columns = [];
  const typed: Cell[][] = [];
  for (let c = 0; c < nCols; c++) {
    const colCells: Cell[] = new Array(used.length);
    for (let r = 0; r < used.length; r++) colCells[r] = used[r][c] ?? null;
    const { meta, values } = inferColumn(raw.headers[c], colCells, raw.colFormats?.[c]);
    columns.push(meta);
    typed.push(values);
  }
  // transpone a filas
  const rows: Cell[][] = new Array(used.length);
  for (let r = 0; r < used.length; r++) {
    const row: Cell[] = new Array(nCols);
    for (let c = 0; c < nCols; c++) row[c] = typed[c][r];
    rows[r] = row;
  }
  // columnas totalmente vacías y sin nombre real se descartan
  const keep = columns.map((m, i) => !(/^columna_\d+$/.test(m.name) && rows.every((r) => r[i] === null)));
  const cols2 = columns.filter((_, i) => keep[i]);
  const rows2 = keep.every(Boolean) ? rows : rows.map((r) => r.filter((_, i) => keep[i]));
  return {
    kind,
    sheets: raw.sheets,
    sheet: raw.sheet,
    ...(raw.sheetsInfo ? { sheetsInfo: raw.sheetsInfo } : {}),
    ...(headerRow ? { headerRow } : {}),
    ...(notes.length ? { notes } : {}),
    columns: cols2,
    rows: rows2,
    totalRows,
    truncated: used.length < totalRows || undefined,
    encoding: raw.encoding,
    delimiter: raw.delimiter,
  };
}

const cache = new Map<string, Table>();

export function loadTable(file: string, opts: { sheet?: string | number; maxRows?: number; cwd?: string } = {}): Table {
  const abs = resolveDataPath(file, opts.cwd);
  let st: fs.Stats;
  try {
    st = fs.statSync(abs);
  } catch {
    throw new UserError(`No encuentro el archivo de datos: ${abs}. Revisa la ruta (absoluta o relativa a la carpeta donde trabajas).`, `Data file not found: ${abs}. Check the path (absolute or relative to the working folder).`, 'notFound');
  }
  if (!st.isFile()) throw new UserError(`«${abs}» no es un archivo (¿es una carpeta?). Indica la ruta del archivo de datos.`, `"${abs}" is not a file (is it a folder?). Give the path of the data file.`, 'notFile');
  if (st.size > MAX_FILE_BYTES) throw new UserError(`El archivo pesa ${(st.size / 1048576).toFixed(0)} MB; el límite es ${MAX_FILE_BYTES / 1048576} MB. Exporta solo las columnas que necesitas.`, `The file is ${(st.size / 1048576).toFixed(0)} MB; the limit is ${MAX_FILE_BYTES / 1048576} MB. Export only the columns you need.`, 'tooBig');
  const key = `${abs}|${opts.sheet ?? ''}|${st.mtimeMs}|${st.size}|${opts.maxRows ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const table = tableFromBuffer(fs.readFileSync(abs), abs, opts);
  if (cache.size >= 6) cache.delete(cache.keys().next().value as string);
  cache.set(key, table);
  return table;
}

export const clearTableCache = (): void => cache.clear();
