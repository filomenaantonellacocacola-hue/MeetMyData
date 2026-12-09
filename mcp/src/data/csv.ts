// Lector CSV/TSV propio (sin dependencias): codificación, delimitador, comillas. Puro.

export type Encoding = 'utf-8' | 'utf-8-bom' | 'latin1';

/** Decodifica bytes: UTF-8 con o sin BOM; si no es UTF-8 válido, latin1 (windows-1252). */
export function decodeText(buf: Uint8Array): { text: string; encoding: Encoding } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(buf.subarray(3)), encoding: 'utf-8-bom' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-8-bom' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'latin1' };
  }
}

const DELIMS = [',', ';', '\t', '|'] as const;

/** Elige el delimitador mirando las primeras líneas (fuera de comillas): el que da más columnas y más constante. */
export function detectDelimiter(text: string): string {
  const lines: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < text.length && lines.length < 30; i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    if ((ch === '\n' || ch === '\r') && !inQ) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (cur.trim()) lines.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim() && lines.length < 30) lines.push(cur);
  let best = ',';
  let bestScore = -1;
  for (const d of DELIMS) {
    const counts = lines.map((l) => {
      let n = 0;
      let q = false;
      for (const c of l) {
        if (c === '"') q = !q;
        else if (c === d && !q) n++;
      }
      return n;
    });
    if (!counts.length || counts[0] === 0) continue;
    const first = counts[0];
    const consistent = counts.filter((c) => c === first).length / counts.length;
    const score = consistent * 1000 + first;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

export interface CsvResult {
  rows: string[][];
  delimiter: string;
  truncated: boolean;
}

/** Parte el texto en filas de celdas (comillas dobles, "" escapa, saltos dentro de comillas). */
export function parseCsv(text: string, opts: { delimiter?: string; maxRows?: number } = {}): CsvResult {
  const src = text.replace(/^\uFEFF/, '');
  const delimiter = opts.delimiter ?? detectDelimiter(src);
  const maxRows = opts.maxRows ?? Infinity;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQ = false;
  let truncated = false;
  const pushRow = () => {
    row.push(cell);
    cell = '';
    if (!(row.length === 1 && row[0].trim() === '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQ = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') inQ = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      pushRow();
      if (rows.length > maxRows) {
        truncated = true;
        rows.pop();
        break;
      }
    } else cell += ch;
  }
  if (!truncated && (cell !== '' || row.length)) pushRow();
  return { rows, delimiter, truncated };
}
