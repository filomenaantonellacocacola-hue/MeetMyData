// Piezas básicas de dibujo (Konva) compartidas por todos los moldes.
import type { ReactNode } from 'react';
import { Circle, Group, Line, Rect, Shape, Text } from 'react-konva';
import type { Box } from './theme';

export interface TxtProps {
  x: number;
  y: number;
  w: number;
  h?: number;
  text: string;
  size: number;
  color: string;
  family: string;
  weight?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  upper?: boolean;
  ls?: number;
  opacity?: number;
}

/** Texto de una sola línea que se recorta con "…" en vez de salirse de su ancho. */
export function Txt({ x, y, w, h, text, size, color, family, weight = 400, align = 'left', valign = 'top', upper, ls = 0, opacity }: TxtProps) {
  if (w < 6 || size < 5 || !text) return null;
  return (
    <Text
      x={x}
      y={y}
      width={w}
      height={h}
      text={upper ? text.toUpperCase() : text}
      fontSize={size}
      fontFamily={family}
      fontStyle={String(weight)}
      fill={color}
      align={align}
      verticalAlign={h === undefined ? undefined : valign}
      wrap="none"
      ellipsis
      letterSpacing={ls}
      opacity={opacity}
      listening={false}
    />
  );
}

/** Rectángulo con esquinas redondeadas (radio acotado a la mitad del lado menor). */
export function RRect({ x, y, w, h, r = 0, fill, stroke, sw = 0, opacity }: { x: number; y: number; w: number; h: number; r?: number; fill?: string; stroke?: string; sw?: number; opacity?: number }) {
  if (w <= 0 || h <= 0) return null;
  return <Rect x={x} y={y} width={w} height={h} cornerRadius={Math.max(0, Math.min(r, w / 2, h / 2))} fill={fill} stroke={sw > 0 ? stroke : undefined} strokeWidth={sw} opacity={opacity} listening={false} />;
}

/** Trazo de rectángulo redondeado para clipFunc. */
export function roundRectPath(ctx: { beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; arcTo(a: number, b: number, c: number, d: number, e: number): void; closePath(): void }, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

export type Curve = 'linear' | 'smooth' | 'step';
export type Pt = [number, number];

interface PathCtx {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

/** Traza una línea por los puntos (recta, suave tipo Catmull-Rom o escalón). Sin beginPath. */
export function tracePoints(ctx: PathCtx, pts: Pt[], curve: Curve, clampY?: [number, number]) {
  if (pts.length === 0) return;
  const cy = (y: number) => (clampY ? Math.max(clampY[0], Math.min(clampY[1], y)) : y);
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (curve === 'step') {
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i - 1][1]);
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
  } else if (curve === 'smooth' && pts.length > 2) {
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] ?? pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] ?? p2;
      ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, cy(p1[1] + (p2[1] - p0[1]) / 6), p2[0] - (p3[0] - p1[0]) / 6, cy(p2[1] - (p3[1] - p1[1]) / 6), p2[0], p2[1]);
    }
  } else {
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  }
}

/** Línea de gráfica con la curva del estilo. */
export function PathLine({ pts, curve, color, width, clampY, dash }: { pts: Pt[]; curve: Curve; color: string; width: number; clampY?: [number, number]; dash?: number[] }) {
  if (pts.length < 2) return null;
  return (
    <Shape
      listening={false}
      stroke={color}
      strokeWidth={width}
      lineJoin="round"
      lineCap="round"
      dash={dash}
      sceneFunc={(ctx, shape) => {
        ctx.beginPath();
        tracePoints(ctx, pts, curve, clampY);
        ctx.strokeShape(shape);
      }}
    />
  );
}

/** Área bajo una línea, con degradado vertical (opacidad del estilo → casi transparente). */
export function PathArea({ pts, curve, color, base, top, opacity, clampY }: { pts: Pt[]; curve: Curve; color: string; base: number; top: number; opacity: number; clampY?: [number, number] }) {
  if (pts.length < 2) return null;
  return (
    <Shape
      listening={false}
      fillLinearGradientStartPoint={{ x: 0, y: top }}
      fillLinearGradientEndPoint={{ x: 0, y: base }}
      fillLinearGradientColorStops={[0, hexA(color, opacity), 1, hexA(color, opacity * 0.08)]}
      sceneFunc={(ctx, shape) => {
        ctx.beginPath();
        tracePoints(ctx, pts, curve, clampY);
        ctx.lineTo(pts[pts.length - 1][0], base);
        ctx.lineTo(pts[0][0], base);
        ctx.closePath();
        ctx.fillShape(shape);
      }}
    />
  );
}

function hexA(color: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

/** Arco grueso (anillo parcial). Ángulos en grados, 0 = derecha, positivo = horario. */
export function Ring({ cx, cy, r, thick, from, to, color, cap = 'butt' }: { cx: number; cy: number; r: number; thick: number; from: number; to: number; color: string; cap?: 'butt' | 'round' }) {
  if (r <= 0 || thick <= 0 || to - from <= 0.01) return null;
  const rad = (d: number) => (d * Math.PI) / 180;
  const rr = Math.max(0.5, r - thick / 2);
  return (
    <Shape
      listening={false}
      stroke={color}
      strokeWidth={thick}
      lineCap={cap}
      sceneFunc={(ctx, shape) => {
        ctx.beginPath();
        ctx.arc(cx, cy, rr, rad(from), rad(to), false);
        ctx.strokeShape(shape);
      }}
    />
  );
}

export function Dot({ x, y, r, fill, stroke, sw = 0 }: { x: number; y: number; r: number; fill: string; stroke?: string; sw?: number }) {
  return <Circle x={x} y={y} radius={r} fill={fill} stroke={sw > 0 ? stroke : undefined} strokeWidth={sw} listening={false} />;
}

/** Triángulo (flecha de variación). dir: 'up' | 'down' | 'flat' (rombo pequeño → raya). */
export function Arrow({ x, y, s, dir, color }: { x: number; y: number; s: number; dir: 'up' | 'down' | 'flat'; color: string }) {
  if (dir === 'flat') return <Rect x={x} y={y + s * 0.35} width={s} height={Math.max(1.5, s * 0.22)} fill={color} cornerRadius={1} listening={false} />;
  const pts = dir === 'up' ? [x, y + s * 0.85, x + s, y + s * 0.85, x + s / 2, y + s * 0.1] : [x, y + s * 0.15, x + s, y + s * 0.15, x + s / 2, y + s * 0.9];
  return <Line points={pts} closed fill={color} listening={false} />;
}

/** Línea simple (ejes, rejillas). */
export function HLine({ x1, x2, y, color, w = 1, dash }: { x1: number; x2: number; y: number; color: string; w?: number; dash?: number[] }) {
  return <Line points={[x1, y, x2, y]} stroke={color} strokeWidth={w} dash={dash} listening={false} />;
}
export function VLine({ x, y1, y2, color, w = 1, dash }: { x: number; y1: number; y2: number; color: string; w?: number; dash?: number[] }) {
  return <Line points={[x, y1, x, y2]} stroke={color} strokeWidth={w} dash={dash} listening={false} />;
}

export function Clip({ box, r = 0, children }: { box: Box; r?: number; children: ReactNode }) {
  return (
    <Group
      clipFunc={(ctx) => {
        roundRectPath(ctx, box.x, box.y, box.w, box.h, r);
      }}
      listening={false}
    >
      {children}
    </Group>
  );
}
