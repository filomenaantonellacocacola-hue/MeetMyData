// Atajos de archivo: Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Shift+S, Ctrl+E.
// Nunca se disparan mientras el foco está escribiendo en un campo de texto.
import { useEffect } from 'react';
import { exportPlan, newProject, openProject, saveProject } from './fileActions';

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el.isContentEditable === true;
}

/** Devuelve la acción de archivo de una combinación de teclas (o null). Pura: se prueba sola. */
export function shortcutFor(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): 'new' | 'open' | 'save' | 'saveAs' | 'exportPlan' | null {
  // Alt+N = Nuevo: en el navegador Ctrl+N está reservado (abre otra ventana) y no se puede interceptar.
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'n') return 'new';
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === 'n' && !e.shiftKey) return 'new';
  if (k === 'o' && !e.shiftKey) return 'open';
  if (k === 's') return e.shiftKey ? 'saveAs' : 'save';
  if (k === 'e' && !e.shiftKey) return 'exportPlan';
  return null;
}

export function useFileShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      const action = shortcutFor(e);
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case 'new':
          void newProject();
          break;
        case 'open':
          void openProject();
          break;
        case 'save':
          void saveProject(false);
          break;
        case 'saveAs':
          void saveProject(true);
          break;
        case 'exportPlan':
          void exportPlan();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
