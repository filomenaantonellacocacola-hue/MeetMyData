// Geometría del plano para el .md: orden de lectura, columnas de la cuadrícula, contención.
// Todo puro y determinista.
import type { DashElement, MMDDocument } from '../types/document';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Caja del elemento sin rotar. Líneas y trazos: caja de sus puntos. */
export function boxOf(el: DashElement): Rect {
  if ((el.kind === 'line' || el.kind === 'arrow' || el.kind === 'freehand') && Array.isArray(el.points) && el.points.length >= 2) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < el.points.length; i += 2) {
      minX = Math.min(minX, el.points[i]);
      maxX = Math.max(maxX, el.points[i]);
      minY = Math.min(minY, el.points[i + 1]);
      maxY = Math.max(maxY, el.points[i + 1]);
    }
    return { x: el.x + minX, y: el.y + minY, w: Math.max(maxX - minX, el.width || 0), h: Math.max(maxY - minY, el.height || 0) };
  }
  return { x: el.x, y: el.y, w: el.width, h: el.height };
}

/** Caja alineada a los ejes que contiene al elemento ya rotado (gira alrededor de x, y). */
export function rotatedBox(el: DashElement): Rect {
  const b = boxOf(el);
  if (!el.rotation) return b;
  const a = (el.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const corners = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h],
  ].map(([px, py]) => {
    const dx = px - el.x;
    const dy = py - el.y;
    return [el.x + dx * cos - dy * sin, el.y + dx * sin + dy * cos];
  });
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/** Elementos visibles de una página (por omisión la primera). T14 (Mez): exportar todas las páginas. */
export const visibleElements = (doc: MMDDocument, pageId?: string): DashElement[] =>
  (doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]).elements.filter((e) => !e.hidden);

/** Traslape vertical ≥ 50 % de la altura del menor → misma fila. */
function sameRow(a: Rect, b: Rect): boolean {
  const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const minH = Math.min(a.h, b.h);
  if (minH <= 0) return Math.abs(a.y - b.y) < 1;
  return overlap >= minH * 0.5;
}

export interface Row {
  anchor: Rect;
  members: DashElement[];
}

/**
 * Orden de lectura: filas de arriba a abajo y, dentro de la fila, de izquierda a derecha.
 * Los elementos se asignan empezando por los más bajitos (así un menú lateral alto no
 * fusiona todas las filas de tarjetas que tiene al lado: queda en la primera fila que toca).
 */
export function readingRows(elements: DashElement[]): Row[] {
  const idx = new Map(elements.map((e, i) => [e.id, i]));
  const items = elements.map((e) => ({ e, b: boxOf(e) }));
  items.sort((p, q) => p.b.h - q.b.h || p.b.y - q.b.y || p.b.x - q.b.x || (idx.get(p.e.id)! - idx.get(q.e.id)!));
  const rows: Row[] = [];
  for (const { e, b } of items) {
    const candidates = rows.filter((r) => sameRow(r.anchor, b)).sort((r1, r2) => r1.anchor.y - r2.anchor.y || r1.anchor.x - r2.anchor.x);
    const row = candidates[0];
    if (row) row.members.push(e);
    else rows.push({ anchor: b, members: [e] });
  }
  rows.sort((r1, r2) => r1.anchor.y - r2.anchor.y || r1.anchor.x - r2.anchor.x);
  for (const r of rows) {
    r.members.sort((p, q) => {
      const bp = boxOf(p);
      const bq = boxOf(q);
      return bp.x - bq.x || bp.y - bq.y || (idx.get(p.id)! - idx.get(q.id)!);
    });
  }
  return rows;
}

export function readingOrder(elements: DashElement[]): DashElement[] {
  return readingRows(elements).flatMap((r) => r.members);
}

/** Columnas de la cuadrícula (1-based, inclusivas) que ocupa un tramo horizontal. */
export function gridColumns(doc: MMDDocument, x: number, width: number): [number, number] {
  const { columns, gutter, margin } = doc.grid;
  const usable = doc.canvas.width - 2 * margin;
  const colW = (usable - (columns - 1) * gutter) / columns;
  const pitch = colW + gutter;
  const clampCol = (c: number) => Math.max(1, Math.min(columns, c));
  const start = x - margin;
  let k = Math.floor(start / pitch);
  // un inicio que cae en la separación pertenece a la columna siguiente
  if (start - k * pitch > colW) k += 1;
  const first = clampCol(k + 1);
  const endPos = x + Math.max(width, 1) - 1 - margin;
  const last = clampCol(Math.floor(endPos / pitch) + 1);
  return [first, Math.max(first, last)];
}

export const pct = (v: number, total: number): string => (total > 0 ? ((v / total) * 100).toFixed(1) : '0.0');

const CONTAINER_COMPONENTS = new Set(['card', 'sidebar']);

export function isContainer(el: DashElement): boolean {
  return el.kind === 'rect' || (el.kind === 'component' && CONTAINER_COMPONENTS.has(el.componentType));
}

/** Para cada elemento, el contenedor más pequeño que lo envuelve al 100 % (con 1 px de tolerancia). */
export function containment(elements: DashElement[]): Map<string, string> {
  const out = new Map<string, string>();
  const tol = 1;
  for (const el of elements) {
    const b = boxOf(el);
    let best: DashElement | null = null;
    let bestArea = Infinity;
    for (const c of elements) {
      if (c.id === el.id || !isContainer(c)) continue;
      const cb = boxOf(c);
      const inside = b.x >= cb.x - tol && b.y >= cb.y - tol && b.x + b.w <= cb.x + cb.w + tol && b.y + b.h <= cb.y + cb.h + tol;
      if (!inside) continue;
      const area = cb.w * cb.h;
      // un contenedor del mismo tamaño no "contiene": evita ciclos entre cajas idénticas
      if (area <= b.w * b.h) continue;
      if (area < bestArea) {
        best = c;
        bestArea = area;
      }
    }
    if (best) out.set(el.id, best.id);
  }
  return out;
}

export type CanvasSide = 'left' | 'right' | 'top' | 'bottom';

export interface Overflow {
  side: CanvasSide;
  /** Píxeles que sobresalen (redondeados, ≥ 1). */
  px: number;
}

/** Por qué lados se sale la caja del lienzo (orden fijo: izquierda, derecha, arriba, abajo). Sin tolerancia visible: < 0.5 px no cuenta. */
export function canvasOverflow(doc: MMDDocument, b: Rect): Overflow[] {
  const W = doc.canvas.width;
  const H = doc.canvas.height;
  const raw: [CanvasSide, number][] = [
    ['left', -b.x],
    ['right', b.x + b.w - W],
    ['top', -b.y],
    ['bottom', b.y + b.h - H],
  ];
  return raw.map(([side, v]) => ({ side, px: Math.round(v) })).filter((o) => o.px >= 1);
}

/** La caja recortada al lienzo (si se sale por completo, queda de ancho/alto 0 pegada al borde). */
export function clipToCanvas(doc: MMDDocument, b: Rect): Rect {
  const W = doc.canvas.width;
  const H = doc.canvas.height;
  const x0 = Math.min(W, Math.max(0, b.x));
  const y0 = Math.min(H, Math.max(0, b.y));
  const x1 = Math.min(W, Math.max(0, b.x + b.w));
  const y1 = Math.min(H, Math.max(0, b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
