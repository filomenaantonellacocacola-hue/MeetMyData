// Revisión de legibilidad de un estilo (sobre todo de las combinaciones). Pura.
import { contrast, mix } from '../render/color';
import type { StyleTokens } from '../types/style';

export const MIN_CONTRAST = 4.5;
/** El texto secundario (grises de apoyo) se acepta desde 3:1, como en las reglas del catálogo para fondos de acento. */
export const MIN_CONTRAST_MUTED = 3;

/** Color con el que se ve de verdad el fondo de una tarjeta (el cristal es translúcido: se mezcla con el fondo). */
export function cardFillSolid(t: StyleTokens): string {
  const p = t.palette;
  switch (t.shape.cardStyle) {
    case 'glass':
      return mix(p.background, p.surface, t.mode === 'dark' ? 0.62 : 0.72);
    case 'filled':
      return p.surfaceAlt;
    default:
      return p.surface;
  }
}

export interface ReadabilityIssue {
  /** Qué se compara. */
  pair: 'text-card' | 'text-page' | 'muted-card';
  ratio: number;
}

/** Pares de colores por debajo del mínimo: texto 4.5:1; texto secundario 3:1 (lista vacía = se lee bien). */
export function readabilityIssues(t: StyleTokens): ReadabilityIssue[] {
  const p = t.palette;
  const card = cardFillSolid(t);
  const checks: (ReadabilityIssue & { min: number })[] = [
    { pair: 'text-card', ratio: contrast(p.text, card), min: MIN_CONTRAST },
    { pair: 'text-page', ratio: contrast(p.text, p.background), min: MIN_CONTRAST },
    { pair: 'muted-card', ratio: contrast(p.textMuted, card), min: MIN_CONTRAST_MUTED },
  ];
  return checks.filter((c) => c.ratio < c.min).map(({ pair, ratio }) => ({ pair, ratio }));
}
