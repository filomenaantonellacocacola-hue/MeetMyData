// Pintura de figuras básicas y tarjetas según el estilo. DUEÑO: Mez.
// CONTRATO: paintFor(el, tokens) devuelve cómo dibujar rect/ellipse/line/arrow/text/freehand,
// ya mezclando el estilo global con el override del elemento (el.style).
// Astra lo usa en el lienzo para no decidir colores por su cuenta.
import type { DashElement, ElementStyleOverride } from '../types/document';
import type { StyleTokens } from '../types/style';
import { alpha } from './color';
import { fontStack } from '../styles/fontStack';

export interface ShadowPaint {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
}

export interface Paint {
  fill: string;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
  textColor: string;
  /** Lista CSS con respaldo, p. ej. `"IBM Plex Sans", system-ui, sans-serif`. */
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  opacity: number;
  shadow: ShadowPaint | null;
  // ---- opcionales (el consumidor puede ignorarlos) ----
  letterSpacing?: number;
  uppercase?: boolean;
  /** Estilo de tarjeta del estilo activo (flat/outlined/elevated/glass/filled). */
  cardStyle?: StyleTokens['shape']['cardStyle'];
}

/** Sombra del estilo según shape.shadow. `hard` = sombra sólida desplazada (brutalista). */
export function shadowFor(t: StyleTokens, scale = 1): ShadowPaint | null {
  const dark = t.mode === 'dark';
  switch (t.shape.shadow) {
    case 'soft':
      return { color: '#000000', blur: 10 * scale, offsetX: 0, offsetY: 3 * scale, opacity: dark ? 0.4 : 0.09 };
    case 'medium':
      return { color: '#000000', blur: 22 * scale, offsetX: 0, offsetY: 8 * scale, opacity: dark ? 0.55 : 0.18 };
    case 'hard': {
      const d = Math.round(Math.min(8, Math.max(4, t.shape.borderWidth * 2)) * scale);
      return { color: t.shape.borderWidth >= 2 ? t.palette.border : t.palette.text, blur: 0, offsetX: d, offsetY: d, opacity: 1 };
    }
    default:
      return null;
  }
}

/** Sombra como valor CSS `box-shadow` (para la guía de estilo). */
export function shadowCss(t: StyleTokens): string {
  const dark = t.mode === 'dark';
  switch (t.shape.shadow) {
    case 'soft':
      return `0 1px 2px rgba(0,0,0,${dark ? 0.4 : 0.06}), 0 4px 12px rgba(0,0,0,${dark ? 0.35 : 0.08})`;
    case 'medium':
      return `0 2px 4px rgba(0,0,0,${dark ? 0.45 : 0.08}), 0 10px 28px rgba(0,0,0,${dark ? 0.5 : 0.16})`;
    case 'hard': {
      const s = shadowFor(t)!;
      return `${s.offsetX}px ${s.offsetY}px 0 ${s.color}`;
    }
    default:
      return 'none';
  }
}

export interface CardPaint {
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius: number;
  shadow: ShadowPaint | null;
  opacity: number;
}

/** Cómo se pinta una tarjeta (rect, moldes) según shape.cardStyle, con los overrides del elemento. */
export function cardPaintFor(style: ElementStyleOverride, t: StyleTokens): CardPaint {
  const p = t.palette;
  const bw = t.shape.borderWidth;
  const dark = t.mode === 'dark';
  let fill = p.surface;
  let stroke = p.border;
  let width = bw;
  switch (t.shape.cardStyle) {
    case 'flat':
      width = 0;
      break;
    case 'outlined':
      width = Math.max(1, bw);
      break;
    case 'elevated':
      break;
    case 'glass':
      fill = alpha(p.surface, dark ? 0.62 : 0.72);
      stroke = alpha(p.text, dark ? 0.16 : 0.12);
      width = Math.max(1, bw);
      break;
    case 'filled':
      fill = p.surfaceAlt;
      break;
  }
  return {
    fill: style.fill ?? fill,
    stroke: style.stroke ?? stroke,
    strokeWidth: style.strokeWidth ?? width,
    radius: style.cornerRadius ?? t.shape.radius,
    shadow: shadowFor(t),
    opacity: style.opacity ?? 1,
  };
}

export function paintFor(el: DashElement, t: StyleTokens): Paint {
  const s = el.style ?? {};
  const ty = t.typography;
  // Trazo de lápiz cerrado o figura fusionada: figura rellena del estilo (como una tarjeta, pero sin esquinas
  // redondeadas porque su contorno ya es el dibujo). Se garantiza un borde de ≥ 1 px para que no desaparezca.
  if (el.kind === 'freehand' && (el.closed || !!el.rings?.length)) {
    const card = cardPaintFor(s, t);
    return {
      textColor: s.textColor ?? t.palette.text,
      opacity: s.opacity ?? 1,
      letterSpacing: ty.letterSpacing,
      uppercase: ty.uppercaseLabels,
      cardStyle: t.shape.cardStyle,
      fill: card.fill,
      stroke: card.stroke,
      strokeWidth: Math.max(1, card.strokeWidth),
      cornerRadius: 0,
      fontFamily: fontStack(ty.headingFamily),
      fontSize: s.fontSize ?? ty.baseSize + 3,
      fontWeight: s.fontWeight ?? ty.headingWeight,
      shadow: card.shadow,
    };
  }
  const isLine = el.kind === 'line' || el.kind === 'arrow' || el.kind === 'freehand';
  const textColor = s.textColor ?? t.palette.text;
  const base = {
    textColor,
    opacity: s.opacity ?? 1,
    letterSpacing: ty.letterSpacing,
    uppercase: ty.uppercaseLabels,
    cardStyle: t.shape.cardStyle,
  };

  if (isLine) {
    return {
      ...base,
      fill: s.fill ?? 'transparent',
      stroke: s.stroke ?? s.textColor ?? t.palette.text,
      strokeWidth: s.strokeWidth ?? Math.max(2, t.charts.lineWidth),
      cornerRadius: 0,
      fontFamily: fontStack(ty.bodyFamily),
      fontSize: s.fontSize ?? ty.baseSize + 1,
      fontWeight: s.fontWeight ?? 400,
      shadow: null,
    };
  }

  if (el.kind === 'text') {
    const size = s.fontSize ?? ty.baseSize + 3;
    const heading = size >= ty.baseSize * 1.5;
    return {
      ...base,
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      cornerRadius: 0,
      fontFamily: fontStack(heading ? ty.headingFamily : ty.bodyFamily),
      fontSize: size,
      fontWeight: s.fontWeight ?? (heading ? ty.headingWeight : 400),
      shadow: null,
      uppercase: false,
      letterSpacing: 0,
    };
  }

  // rect / ellipse / image / component: tarjeta del estilo
  const card = cardPaintFor(s, t);
  return {
    ...base,
    fill: card.fill,
    stroke: card.stroke,
    strokeWidth: card.strokeWidth,
    cornerRadius: el.kind === 'rect' || el.kind === 'image' || el.kind === 'component' ? card.radius : 0,
    fontFamily: fontStack(ty.headingFamily),
    fontSize: s.fontSize ?? ty.baseSize + 3,
    fontWeight: s.fontWeight ?? ty.headingWeight,
    shadow: el.kind === 'image' ? null : card.shadow,
  };
}
