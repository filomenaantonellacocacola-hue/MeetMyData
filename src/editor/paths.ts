// Trazado de contornos de trazos libres (sin React ni Konva): la misma curva se usa para dibujar
// en el lienzo (Konva Context) y para convertirla en polígono al fusionar. DUEÑA: Astra (T4).
import type { Pt } from './geometry';

/** Lo mínimo que necesita un "lienzo" para trazar (Konva.Context y CanvasRenderingContext2D lo cumplen). */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}

interface Ctl {
  before: Pt;
  after: Pt;
}

/** Puntos de control de la curva de Konva (Line con `tension`) para el punto `cur` entre `prev` y `next`. */
function controls(prev: Pt, cur: Pt, next: Pt, t: number): Ctl {
  const d01 = Math.hypot(cur.x - prev.x, cur.y - prev.y);
  const d12 = Math.hypot(next.x - cur.x, next.y - cur.y);
  const sum = d01 + d12;
  if (sum === 0) return { before: cur, after: cur };
  const fa = (t * d01) / sum;
  const fb = (t * d12) / sum;
  const vx = next.x - prev.x;
  const vy = next.y - prev.y;
  return { before: { x: cur.x - fa * vx, y: cur.y - fa * vy }, after: { x: cur.x + fb * vx, y: cur.y + fb * vy } };
}

const toPts = (flat: number[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i], y: flat[i + 1] });
  return out;
};

/** Traza un trazo (puntos planos [x1,y1,x2,y2…]) en `sink`. Con tension > 0 usa curvas suaves como Konva.
 *  Si `closed`, termina con closePath(). No llama a beginPath(). */
export function tracePath(sink: PathSink, flat: number[], closed: boolean, tension: number): void {
  const p = toPts(flat);
  const n = p.length;
  if (n === 0) return;
  sink.moveTo(p[0].x, p[0].y);
  if (n === 1) {
    sink.lineTo(p[0].x, p[0].y); // un punto: con lineCap redondo se ve como un punto
    return;
  }
  if (tension <= 0 || n < 3) {
    for (let i = 1; i < n; i++) sink.lineTo(p[i].x, p[i].y);
    if (closed) sink.closePath();
    return;
  }
  const at = (i: number) => p[((i % n) + n) % n];
  if (closed) {
    const ctl = p.map((_, i) => controls(at(i - 1), at(i), at(i + 1), tension));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      sink.bezierCurveTo(ctl[i].after.x, ctl[i].after.y, ctl[j].before.x, ctl[j].before.y, p[j].x, p[j].y);
    }
    sink.closePath();
    return;
  }
  const ctl: Ctl[] = p.map((_, i) => (i === 0 || i === n - 1 ? { before: p[i], after: p[i] } : controls(p[i - 1], p[i], p[i + 1], tension)));
  // primer tramo: curva cuadrática con el control "antes" del punto 1 (como Konva)
  const quad = (a: Pt, q: Pt, b: Pt) =>
    sink.bezierCurveTo(a.x + (2 / 3) * (q.x - a.x), a.y + (2 / 3) * (q.y - a.y), b.x + (2 / 3) * (q.x - b.x), b.y + (2 / 3) * (q.y - b.y), b.x, b.y);
  quad(p[0], ctl[1].before, p[1]);
  for (let i = 1; i < n - 2; i++) {
    sink.bezierCurveTo(ctl[i].after.x, ctl[i].after.y, ctl[i + 1].before.x, ctl[i + 1].before.y, p[i + 1].x, p[i + 1].y);
  }
  if (n >= 3) quad(p[n - 2], ctl[n - 2].after, p[n - 1]);
}

/** El mismo contorno convertido en una lista de puntos (curvas muestreadas en `steps` pasos). */
export function flattenPath(flat: number[], closed: boolean, tension: number, steps = 8): Pt[] {
  const out: Pt[] = [];
  let cur: Pt = { x: 0, y: 0 };
  const sink: PathSink = {
    moveTo(x, y) {
      cur = { x, y };
      out.push(cur);
    },
    lineTo(x, y) {
      cur = { x, y };
      out.push(cur);
    },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
      const a = cur;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        out.push({
          x: u * u * u * a.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x,
          y: u * u * u * a.y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y,
        });
      }
      cur = { x, y };
    },
    closePath() {
      /* el cierre es implícito */
    },
  };
  tracePath(sink, flat, closed, tension);
  // un contorno cerrado con curvas termina en el punto inicial: se quita el duplicado
  if (closed && out.length > 1) {
    const f = out[0];
    const l = out[out.length - 1];
    if (Math.abs(f.x - l.x) < 1e-9 && Math.abs(f.y - l.y) < 1e-9) out.pop();
  }
  return out;
}
