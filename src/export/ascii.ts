// Boceto ASCII del lienzo (96 columnas) para la sección 3 del .md. Puro.
import type { DashElement, MMDDocument } from '../types/document';
import { rotatedBox } from './layout';

export const ASCII_COLS = 96;

export function asciiRows(doc: MMDDocument): number {
  return Math.max(12, Math.round((ASCII_COLS * doc.canvas.height) / Math.max(1, doc.canvas.width) / 2));
}

const clean = (s: string) => s.replace(/[^\x20-\x7e]/g, (ch) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?'));

function put(grid: string[][], x: number, y: number, text: string, maxX: number) {
  for (let i = 0; i < text.length; i++) {
    const xx = x + i;
    if (xx > maxX) break;
    if (grid[y] && xx >= 0 && xx < ASCII_COLS) grid[y][xx] = text[i];
  }
}

/**
 * Dibuja cada elemento visible como una caja con su id (E1, E2…) y el inicio de su label.
 * `ids` asocia id del elemento → "E3". Se pinta en el orden de capas: gana la de arriba.
 */
export function asciiMap(doc: MMDDocument, visible: DashElement[], ids: Map<string, string>, labelOf: (el: DashElement) => string): string {
  const rows = asciiRows(doc);
  const grid: string[][] = Array.from({ length: rows }, () => Array.from({ length: ASCII_COLS }, () => ' '));
  const W = Math.max(1, doc.canvas.width);
  const H = Math.max(1, doc.canvas.height);
  const order = doc.pages.flatMap((p) => p.elements);
  const ordered = [...visible].sort((a, b) => order.indexOf(a) - order.indexOf(b));

  for (const el of ordered) {
    const id = ids.get(el.id);
    if (!id) continue;
    const b = rotatedBox(el);
    let x0 = Math.max(0, Math.min(ASCII_COLS - 1, Math.floor((b.x / W) * ASCII_COLS)));
    let x1 = Math.max(0, Math.min(ASCII_COLS - 1, Math.ceil(((b.x + b.w) / W) * ASCII_COLS) - 1));
    let y0 = Math.max(0, Math.min(rows - 1, Math.floor((b.y / H) * rows)));
    let y1 = Math.max(0, Math.min(rows - 1, Math.ceil(((b.y + b.h) / H) * rows) - 1));
    if (x1 < x0 + 3) {
      x1 = Math.min(ASCII_COLS - 1, x0 + 3);
      x0 = Math.max(0, x1 - 3);
    }
    if (y1 < y0) y1 = y0;
    const label = clean(labelOf(el));
    const isLine = el.kind === 'line' || el.kind === 'arrow';
    const thin = Math.min(x1 - x0 + 1, (y1 - y0 + 1) * 2) <= 2;

    if (isLine && thin) {
      const horizontal = x1 - x0 + 1 >= (y1 - y0 + 1) * 2;
      if (horizontal) {
        const yy = Math.round((y0 + y1) / 2);
        for (let x = x0; x <= x1; x++) grid[yy][x] = '-';
        if (el.kind === 'arrow') grid[yy][x1] = '>';
        put(grid, x0, yy, id, x1);
      } else {
        const xx = Math.round((x0 + x1) / 2);
        for (let y = y0; y <= y1; y++) grid[y][xx] = '|';
        if (el.kind === 'arrow') grid[y1][xx] = 'v';
        put(grid, xx, y0, id, ASCII_COLS - 1);
      }
      continue;
    }

    // limpia el interior (la capa superior tapa lo de abajo) y dibuja el marco
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y][x] = ' ';
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const hor = '-'.repeat(Math.max(0, w - 2));
    if (h === 1) {
      put(grid, x0, y0, `[${id}]`.padEnd(w, ' ').slice(0, w), x1);
      continue;
    }
    put(grid, x0, y0, `+${hor}+`, x1);
    put(grid, x0, y1, `+${hor}+`, x1);
    for (let y = y0 + 1; y < y1; y++) {
      grid[y][x0] = '|';
      grid[y][x1] = '|';
    }
    if (h === 2) {
      put(grid, x0 + 1, y0, id, x1 - 1);
      continue;
    }
    const inner = w - 2;
    const text = (label ? `${id} ${label}` : id).slice(0, inner);
    const mid = y0 + Math.floor((h - 1) / 2);
    put(grid, x0 + 1, h >= 3 ? y0 + 1 : mid, text, x1 - 1);
  }
  return grid.map((r) => r.join('').replace(/\s+$/g, '')).join('\n');
}
