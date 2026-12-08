// Lógica pura del editor (sin React ni Konva): cajas, imán y guías, alineación,
// distribución, grupos, ajuste de imágenes y matemática de la vista. DUEÑA: Astra.
import type { DashElement, GridSettings } from '../types/document';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Pt {
  x: number;
  y: number;
}
export type Geo = Pick<DashElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>;

export const MIN_SIZE = 8;
export const SNAP_PX = 6; // umbral del imán, en píxeles de pantalla
export const IMAGE_MAX_SIDE = 320;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

export const roundTo = (v: number, decimals = 1): number => {
  const k = 10 ** decimals;
  return Math.round(v * k) / k;
};

export function normalizeAngle(deg: number): number {
  let a = ((deg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return roundTo(a, 2);
}

/** Caja que envuelve al elemento ya rotado (la rotación es alrededor de su esquina x,y, como en Konva). */
export function rotatedBounds(el: Geo): Box {
  if (!el.rotation) return { x: el.x, y: el.y, width: el.width, height: el.height };
  const r = (el.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const pts = [
    [0, 0],
    [el.width, 0],
    [el.width, el.height],
    [0, el.height],
  ].map(([cx, cy]) => ({ x: el.x + cx * cos - cy * sin, y: el.y + cx * sin + cy * cos }));
  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function unionBox(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;
}

export function selectionBounds(elements: DashElement[], ids: string[]): Box | null {
  return unionBox(elements.filter((e) => ids.includes(e.id)).map(rotatedBounds));
}

// ---------------------------------------------------------------- imágenes

/** Ajusta una imagen para que su lado mayor mida como máximo `max` px, conservando la proporción.
 *  Nunca agranda. */
export function fitImageSize(naturalW: number, naturalH: number, max = IMAGE_MAX_SIDE): { width: number; height: number } {
  const w = Math.max(1, naturalW);
  const h = Math.max(1, naturalH);
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

// ---------------------------------------------------------------- grupos

/** Amplía una selección para que incluya a todos los miembros de los grupos tocados.
 *  Devuelve los ids en el orden del documento. */
export function expandToGroups(elements: DashElement[], ids: string[]): string[] {
  const set = new Set(ids);
  const groups = new Set(elements.filter((e) => set.has(e.id) && e.groupId).map((e) => e.groupId as string));
  return elements.filter((e) => set.has(e.id) || (e.groupId !== undefined && groups.has(e.groupId))).map((e) => e.id);
}

/** Ids de los grupos presentes en la selección. */
export function groupsIn(elements: DashElement[], ids: string[]): string[] {
  return [...new Set(elements.filter((e) => ids.includes(e.id) && e.groupId).map((e) => e.groupId as string))];
}

/** Clona elementos con ids nuevos y grupos remapeados (la copia forma su propio grupo). */
export function cloneElements(els: DashElement[], newId: () => string, offset: number): DashElement[] {
  const groupMap = new Map<string, string>();
  return els.map((e) => {
    const copy = structuredClone(e) as DashElement;
    copy.id = newId();
    copy.x = roundTo(e.x + offset, 2);
    copy.y = roundTo(e.y + offset, 2);
    if (e.groupId) {
      if (!groupMap.has(e.groupId)) groupMap.set(e.groupId, 'g' + newId());
      copy.groupId = groupMap.get(e.groupId);
    }
    return copy;
  });
}

// ---------------------------------------------------------------- alinear / distribuir

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vmiddle' | 'bottom';
export type DistributeAxis = 'h' | 'v';
export interface PosPatch {
  id: string;
  patch: { x: number; y: number };
}

/** Alinea los elementos al borde/centro de la caja que los envuelve a todos. */
export function alignPatches(elements: DashElement[], mode: AlignMode): PosPatch[] {
  if (elements.length < 2) return [];
  const all = unionBox(elements.map(rotatedBounds)) as Box;
  return elements.map((e) => {
    const b = rotatedBounds(e);
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = all.x - b.x;
    if (mode === 'hcenter') dx = all.x + all.width / 2 - (b.x + b.width / 2);
    if (mode === 'right') dx = all.x + all.width - (b.x + b.width);
    if (mode === 'top') dy = all.y - b.y;
    if (mode === 'vmiddle') dy = all.y + all.height / 2 - (b.y + b.height / 2);
    if (mode === 'bottom') dy = all.y + all.height - (b.y + b.height);
    return { id: e.id, patch: { x: roundTo(e.x + dx, 2), y: roundTo(e.y + dy, 2) } };
  });
}

/** Reparte los elementos con huecos iguales entre ellos (necesita 3 o más). */
export function distributePatches(elements: DashElement[], axis: DistributeAxis): PosPatch[] {
  if (elements.length < 3) return [];
  const items = elements
    .map((e) => ({ e, b: rotatedBounds(e) }))
    .sort((p, q) => (axis === 'h' ? p.b.x - q.b.x : p.b.y - q.b.y));
  const start = axis === 'h' ? items[0].b.x : items[0].b.y;
  const end = Math.max(...items.map((i) => (axis === 'h' ? i.b.x + i.b.width : i.b.y + i.b.height)));
  const sizes = items.reduce((s, i) => s + (axis === 'h' ? i.b.width : i.b.height), 0);
  const gap = (end - start - sizes) / (items.length - 1);
  let cursor = start;
  return items.map(({ e, b }) => {
    const d = cursor - (axis === 'h' ? b.x : b.y);
    cursor += (axis === 'h' ? b.width : b.height) + gap;
    return {
      id: e.id,
      patch: { x: roundTo(e.x + (axis === 'h' ? d : 0), 2), y: roundTo(e.y + (axis === 'v' ? d : 0), 2) },
    };
  });
}

// ---------------------------------------------------------------- cuadrícula

export interface ColumnRect {
  x: number;
  width: number;
}

export function columnRects(canvas: { width: number; height: number }, grid: GridSettings): ColumnRect[] {
  const cols = Math.max(1, Math.floor(grid.columns));
  const inner = canvas.width - 2 * grid.margin - grid.gutter * (cols - 1);
  const w = Math.max(0, inner / cols);
  return Array.from({ length: cols }, (_, i) => ({ x: grid.margin + i * (w + grid.gutter), width: w }));
}

// ---------------------------------------------------------------- imán y guías

export interface SnapLine {
  pos: number;
  /** Tramo de la otra dirección que ocupa el objeto que genera la línea. */
  from: number;
  to: number;
  kind: 'grid' | 'element';
}
export interface SnapTargets {
  xs: SnapLine[];
  ys: SnapLine[];
}
export interface Guide {
  orientation: 'v' | 'h';
  pos: number;
  from: number;
  to: number;
}

/** Líneas a las que se pega lo que se arrastra: bordes de columnas y márgenes, bordes del papel,
 *  y bordes/centros de los demás elementos. */
export function buildSnapTargets(
  canvas: { width: number; height: number },
  grid: GridSettings,
  others: Box[],
): SnapTargets {
  const { width: W, height: H } = canvas;
  const xs: SnapLine[] = [];
  const ys: SnapLine[] = [];
  const addX = (pos: number) => xs.push({ pos, from: 0, to: H, kind: 'grid' });
  const addY = (pos: number) => ys.push({ pos, from: 0, to: W, kind: 'grid' });
  addX(0);
  addX(W / 2);
  addX(W);
  addY(0);
  addY(H / 2);
  addY(H);
  if (grid.margin > 0) {
    addY(grid.margin);
    addY(H - grid.margin);
  }
  for (const c of columnRects(canvas, grid)) {
    addX(c.x);
    addX(c.x + c.width);
  }
  for (const b of others) {
    for (const px of [b.x, b.x + b.width / 2, b.x + b.width]) xs.push({ pos: px, from: b.y, to: b.y + b.height, kind: 'element' });
    for (const py of [b.y, b.y + b.height / 2, b.y + b.height]) ys.push({ pos: py, from: b.x, to: b.x + b.width, kind: 'element' });
  }
  return { xs, ys };
}

const EPS = 0.01;

function bestOffset(cands: number[], lines: SnapLine[], thr: number): number | null {
  let best: number | null = null;
  for (const c of cands) {
    for (const l of lines) {
      const d = l.pos - c;
      if (Math.abs(d) <= thr && (best === null || Math.abs(d) < Math.abs(best) - EPS)) best = d;
    }
  }
  return best;
}

/** Calcula cuánto hay que desplazar `box` para pegarlo a las líneas cercanas (izq/centro/der y
 *  arriba/medio/abajo). `thr` está en unidades del documento (6 px de pantalla / zoom). */
export function computeSnap(box: Box, targets: SnapTargets, thr: number): { dx: number; dy: number; guides: Guide[] } {
  const dxN = bestOffset([box.x, box.x + box.width / 2, box.x + box.width], targets.xs, thr);
  const dyN = bestOffset([box.y, box.y + box.height / 2, box.y + box.height], targets.ys, thr);
  const dx = dxN ?? 0;
  const dy = dyN ?? 0;
  const moved: Box = { x: box.x + dx, y: box.y + dy, width: box.width, height: box.height };
  const guides: Guide[] = [];
  if (dxN !== null) {
    const edges = [moved.x, moved.x + moved.width / 2, moved.x + moved.width];
    for (const l of targets.xs) {
      if (edges.some((e) => Math.abs(e - l.pos) < EPS)) {
        guides.push({
          orientation: 'v',
          pos: l.pos,
          from: l.kind === 'grid' ? l.from : Math.min(l.from, moved.y),
          to: l.kind === 'grid' ? l.to : Math.max(l.to, moved.y + moved.height),
        });
      }
    }
  }
  if (dyN !== null) {
    const edges = [moved.y, moved.y + moved.height / 2, moved.y + moved.height];
    for (const l of targets.ys) {
      if (edges.some((e) => Math.abs(e - l.pos) < EPS)) {
        guides.push({
          orientation: 'h',
          pos: l.pos,
          from: l.kind === 'grid' ? l.from : Math.min(l.from, moved.x),
          to: l.kind === 'grid' ? l.to : Math.max(l.to, moved.x + moved.width),
        });
      }
    }
  }
  return { dx, dy, guides };
}

function nearest(pos: number, lines: SnapLine[], thr: number): SnapLine | null {
  let best: SnapLine | null = null;
  for (const l of lines) {
    const d = Math.abs(l.pos - pos);
    if (d <= thr && (best === null || d < Math.abs(best.pos - pos))) best = l;
  }
  return best;
}

/** Imán al redimensionar: solo se pegan los bordes que se están moviendo. */
export function computeResizeSnap(
  oldBox: Box,
  newBox: Box,
  targets: SnapTargets,
  thr: number,
  minSize = MIN_SIZE,
): { box: Box; guides: Guide[] } {
  const box = { ...newBox };
  const guides: Guide[] = [];
  const moved = (a: number, b: number) => Math.abs(a - b) > EPS;
  const push = (o: 'v' | 'h', l: SnapLine) =>
    guides.push({ orientation: o, pos: l.pos, from: l.from, to: l.to });

  if (moved(newBox.x, oldBox.x)) {
    const l = nearest(newBox.x, targets.xs, thr);
    if (l && newBox.x + newBox.width - l.pos >= minSize) {
      box.width = newBox.x + newBox.width - l.pos;
      box.x = l.pos;
      push('v', l);
    }
  }
  if (moved(newBox.x + newBox.width, oldBox.x + oldBox.width)) {
    const l = nearest(newBox.x + newBox.width, targets.xs, thr);
    if (l && l.pos - box.x >= minSize) {
      box.width = l.pos - box.x;
      push('v', l);
    }
  }
  if (moved(newBox.y, oldBox.y)) {
    const l = nearest(newBox.y, targets.ys, thr);
    if (l && newBox.y + newBox.height - l.pos >= minSize) {
      box.height = newBox.y + newBox.height - l.pos;
      box.y = l.pos;
      push('h', l);
    }
  }
  if (moved(newBox.y + newBox.height, oldBox.y + oldBox.height)) {
    const l = nearest(newBox.y + newBox.height, targets.ys, thr);
    if (l && l.pos - box.y >= minSize) {
      box.height = l.pos - box.y;
      push('h', l);
    }
  }
  return { box, guides };
}

// ---------------------------------------------------------------- creación por arrastre

/** Rectángulo/elipse a partir del punto inicial y el actual. `square` (Shift) fuerza lados iguales. */
export function boxFromDrag(a: Pt, b: Pt, square = false): Box {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (square) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s;
    dy = Math.sign(dy || 1) * s;
  }
  return { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), width: Math.abs(dx), height: Math.abs(dy) };
}

/** Extremo de una línea; con `constrain` (Shift) el ángulo se ajusta a múltiplos de 45°. */
export function constrainLineEnd(a: Pt, b: Pt, constrain: boolean): Pt {
  if (!constrain) return b;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const step = Math.PI / 4;
  const ang = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: a.x + roundTo(len * Math.cos(ang), 6), y: a.y + roundTo(len * Math.sin(ang), 6) };
}

/** Geometría de un elemento línea/flecha entre dos puntos: caja + puntos relativos a (x, y). */
export function lineGeometry(a: Pt, b: Pt): { x: number; y: number; width: number; height: number; points: number[] } {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x: roundTo(x, 2),
    y: roundTo(y, 2),
    width: roundTo(Math.abs(b.x - a.x), 2),
    height: roundTo(Math.abs(b.y - a.y), 2),
    points: [roundTo(a.x - x, 2), roundTo(a.y - y, 2), roundTo(b.x - x, 2), roundTo(b.y - y, 2)],
  };
}

/** Los dos extremos absolutos de una línea/flecha. */
export function lineEnds(el: { x: number; y: number; points: number[] }): [Pt, Pt] {
  const p = el.points;
  return [
    { x: el.x + (p[0] ?? 0), y: el.y + (p[1] ?? 0) },
    { x: el.x + (p[2] ?? 0), y: el.y + (p[3] ?? 0) },
  ];
}

/** Elementos que toca el marco de selección (ignora ocultos y bloqueados). */
export function marqueeHits(elements: DashElement[], marquee: Box): string[] {
  return elements.filter((e) => !e.hidden && !e.locked && boxesIntersect(rotatedBounds(e), marquee)).map((e) => e.id);
}

// ---------------------------------------------------------------- vista (zoom / desplazamiento)

export interface View {
  scale: number;
  x: number;
  y: number;
}

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Vista que deja todo el papel visible y centrado. */
export function fitView(container: { width: number; height: number }, canvas: { width: number; height: number }, pad = 48): View {
  const sx = (container.width - 2 * pad) / canvas.width;
  const sy = (container.height - 2 * pad) / canvas.height;
  const scale = clampZoom(Math.min(sx, sy, 1));
  return {
    scale,
    x: (container.width - canvas.width * scale) / 2,
    y: (container.height - canvas.height * scale) / 2,
  };
}

/** Cambia el zoom manteniendo fijo el punto (px, py) de la pantalla. */
export function zoomAt(view: View, newScale: number, px: number, py: number): View {
  const s = clampZoom(newScale);
  const dx = (px - view.x) / view.scale;
  const dy = (py - view.y) / view.scale;
  return { scale: s, x: px - dx * s, y: py - dy * s };
}

export const screenToDoc = (view: View, p: Pt): Pt => ({ x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale });
export const docToScreen = (view: View, p: Pt): Pt => ({ x: p.x * view.scale + view.x, y: p.y * view.scale + view.y });

/** Evita encimar exactamente un elemento nuevo sobre otro: lo desplaza en cascada. */
export function cascadePosition(elements: DashElement[], x: number, y: number, step = 24): Pt {
  let px = x;
  let py = y;
  let guard = 0;
  while (elements.some((e) => Math.abs(e.x - px) < 1 && Math.abs(e.y - py) < 1) && guard++ < 50) {
    px += step;
    py += step;
  }
  return { x: px, y: py };
}

// ---------------------------------------------------------------- etiqueta (texto de un elemento)

export interface LabelRect {
  x: number;
  y: number;
  width: number;
  height: number;
  valign: 'top' | 'middle' | 'bottom';
  align: 'left' | 'center' | 'right';
}

/** Dónde se dibuja y se edita el texto (label) de un elemento, en coordenadas locales del elemento. */
export function labelRect(el: { kind: string; width: number; height: number; points?: number[]; closed?: boolean; rings?: number[][]; align?: 'left' | 'center' | 'right' }): LabelRect {
  switch (el.kind) {
    case 'text':
      return { x: 0, y: 0, width: el.width, height: el.height, valign: 'top', align: el.align ?? 'left' };
    case 'component':
      return { x: 0, y: 0, width: el.width, height: Math.min(el.height, 36), valign: 'middle', align: 'left' };
    case 'line':
    case 'arrow': {
      const p = el.points ?? [0, 0, el.width, el.height];
      const mx = ((p[0] ?? 0) + (p[2] ?? el.width)) / 2;
      const my = ((p[1] ?? 0) + (p[3] ?? el.height)) / 2;
      return { x: mx - 90, y: my - 30, width: 180, height: 24, valign: 'bottom', align: 'center' };
    }
    case 'freehand':
      // Trazo cerrado o figura fusionada: el texto va centrado en su caja, como en un rectángulo.
      // Trazo abierto: el texto queda arriba del centro de su caja.
      return el.closed || el.rings
        ? { x: 0, y: 0, width: el.width, height: el.height, valign: 'middle', align: 'center' }
        : { x: el.width / 2 - 90, y: el.height / 2 - 30, width: 180, height: 24, valign: 'bottom', align: 'center' };
    default:
      return { x: 0, y: 0, width: el.width, height: el.height, valign: 'middle', align: 'center' };
  }
}

/** ¿Este tipo de elemento permite editar su texto con doble clic? */
export const isTextEditable = (kind: string): boolean => kind !== 'image';
