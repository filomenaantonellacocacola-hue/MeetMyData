// Lógica pura del lápiz (sin React ni Konva): simplificación de trazos (Ramer–Douglas–Peucker),
// trazo recto, detección de líneas casi rectas y reconocimiento de figuras (círculo/elipse,
// rectángulo y triángulo). DUEÑA: Astra (T4).
import type { DashElement, FreehandElement } from '../types/document';
import type { NewElement } from '../store/doc';
import { MIN_SIZE, lineGeometry, roundTo, type Box, type Pt } from './geometry';

/** Curvatura con la que se dibuja el trazo libre (tension de Konva). */
export const PENCIL_TENSION = 0.4;
/** Tolerancia del simplificado, en píxeles de pantalla. */
export const RDP_SCREEN_PX = 1.5;
/** Un trazo cuya desviación máxima sea menor a esto (× su largo) se vuelve línea. */
export const STRAIGHT_RATIO = 0.04;
/** Lo mismo, pero cuando el usuario pide "Enderezar" a mano. */
export const STRAIGHT_RATIO_MANUAL = 0.1;
/** Un trazo está cerrado si su fin queda a menos de esto × el perímetro de su caja. */
export const CLOSE_RATIO = 0.12;
/** Con Shift, el ángulo se pega a múltiplos de 45° si está a menos de estos grados. */
export const SHIFT_SNAP_DEG = 8;
/** Un rectángulo inclinado menos que esto se queda sin rotación. */
export const RECT_TILT_DEG = 10;
/** Largo mínimo de un trazo, en píxeles de pantalla (menos = fue un clic). */
export const MIN_STROKE_SCREEN_PX = 3;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function pathLength(pts: Pt[], closed = false): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  if (closed && pts.length > 1) s += dist(pts[pts.length - 1], pts[0]);
  return s;
}

export function bboxOf(pts: Pt[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Distancia de p al segmento a–b. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Ramer–Douglas–Peucker (iterativo: aguanta trazos largos). Conserva siempre el primer y el último punto. */
export function rdp(pts: Pt[], tolerance: number): Pt[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop() as [number, number];
    let maxD = -1;
    let idx = -1;
    for (let i = lo + 1; i < hi; i++) {
      const d = segDist(pts[i], pts[lo], pts[hi]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx >= 0 && maxD > tolerance) {
      keep[idx] = 1;
      stack.push([lo, idx], [idx, hi]);
    }
  }
  return pts.filter((_, i) => keep[i] === 1);
}

// ---------------------------------------------------------------- trazo recto

/** Mayor distancia de los puntos a la recta que une el primero con el último, y el largo de esa recta. */
export function straightness(pts: Pt[]): { maxDev: number; chord: number } {
  if (pts.length < 2) return { maxDev: 0, chord: 0 };
  const a = pts[0];
  const b = pts[pts.length - 1];
  const chord = dist(a, b);
  if (chord < 1e-9) return { maxDev: Infinity, chord: 0 };
  let maxDev = 0;
  for (const p of pts) {
    const d = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / chord;
    if (d > maxDev) maxDev = d;
  }
  return { maxDev, chord };
}

/** ¿El trazo es casi una recta? (desviación máxima < ratio × largo, sin ir y venir). */
export function isStraight(pts: Pt[], ratio = STRAIGHT_RATIO): boolean {
  if (pts.length < 2) return false;
  const { maxDev, chord } = straightness(pts);
  if (chord < 1e-6) return false;
  if (pathLength(pts) / chord > 1.3) return false;
  return maxDev / chord < ratio;
}

/** Punto final de un trazo recto con Shift: parte de `a`; si el ángulo queda cerca de un múltiplo
 *  de 45° (0/45/90…), se pega a él. */
export function straightEnd(a: Pt, b: Pt, snapDeg = SHIFT_SNAP_DEG): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { ...b };
  const ang = Math.atan2(dy, dx);
  const step = Math.PI / 4;
  const near = Math.round(ang / step) * step;
  if (Math.abs(ang - near) <= (snapDeg * Math.PI) / 180) {
    return { x: a.x + roundTo(len * Math.cos(near), 6), y: a.y + roundTo(len * Math.sin(near), 6) };
  }
  return { ...b };
}

// ---------------------------------------------------------------- cierre y remuestreo

/** ¿El trazo vuelve a su inicio? (fin a menos de 12 % del perímetro de su caja) */
export function isClosedStroke(pts: Pt[]): boolean {
  if (pts.length < 4) return false;
  const b = bboxOf(pts);
  const big = Math.max(b.width, b.height);
  if (Math.min(b.width, b.height) < Math.max(0.05 * big, 4)) return false; // casi una recta de ida y vuelta
  return dist(pts[0], pts[pts.length - 1]) < CLOSE_RATIO * 2 * (b.width + b.height);
}

/** n puntos a distancias iguales a lo largo del trazo (cerrado: incluye el tramo de regreso). */
export function resample(pts: Pt[], n: number, closed: boolean): Pt[] {
  const src = closed ? [...pts, pts[0]] : pts;
  const total = pathLength(src);
  if (src.length < 2 || total === 0) return Array.from({ length: n }, () => ({ ...src[0] }));
  const step = total / (closed ? n : n - 1);
  const out: Pt[] = [{ ...src[0] }];
  let seg = 0;
  let segStart = 0; // distancia acumulada al inicio del segmento seg
  for (let i = 1; i < n; i++) {
    const target = Math.min(i * step, total);
    while (seg < src.length - 2 && segStart + dist(src[seg], src[seg + 1]) < target) {
      segStart += dist(src[seg], src[seg + 1]);
      seg++;
    }
    const a = src[seg];
    const b = src[seg + 1];
    const l = dist(a, b);
    const t = l === 0 ? 0 : Math.min(1, Math.max(0, (target - segStart) / l));
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

function nearestDist(p: Pt, pts: Pt[]): number {
  let best = Infinity;
  for (const q of pts) best = Math.min(best, dist(p, q));
  return best;
}

// ---------------------------------------------------------------- reconocimiento de figuras

export type Recognized =
  | { shape: 'ellipse'; x: number; y: number; width: number; height: number }
  | { shape: 'rect'; x: number; y: number; width: number; height: number; rotation: number }
  | { shape: 'triangle'; vertices: [Pt, Pt, Pt] };

const SAMPLES = 72;

function ellipsePerimeter(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

/** Error del trazo respecto de la elipse que cabe en su caja: promedio y máximo de |r − 1|. */
function ellipseFit(rs: Pt[], box: Box): { mean: number; max: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const rx = box.width / 2;
  const ry = box.height / 2;
  let sum = 0;
  let max = 0;
  for (const p of rs) {
    const d = Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1);
    sum += d;
    if (d > max) max = d;
  }
  return { mean: sum / rs.length, max };
}

interface RectFit {
  theta: number; // grados, −45..44
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  w: number;
  h: number;
  mean: number;
  max: number;
  covered: boolean;
}

const rot = (p: Pt, c: Pt, rad: number): Pt => {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
};

/** Mejor rectángulo (posiblemente inclinado) que sigue al trazo. */
function rectFit(rs: Pt[]): RectFit | null {
  const c = { x: rs.reduce((s, p) => s + p.x, 0) / rs.length, y: rs.reduce((s, p) => s + p.y, 0) / rs.length };
  let best: RectFit | null = null;
  const degs: number[] = [];
  for (let d = 0; d <= 45; d++) degs.push(d, -d);
  for (const deg of degs) {
    const frame = rs.map((p) => rot(p, c, (-deg * Math.PI) / 180));
    const b = bboxOf(frame);
    if (b.width < 1 || b.height < 1) continue;
    const scale = (b.width + b.height) / 2;
    let sum = 0;
    let max = 0;
    for (const p of frame) {
      const d = Math.min(p.x - b.x, b.x + b.width - p.x, p.y - b.y, b.y + b.height - p.y);
      sum += d;
      if (d > max) max = d;
    }
    const mean = sum / frame.length / scale;
    if (best && mean >= best.mean - 1e-4) continue; // empata → gana el ángulo más cercano a 0
    const corners: Pt[] = [
      { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height },
    ];
    const mids: Pt[] = [
      { x: b.x + b.width / 2, y: b.y }, { x: b.x + b.width, y: b.y + b.height / 2 },
      { x: b.x + b.width / 2, y: b.y + b.height }, { x: b.x, y: b.y + b.height / 2 },
    ];
    const covered = corners.every((q) => nearestDist(q, frame) < 0.16 * scale) && mids.every((q) => nearestDist(q, frame) < 0.1 * scale);
    best = { theta: deg, cx: c.x, cy: c.y, minX: b.x, minY: b.y, w: b.width, h: b.height, mean, max: max / scale, covered };
  }
  return best;
}

function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

/** Mejor triángulo: el de mayor área con vértices en la envolvente convexa del trazo. */
function triangleFit(rs: Pt[]): { v: [Pt, Pt, Pt]; mean: number; max: number; covered: boolean; areaRatio: number } | null {
  const hull = convexHull(rs);
  if (hull.length < 3) return null;
  let best: [number, number, number] | null = null;
  let bestArea = 0;
  const h = hull.length;
  for (let i = 0; i < h; i++) {
    for (let j = i + 1; j < h; j++) {
      for (let k = j + 1; k < h; k++) {
        const area = Math.abs((hull[j].x - hull[i].x) * (hull[k].y - hull[i].y) - (hull[k].x - hull[i].x) * (hull[j].y - hull[i].y)) / 2;
        if (area > bestArea) {
          bestArea = area;
          best = [i, j, k];
        }
      }
    }
  }
  if (!best) return null;
  const v: [Pt, Pt, Pt] = [hull[best[0]], hull[best[1]], hull[best[2]]];
  const sides: [Pt, Pt][] = [[v[0], v[1]], [v[1], v[2]], [v[2], v[0]]];
  const perim = sides.reduce((s, [a, b]) => s + dist(a, b), 0);
  const scale = perim / 4;
  let sum = 0;
  let max = 0;
  for (const p of rs) {
    const d = Math.min(...sides.map(([a, b]) => segDist(p, a, b)));
    sum += d;
    if (d > max) max = d;
  }
  const mids = sides.map(([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
  const covered = mids.every((m) => nearestDist(m, rs) < 0.1 * scale);
  const box = bboxOf(v);
  return { v, mean: sum / rs.length / scale, max: max / scale, covered, areaRatio: bestArea / Math.max(1, box.width * box.height) };
}

/** Reconoce un trazo CERRADO como elipse/círculo, rectángulo o triángulo. null si no parece ninguno. */
export function recognizeClosedShape(raw: Pt[]): Recognized | null {
  if (raw.length < 4) return null;
  const box = bboxOf(raw);
  if (Math.min(box.width, box.height) < 8) return null;
  const rs = resample(raw, SAMPLES, true);
  const diag = Math.hypot(box.width, box.height);
  // largo "limpio" del contorno (sin el temblor de la mano) para descartar garabatos que dan vueltas
  const clean = rdp([...raw, raw[0]], 0.02 * diag);
  const len = pathLength(clean);

  // 1) elipse
  const ef = ellipseFit(rs, box);
  const ep = ellipsePerimeter(box.width / 2, box.height / 2);
  if (ef.mean < 0.085 && ef.max < 0.3 && len / ep > 0.75 && len / ep < 1.35) {
    return { shape: 'ellipse', x: roundTo(box.x, 2), y: roundTo(box.y, 2), width: roundTo(box.width, 2), height: roundTo(box.height, 2) };
  }

  // 2) rectángulo / 3) triángulo: gana el que mejor sigue al trazo
  type Cand = { mean: number; make: () => Recognized };
  const cands: Cand[] = [];
  const rf = rectFit(rs);
  if (rf && rf.covered && rf.mean < 0.06 && rf.max < 0.2) {
    const rp = 2 * (rf.w + rf.h);
    if (len / rp > 0.75 && len / rp < 1.35) {
      cands.push({
        mean: rf.mean,
        make: () => {
          if (Math.abs(rf.theta) < RECT_TILT_DEG) {
            return { shape: 'rect', x: roundTo(box.x, 2), y: roundTo(box.y, 2), width: roundTo(box.width, 2), height: roundTo(box.height, 2), rotation: 0 };
          }
          const o = rot({ x: rf.minX, y: rf.minY }, { x: 0, y: 0 }, (rf.theta * Math.PI) / 180);
          return {
            shape: 'rect', x: roundTo(rf.cx + o.x, 2), y: roundTo(rf.cy + o.y, 2),
            width: roundTo(rf.w, 2), height: roundTo(rf.h, 2), rotation: rf.theta,
          };
        },
      });
    }
  }
  const tf = triangleFit(rs);
  if (tf && tf.covered && tf.mean < 0.055 && tf.max < 0.18 && tf.areaRatio > 0.1) {
    const tp = dist(tf.v[0], tf.v[1]) + dist(tf.v[1], tf.v[2]) + dist(tf.v[2], tf.v[0]);
    if (len / tp > 0.75 && len / tp < 1.35) {
      cands.push({ mean: tf.mean, make: () => ({ shape: 'triangle', vertices: tf.v.map((p) => ({ x: roundTo(p.x, 2), y: roundTo(p.y, 2) })) as [Pt, Pt, Pt] }) });
    }
  }
  if (cands.length === 0) return null;
  cands.sort((a, b) => a.mean - b.mean);
  return cands[0].make();
}

// ---------------------------------------------------------------- de trazo a elemento

type ElementDraft = NewElement;
const common = () => ({ rotation: 0, label: '', note: '', style: {} });

/** Elemento 'freehand' a partir de puntos absolutos: caja y puntos relativos a (x, y). */
export function freehandElement(pts: Pt[], closed: boolean, recognizedAs: FreehandElement['recognizedAs'] = null): ElementDraft {
  const b = bboxOf(pts);
  const x = roundTo(b.x, 2);
  const y = roundTo(b.y, 2);
  return {
    kind: 'freehand', ...common(), x, y,
    width: roundTo(b.width, 2), height: roundTo(b.height, 2),
    points: pts.flatMap((p) => [roundTo(p.x - x, 2), roundTo(p.y - y, 2)]),
    closed, recognizedAs,
  };
}

function lineElement(a: Pt, b: Pt): ElementDraft {
  return { kind: 'line', ...common(), ...lineGeometry(a, b) };
}

export function recognizedToElement(r: Recognized): ElementDraft {
  if (r.shape === 'ellipse') return { kind: 'ellipse', ...common(), x: r.x, y: r.y, width: r.width, height: r.height };
  if (r.shape === 'rect') return { kind: 'rect', ...common(), x: r.x, y: r.y, width: r.width, height: r.height, rotation: r.rotation };
  return freehandElement(r.vertices, true, 'triangle');
}

export interface StrokeOptions {
  /** Tolerancia del simplificado en unidades del documento (1.5 px de pantalla / zoom). */
  tolerance: number;
  /** Largo mínimo para que cuente como trazo (3 px de pantalla / zoom). */
  minLength: number;
  /** Shift presionado: recta desde el primer punto. */
  shift: boolean;
  /** "Redondear figuras automáticamente". */
  autoRound: boolean;
}

/** Convierte los puntos capturados (absolutos, en coordenadas del documento) en el elemento que se agrega. */
export function strokeToElement(raw: Pt[], o: StrokeOptions): ElementDraft | null {
  if (raw.length < 2 || pathLength(raw) < o.minLength) return null;
  const first = raw[0];
  if (o.shift) {
    const end = straightEnd(first, raw[raw.length - 1]);
    return dist(first, end) < o.minLength ? null : lineElement(first, end);
  }
  if (!o.autoRound) return freehandElement(rdp(raw, o.tolerance), false);
  if (isClosedStroke(raw)) {
    const rec = recognizeClosedShape(raw);
    return rec ? recognizedToElement(rec) : freehandElement(rdp(raw, o.tolerance), true);
  }
  if (isStraight(raw)) return lineElement(first, raw[raw.length - 1]);
  return freehandElement(rdp(raw, o.tolerance), false);
}

/** Escala un trazo/figura fusionada al redimensionarlo con el Transformer: los puntos (y anillos) se
 *  escriben ya escalados y width/height reales; así la escala del nodo vuelve a 1, igual que el resto. */
export function scaleFreehand(el: FreehandElement, sx: number, sy: number): Partial<FreehandElement> {
  let kx = sx;
  let ky = sy;
  if (el.width > 0 && kx !== 1 && el.width * kx < MIN_SIZE) kx = MIN_SIZE / el.width;
  if (el.height > 0 && ky !== 1 && el.height * ky < MIN_SIZE) ky = MIN_SIZE / el.height;
  const scale = (a: number[]) => a.map((v, i) => roundTo(v * (i % 2 === 0 ? kx : ky), 2));
  return {
    width: roundTo(el.width * kx, 2),
    height: roundTo(el.height * ky, 2),
    points: scale(el.points),
    ...(el.rings ? { rings: el.rings.map(scale) } : {}),
  };
}

// ---------------------------------------------------------------- a demanda (Inspector)

/** Puntos de un freehand en coordenadas absolutas del lienzo (aplica su rotación). */
export function absolutePoints(el: Pick<FreehandElement, 'x' | 'y' | 'rotation' | 'points'>): Pt[] {
  const out: Pt[] = [];
  const r = ((el.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  for (let i = 0; i + 1 < el.points.length; i += 2) {
    const px = el.points[i];
    const py = el.points[i + 1];
    out.push({ x: el.x + px * cos - py * sin, y: el.y + px * sin + py * cos });
  }
  return out;
}

export type ReshapeMode = 'shape' | 'straighten';

/** "Convertir en figura perfecta" / "Enderezar" sobre un trazo ya dibujado.
 *  Devuelve el elemento que lo reemplaza (conserva id, texto, nota y estilo), o null si no aplica. */
export function reshapeFreehand(el: FreehandElement, mode: ReshapeMode): DashElement | null {
  if (el.rings && el.rings.length) return null;
  const abs = absolutePoints(el);
  if (abs.length < 2) return null;
  let draft: ElementDraft | null = null;
  if (mode === 'straighten') {
    if (el.closed) return null;
    if (isStraight(abs, STRAIGHT_RATIO_MANUAL)) draft = lineElement(abs[0], abs[abs.length - 1]);
  } else {
    const closed = el.closed || isClosedStroke(abs);
    const rec = closed ? recognizeClosedShape(abs) : null;
    if (rec) draft = recognizedToElement(rec);
  }
  if (!draft) return null;
  return { ...draft, id: el.id, label: el.label, note: el.note, style: { ...el.style }, ...(el.groupId ? { groupId: el.groupId } : {}) } as DashElement;
}
