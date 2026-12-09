// Lector XLSX propio sobre fflate (MIT, ya es dependencia de la app): hojas, textos compartidos, fechas y formatos de número.
// No lee .xls antiguo (BIFF): se avisa con un error claro. Puro (recibe bytes, no toca el disco).
import { unzipSync, strFromU8 } from 'fflate';

export interface XlsxSheetData {
  name: string;
  /** Filas de celdas: texto, número, booleano o null. Las fechas ya vienen como texto ISO. */
  rows: (string | number | boolean | null)[][];
  /** Código de formato de número más usado por columna (p. ej. '"$"#,##0.00', '0.0%'), si lo hay. */
  colFormats: (string | undefined)[];
  /** Filas vacías que había antes de la primera fila con datos (para dar el número de fila real de la hoja). */
  rowOffset?: number;
}

export interface XlsxWorkbook {
  sheets: string[];
  read(sheet?: string | number): XlsxSheetData;
}

export class XlsxError extends Error {
  code: 'xls' | 'notXlsx' | 'noSheet' | 'encrypted';
  constructor(code: 'xls' | 'notXlsx' | 'noSheet' | 'encrypted', message: string) {
    super(message);
    this.code = code;
  }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, g: string) => {
    if (g[0] === '#') return String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
    return ENT[g] ?? m;
  });

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return m ? unesc(m[1]) : undefined;
};

/** Texto de un <si> o <is>: une todos los <t> (también los de texto con formato). */
function siText(xml: string): string {
  let out = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t\s*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out += m[1] !== undefined ? unesc(m[1]) : '';
  return out;
}

const BUILTIN_FMT: Record<number, string> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00',
  14: 'mm-dd-yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm',
  37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 5: '"$"#,##0_);("$"#,##0)', 6: '"$"#,##0_);[Red]("$"#,##0)', 7: '"$"#,##0.00_);("$"#,##0.00)', 8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
};

/** ¿Este código de formato muestra una fecha u hora? */
export function isDateFormat(code: string): boolean {
  const c = code
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .replace(/_./g, '')
    .replace(/\*./g, '');
  if (/^general$/i.test(c.trim())) return false;
  return /[ymdhs]/i.test(c) && !/e[+-]/i.test(c);
}

const colIndex = (letters: string): number => {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Serie de fecha de Excel → 'YYYY-MM-DD', 'YYYY-MM-DDTHH:mm:ss' o 'HH:mm:ss' (si es solo hora). */
export function excelSerialToIso(serial: number, date1904 = false): string {
  if (serial >= 0 && serial < 1) {
    const secs = Math.round(serial * 86400);
    return `${pad(Math.floor(secs / 3600) % 24)}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}`;
  }
  const epoch = date1904 ? 24107 : 25569; // días entre la época de Excel y la de Unix
  const ms = Math.round((serial - epoch) * 86400000);
  const d = new Date(ms);
  const day = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const hasTime = Math.abs(serial - Math.floor(serial)) > 1e-9;
  return hasTime ? `${day}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}` : day;
}

export function openXlsx(bytes: Uint8Array): XlsxWorkbook {
  if (bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new XlsxError('xls', 'legacy xls / encrypted');
  }
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(f.name) });
  } catch {
    throw new XlsxError('notXlsx', 'not a zip');
  }
  const text = (name: string) => (files[name] ? strFromU8(files[name]) : '');
  const wb = text('xl/workbook.xml');
  if (!wb) throw new XlsxError('notXlsx', 'no workbook.xml');
  const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(wb);

  const rels = new Map<string, string>();
  for (const m of text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id');
    const target = attr(m[0], 'Target');
    if (id && target) rels.set(id, target.replace(/^\/?(xl\/)?/, ''));
  }
  const sheetDefs: { name: string; path: string }[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name');
    const rid = /r:id="([^"]*)"/.exec(m[0])?.[1];
    const target = rid ? rels.get(rid) : undefined;
    if (name && target) sheetDefs.push({ name, path: 'xl/' + target });
  }

  // textos compartidos
  const shared: string[] = [];
  const ss = text('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\s*\/>/g)) shared.push(m[1] !== undefined ? siText(m[1]) : '');

  // formatos: índice de estilo (s) → código de formato
  const styles = text('xl/styles.xml');
  const customFmt = new Map<number, string>();
  for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) {
    const id = attr(m[0], 'numFmtId');
    const code = attr(m[0], 'formatCode');
    if (id !== undefined && code !== undefined) customFmt.set(Number(id), code);
  }
  const xfFmt: string[] = [];
  const cellXfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  for (const m of cellXfs.matchAll(/<xf\b[^>]*?(?:\/>|>)/g)) {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    xfFmt.push(customFmt.get(id) ?? BUILTIN_FMT[id] ?? (id >= 14 && id <= 22 ? 'mm-dd-yy' : id >= 45 && id <= 47 ? 'mm:ss' : 'General'));
  }

  return {
    sheets: sheetDefs.map((s) => s.name),
    read(sheet) {
      let def: { name: string; path: string } | undefined;
      if (sheet === undefined || sheet === '') def = sheetDefs[0];
      else if (typeof sheet === 'number') def = sheetDefs[sheet];
      else def = sheetDefs.find((s) => s.name === sheet) ?? sheetDefs.find((s) => s.name.toLowerCase() === String(sheet).toLowerCase());
      if (!def) throw new XlsxError('noSheet', String(sheet));
      const xml = text(def.path);
      const grid: (string | number | boolean | null)[][] = [];
      const fmtCount: Map<string, number>[] = [];
      let maxCol = 0;
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let m: RegExpExecArray | null;
      while ((m = cellRe.exec(xml))) {
        const head = m[1];
        const body = m[2] ?? '';
        const ref = /^([A-Z]+)(\d+)$/.exec(attr(head, 'r') ?? '');
        if (!ref) continue;
        const ci = colIndex(ref[1]);
        const ri = Number(ref[2]) - 1;
        const t = attr(head, 't') ?? 'n';
        const s = Number(attr(head, 's') ?? 0);
        const fmt = xfFmt[s] ?? 'General';
        const vRaw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val: string | number | boolean | null = null;
        if (t === 's') val = vRaw !== undefined ? (shared[Number(vRaw)] ?? '') : null;
        else if (t === 'inlineStr') val = siText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
        else if (t === 'str') val = vRaw !== undefined ? unesc(vRaw) : null;
        else if (t === 'b') val = vRaw === '1';
        else if (t === 'e') val = null;
        else if (t === 'd') val = vRaw ?? null;
        else if (vRaw !== undefined && vRaw !== '') {
          const num = Number(vRaw);
          if (Number.isFinite(num)) val = isDateFormat(fmt) ? excelSerialToIso(num, date1904) : num;
        }
        if (val === null) continue;
        (grid[ri] ??= [])[ci] = val;
        if (ci + 1 > maxCol) maxCol = ci + 1;
        if (typeof val === 'number') {
          const fc = (fmtCount[ci] ??= new Map());
          fc.set(fmt, (fc.get(fmt) ?? 0) + 1);
        }
      }
      const rows: (string | number | boolean | null)[][] = [];
      for (let r = 0; r < grid.length; r++) {
        const src = grid[r];
        if (!src || src.every((v) => v === undefined || v === null)) {
          rows.push(Array(maxCol).fill(null));
          continue;
        }
        const out: (string | number | boolean | null)[] = [];
        for (let c = 0; c < maxCol; c++) out.push(src[c] ?? null);
        rows.push(out);
      }
      // quita filas vacías al final y al inicio
      while (rows.length && rows[rows.length - 1].every((v) => v === null)) rows.pop();
      let first = 0;
      while (first < rows.length && rows[first].every((v) => v === null)) first++;
      const colFormats: (string | undefined)[] = [];
      for (let c = 0; c < maxCol; c++) {
        let best: string | undefined;
        let bestN = 0;
        for (const [f, n] of fmtCount[c] ?? []) if (n > bestN && f !== 'General') [best, bestN] = [f, n];
        colFormats.push(best);
      }
      return { name: def.name, rows: rows.slice(first), colFormats, rowOffset: first };
    },
  };
}
