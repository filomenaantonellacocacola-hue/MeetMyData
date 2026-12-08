// Fusión de figuras (unión): rectángulos, círculos y trazos cerrados se convierten en polígonos del
// lienzo, se unen con polygon-clipping y el resultado es UN solo trazo cerrado con varios anillos
// (islas y huecos, relleno par-impar). Fusionar NO es agrupar. DUEÑA: Astra (T4).
import * as pcNs from 'polygon-clipping';
import type { MultiPolygon, Polygon, Ring } from 'polygon-clipping';
import { useDocStore, selectElements } from '../store/doc';
import type { DashElement, ElementKind, FreehandElement } from '../types/document';
import { roundTo, type Pt } from './geometry';
import { flattenPath } from './paths';
import { PENCIL_TENSION } from './pencil';

type PC = typeof import('polygon-clipping');
// El paquete solo trae export por defecto en su versión ESM y exports con nombre en CommonJS.
const pc: PC = (pcNs as unknown as { default?: PC }).default ?? (pcNs as unknown as PC);

export const RECT_CORNER_SEGMENTS = 8;
export const ELLIPSE_SEGMENTS = 64;
/** Muestreo de las curvas suaves de un trazo libre al convertirlo en polígono. */
const CURVE_STEPS = 8;

// ---------------------------------------------------------------- qué se puede fusionar

/** ¿Este elemento se puede fusionar? Rectángulos, elipses y trazos cerrados (incluidas figuras ya fusionadas). */
export function isMergeable(el: DashElement): boolean {
  if (el.kind === 'rect' || el.kind === 'ellipse') return true;
  if (el.kind === 'freehand') return (el.rings?.some((r) => r.length >= 6) ?? false) || (el.closed && el.points.length >= 6);
  return false;
}

export type MergeBlock = 'kind' | 'locked' | null;

/** Por qué no se puede fusionar una selección (null = sí se puede). */
export function mergeBlockReason(els: DashElement[]): MergeBlock {
  if (els.length < 2 || els.some((e) => !isMergeable(e))) return 'kind';
  if (els.some((e) => e.locked)) return 'locked';
  return null;
}

// ---------------------------------------------------------------- figura → polígono

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Rectángulo (con esquinas redondeadas) como polígono en coordenadas locales, sentido horario desde la esquina sup.-izq. */
export function rectPolygon(width: number, height: number, cornerRadius = 0, segments = RECT_CORNER_SEGMENTS): Pt[] {
  const r = Math.max(0, Math.min(cornerRadius, width / 2, height / 2));
  if (r < 0.01) return [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  const corners: { cx: number; cy: number; a0: number }[] = [
    { cx: r, cy: r, a0: 180 }, // arriba-izquierda
    { cx: width - r, cy: r, a0: 270 }, // arriba-derecha
    { cx: width - r, cy: height - r, a0: 0 }, // abajo-derecha
    { cx: r, cy: height - r, a0: 90 }, // abajo-izquierda
  ];
  const out: Pt[] = [];
  for (const c of corners) {
    for (let i = 0; i <= segments; i++) {
      const a = rad(c.a0 + (90 * i) / segments);
      out.push({ x: c.cx + r * Math.cos(a), y: c.cy + r * Math.sin(a) });
    }
  }
  return out;
}

/** Elipse inscrita en width × height como polígono en coordenadas locales. */
export function ellipsePolygon(width: number, height: number, segments = ELLIPSE_SEGMENTS): Pt[] {
  return Array.from({ length: segments }, (_, i) => {
    const a = (2 * Math.PI * i) / segments;
    return { x: width / 2 + (width / 2) * Math.cos(a), y: height / 2 + (height / 2) * Math.sin(a) };
  });
}

/** Pasa puntos locales de un elemento a coordenadas del lienzo (rotación alrededor de x,y, como Konva). */
export function toCanvas(el: { x: number; y: number; rotation: number }, pts: Pt[]): Pt[] {
  const r = rad(el.rotation || 0);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return pts.map((p) => ({ x: el.x + p.x * cos - p.y * sin, y: el.y + p.x * sin + p.y * cos }));
}

const toRing = (pts: Pt[]): Ring => pts.map((p) => [p.x, p.y] as [number, number]);
const flatToPts = (flat: number[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i], y: flat[i + 1] });
  return out;
};

/** Contornos (anillos) de una figura en coordenadas del lienzo. Un trazo con `rings` devuelve todos. */
export function elementRings(el: DashElement, cornerRadius = 0): Pt[][] {
  switch (el.kind) {
    case 'rect':
      return [toCanvas(el, rectPolygon(el.width, el.height, cornerRadius))];
    case 'ellipse':
      return [toCanvas(el, ellipsePolygon(el.width, el.height))];
    case 'freehand': {
      if (el.rings && el.rings.length) return el.rings.map((r) => toCanvas(el, flatToPts(r)));
      const tension = el.recognizedAs ? 0 : PENCIL_TENSION;
      return [toCanvas(el, flattenPath(el.points, true, tension, CURVE_STEPS))];
    }
    default:
      return [];
  }
}

/** Región (par-impar) que ocupa una figura: sus anillos se combinan con xor para respetar islas y huecos. */
function elementRegion(el: DashElement, cornerRadius: number): MultiPolygon {
  const rings = elementRings(el, cornerRadius).map(toRing);
  if (rings.length === 1) return [[rings[0]]];
  const polys: Polygon[] = rings.map((r) => [r]);
  return pc.xor(polys[0], ...polys.slice(1));
}

// ---------------------------------------------------------------- unión

/** Une regiones y devuelve los anillos resultantes (cada polígono: contorno exterior y luego sus huecos),
 *  ya sin el punto de cierre repetido. */
export function unionRings(regions: MultiPolygon[]): Pt[][] {
  const result: MultiPolygon = regions.length === 1 ? regions[0] : pc.union(regions[0], ...regions.slice(1));
  const rings: Pt[][] = [];
  for (const poly of result) {
    for (const ring of poly) {
      const pts = ring.map(([x, y]) => ({ x, y }));
      if (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts.pop();
      if (pts.length >= 3) rings.push(pts);
    }
  }
  return rings;
}

/** Funde las figuras (en orden de capa, de abajo arriba) en UN trazo cerrado con `rings`.
 *  `radiusOf` da el radio de esquina con el que se dibuja cada rectángulo. null si no se pudo. */
export function mergeElements(els: DashElement[], radiusOf: (el: DashElement) => number = () => 0): Omit<FreehandElement, 'id'> | null {
  if (els.length < 2 || els.some((e) => !isMergeable(e))) return null;
  let rings: Pt[][];
  try {
    rings = unionRings(els.map((e) => elementRegion(e, radiusOf(e))));
  } catch {
    return null;
  }
  if (rings.length === 0) return null;
  const all = rings.flat();
  const minX = Math.min(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxX = Math.max(...all.map((p) => p.x));
  const maxY = Math.max(...all.map((p) => p.y));
  const x = roundTo(minX, 2);
  const y = roundTo(minY, 2);
  const rel = rings.map((r) => r.flatMap((p) => [roundTo(p.x - x, 2), roundTo(p.y - y, 2)]));
  const first = els[0]; // la figura de capa más baja da el estilo
  const joined = (pick: (e: DashElement) => string, sep: string) =>
    els.map(pick).filter((s) => s.trim() !== '').join(sep);
  const mergedFrom: ElementKind[] = els.flatMap((e) => (e.kind === 'freehand' && e.mergedFrom?.length ? e.mergedFrom : [e.kind]));
  return {
    kind: 'freehand',
    x,
    y,
    width: roundTo(maxX - minX, 2),
    height: roundTo(maxY - minY, 2),
    rotation: 0,
    label: joined((e) => e.label, ' + '),
    note: joined((e) => e.note, '\n'),
    style: { ...first.style },
    points: rel[0],
    closed: true,
    recognizedAs: null,
    rings: rel,
    mergedFrom,
  };
}

/** Fusiona la selección en el documento: un solo paso de historial (Ctrl+Z regresa las originales). */
export function mergeInStore(ids: string[], radiusOf: (el: DashElement) => number = () => 0): 'ok' | 'blocked' | 'error' {
  const store = useDocStore.getState();
  const els = selectElements(store).filter((e) => ids.includes(e.id)); // orden de capa
  if (mergeBlockReason(els) !== null) return 'blocked';
  const merged = mergeElements(els, radiusOf);
  if (!merged) return 'error';
  store.replaceElements(els.map((e) => e.id), [merged]);
  return 'ok';
}
