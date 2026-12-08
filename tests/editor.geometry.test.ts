import { describe, it, expect } from 'vitest';
import type { DashElement, GridSettings } from '../src/types/document';
import {
  alignPatches, boxFromDrag, buildSnapTargets, cascadePosition, cloneElements, columnRects, computeResizeSnap,
  computeSnap, constrainLineEnd, distributePatches, expandToGroups, fitImageSize, fitView, groupsIn, labelRect,
  lineEnds, lineGeometry, marqueeHits, normalizeAngle, rotatedBounds, selectionBounds, unionBox, zoomAt,
} from '../src/editor/geometry';

const grid: GridSettings = { columns: 12, gutter: 16, margin: 24, snap: true, show: true };
const canvas = { width: 1440, height: 900 };

function rect(id: string, x: number, y: number, w: number, h: number, extra: Partial<DashElement> = {}): DashElement {
  return { id, kind: 'rect', x, y, width: w, height: h, rotation: 0, label: '', note: '', style: {}, ...extra } as DashElement;
}

describe('imagen: ajustar a 320 px', () => {
  it('reduce una imagen grande conservando la proporción', () => {
    expect(fitImageSize(1600, 800)).toEqual({ width: 320, height: 160 });
    expect(fitImageSize(600, 1200)).toEqual({ width: 160, height: 320 });
  });
  it('no agranda una imagen pequeña', () => {
    expect(fitImageSize(100, 50)).toEqual({ width: 100, height: 50 });
  });
  it('nunca devuelve 0', () => {
    const s = fitImageSize(4000, 1);
    expect(s.width).toBe(320);
    expect(s.height).toBeGreaterThanOrEqual(1);
  });
});

describe('cuadrícula', () => {
  it('reparte 12 columnas con margen y separación', () => {
    const cols = columnRects(canvas, grid);
    expect(cols).toHaveLength(12);
    expect(cols[0].x).toBe(24);
    const last = cols[11];
    expect(last.x + last.width).toBeCloseTo(1440 - 24, 6);
    expect(cols[1].x - (cols[0].x + cols[0].width)).toBeCloseTo(16, 6);
  });
});

describe('imán y guías', () => {
  const targets = buildSnapTargets(canvas, grid, []);

  // una sola columna: solo hay líneas en el margen, el centro y los bordes del papel
  const simple = buildSnapTargets(canvas, { ...grid, columns: 1, gutter: 0 }, []);

  it('pega el borde izquierdo al margen si está dentro del umbral', () => {
    const r = computeSnap({ x: 27, y: 300, width: 200, height: 100 }, simple, 6);
    expect(r.dx).toBe(-3);
    expect(r.guides.some((g) => g.orientation === 'v' && g.pos === 24)).toBe(true);
  });

  it('elige el borde o centro más cercano entre las 12 columnas', () => {
    const r = computeSnap({ x: 27, y: 300, width: 200, height: 100 }, targets, 6);
    expect(Math.abs(r.dx)).toBeLessThanOrEqual(3);
    expect(r.dx).not.toBe(0);
  });

  it('no actúa fuera del umbral', () => {
    const r = computeSnap({ x: 31, y: 301, width: 200, height: 100 }, simple, 6);
    expect(r.dx).toBe(0);
    expect(r.dy).toBe(0);
    expect(r.guides).toHaveLength(0);
  });

  it('se pega al borde derecho de una columna usando el borde derecho del elemento', () => {
    const col = columnRects(canvas, grid)[2];
    const right = col.x + col.width;
    const r = computeSnap({ x: right - 200 + 2, y: 400, width: 200, height: 50 }, targets, 6);
    expect(r.dx).toBeCloseTo(-2, 6);
  });

  it('alinea con los bordes y centros de otros elementos y dibuja la guía entre ambos', () => {
    const other = rect('a', 500, 100, 300, 80);
    const t = buildSnapTargets(canvas, { ...grid, margin: 0, columns: 1, gutter: 0 }, [rotatedBounds(other)]);
    // centro del elemento en movimiento a 3 px del centro de "a" (x = 650)
    const r = computeSnap({ x: 653 - 50, y: 600, width: 100, height: 40 }, t, 6);
    expect(r.dx).toBe(-3);
    const g = r.guides.find((x) => x.orientation === 'v' && x.pos === 650);
    expect(g).toBeDefined();
    expect(g!.from).toBe(100); // arranca en el borde superior de "a"
    expect(g!.to).toBe(640); // termina en el borde inferior del elemento movido
  });

  it('elige el objetivo más cercano cuando hay varios', () => {
    const t = { xs: [{ pos: 100, from: 0, to: 10, kind: 'grid' as const }, { pos: 104, from: 0, to: 10, kind: 'grid' as const }], ys: [] };
    const r = computeSnap({ x: 103, y: 0, width: 10, height: 10 }, t, 6);
    expect(r.dx).toBe(1);
  });

  it('al redimensionar solo se pegan los bordes que se mueven', () => {
    const t = buildSnapTargets(canvas, grid, []);
    const oldBox = { x: 100, y: 100, width: 200, height: 100 };
    const newBox = { x: 100, y: 100, width: 227, height: 100 }; // borde derecho en 327
    const col = columnRects(canvas, grid)[2];
    const target = col.x + col.width; // 24 + 2*(w+16) + w
    const r = computeResizeSnap(oldBox, { ...newBox, width: target - 100 + 3 }, t, 6);
    expect(r.box.x).toBe(100);
    expect(r.box.x + r.box.width).toBeCloseTo(target, 6);
  });

  it('al redimensionar respeta el tamaño mínimo', () => {
    const t = { xs: [{ pos: 105, from: 0, to: 10, kind: 'grid' as const }], ys: [] };
    const r = computeResizeSnap({ x: 100, y: 0, width: 50, height: 20 }, { x: 100, y: 0, width: 10, height: 20 }, t, 6, 8);
    // pegar el borde derecho a 105 dejaría ancho 5 < 8: se ignora
    expect(r.box.width).toBe(10);
  });
});

describe('alinear y distribuir', () => {
  const a = rect('a', 100, 50, 100, 40);
  const b = rect('b', 300, 120, 60, 80);
  const c = rect('c', 600, 10, 40, 40);

  it('alinea a la izquierda de la caja que los envuelve', () => {
    const p = alignPatches([a, b, c], 'left');
    expect(p.map((x) => x.patch.x)).toEqual([100, 100, 100]);
    expect(p.map((x) => x.patch.y)).toEqual([50, 120, 10]);
  });

  it('centra verticalmente (medio)', () => {
    const p = alignPatches([a, b, c], 'vmiddle');
    // caja: y de 10 a 200 → centro 105
    expect(p[0].patch.y + 20).toBeCloseTo(105, 6);
    expect(p[1].patch.y + 40).toBeCloseTo(105, 6);
    expect(p[2].patch.y + 20).toBeCloseTo(105, 6);
  });

  it('alinea a la derecha y abajo', () => {
    const r = alignPatches([a, b, c], 'right');
    expect(r.map((x) => x.patch.x + [100, 60, 40][r.indexOf(x)])).toEqual([640, 640, 640]);
    const bt = alignPatches([a, b, c], 'bottom');
    expect(bt.map((x) => x.patch.y + [40, 80, 40][bt.indexOf(x)])).toEqual([200, 200, 200]);
  });

  it('distribuye horizontalmente con huecos iguales', () => {
    const p = distributePatches([c, a, b], 'h'); // desordenados a propósito
    const byId = Object.fromEntries(p.map((x) => [x.id, x.patch.x]));
    // a: 100..200, c termina en 640; suma de anchos = 200 → hueco = (540-200)/2 = 170
    expect(byId.a).toBe(100);
    expect(byId.b).toBe(370);
    expect(byId.c).toBe(600);
  });

  it('distribuir necesita 3 o más elementos', () => {
    expect(distributePatches([a, b], 'h')).toEqual([]);
    expect(alignPatches([a], 'left')).toEqual([]);
  });
});

describe('grupos y selección', () => {
  const els = [rect('a', 0, 0, 10, 10, { groupId: 'g1' }), rect('b', 20, 0, 10, 10), rect('c', 40, 0, 10, 10, { groupId: 'g1' }), rect('d', 60, 0, 10, 10, { groupId: 'g2' })];

  it('seleccionar un miembro selecciona todo el grupo (en orden del documento)', () => {
    expect(expandToGroups(els, ['c'])).toEqual(['a', 'c']);
    expect(expandToGroups(els, ['b'])).toEqual(['b']);
    expect(expandToGroups(els, ['b', 'd'])).toEqual(['b', 'd']);
  });

  it('lista los grupos tocados por la selección', () => {
    expect(groupsIn(els, ['a', 'b', 'd']).sort()).toEqual(['g1', 'g2']);
  });

  it('calcula la caja del grupo', () => {
    expect(selectionBounds(els, expandToGroups(els, ['a']))).toEqual({ x: 0, y: 0, width: 50, height: 10 });
    expect(unionBox([])).toBeNull();
  });

  it('al clonar, el grupo copiado es otro grupo', () => {
    let n = 0;
    const copies = cloneElements(els.filter((e) => e.groupId === 'g1'), () => 'n' + ++n, 24);
    expect(copies[0].groupId).toBe(copies[1].groupId);
    expect(copies[0].groupId).not.toBe('g1');
    expect(copies[0].x).toBe(24);
    expect(copies.map((c) => c.id)).toEqual(['n1', 'n3']);
  });

  it('el marco de selección ignora ocultos y bloqueados', () => {
    const all = [rect('a', 0, 0, 10, 10), rect('b', 5, 5, 10, 10, { hidden: true }), rect('c', 8, 8, 10, 10, { locked: true }), rect('d', 100, 100, 10, 10)];
    expect(marqueeHits(all, { x: 0, y: 0, width: 20, height: 20 })).toEqual(['a']);
  });
});

describe('geometría de dibujo', () => {
  it('Shift fuerza un cuadrado en cualquier dirección', () => {
    expect(boxFromDrag({ x: 100, y: 100 }, { x: 160, y: 130 }, true)).toEqual({ x: 100, y: 100, width: 60, height: 60 });
    expect(boxFromDrag({ x: 100, y: 100 }, { x: 40, y: 90 }, true)).toEqual({ x: 40, y: 40, width: 60, height: 60 });
  });

  it('Shift ajusta la línea a 0/45/90°', () => {
    const e0 = constrainLineEnd({ x: 0, y: 0 }, { x: 100, y: 10 }, true);
    expect(e0.y).toBeCloseTo(0, 5);
    const e45 = constrainLineEnd({ x: 0, y: 0 }, { x: 100, y: 80 }, true);
    expect(e45.x).toBeCloseTo(e45.y, 5);
    const e90 = constrainLineEnd({ x: 0, y: 0 }, { x: 5, y: 100 }, true);
    expect(e90.x).toBeCloseTo(0, 5);
    expect(constrainLineEnd({ x: 0, y: 0 }, { x: 100, y: 10 }, false)).toEqual({ x: 100, y: 10 });
  });

  it('la geometría de una línea guarda puntos relativos y se puede recuperar', () => {
    const g = lineGeometry({ x: 300, y: 200 }, { x: 100, y: 250 });
    expect(g).toMatchObject({ x: 100, y: 200, width: 200, height: 50, points: [200, 0, 0, 50] });
    const ends = lineEnds({ x: g.x, y: g.y, points: g.points });
    expect(ends).toEqual([{ x: 300, y: 200 }, { x: 100, y: 250 }]);
  });

  it('la caja de un elemento rotado 90° intercambia ancho y alto', () => {
    const b = rotatedBounds({ x: 100, y: 100, width: 200, height: 50, rotation: 90 });
    expect(b.width).toBeCloseTo(50, 6);
    expect(b.height).toBeCloseTo(200, 6);
    expect(b.x).toBeCloseTo(50, 6);
  });

  it('normaliza ángulos a -180..180', () => {
    expect(normalizeAngle(270)).toBe(-90);
    expect(normalizeAngle(-190)).toBe(170);
    expect(normalizeAngle(360)).toBe(0);
  });

  it('la etiqueta de molde ocupa la franja superior; la de figura, todo el cuadro', () => {
    expect(labelRect({ kind: 'component', width: 300, height: 200 })).toMatchObject({ y: 0, height: 36, valign: 'middle' });
    expect(labelRect({ kind: 'rect', width: 160, height: 100 })).toMatchObject({ width: 160, height: 100, align: 'center' });
  });

  it('coloca en cascada si ya hay un elemento justo ahí', () => {
    const p = cascadePosition([rect('a', 100, 100, 10, 10), rect('b', 124, 124, 10, 10)], 100, 100);
    expect(p).toEqual({ x: 148, y: 148 });
  });
});

describe('vista: zoom y ajuste', () => {
  it('ajustar deja el papel centrado y completo', () => {
    const v = fitView({ width: 1000, height: 700 }, { width: 1440, height: 900 }, 40);
    expect(v.scale).toBeCloseTo(Math.min(920 / 1440, 620 / 900), 6);
    expect(v.x).toBeCloseTo((1000 - 1440 * v.scale) / 2, 6);
    expect(v.y).toBeCloseTo((700 - 900 * v.scale) / 2, 6);
  });

  it('nunca agranda más de 100 % al ajustar', () => {
    expect(fitView({ width: 3000, height: 2000 }, { width: 390, height: 844 }).scale).toBe(1);
  });

  it('el zoom hacia el puntero deja fijo el punto bajo el cursor', () => {
    const v0 = { scale: 0.5, x: 100, y: 50 };
    const px = 400;
    const py = 300;
    const docBefore = { x: (px - v0.x) / v0.scale, y: (py - v0.y) / v0.scale };
    const v1 = zoomAt(v0, 1.5, px, py);
    expect((px - v1.x) / v1.scale).toBeCloseTo(docBefore.x, 6);
    expect((py - v1.y) / v1.scale).toBeCloseTo(docBefore.y, 6);
    expect(zoomAt(v0, 99, px, py).scale).toBe(4);
  });
});
