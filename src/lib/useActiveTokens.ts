// Estilo activo para pintar el lienzo: el que se previsualiza (hover en el muestrario)
// o el elegido en el documento. DUEÑO: Lead.
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { getStyle, resolveTokens } from '../styles/catalog';
import type { StyleTokens } from '../types/style';

export function useActiveTokens(): StyleTokens {
  const sel = useDocStore((s) => s.doc.style);
  const preview = useUiStore((s) => s.previewStyleId);
  return preview ? getStyle(preview) : resolveTokens(sel);
}
