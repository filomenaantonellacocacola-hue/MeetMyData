// Pintura de un elemento para el editor: delega en paintFor (que desde T5 ya rellena trazos
// cerrados y figuras fusionadas). DUEÑA: Astra (T4).
import { paintFor, type Paint } from '../../render/paint';
import type { DashElement } from '../../types/document';
import type { StyleTokens } from '../../types/style';

export const isFilledFreehand = (el: DashElement): boolean => el.kind === 'freehand' && (el.closed || !!el.rings?.length);

export function paintForElement(el: DashElement, tokens: StyleTokens): Paint {
  // paintFor (Mez, T5) ya pinta como figura rellena los trazos cerrados y las fusionadas.
  return paintFor(el, tokens);
}
