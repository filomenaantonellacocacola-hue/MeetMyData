// T18 · Colores y medidas de una tarjeta según el estilo (equivalente puro y sin Konva de render/theme.ts).
import type { Lang } from '../../../src/types/document';
import type { StyleTokens } from '../../../src/types/style';
import { alpha, mix, readableOn } from '../../../src/render/color';
import { fontStack } from '../../../src/styles/fontStack';
import type { ElModel } from './model';

export interface Colors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  accent: string;
  pos: string;
  neg: string;
  warn: string;
  series: string[];
  grid: string;
  track: string;
}

export interface Cx {
  t: StyleTokens;
  lang: Lang;
  el: ElModel;
  c: Colors;
  fam: { heading: string; body: string; number: string };
  base: number;
  hw: number;
  nw: number;
  pad: number;
  /** Tamaño lógico (unidades del lienzo) de la zona de contenido. */
  w: number;
  h: number;
}

export function mkCx(el: ElModel, t: StyleTokens, lang: Lang, w: number, h: number): Cx {
  const s = el.style ?? {};
  const p = t.palette;
  const solid = s.fill ?? p.surface;
  const text = s.textColor ?? p.text;
  const series = s.accent ? [s.accent, ...p.series.filter((x) => x.toLowerCase() !== s.accent!.toLowerCase())] : p.series;
  return {
    t,
    lang,
    el,
    w,
    h,
    c: {
      bg: p.background,
      surface: solid,
      surfaceAlt: s.fill ? mix(solid, readableOn(solid, '#000000', '#ffffff'), 0.06) : p.surfaceAlt,
      border: s.stroke ?? p.border,
      text,
      muted: s.textColor ? mix(text, solid, 0.4) : p.textMuted,
      primary: s.accent ?? p.primary,
      accent: p.accent,
      pos: p.positive,
      neg: p.negative,
      warn: p.warning,
      series,
      grid: alpha(text, t.mode === 'dark' ? 0.16 : 0.12),
      track: mix(solid, text, 0.12),
    },
    fam: { heading: fontStack(t.typography.headingFamily), body: fontStack(t.typography.bodyFamily), number: fontStack(t.typography.numberFamily) },
    base: s.fontSize ?? t.typography.baseSize,
    hw: s.fontWeight ?? t.typography.headingWeight,
    nw: t.typography.numberWeight,
    pad: Math.max(4, Math.min(t.layout.padding, Math.floor(Math.min(el.w, el.h) / 6))),
  };
}

/** Tamaño de letra de etiquetas pequeñas (ejes, leyendas). */
export const labelSize = (cx: Cx): number => Math.max(10, Math.min(13, Math.round(cx.base * 0.85)));
