// Combinaciones de teclas de navegación del editor (paneles y páginas). Puras: se prueban solas.
// Revisado contra src/editor/shortcuts.ts y src/ui/shortcuts.ts: Ctrl+B, Ctrl+Alt+B, Ctrl/Alt+RePág/AvPág
// no las usa nadie más. DUEÑA: Astra.
export type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Ctrl+B = panel izquierdo; Ctrl+Alt+B = panel derecho. (Ctrl+Shift+B es de Chrome: no se toca.) */
export function panelShortcutFor(e: KeyLike): 'left' | 'right' | null {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return null;
  // e.code porque con Ctrl+Alt algunas distribuciones (AltGr) cambian e.key.
  const isB = e.code === 'KeyB' || (e.key ?? '').toLowerCase() === 'b';
  if (!isB) return null;
  // Cmd+Alt+B en Chrome de Mac abre el administrador de marcadores: el panel derecho solo con Ctrl+Alt+B.
  if (e.altKey) return e.ctrlKey ? 'right' : null;
  return 'left';
}

/** Ctrl+RePág / Ctrl+AvPág = página anterior / siguiente. En el navegador Chrome se queda con esas dos
 *  (cambia de pestaña del navegador y no se puede interceptar): ahí sirven Alt+RePág / Alt+AvPág. */
export function pageShortcutFor(e: KeyLike): -1 | 1 | null {
  if (e.shiftKey) return null;
  if (e.key !== 'PageUp' && e.key !== 'PageDown') return null;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl === e.altKey) return null; // exactamente una de las dos
  return e.key === 'PageUp' ? -1 : 1;
}
