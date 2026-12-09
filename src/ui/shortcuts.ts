// Atajos de archivo y de pestañas de proyectos. Nunca se disparan mientras el foco está escribiendo en un campo.
//   Archivo:   Ctrl+N / Alt+N nuevo · Ctrl+O abrir · Ctrl+S guardar · Ctrl+Shift+S guardar como · Ctrl+E plano
//   Pestañas:  Alt+Shift+← / Alt+Shift+→ cambian de pestaña y Alt+W cierra (funcionan en TODAS partes: en el
//              navegador Chrome se reserva Ctrl+Tab, Ctrl+W, Ctrl+T y Alt+←/→). En la app de escritorio además
//              Ctrl+Tab / Ctrl+Shift+Tab y Ctrl+W.
import { useEffect } from 'react';
import { isElectron } from '../lib/bridge';
import { useUiStore } from '../store/ui';
import { useWorkspace } from '../store/workspace';
import { closeTab, dialogOpen, goRelativeTab, saveActiveTab } from '../editor/tabActions';
import { exportPlan } from './fileActions';
import { openProjectFile, saveActiveAs } from '../editor/projectFiles';

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el.isContentEditable === true;
}

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Devuelve la acción de archivo de una combinación de teclas (o null). Pura: se prueba sola. */
export function shortcutFor(e: KeyLike): 'new' | 'open' | 'save' | 'saveAs' | 'exportPlan' | null {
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

/** Atajos de pestañas de proyectos. `desktop` suma los de VS Code (que el navegador no deja usar). Pura. */
export function tabShortcutFor(e: KeyLike, desktop: boolean): 'next' | 'prev' | 'close' | null {
  const k = e.key;
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.altKey && !ctrl) {
    if (e.shiftKey && k === 'ArrowRight') return 'next';
    if (e.shiftKey && k === 'ArrowLeft') return 'prev';
    if (!e.shiftKey && k.toLowerCase() === 'w') return 'close';
    return null;
  }
  if (desktop && ctrl && !e.altKey) {
    if (k === 'Tab') return e.shiftKey ? 'prev' : 'next';
    if (k.toLowerCase() === 'w' && !e.shiftKey) return 'close';
  }
  return null;
}

export function useFileShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;

      const tab = tabShortcutFor(e, isElectron());
      if (tab) {
        e.preventDefault();
        if (dialogOpen()) return;
        if (tab === 'close') void closeTab(useWorkspace.getState().activeId);
        else goRelativeTab(tab === 'next' ? 1 : -1);
        return;
      }

      const action = shortcutFor(e);
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case 'new':
          useWorkspace.getState().newTab(useUiStore.getState().lang);
          break;
        case 'open':
          void openProjectFile();
          break;
        case 'save':
          void saveActiveTab();
          break;
        case 'saveAs':
          void saveActiveAs();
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
