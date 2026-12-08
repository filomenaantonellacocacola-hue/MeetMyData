// Revisión de legibilidad de un estilo (sobre todo de las combinaciones). Pura.
import { contrast, mix } from '../render/color';
import type { StyleTokens } from '../types/style';

export const MIN_CONTRAST = 4.5;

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

/** Pares de colores que no llegan a 4.5:1 (lista vacía = se lee bien). */
export function readabilityIssues(t: StyleTokens): ReadabilityIssue[] {
  const p = t.palette;
  const card = cardFillSolid(t);
  const checks: ReadabilityIssue[] = [
    { pair: 'text-card', ratio: contrast(p.text, card) },
    { pair: 'text-page', ratio: contrast(p.text, p.background) },
    { pair: 'muted-card', ratio: contrast(p.textMuted, card) },
  ];
  return checks.filter((c) => c.ratio < MIN_CONTRAST);
}
