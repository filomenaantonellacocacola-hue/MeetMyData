import { describe, it, expect, beforeEach } from 'vitest';
import { useDocStore, createEmptyDocument, selectElements } from '../src/store/doc';
import {
  ELLIPSE_SEGMENTS, RECT_CORNER_SEGMENTS, ellipsePolygon, elementRings, isMergeable, mergeBlockReason, mergeElements,
  mergeInStore, rectPolygon, toCanvas,
} from '../src/editor/merge';
import { flattenPath } from '../src/editor/paths';
import { scaleFreehand } from '../src/editor/pencil';
import type { DashElement, FreehandElement } from '../src/types/document';
import type { Pt } from '../src/editor/geometry';

const base = { rotation: 0, label: '', note: '', style: {} } as const;
const st = () => useDocStore.getState();
const rect = (id: string, x: number, y: number, w: number, h: number, extra: Partial<DashElement> = {}): DashElement =>
  ({ id, kind: 'rect', x, y, width: w, height: h, ...base, ...extra }) as DashElement;
const ellipse = (id: string, x: number, y: number, w: number, h: number, extra: Partial<DashElement> = {}): DashElement =>
  ({ id, kind: 'ellipse', x, y, width: w, height: h, ...base, ...extra }) as DashElement;

/** Área firmada (fórmula del zapatero) de un anillo. */
const area = (pts: Pt[]) => Math.abs(pts.reduce((s, p, i) => s + (p.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * p.y), 0)) / 2;
const ringPts = (flat: number[]): Pt[] => Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[2 * i], y: flat[2 * i + 1] }));
/** Área con relleno par-impar de los anillos de una figura fusionada (suma el exterior, resta los huecos). */
const evenOddArea = (rings: number[][]) => {
  const rs = rings.map(ringPts);
  const inside = (p: Pt, poly: Pt[]) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      if (poly[i].y > p.y !== poly[j].y > p.y && p.x < ((poly[j].x - poly[i].x) * (p.y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) c = !c;
    }
    return c;
  };
  return rs.reduce((s, r, i) => {
    const depth = rs.filter((o, j) => j !== i && inside(r[0], o)).length;
    return s + (depth % 2 === 0 ? area(r) : -area(r));
  }, 0);
};

beforeEach(() => st().loadDocument(createEmptyDocument('es')));

describe('fusionar: figura → polígono', () => {
  it('un rectángulo sin esquinas redondeadas son 4 vértices y un rect rotado 90° gira alrededor de (x, y)', () => {
    const poly = rectPolygon(100, 40);
    expect(poly).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 0, y: 40 }]);
    const abs = toCanvas({ x: 200, y: 100, rotation: 90 }, poly);
    expect(abs[1].x).toBeCloseTo(200, 6); // el borde superior queda vertical hacia abajo
    expect(abs[1].y).toBeCloseTo(200, 6);
    expect(abs[2].x).toBeCloseTo(160, 6);
    expect(abs[2].y).toBeCloseTo(200, 6);
  });

  it('rect con esquinas redondeadas: 4 × (8 segmentos + 1) puntos, dentro de la caja y sin pico en la esquina', () => {
    const poly = rectPolygon(120, 80, 20);
    expect(poly).toHaveLength(4 * (RECT_CORNER_SEGMENTS + 1));
    for (const p of poly) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-9);
      expect(p.x).toBeLessThanOrEqual(120 + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(-1e-9);
      expect(p.y).toBeLessThanOrEqual(80 + 1e-9);
    }
    expect(poly.some((p) => Math.abs(p.x) < 1e-9 && Math.abs(p.y) < 1e-9)).toBe(false);
    // el área es menor que la del rectángulo, por (4 − π) r² (el polígono de 8 segmentos queda un poco por dentro del arco)
    expect(Math.abs(area(poly) - (120 * 80 - (4 - Math.PI) * 400))).toBeLessThan(15);
    // un radio mayor que la mitad del lado se recorta
    expect(rectPolygon(40, 20, 500).every((p) => p.x >= 0 && p.x <= 40 && p.y >= 0 && p.y <= 20)).toBe(true);
  });

  it('elipse: 64 segmentos sobre la elipse', () => {
    const poly = ellipsePolygon(200, 100);
    expect(poly).toHaveLength(ELLIPSE_SEGMENTS);
    for (const p of poly) expect(Math.hypot((p.x - 100) / 100, (p.y - 50) / 50)).toBeCloseTo(1, 9);
  });

  it('elementRings usa la posición y la rotación de cada figura', () => {
    const r = elementRings(rect('a', 50, 60, 10, 10, { rotation: 0 }))[0];
    expect(r[0]).toEqual({ x: 50, y: 60 });
    expect(r[2]).toEqual({ x: 60, y: 70 });
  });

  it('flattenPath: con tension 0 son los mismos puntos; con curva pasa por los puntos originales', () => {
    const flat = [0, 0, 50, 0, 50, 50, 0, 50];
    expect(flattenPath(flat, true, 0)).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 50 }]);
    const smooth = flattenPath(flat, true, 0.4, 8);
    expect(smooth.length).toBe(4 * 8); // 4 tramos × 8 pasos (se quita el punto repetido del cierre)
    for (const [x, y] of [[50, 0], [50, 50], [0, 50]]) expect(smooth.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)).toBe(true);
  });
});

describe('fusionar: unión', () => {
  it('rect + círculo traslapados = UN anillo, con el área de la unión', () => {
    const r = rect('r', 100, 100, 100, 100);
    const c = ellipse('c', 150, 120, 100, 100);
    const m = mergeElements([r, c])!;
    expect(m.rings).toHaveLength(1);
    expect(m.points).toEqual(m.rings![0]);
    const union = evenOddArea(m.rings!);
    const inter = 0; // el círculo se sale del rect por la derecha y por arriba: la unión debe ser menor que la suma
    expect(union).toBeLessThan(100 * 100 + area(ellipsePolygon(100, 100)) - inter);
    expect(union).toBeGreaterThan(100 * 100); // y mayor que el rect solo
  });

  it('caja y coordenadas relativas: (x, y) es la esquina sup.-izq. de la unión y todos los puntos son ≥ 0', () => {
    const m = mergeElements([rect('r', 100, 100, 100, 100), ellipse('c', 150, 120, 100, 100)])!;
    expect(m.x).toBeCloseTo(100, 1);
    expect(m.y).toBeCloseTo(100, 1); // el rect empieza en y=100; el círculo en 120
    expect(m.width).toBeCloseTo(150, 1); // 100..250
    expect(m.height).toBeCloseTo(120, 1); // el rect empieza en 100 y el círculo llega a 220
    const flat = m.rings!.flat();
    const xs = flat.filter((_, i) => i % 2 === 0);
    const ys = flat.filter((_, i) => i % 2 === 1);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeCloseTo(m.width, 1);
    expect(Math.max(...ys)).toBeCloseTo(m.height, 1);
    expect(m.rotation).toBe(0);
    expect(m.closed).toBe(true);
  });

  it('dos figuras separadas = 2 islas en una sola figura', () => {
    const m = mergeElements([rect('a', 0, 0, 50, 50), ellipse('b', 200, 0, 50, 50)])!;
    expect(m.rings).toHaveLength(2);
    expect(m.width).toBeCloseTo(250, 1);
    expect(evenOddArea(m.rings!)).toBeCloseTo(2500 + area(ellipsePolygon(50, 50)), 0);
  });

  it('una dona (marco de 4 rectángulos) conserva el hueco; y fusionarla otra vez con algo que la toca por fuera también', () => {
    const frame = [
      rect('t', 0, 0, 100, 20), rect('b', 0, 80, 100, 20), rect('l', 0, 0, 20, 100), rect('r', 80, 0, 20, 100),
    ];
    const donut = mergeElements(frame)!;
    expect(donut.rings).toHaveLength(2); // contorno + hueco
    expect(evenOddArea(donut.rings!)).toBeCloseTo(100 * 100 - 60 * 60, 0);
    // la dona ya fusionada, más un rectángulo pegado por fuera: el hueco sigue ahí
    const donutEl = { ...donut, id: 'd' } as DashElement;
    const again = mergeElements([donutEl, rect('x', 90, 40, 60, 20)])!;
    expect(again.rings).toHaveLength(2);
    expect(evenOddArea(again.rings!)).toBeCloseTo(100 * 100 - 60 * 60 + 50 * 20, 0);
    expect(again.mergedFrom).toEqual(['rect', 'rect', 'rect', 'rect', 'rect']); // aplana el origen de la dona
  });

  it('el hueco de una figura se rellena si otra figura lo tapa por completo', () => {
    const donutEl = { ...mergeElements([rect('t', 0, 0, 100, 20), rect('b', 0, 80, 100, 20), rect('l', 0, 0, 20, 100), rect('r', 80, 0, 20, 100)])!, id: 'd' } as DashElement;
    const m = mergeElements([donutEl, rect('e', 10, 10, 80, 80)])!;
    expect(m.rings).toHaveLength(1);
  });

  it('el resultado lleva mergedFrom, labels y notas unidos, y el estilo de la figura de capa más baja', () => {
    const a = rect('a', 0, 0, 100, 100, { label: 'Ventas', note: 'nota A', style: { fill: '#ff0000', strokeWidth: 3 } });
    const b = ellipse('b', 50, 50, 100, 100, { label: '', note: '' });
    const c = rect('c', 120, 0, 60, 60, { label: 'Metas', note: 'nota C', style: { fill: '#00ff00' } });
    const m = mergeElements([a, b, c])!;
    expect(m.mergedFrom).toEqual(['rect', 'ellipse', 'rect']);
    expect(m.label).toBe('Ventas + Metas');
    expect(m.note).toBe('nota A\nnota C');
    expect(m.style).toEqual({ fill: '#ff0000', strokeWidth: 3 });
    expect(m.style).not.toBe(a.style); // es una copia
  });

  it('un rect con radio de esquina y uno rotado se funden respetando su forma real', () => {
    const rounded = mergeElements([rect('a', 0, 0, 100, 100), rect('b', 200, 0, 100, 100)], (e) => (e.id === 'a' ? 30 : 0))!;
    expect(Math.abs(evenOddArea(rounded.rings!) - (100 * 100 - (4 - Math.PI) * 900 + 100 * 100))).toBeLessThan(30);
    const turned = mergeElements([rect('a', 0, 0, 100, 100), rect('b', 300, 0, 100, 50, { rotation: 90 })])!;
    // el segundo rect, girado 90°, ocupa x 250..300 y y 0..100
    expect(turned.width).toBeCloseTo(300, 1);
    expect(turned.rings).toHaveLength(2);
  });

  it('un trazo cerrado (freehand) también se funde, con su curva', () => {
    const tri: FreehandElement = {
      id: 'f', kind: 'freehand', x: 80, y: 0, width: 100, height: 100, rotation: 0, label: '', note: '', style: {},
      points: [0, 100, 50, 0, 100, 100], closed: true, recognizedAs: 'triangle',
    };
    const m = mergeElements([rect('r', 0, 0, 100, 100), tri])!;
    expect(m.mergedFrom).toEqual(['rect', 'freehand']);
    expect(m.rings).toHaveLength(1);
    expect(m.width).toBeCloseTo(180, 1);
  });
});

describe('fusionar: qué se puede fusionar', () => {
  const line = { id: 'l', kind: 'line', x: 0, y: 0, width: 10, height: 0, ...base, points: [0, 0, 10, 0] } as DashElement;
  const text = { id: 't', kind: 'text', x: 0, y: 0, width: 50, height: 20, ...base, align: 'left' } as DashElement;
  const open = { id: 'o', kind: 'freehand', x: 0, y: 0, width: 10, height: 10, ...base, points: [0, 0, 5, 5, 10, 0], closed: false } as DashElement;
  const comp = { id: 'k', kind: 'component', componentType: 'kpi', props: {}, x: 0, y: 0, width: 50, height: 20, ...base } as DashElement;

  it('rect, elipse y freehand cerrado sí; línea, texto, trazo abierto y moldes no', () => {
    expect(isMergeable(rect('a', 0, 0, 10, 10))).toBe(true);
    expect(isMergeable(ellipse('b', 0, 0, 10, 10))).toBe(true);
    expect(isMergeable({ ...open, closed: true } as DashElement)).toBe(true);
    for (const e of [line, text, open, comp]) expect(isMergeable(e)).toBe(false);
    expect(mergeBlockReason([rect('a', 0, 0, 10, 10), line])).toBe('kind');
    expect(mergeBlockReason([rect('a', 0, 0, 10, 10), comp])).toBe('kind');
    expect(mergeBlockReason([rect('a', 0, 0, 10, 10), rect('b', 5, 5, 10, 10, { locked: true })])).toBe('locked');
    expect(mergeBlockReason([rect('a', 0, 0, 10, 10), rect('b', 5, 5, 10, 10)])).toBeNull();
    expect(mergeElements([rect('a', 0, 0, 10, 10), line])).toBeNull();
  });
});

describe('fusionar: en el documento (un paso de historial)', () => {
  it('reemplaza las originales en la capa de la más alta, deja 1 paso y Ctrl+Z las regresa', () => {
    const s = st();
    const idA = s.addElement({ kind: 'rect', x: 0, y: 0, width: 100, height: 100, ...base, label: 'A' });
    const idX = s.addElement({ kind: 'rect', x: 500, y: 500, width: 20, height: 20, ...base, label: 'abajo-de-todo' });
    const idB = s.addElement({ kind: 'ellipse', x: 60, y: 40, width: 100, height: 100, ...base, label: 'B' });
    const idY = s.addElement({ kind: 'rect', x: 700, y: 10, width: 20, height: 20, ...base });
    st().reorder(idX, 'bottom'); // orden: X, A, B, Y
    const pastBefore = st().past.length;
    const before = structuredClone(selectElements(st()));
    expect(selectElements(st()).map((e) => e.id)).toEqual([idX, idA, idB, idY]);

    expect(mergeInStore([idA, idB])).toBe('ok');
    const after = selectElements(st());
    expect(after).toHaveLength(3);
    expect(after.map((e) => e.kind)).toEqual(['rect', 'freehand', 'rect']); // X, fusión (capa de B), Y
    expect(after[0].id).toBe(idX);
    expect(after[2].id).toBe(idY);
    const merged = after[1] as FreehandElement;
    expect(merged.label).toBe('A + B');
    expect(merged.mergedFrom).toEqual(['rect', 'ellipse']);
    expect(st().selectedIds).toEqual([merged.id]);
    expect(st().past.length).toBe(pastBefore + 1);

    st().undo();
    expect(selectElements(st())).toEqual(before);
    st().redo();
    expect(selectElements(st()).map((e) => e.kind)).toEqual(['rect', 'freehand', 'rect']);
  });

  it('con una selección no fusionable no cambia nada ni crea historial', () => {
    const s = st();
    const a = s.addElement({ kind: 'rect', x: 0, y: 0, width: 10, height: 10, ...base });
    const l = s.addElement({ kind: 'line', x: 0, y: 0, width: 10, height: 0, ...base, points: [0, 0, 10, 0] });
    const n = st().past.length;
    expect(mergeInStore([a, l])).toBe('blocked');
    expect(st().past.length).toBe(n);
    expect(selectElements(st())).toHaveLength(2);
  });
});

describe('figuras fusionadas: redimensionar', () => {
  it('scaleFreehand escala puntos y anillos y escribe width/height reales', () => {
    const m = mergeElements([rect('a', 0, 0, 100, 100), rect('b', 200, 0, 100, 50)])! as FreehandElement;
    const s = scaleFreehand(m, 2, 0.5);
    expect(s.width).toBeCloseTo(m.width * 2, 2);
    expect(s.height).toBeCloseTo(m.height * 0.5, 2);
    expect(s.rings).toHaveLength(2);
    const xs = s.rings!.flat().filter((_, i) => i % 2 === 0);
    expect(Math.max(...xs)).toBeCloseTo(m.width * 2, 1);
    expect(s.points).toEqual(s.rings![0]);
  });

  it('no deja que una dimensión baje de 8 px', () => {
    const m = { ...mergeElements([rect('a', 0, 0, 100, 100), rect('b', 50, 50, 100, 100)])!, id: 'm' } as FreehandElement;
    const s = scaleFreehand(m, 0.01, 1);
    expect(s.width).toBeGreaterThanOrEqual(8);
  });
});
