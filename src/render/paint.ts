// Pintura de figuras básicas según el estilo. DUEÑO: Mez.
// CONTRATO: paintFor(el, tokens) devuelve cómo dibujar rect/ellipse/line/arrow/text/freehand,
// ya mezclando el estilo global con el override del elemento (el.style).
// Astra lo usa en el lienzo para no decidir colores por su cuenta.
// STUB del Lead.
import type { DashElement } from '../types/document';
import type { StyleTokens } from '../types/style';

export interface Paint {
  fill: string;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
  textColor: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  opacity: number;
  shadow: { color: string; blur: number; offsetX: number; offsetY: number; opacity: number } | null;
}

export function paintFor(el: DashElement, t: StyleTokens): Paint {
  const isLine = el.kind === 'line' || el.kind === 'arrow' || el.kind === 'freehand';
  return {
    fill: el.style.fill ?? (isLine || el.kind === 'text' ? 'transparent' : t.palette.surface),
    stroke: el.style.stroke ?? (isLine ? t.palette.text : t.palette.border),
    strokeWidth: el.style.strokeWidth ?? (isLine ? 2 : t.shape.borderWidth),
    cornerRadius: el.style.cornerRadius ?? (el.kind === 'rect' ? t.shape.radius : 0),
    textColor: el.style.textColor ?? t.palette.text,
    fontFamily: t.typography.bodyFamily,
    fontSize: el.style.fontSize ?? t.typography.baseSize + 3,
    fontWeight: el.style.fontWeight ?? 400,
    opacity: el.style.opacity ?? 1,
    shadow: null,
  };
}
