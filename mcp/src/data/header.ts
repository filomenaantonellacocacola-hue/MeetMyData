// Detecta en qué fila empiezan los encabezados cuando el archivo trae títulos arriba ("Reporte de ventas 2026", "Generado por…").
import type { Cell } from './types';

type Kind = 'n' | 'd' | 'b' | 't';

const NUMLIKE = /^[\s$€£+\-(]*\d[\d.,\s]*\)?\s*%?$/;
const DATELIKE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?:[ T].*)?$/;

function kind(v: Cell | undefined): Kind | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return 'n';
  if (typeof v === 'boolean') return 'b';
  const s = String(v).trim();
  if (!s) return null;
  if (DATELIKE.test(s)) return 'd';
  if (NUMLIKE.test(s)) return 'n';
  if (/^(sí|si|no|true|false|verdadero|falso)$/i.test(s)) return 'b';
  return 't';
}

const filled = (row: Cell[] | undefined): number => (row ? row.reduce<number>((a, v) => a + (kind(v) ? 1 : 0), 0) : 0);

/** ¿La hoja parece una tabla? (al menos 3 filas con 2 o más celdas llenas) */
export function tableLike(grid: Cell[][]): boolean {
  let n = 0;
  for (const r of grid.slice(0, 60)) if (filled(r) >= 2 && ++n >= 3) return true;
  return false;
}

/** Índice (0 = la primera fila) de la fila de encabezados: la primera con 2 o más celdas de texto y todas de texto, cuyo ancho
 *  se parece al de la tabla de abajo y seguida de filas con tipos consistentes por columna. Las filas de arriba deben ser
 *  de título (casi vacías). Si ninguna cumple, 0 (como siempre). */
export function detectHeaderRow(grid: Cell[][]): number {
  const maxScan = Math.min(grid.length - 3, 30);
  for (let r = 0; r <= maxScan; r++) {
    const h = grid[r] ?? [];
    const cols: number[] = [];
    let allText = true;
    h.forEach((v, c) => {
      const k = kind(v);
      if (!k) return;
      if (k !== 't') allText = false;
      cols.push(c);
    });
    if (cols.length < 2 || !allText) continue;
    const below = grid.slice(r + 1, r + 26);
    const width = Math.max(...below.slice(0, 10).map(filled));
    if (cols.length < 0.6 * width) continue;
    // las filas de arriba son título: casi vacías
    const sparse = grid.slice(0, r).every((row) => filled(row) <= Math.max(1, Math.floor(cols.length / 2)));
    if (!sparse) continue;
    let good = 0;
    let used = 0;
    for (const c of cols) {
      const ks = below.map((row) => kind(row[c])).filter((k): k is Kind => k !== null);
      if (!ks.length) continue;
      used++;
      const counts = new Map<Kind, number>();
      for (const k of ks) counts.set(k, (counts.get(k) ?? 0) + 1);
      if (Math.max(...counts.values()) / ks.length >= 0.8) good++;
    }
    if (used > 0 && good / used >= 0.75) return r;
  }
  return 0;
}
