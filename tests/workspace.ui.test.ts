import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../src/ui/fileActions', () => ({
  saveProject: vi.fn(async () => {
    const { useDocStore } = await import('../src/store/doc');
    useDocStore.getState().markSaved();
    return true;
  }),
  openProject: vi.fn(),
  exportPlan: vi.fn(),
}));

vi.mock('../src/store/projects', async (orig) => ({ ...(await orig<typeof import('../src/store/projects')>()), putBrowserProject: vi.fn(async (_d: unknown, o?: { id?: string }) => o?.id ?? 'bp1') }));

import { useDocStore, createEmptyDocument, selectElements } from '../src/store/doc';
import { useWorkspace, resetWorkspace } from '../src/store/workspace';
import { closeTab, closeOtherTabs, goRelativeTab, tabDirty } from '../src/editor/tabActions';
import { useDialogStore } from '../src/ui/dialogs';
import { shortcutFor, tabShortcutFor } from '../src/ui/shortcuts';
import { handleKeyDown } from '../src/editor/shortcuts';
import { panelShortcutFor, pageShortcutFor } from '../src/editor/keys';
import { editor } from '../src/i18n/editor';

const st = () => useDocStore.getState();
const ws = () => useWorkspace.getState();
const base = { rotation: 0, label: '', note: '', style: {} } as const;
const rect = (id: string) => ({ id, kind: 'rect' as const, x: 0, y: 0, width: 50, height: 50, ...base });
const named = (name: string) => ({ ...createEmptyDocument('es'), name });
const ev = (o: Partial<KeyboardEvent>) => ({ key: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o }) as KeyboardEvent;

/** Responde el diálogo "¿guardar cambios?" cuando aparece. */
async function answer(choice: 'save' | 'discard' | 'cancel') {
  for (let i = 0; i < 20 && !useDialogStore.getState().dialog; i++) await Promise.resolve();
  const d = useDialogStore.getState().dialog;
  expect(d?.kind).toBe('discard');
  useDialogStore.getState().close();
  if (d?.kind === 'discard') d.resolve(choice);
}

beforeEach(() => {
  st().loadDocument(named('Uno'));
  resetWorkspace();
  useDialogStore.getState().close();
});

describe('cerrar pestañas con cambios', () => {
  it('sin cambios cierra directo; con cambios pregunta y "Cancelar" no cierra nada', async () => {
    const a = ws().activeId;
    const b = ws().newTab();
    expect(await closeTab(b)).toBe(true);
    expect(ws().tabs.map((t) => t.id)).toEqual([a]);

    st().addElement(rect('a1')); // A con cambios
    ws().newTab();
    const p = closeTab(a);
    await answer('cancel');
    expect(await p).toBe(false);
    expect(ws().tabs).toHaveLength(2);
    expect(ws().activeId).toBe(a); // se pasó a esa pestaña para ver de cuál se habla
  });

  it('"Descartar" cierra sin guardar; "Guardar" guarda y cierra', async () => {
    st().addElement(rect('a1'));
    const a = ws().activeId;
    const b = ws().newTab();
    st().addElement(rect('b1'));
    expect(tabDirty(ws().tabs.find((t) => t.id === a)!)).toBe(true);
    const p1 = closeTab(a);
    await answer('discard');
    expect(await p1).toBe(true);
    expect(ws().tabs.map((t) => t.id)).toEqual([b]);

    const p2 = closeTab(b);
    await answer('save');
    expect(await p2).toBe(true);
    expect(ws().tabs).toHaveLength(1); // era la última: queda un proyecto nuevo vacío
    expect(selectElements(st())).toHaveLength(0);
  });

  it('cerrar las demás: pregunta por cada una con cambios y se detiene si se cancela', async () => {
    st().addElement(rect('a1'));
    const a = ws().activeId;
    ws().newTab();
    st().addElement(rect('b1'));
    const c = ws().newTab(); // limpia
    ws().switchTo(a);
    const p = closeOtherTabs(a);
    await answer('cancel'); // la primera (B, con cambios) se cancela
    expect(await p).toBe(false);
    expect(ws().tabs).toHaveLength(3);
    const p2 = closeOtherTabs(a);
    await answer('discard');
    expect(await p2).toBe(true);
    expect(ws().tabs.map((t) => t.id)).toEqual([a]);
    expect(c).toBeTruthy();
  });

  it('goRelativeTab da la vuelta', () => {
    const a = ws().activeId;
    const b = ws().newTab();
    const c = ws().newTab();
    goRelativeTab(1);
    expect(ws().activeId).toBe(a);
    goRelativeTab(-1);
    expect(ws().activeId).toBe(c);
    goRelativeTab(-1);
    expect(ws().activeId).toBe(b);
  });
});

describe('atajos de pestañas', () => {
  it('web: Alt+Shift+←/→ y Alt+W; Ctrl+Tab / Ctrl+W solo en escritorio', () => {
    expect(tabShortcutFor(ev({ key: 'ArrowRight', altKey: true, shiftKey: true }), false)).toBe('next');
    expect(tabShortcutFor(ev({ key: 'ArrowLeft', altKey: true, shiftKey: true }), false)).toBe('prev');
    expect(tabShortcutFor(ev({ key: 'w', altKey: true }), false)).toBe('close');
    expect(tabShortcutFor(ev({ key: 'W', altKey: true }), false)).toBe('close');
    // las que Chrome se queda: nunca en la web
    expect(tabShortcutFor(ev({ key: 'Tab', ctrlKey: true }), false)).toBeNull();
    expect(tabShortcutFor(ev({ key: 'w', ctrlKey: true }), false)).toBeNull();
    // Alt+←/→ solos son "atrás/adelante" del navegador: no se usan
    expect(tabShortcutFor(ev({ key: 'ArrowRight', altKey: true }), false)).toBeNull();
    expect(tabShortcutFor(ev({ key: 'ArrowLeft', altKey: true }), true)).toBeNull();
    // escritorio
    expect(tabShortcutFor(ev({ key: 'Tab', ctrlKey: true }), true)).toBe('next');
    expect(tabShortcutFor(ev({ key: 'Tab', ctrlKey: true, shiftKey: true }), true)).toBe('prev');
    expect(tabShortcutFor(ev({ key: 'w', ctrlKey: true }), true)).toBe('close');
    expect(tabShortcutFor(ev({ key: 'w', ctrlKey: true, shiftKey: true }), true)).toBeNull();
    // y las alternativas también funcionan en escritorio
    expect(tabShortcutFor(ev({ key: 'w', altKey: true }), true)).toBe('close');
  });

  it('no chocan con los atajos de archivo, de paneles ni de páginas', () => {
    const combos = [
      ev({ key: 'ArrowRight', altKey: true, shiftKey: true }),
      ev({ key: 'ArrowLeft', altKey: true, shiftKey: true }),
      ev({ key: 'w', altKey: true }),
      ev({ key: 'Tab', ctrlKey: true }),
      ev({ key: 'w', ctrlKey: true }),
    ];
    for (const c of combos) {
      expect(shortcutFor(c), c.key).toBeNull();
      expect(panelShortcutFor({ ...c, code: '' }), c.key).toBeNull();
      expect(pageShortcutFor({ ...c, code: '' }), c.key).toBeNull();
    }
    // Alt+PágAbajo (páginas) no es de pestañas
    expect(tabShortcutFor(ev({ key: 'PageDown', altKey: true }), true)).toBeNull();
  });

  it('el editor deja pasar esas teclas (no las toma ni les cancela el evento)', () => {
    st().addElement(rect('a1'));
    st().select(['a1']);
    for (const init of [
      { key: 'ArrowRight', altKey: true, shiftKey: true },
      { key: 'w', altKey: true },
      { key: 'Tab', ctrlKey: true },
      { key: 'w', ctrlKey: true },
    ]) {
      const e = { ...ev(init), target: null, preventDefault: vi.fn(), defaultPrevented: false } as unknown as KeyboardEvent;
      handleKeyDown(e);
      expect(e.preventDefault, init.key).not.toHaveBeenCalled();
    }
    expect(selectElements(st())[0].x).toBe(0); // y la flecha no movió el elemento
  });
});

describe('textos de proyectos', () => {
  it('toda clave editor.proj.* existe en ES y EN con los mismos {parámetros}', () => {
    const keys = Object.keys(editor.es).filter((k) => k.startsWith('editor.proj.'));
    expect(keys.length).toBeGreaterThan(30);
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of keys) {
      expect(editor.en[k], `en ${k}`).toBeTruthy();
      expect(params(editor.en[k]), k).toBe(params(editor.es[k]));
    }
    for (const k of Object.keys(editor.en).filter((k) => k.startsWith('editor.proj.'))) expect(editor.es[k], `es ${k}`).toBeTruthy();
  });
});
