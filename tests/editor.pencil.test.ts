import { describe, it, expect } from 'vitest';
import {
  absolutePoints, isClosedStroke, isStraight, pathLength, rdp, recognizeClosedShape, reshapeFreehand, resample,
  straightEnd, strokeToElement, type StrokeOptions,
} from '../src/editor/pencil';
import type { FreehandElement } from '../src/types/document';
import type { Pt } from '../src/editor/geometry';

/** Ruido determinista (LCG) para que las pruebas no cambien entre corridas. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296 - 0.5; // −0.5..0.5
  };
}

/** Recorre una función de t∈[0,1] y le suma temblor de mano. */
function walk(f: (t: number) => Pt, n: number, noise: number, seed: number, t1 = 1): Pt[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const p = f((i / (n - 1)) * t1);
    return { x: p.x + r() * 2 * noise, y: p.y + r() * 2 * noise };
  });
}

const circle = (cx: number, cy: number, rx: number, ry: number, seed: number, noise = 2.5, over = 1.03): Pt[] =>
  walk((t) => ({ x: cx + rx * Math.cos(-Math.PI / 2 + t * 2 * Math.PI), y: cy + ry * Math.sin(-Math.PI / 2 + t * 2 * Math.PI) }), 70, noise, seed, over);

/** Rectángulo recorrido por sus 4 lados; `round` suaviza las esquinas como lo hace una mano. */
function rectStroke(x: number, y: number, w: number, h: number, seed: number, noise = 2, round = 0, over = 1.02): Pt[] {
  const corners: Pt[] = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }];
  const per = 2 * (w + h);
  return walk((t) => {
    let d = t * per;
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[i + 1];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (d <= l || i === 3) {
        const u = Math.min(1, d / l);
        let px = a.x + (b.x - a.x) * u;
        let py = a.y + (b.y - a.y) * u;
        // esquinas redondeadas: dentro de `round` px de una esquina, el punto se mete hacia el centro
        const dc = Math.min(d, l - d);
        if (round > 0 && dc < round) {
          const k = ((round - dc) / round) * round * 0.35;
          px += (x + w / 2 - px) * (k / (w / 2));
          py += (y + h / 2 - py) * (k / (h / 2));
        }
        return { x: px, y: py };
      }
      d -= l;
    }
    return corners[0];
  }, 90, noise, seed, over);
}

function triangleStroke(a: Pt, b: Pt, c: Pt, seed: number, noise = 2): Pt[] {
  const v = [a, b, c, a];
  const lens = [0, 1, 2].map((i) => Math.hypot(v[i + 1].x - v[i].x, v[i + 1].y - v[i].y));
  const total = lens[0] + lens[1] + lens[2];
  return walk((t) => {
    let d = t * total;
    for (let i = 0; i < 3; i++) {
      if (d <= lens[i] || i === 2) {
        const u = Math.min(1, d / lens[i]);
        return { x: v[i].x + (v[i + 1].x - v[i].x) * u, y: v[i].y + (v[i + 1].y - v[i].y) * u };
      }
      d -= lens[i];
    }
    return a;
  }, 80, noise, seed, 1.01);
}

const opts = (p: Partial<StrokeOptions> = {}): StrokeOptions => ({ tolerance: 1.5, minLength: 3, shift: false, autoRound: true, ...p });

describe('lápiz: simplificado y trazo recto', () => {
  it('RDP conserva extremos y esquinas, y descarta puntos casi alineados', () => {
    const pts: Pt[] = [];
    for (let x = 0; x <= 100; x += 5) pts.push({ x, y: x % 10 === 0 ? 0.4 : -0.4 }); // casi recta con temblor
    for (let y = 5; y <= 100; y += 5) pts.push({ x: 100, y });
    const out = rdp(pts, 1.5);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1]);
    expect(out.length).toBeLessThanOrEqual(4);
    expect(out.some((p) => p.x === 100 && Math.abs(p.y) < 1)).toBe(true); // la esquina sigue ahí
  });

  it('RDP con una tolerancia enorme deja solo los extremos; con 0 deja todo', () => {
    const pts = walk((t) => ({ x: t * 200, y: Math.sin(t * 6) * 20 }), 50, 0, 1);
    expect(rdp(pts, 1000)).toHaveLength(2);
    expect(rdp(pts, 0).length).toBeGreaterThan(40);
  });

  it('detecta una línea casi recta (con temblor) y rechaza un arco', () => {
    const line = walk((t) => ({ x: 20 + t * 300, y: 50 + t * 40 }), 40, 2.5, 7);
    expect(isStraight(line)).toBe(true);
    const arc = walk((t) => ({ x: 20 + t * 300, y: 50 + Math.sin(t * Math.PI) * 60 }), 40, 0, 7);
    expect(isStraight(arc)).toBe(false);
    const there = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 5, y: 0 }]; // ida y vuelta
    expect(isStraight(there)).toBe(false);
  });

  it('con Shift el ángulo se pega a 0/45/90° solo si está cerca', () => {
    const a = { x: 100, y: 100 };
    const h = straightEnd(a, { x: 300, y: 108 }); // ~2.3° → horizontal
    expect(h.y).toBeCloseTo(100, 5);
    expect(h.x).toBeCloseTo(100 + Math.hypot(200, 8), 3);
    const d = straightEnd(a, { x: 300, y: 290 }); // ~43.5° → 45°
    expect(d.x - 100).toBeCloseTo(d.y - 100, 5);
    const v = straightEnd(a, { x: 96, y: 400 }); // casi vertical
    expect(v.x).toBeCloseTo(100, 5);
    const free = straightEnd(a, { x: 300, y: 160 }); // ~16.7°: no se pega
    expect(free).toEqual({ x: 300, y: 160 });
  });

  it('resample da n puntos a distancias parecidas', () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    const r = resample(pts, 11, false);
    expect(r).toHaveLength(11);
    expect(r[5].x).toBeCloseTo(50, 5);
    expect(pathLength(r)).toBeCloseTo(100, 5);
  });
});

describe('lápiz: reconocimiento de figuras', () => {
  it('círculo tembloroso → elipse con la caja del trazo', () => {
    const pts = circle(300, 300, 80, 80, 11);
    expect(isClosedStroke(pts)).toBe(true);
    const r = recognizeClosedShape(pts);
    expect(r?.shape).toBe('ellipse');
    if (r?.shape === 'ellipse') {
      expect(r.width).toBeGreaterThan(150);
      expect(r.width).toBeLessThan(175);
      expect(Math.abs(r.x + r.width / 2 - 300)).toBeLessThan(6);
    }
  });

  it('elipse alargada → elipse', () => {
    const r = recognizeClosedShape(circle(300, 300, 130, 55, 5));
    expect(r?.shape).toBe('ellipse');
  });

  it('rectángulo con temblor → rect sin rotación y con la caja del trazo', () => {
    const pts = rectStroke(100, 100, 240, 140, 3);
    expect(isClosedStroke(pts)).toBe(true);
    const r = recognizeClosedShape(pts);
    expect(r?.shape).toBe('rect');
    if (r?.shape === 'rect') {
      expect(r.rotation).toBe(0);
      expect(Math.abs(r.width - 240)).toBeLessThan(10);
      expect(Math.abs(r.height - 140)).toBeLessThan(10);
    }
  });

  it('rectángulo de mano alzada con esquinas redondeadas e irregulares → rect', () => {
    const r = recognizeClosedShape(rectStroke(60, 80, 300, 180, 21, 3.5, 28));
    expect(r?.shape).toBe('rect');
  });

  it('rectángulo inclinado 25° → rect con rotación; inclinado 6° → sin rotación', () => {
    const tilt = (deg: number, seed: number) => {
      const rad = (deg * Math.PI) / 180;
      return rectStroke(0, 0, 260, 140, seed, 1.5).map((p) => ({ x: 400 + p.x * Math.cos(rad) - p.y * Math.sin(rad), y: 200 + p.x * Math.sin(rad) + p.y * Math.cos(rad) }));
    };
    const a = recognizeClosedShape(tilt(25, 4));
    expect(a?.shape).toBe('rect');
    if (a?.shape === 'rect') {
      expect(Math.abs(a.rotation - 25)).toBeLessThan(4);
      expect(Math.abs(a.width - 260)).toBeLessThan(14);
      expect(Math.abs(a.height - 140)).toBeLessThan(14);
    }
    const b = recognizeClosedShape(tilt(6, 4));
    expect(b?.shape).toBe('rect');
    if (b?.shape === 'rect') expect(b.rotation).toBe(0);
  });

  it('triángulo → 3 vértices limpios cerca de las esquinas dibujadas', () => {
    const A = { x: 300, y: 80 };
    const B = { x: 420, y: 300 };
    const C = { x: 160, y: 300 };
    const r = recognizeClosedShape(triangleStroke(A, B, C, 9));
    expect(r?.shape).toBe('triangle');
    if (r?.shape === 'triangle') {
      for (const corner of [A, B, C]) {
        expect(Math.min(...r.vertices.map((v) => Math.hypot(v.x - corner.x, v.y - corner.y)))).toBeLessThan(14);
      }
    }
  });

  it('un garabato cerrado no se reconoce', () => {
    const r = rng(99);
    const scribble = walk((t) => ({ x: 200 + Math.cos(t * 17) * 90 * (0.4 + Math.abs(Math.sin(t * 5))), y: 200 + Math.sin(t * 23) * 90 * (0.4 + Math.abs(Math.cos(t * 3))) }), 120, 6, 5);
    scribble.push({ x: scribble[0].x + r() * 4, y: scribble[0].y + r() * 4 });
    expect(recognizeClosedShape(scribble)).toBeNull();
    // un círculo dibujado dos veces también se descarta (largo ≈ el doble)
    const twice = [...circle(300, 300, 80, 80, 2, 1.5, 1), ...circle(300, 300, 80, 80, 3, 1.5, 1)];
    expect(recognizeClosedShape(twice)).toBeNull();
  });

  it('una forma de "C" o "U" abierta no se considera cerrada', () => {
    const u = walk((t) => ({ x: 100 + Math.cos(Math.PI * (0.15 + 1.4 * t)) * 80, y: 200 + Math.sin(Math.PI * (0.15 + 1.4 * t)) * 80 }), 50, 1, 3);
    expect(isClosedStroke(u)).toBe(false);
  });
});

describe('lápiz: de trazo a elemento', () => {
  it('trazo libre abierto: se simplifica, guarda caja y puntos relativos a (x, y)', () => {
    const pts = walk((t) => ({ x: 200 + t * 200, y: 300 + Math.sin(t * Math.PI * 2) * 60 }), 100, 0, 1);
    const el = strokeToElement(pts, opts())!;
    expect(el.kind).toBe('freehand');
    if (el.kind !== 'freehand') return;
    expect(el.closed).toBe(false);
    expect(el.points.length).toBeLessThan(pts.length * 2);
    const xs = el.points.filter((_, i) => i % 2 === 0);
    const ys = el.points.filter((_, i) => i % 2 === 1);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...xs)).toBeCloseTo(el.width, 1);
    expect(Math.max(...ys)).toBeCloseTo(el.height, 1);
    expect(el.x).toBeCloseTo(200, 0);
    expect(el.y).toBeGreaterThan(235);
  });

  it('casi recta → línea; con Shift → recta desde el inicio; garabato → trazo', () => {
    const near = walk((t) => ({ x: 50 + t * 400, y: 80 + t * 20 }), 60, 3, 2);
    expect(strokeToElement(near, opts())?.kind).toBe('line');
    const wobbly = walk((t) => ({ x: 50 + t * 300, y: 100 + Math.sin(t * 9) * 40 }), 60, 1, 2);
    const shifted = strokeToElement(wobbly, opts({ shift: true }))!;
    expect(shifted.kind).toBe('line');
    if (shifted.kind === 'line') expect(shifted.points.length).toBe(4);
    const squiggle = strokeToElement(wobbly, opts())!;
    expect(squiggle.kind).toBe('freehand');
  });

  it('círculo → ellipse, rectángulo → rect, triángulo → freehand cerrado recognizedAs "triangle"', () => {
    expect(strokeToElement(circle(300, 300, 70, 70, 8), opts())?.kind).toBe('ellipse');
    expect(strokeToElement(rectStroke(100, 100, 200, 120, 8), opts())?.kind).toBe('rect');
    const tri = strokeToElement(triangleStroke({ x: 300, y: 80 }, { x: 420, y: 300 }, { x: 160, y: 300 }, 4), opts())!;
    expect(tri.kind).toBe('freehand');
    if (tri.kind === 'freehand') {
      expect(tri.recognizedAs).toBe('triangle');
      expect(tri.closed).toBe(true);
      expect(tri.points).toHaveLength(6);
    }
  });

  it('con "redondear" apagado, el trazo queda tal cual (abierto, sin reconocer)', () => {
    const pts = circle(300, 300, 70, 70, 8);
    const el = strokeToElement(pts, opts({ autoRound: false }))!;
    expect(el.kind).toBe('freehand');
    if (el.kind === 'freehand') {
      expect(el.closed).toBe(false);
      expect(el.recognizedAs).toBeNull();
    }
  });

  it('un clic o un trazo diminuto no crea nada', () => {
    expect(strokeToElement([{ x: 10, y: 10 }, { x: 10.5, y: 10.5 }], opts())).toBeNull();
    expect(strokeToElement([{ x: 10, y: 10 }], opts())).toBeNull();
  });

  it('un círculo cerrado sin reconocer (con el redondeo encendido) queda como freehand cerrado', () => {
    const blob = walk((t) => ({ x: 300 + Math.cos(t * 2 * Math.PI) * 90, y: 300 + Math.sin(t * 2 * Math.PI) * 90 * (0.45 + 0.3 * Math.abs(Math.cos(t * 6))) }), 80, 0, 1, 1.0);
    blob.push({ ...blob[0] });
    const el = strokeToElement(blob, opts())!;
    // sea lo que sea que decida el reconocedor, no debe perder el cierre
    expect(['freehand', 'ellipse', 'rect']).toContain(el.kind);
    if (el.kind === 'freehand') expect(el.closed).toBe(true);
  });
});

describe('lápiz: robustez del reconocimiento (60 semillas de ruido por figura)', () => {
  const tally: Record<string, Record<string, number>> = {};
  const add = (k: string, r: string) => {
    tally[k] ??= {};
    tally[k][r] = (tally[k][r] ?? 0) + 1;
  };
  for (let s = 1; s <= 60; s++) {
    const nz = 1 + (s % 4);
    add('circle', recognizeClosedShape(circle(300, 300, 40 + (s % 5) * 20, 40 + (s % 5) * 20, s, nz))?.shape ?? 'null');
    add('ellipse', recognizeClosedShape(circle(300, 300, 120, 50 + (s % 4) * 10, s, nz))?.shape ?? 'null');
    add('rect', recognizeClosedShape(rectStroke(100, 100, 100 + (s % 6) * 40, 60 + (s % 5) * 30, s, nz))?.shape ?? 'null');
    add('rectRound', recognizeClosedShape(rectStroke(100, 100, 160 + (s % 6) * 40, 100 + (s % 5) * 30, s, nz, 20 + (s % 3) * 8))?.shape ?? 'null');
    add('tri', recognizeClosedShape(triangleStroke({ x: 300, y: 80 }, { x: 420 + (s % 5) * 10, y: 300 }, { x: 160, y: 300 - (s % 4) * 20 }, s, nz))?.shape ?? 'null');
    add(
      'scribble',
      recognizeClosedShape(
        walk((t) => ({ x: 200 + Math.cos(t * (11 + (s % 7))) * 90 * (0.4 + Math.abs(Math.sin(t * 5))), y: 200 + Math.sin(t * (17 + (s % 5))) * 90 * (0.4 + Math.abs(Math.cos(t * 3))) }), 120, 6, s),
      )?.shape ?? 'null',
    );
  }
  it('acierta casi siempre y nunca confunde un garabato con una figura', () => {
    const n = (k: string, shape: string) => tally[k][shape] ?? 0;
    expect(n('circle', 'ellipse')).toBeGreaterThanOrEqual(55);
    expect(n('ellipse', 'ellipse')).toBeGreaterThanOrEqual(55);
    expect(n('rect', 'rect')).toBeGreaterThanOrEqual(55);
    expect(n('rectRound', 'rect') + n('rectRound', 'ellipse')).toBeGreaterThanOrEqual(58);
    expect(n('rectRound', 'rect')).toBeGreaterThanOrEqual(50);
    expect(n('tri', 'triangle')).toBeGreaterThanOrEqual(55);
    expect(n('scribble', 'null')).toBe(60);
  });
});

describe('lápiz: reconocer a demanda (Inspector)', () => {
  const asFreehand = (draft: NonNullable<ReturnType<typeof strokeToElement>>, closed: boolean): FreehandElement =>
    ({ ...(draft as FreehandElement), id: 'f1', closed, label: 'hola', note: 'nota', style: { stroke: '#ff0000' } });

  it('Convertir en figura perfecta: un trazo cerrado se vuelve elipse y conserva id, texto, nota y color', () => {
    const raw = strokeToElement(circle(300, 300, 70, 70, 8), opts({ autoRound: false }))!;
    // al apagar el redondeo el trazo queda abierto; en el Inspector se cierra y luego se pide la figura
    const el = asFreehand(raw, true);
    const out = reshapeFreehand(el, 'shape');
    expect(out?.kind).toBe('ellipse');
    expect(out?.id).toBe('f1');
    expect(out?.label).toBe('hola');
    expect(out?.note).toBe('nota');
    expect(out?.style.stroke).toBe('#ff0000');
  });

  it('Enderezar: un trazo casi recto se vuelve línea; uno curvo no (null)', () => {
    const rawLine = strokeToElement(walk((t) => ({ x: 20 + t * 300, y: 50 + t * 10 + Math.sin(t * 5) * 12 }), 40, 0.5, 3), opts({ autoRound: false }))!;
    expect(reshapeFreehand(asFreehand(rawLine, false), 'straighten')?.kind).toBe('line');
    const rawArc = strokeToElement(walk((t) => ({ x: 20 + t * 300, y: 50 + Math.sin(t * Math.PI) * 120 }), 40, 0, 3), opts({ autoRound: false }))!;
    expect(reshapeFreehand(asFreehand(rawArc, false), 'straighten')).toBeNull();
    expect(reshapeFreehand(asFreehand(rawArc, false), 'shape')).toBeNull();
  });

  it('absolutePoints aplica posición y rotación', () => {
    const pts = absolutePoints({ x: 10, y: 20, rotation: 90, points: [10, 0, 10, 10] });
    expect(pts[0].x).toBeCloseTo(10, 5);
    expect(pts[0].y).toBeCloseTo(30, 5);
    expect(pts[1].x).toBeCloseTo(0, 5);
  });
});
