// Pintura de un elemento para el editor: igual que paintFor, pero un trazo cerrado o una figura
// fusionada se pinta como una figura rellena (como un rectángulo del estilo). DUEÑA: Astra (T4).
import { paintFor, type Paint } from '../../render/paint';
import type { DashElement } from '../../types/document';
import type { StyleTokens } from '../../types/style';

export const isFilledFreehand = (el: DashElement): boolean => el.kind === 'freehand' && (el.closed || !!el.rings?.length);

export function paintForElement(el: DashElement, tokens: StyleTokens): Paint {
  if (isFilledFreehand(el)) return paintFor({ ...el, kind: 'rect' } as unknown as DashElement, tokens);
  return paintFor(el, tokens);
}
