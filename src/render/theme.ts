// Contexto de dibujo de un molde: colores ya mezclados con los overrides del elemento,
// fuentes, tamaños y datos de muestra deterministas.
import type { ComponentElement, ComponentProps, Lang } from '../types/document';
import type { StyleTokens } from '../types/style';
import { translate } from '../i18n';
import { fontStack } from '../styles/fontStack';
import { cardPaintFor, type CardPaint } from './paint';
import { alpha, mix, readableOn } from './color';
import { rngFor } from './seed';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Colors {
  bg: string;
  surface: string; // relleno real de la tarjeta (con override)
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
  track: string; // fondo de anillos / barras de avance
}

export interface Ctx {
  el: ComponentElement;
  t: StyleTokens;
  lang: Lang;
  w: number;
  h: number;
  c: Colors;
  card: CardPaint;
  fam: { heading: string; body: string; number: string };
  base: number; // tamaño de letra base
  hw: number; // peso de títulos
  nw: number; // peso de cifras
  pad: number;
  props: ComponentProps;
  /** Generador nuevo en cada llamada: mismo id + sal → misma secuencia. */
  rng: (salt?: string) => () => number;
  tr: (key: string) => string;
  list: (key: string, fallbackKey: string) => string[];
}

export const num = (p: ComponentProps, k: string, d: number): number => {
  const v = p[k];
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : d;
};
export const str = (p: ComponentProps, k: string, d = ''): string => (p[k] === undefined || p[k] === null ? d : String(p[k]));
export const bool = (p: ComponentProps, k: string): boolean | undefined => {
  const v = p[k];
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return undefined;
};

export function buildCtx(el: ComponentElement, t: StyleTokens, lang: Lang): Ctx {
  const s = el.style ?? {};
  const p = t.palette;
  const card = cardPaintFor(s, t);
  const surface = s.fill ?? p.surface;
  // Para el color de la tarjeta usamos el real (glass = con transparencia → base opaca de la paleta).
  const solid = s.fill ?? p.surface;
  const text = s.textColor ?? p.text;
  const accent = s.accent;
  const series = accent ? [accent, ...p.series.filter((x) => x.toLowerCase() !== accent.toLowerCase())] : p.series;
  const w = Math.max(1, el.width);
  const h = Math.max(1, el.height);
  const pad = Math.max(4, Math.min(t.layout.padding, Math.floor(Math.min(w, h) / 6)));
  const props = el.props ?? {};
  return {
    el,
    t,
    lang,
    w,
    h,
    c: {
      bg: p.background,
      surface,
      surfaceAlt: s.fill ? mix(solid, readableOn(solid, '#000000', '#ffffff'), 0.06) : p.surfaceAlt,
      border: s.stroke ?? p.border,
      text,
      muted: s.textColor ? mix(text, solid, 0.4) : p.textMuted,
      primary: accent ?? p.primary,
      accent: p.accent,
      pos: p.positive,
      neg: p.negative,
      warn: p.warning,
      series,
      grid: alpha(s.textColor ?? p.text, t.mode === 'dark' ? 0.14 : 0.1),
      track: mix(solid, text, 0.12),
    },
    card,
    fam: {
      heading: fontStack(t.typography.headingFamily),
      body: fontStack(t.typography.bodyFamily),
      number: fontStack(t.typography.numberFamily),
    },
    base: s.fontSize ?? t.typography.baseSize,
    hw: s.fontWeight ?? t.typography.headingWeight,
    nw: t.typography.numberWeight,
    pad,
    props,
    rng: (salt = '') => rngFor(el.id, `${el.componentType}|${salt}`),
    tr: (key) => translate(lang, key),
    list: (key, fallbackKey) => {
      const raw = props[key];
      const src = typeof raw === 'string' && raw.trim() ? raw : translate(lang, fallbackKey);
      return src.split(',').map((x) => x.trim()).filter(Boolean);
    },
  };
}

/** Formato corto de números de muestra: 1234 → "1.2K". */
export function short(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}
