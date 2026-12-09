// Atajos de teclado del editor. Nunca se disparan mientras el foco está en un campo de texto.
// (Ctrl+N/O/S/E son de src/ui.) DUEÑA: Astra.
import { useEffect } from 'react';
import { useDocStore, type Tool, selectElements } from '../store/doc';
import { expandToGroups } from './geometry';
import { handlePasteEvent, mergeSelection, pasteAny, pickAndInsertImage, startEditing } from './actions';
import { useViewStore } from './view';
import { useUiStore } from '../store/ui';
import { pageShortcutFor, panelShortcutFor } from './keys';
import { neighborPageId } from './pages';

/** Letra de la tecla, tolerante a otras distribuciones de teclado. */
function letterOf(e: KeyboardEvent): string {
  if (e.key.length === 1 && /[a-z]/i.test(e.key)) return e.key.toLowerCase();
  const m = /^Key([A-Z])$/.exec(e.code);
  return m ? m[1].toLowerCase() : e.key;
}

const NON_TYPING_INPUTS = new Set(['checkbox', 'radio', 'button', 'color']);

/** ¿El foco está en algo donde se escribe? Entonces los atajos no actúan. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') return !NON_TYPING_INPUTS.has((el as HTMLInputElement).type);
  return false;
}

export const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', t: 'text', p: 'pencil' };

function selectionIds(): string[] {
  const s = useDocStore.getState();
  return expandToGroups(selectElements(s), s.selectedIds);
}

let pasteSeen = false;

export function handlePaste(e: ClipboardEvent): void {
  if (isTypingTarget(e.target) || useViewStore.getState().editing) return;
  pasteSeen = true;
  handlePasteEvent(e);
}

export function handleKeyDown(e: KeyboardEvent): void {
  const view = useViewStore.getState();
  if (e.key === 'Shift') view.setShift(true);
  if (isTypingTarget(e.target) || view.editing) return;

  const doc = useDocStore.getState();
  const ctrl = e.ctrlKey || e.metaKey;
  const k = letterOf(e);

  // Paneles (Ctrl+B / Ctrl+Alt+B) y páginas (Ctrl+RePág / Ctrl+AvPág; Alt+ en el navegador).
  const panel = panelShortcutFor(e);
  if (panel) {
    e.preventDefault();
    const ui = useUiStore.getState();
    if (panel === 'left') ui.toggleLeft();
    else ui.toggleRight();
    return;
  }
  const pageDir = pageShortcutFor(e);
  if (pageDir) {
    e.preventDefault();
    const target = neighborPageId(doc.doc.pages, doc.activePageId, pageDir);
    if (target) doc.setActivePage(target);
    return;
  }

  if (ctrl) {
    if (e.altKey) return;
    switch (k) {
      case 'z':
        e.preventDefault();
        if (e.shiftKey) doc.redo();
        else doc.undo();
        return;
      case 'y':
        e.preventDefault();
        doc.redo();
        return;
      case 'd': {
        e.preventDefault();
        const ids = selectionIds();
        if (ids.length) doc.duplicateElements(ids);
        return;
      }
      case 'c':
        if (doc.selectedIds.length === 0) return;
        e.preventDefault();
        doc.copySelection();
        // Marca el portapapeles del sistema para que un Ctrl+V posterior no pegue una imagen vieja.
        navigator.clipboard?.writeText('mmd-copy').catch(() => undefined);
        return;
      case 'x':
        if (doc.selectedIds.length === 0) return;
        e.preventDefault();
        doc.cutSelection();
        navigator.clipboard?.writeText('mmd-copy').catch(() => undefined);
        return;
      case 'v':
        // No se cancela la tecla: el navegador dispara el evento "paste" (sin pedir permisos).
        // Si por alguna razón no llega, a los 120 ms se usa la API del portapapeles como respaldo.
        pasteSeen = false;
        setTimeout(() => {
          if (!pasteSeen) void pasteAny();
        }, 120);
        return;
      case 'g': {
        e.preventDefault();
        const ids = selectionIds();
        if (e.shiftKey) doc.ungroupElements(ids);
        else if (ids.length > 1 && doc.groupElements(ids)) doc.select(ids);
        return;
      }
      case 'm': {
        // Ctrl+Shift+M: fusionar figuras (unión). Sin Shift no hace nada.
        if (!e.shiftKey) return;
        e.preventDefault();
        const ids = selectionIds();
        if (ids.length > 1) mergeSelection(ids);
        return;
      }
      case 'a':
        e.preventDefault();
        doc.selectAll();
        return;
      case '0':
        e.preventDefault();
        view.fit();
        return;
      case '=':
      case '+':
        e.preventDefault();
        view.zoomStep(1);
        return;
      case '-':
      case '_':
        e.preventDefault();
        view.zoomStep(-1);
        return;
    }
    return;
  }
  if (e.altKey) return;

  switch (e.key) {
    case 'Delete':
    case 'Backspace': {
      const ids = selectionIds();
      if (ids.length) {
        e.preventDefault();
        doc.removeElements(ids);
      }
      return;
    }
    case 'Escape':
      if (doc.tool !== 'select') doc.setTool('select');
      else doc.select([]);
      return;
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'ArrowUp':
    case 'ArrowDown': {
      const ids = selectionIds();
      if (ids.length === 0) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      doc.nudge(ids, e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
      return;
    }
    case 'Enter':
    case 'F2':
      if (doc.selectedIds.length === 1) {
        e.preventDefault();
        startEditing(doc.selectedIds[0]);
      }
      return;
    case ' ':
      e.preventDefault();
      if (!view.spaceDown) view.setSpace(true);
      return;
  }

  if (k === 'i') {
    e.preventDefault();
    void pickAndInsertImage();
    return;
  }
  const tool = TOOL_KEYS[k];
  if (tool) {
    e.preventDefault();
    doc.setTool(tool);
  }
}

export function handleKeyUp(e: KeyboardEvent): void {
  if (e.key === 'Shift') useViewStore.getState().setShift(false);
  if (e.key === ' ' && useViewStore.getState().spaceDown) {
    e.preventDefault();
    useViewStore.getState().setSpace(false);
  }
}

export function useEditorShortcuts(): void {
  useEffect(() => {
    const reset = () => {
      const v = useViewStore.getState();
      v.setSpace(false);
      v.setShift(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', reset);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', reset);
      window.removeEventListener('paste', handlePaste);
    };
  }, []);
}
