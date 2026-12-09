// Acomodo automático en la cuadrícula de la app (columnas / separación / margen). Puro.
import type { ComponentType } from '../../src/types/document';

export interface GridSpec {
  columns: number;
  gutter: number;
  margin: number;
}

export type HeightSpec = 'S' | 'M' | 'L' | 'XL' | number;

/** Columnas por omisión de cada molde en un lienzo ancho (equivalen a los tamaños de src/render/defaults.ts). */
const DEFAULT_COLS: Record<string, number> = {
  kpi: 3, 'chart-bar': 4, 'chart-column-stacked': 4, 'chart-line': 6, 'chart-area': 6, 'chart-scatter': 4,
  'chart-pie': 3, 'chart-donut': 3, 'chart-gauge': 3, 'chart-progress': 3, 'chart-funnel': 4, 'chart-heatmap': 4,
  'chart-map': 4, sparkline: 2, table: 6, 'filter-dropdown': 2, 'filter-date': 2, tabs: 4, header: 12,
  sidebar: 2, legend: 2, button: 2, search: 3, card: 3, text: 4, rect: 3, image: 2,
};

export function defaultCols(type: ComponentType | 'text' | 'rect' | 'image', canvasWidth: number, columns: number): number {
  const wide = DEFAULT_COLS[type] ?? 3;
  if (canvasWidth < 800) return type === 'kpi' || type === 'sparkline' || type === 'filter-dropdown' || type === 'filter-date' ? Math.max(1, Math.floor(columns / 2)) : columns;
  return Math.min(columns, wide);
}

/** Alto en px a partir de S/M/L/XL (relativos al alto por omisión del molde) o de un número. */
export function resolveHeight(spec: HeightSpec | undefined, base: number): number {
  if (typeof spec === 'number' && Number.isFinite(spec)) return Math.max(24, Math.round(spec));
  switch (spec) {
    case 'S':
      return Math.max(40, Math.round(base * 0.65));
    case 'L':
      return Math.round(base * 1.4);
    case 'XL':
      return Math.round(base * 1.9);
    default:
      return base;
  }
}

export const colWidth = (canvasWidth: number, g: GridSpec): number => (canvasWidth - 2 * g.margin - (g.columns - 1) * g.gutter) / g.columns;

export const spanWidth = (n: number, cw: number, gutter: number): number => n * cw + (n - 1) * gutter;

export interface FlowItem {
  /** Columnas que ocupa (1–columns). */
  cols: number;
  height: number;
  /** Los KPI se juntan arriba. */
  kpi?: boolean;
  /** Posición explícita (px): no se acomoda. */
  fixed?: { x: number; y: number; w: number; h: number };
}

export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Coloca los elementos en filas de izquierda a derecha; si no cabe en la fila, baja. Devuelve posiciones y el borde inferior. */
export function flowLayout(
  items: FlowItem[],
  opts: { canvasWidth: number; grid: GridSpec; startY: number; startCol?: number; maxCols?: number },
): { placed: Placed[]; bottom: number } {
  const { grid } = opts;
  const cw = colWidth(opts.canvasWidth, grid);
  const startCol = opts.startCol ?? 0;
  const maxCols = opts.maxCols ?? grid.columns - startCol;
  const placed: Placed[] = new Array(items.length);
  // KPI primero (orden estable), luego el resto
  const order = items.map((_, i) => i).filter((i) => !items[i].fixed);
  const kpis = order.filter((i) => items[i].kpi);
  const rest = order.filter((i) => !items[i].kpi);
  let col = 0;
  let y = opts.startY;
  let rowH = 0;
  let bottom = opts.startY;
  const place = (i: number) => {
    const it = items[i];
    const n = Math.max(1, Math.min(it.cols, maxCols));
    if (col + n > maxCols) {
      y += rowH + grid.gutter;
      col = 0;
      rowH = 0;
    }
    const x = grid.margin + (startCol + col) * (cw + grid.gutter);
    placed[i] = { x: Math.round(x), y: Math.round(y), w: Math.round(spanWidth(n, cw, grid.gutter)), h: it.height };
    col += n;
    rowH = Math.max(rowH, it.height);
    bottom = Math.max(bottom, y + rowH);
  };
  for (const i of kpis) place(i);
  if (kpis.length && rest.length) {
    // los KPI cierran su fila: lo demás empieza abajo
    y += rowH + grid.gutter;
    col = 0;
    rowH = 0;
  }
  for (const i of rest) place(i);
  items.forEach((it, i) => {
    if (it.fixed) {
      placed[i] = { x: Math.round(it.fixed.x), y: Math.round(it.fixed.y), w: Math.round(it.fixed.w), h: Math.round(it.fixed.h) };
      bottom = Math.max(bottom, placed[i].y + placed[i].h);
    }
  });
  return { placed, bottom };
}
