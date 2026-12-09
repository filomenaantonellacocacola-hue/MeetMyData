import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useDocStore, createEmptyDocument, selectElements } from '../src/store/doc';
import { editor } from '../src/i18n/editor';
import { core } from '../src/i18n/core';
import { COMPONENT_TYPES } from '../src/types/document';

const base = { rotation: 0, label: '', note: '', style: {} } as const;
const add = (x: number, y: number, w = 100, h = 50) =>
  useDocStore.getState().addElement({ kind: 'rect', x, y, width: w, height: h, ...base });
const st = () => useDocStore.getState();
const xOf = (id: string) => selectElements(st()).find((e) => e.id === id)!.x;

beforeEach(() => {
  vi.useFakeTimers();
  st().loadDocument(createEmptyDocument('es'));
});
afterEach(() => vi.useRealTimers());

describe('historial: un paso por gesto', () => {
  it('muchas ediciones en vivo seguidas = un solo paso de historial', () => {
    const id = add(0, 0);
    const pastBefore = st().past.length;
    for (let x = 1; x <= 40; x++) st().transientUpdate([{ id, patch: { x } }]);
    expect(xOf(id)).toBe(40);
    st().commitTransient();
    expect(st().past.length).toBe(pastBefore + 1);
    st().undo();
    expect(xOf(id)).toBe(0); // vuelve de golpe, no de píxel en píxel
    st().redo();
    expect(xOf(id)).toBe(40);
  });

  it('se confirma sola a los 700 ms sin cambios', () => {
    const id = add(0, 0);
    const pastBefore = st().past.length;
    st().transientUpdate([{ id, patch: { x: 5 } }]);
    expect(st().transientBase).not.toBeNull();
    vi.advanceTimersByTime(800);
    expect(st().transientBase).toBeNull();
    expect(st().past.length).toBe(pastBefore + 1);
  });

  it('con hold no se confirma sola (campos del inspector)', () => {
    const id = add(0, 0);
    st().transientUpdate([{ id, patch: { label: 'a' } }], { hold: true });
    st().transientUpdate([{ id, patch: { label: 'ab' } }], { hold: true });
    vi.advanceTimersByTime(5000);
    expect(st().transientBase).not.toBeNull();
    st().commitTransient();
    expect(st().past.length).toBe(2); // alta + edición de texto
    expect(selectElements(st())[0].label).toBe('ab');
  });

  it('deshacer con una edición pendiente la descarta en un solo paso', () => {
    const id = add(10, 0);
    st().transientUpdate([{ id, patch: { x: 99 } }], { hold: true });
    st().undo();
    expect(xOf(id)).toBe(10);
    expect(selectElements(st())).toHaveLength(1); // el alta no se deshizo
  });

  it('otra acción con edición pendiente cuenta como un solo paso', () => {
    const id = add(0, 0);
    const pastBefore = st().past.length;
    st().transientUpdate([{ id, patch: { x: 7 } }], { hold: true });
    st().updateElement(id, { y: 3 });
    expect(st().past.length).toBe(pastBefore + 1);
    st().undo();
    expect(selectElements(st())[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('las flechas (nudge) seguidas se funden en un paso', () => {
    const id = add(0, 0);
    const pastBefore = st().past.length;
    st().nudge([id], 1, 0);
    st().nudge([id], 1, 0);
    st().nudge([id], 10, 0);
    vi.advanceTimersByTime(800);
    expect(xOf(id)).toBe(12);
    expect(st().past.length).toBe(pastBefore + 1);
  });

  it('nudge no mueve elementos bloqueados', () => {
    const id = add(0, 0);
    st().updateElement(id, { locked: true });
    st().nudge([id], 5, 5);
    expect(xOf(id)).toBe(0);
  });

  it('deshacer conserva la selección de lo que sigue existiendo', () => {
    const a = add(0, 0);
    const b = add(200, 0);
    st().select([a, b]);
    st().updateElement(a, { x: 9 });
    st().undo();
    expect(st().selectedIds.sort()).toEqual([a, b].sort());
  });
});

describe('grupos, copiar y pegar', () => {
  it('agrupa y desagrupa', () => {
    const a = add(0, 0);
    const b = add(200, 0);
    const c = add(400, 0);
    const gid = st().groupElements([a, b]);
    expect(gid).toBeTruthy();
    const g = (id: string) => selectElements(st()).find((e) => e.id === id)!.groupId;
    expect(g(a)).toBe(gid);
    expect(g(b)).toBe(gid);
    expect(g(c)).toBeUndefined();
    st().ungroupElements([a]);
    expect(g(a)).toBeUndefined();
    expect(g(b)).toBeUndefined();
  });

  it('no agrupa un solo elemento', () => {
    expect(st().groupElements([add(0, 0)])).toBeNull();
  });

  it('duplicar un grupo crea otro grupo, no se mezcla con el original', () => {
    const a = add(0, 0);
    const b = add(200, 0);
    const gid = st().groupElements([a, b]) as string;
    const copies = st().duplicateElements([a, b]);
    const gs = copies.map((id) => selectElements(st()).find((e) => e.id === id)!.groupId);
    expect(gs[0]).toBe(gs[1]);
    expect(gs[0]).not.toBe(gid);
    expect(st().selectedIds).toEqual(copies);
  });

  it('copiar y pegar mueve cada pegado un poco más y deja la copia seleccionada', () => {
    const a = add(100, 100);
    st().select([a]);
    st().copySelection();
    const p1 = st().pasteClipboard();
    const p2 = st().pasteClipboard();
    expect(selectElements(st())).toHaveLength(3);
    expect(xOf(p1[0])).toBe(124);
    expect(xOf(p2[0])).toBe(148);
    expect(st().selectedIds).toEqual(p2);
  });

  it('cortar quita y permite pegar', () => {
    const a = add(0, 0);
    st().select([a]);
    st().cutSelection();
    expect(selectElements(st())).toHaveLength(0);
    st().pasteClipboard();
    expect(selectElements(st())).toHaveLength(1);
  });

  it('seleccionar todo omite ocultos y bloqueados', () => {
    const a = add(0, 0);
    const b = add(10, 0);
    const c = add(20, 0);
    st().updateElement(b, { hidden: true });
    st().updateElement(c, { locked: true });
    st().selectAll();
    expect(st().selectedIds).toEqual([a]);
  });
});

describe('alinear y distribuir desde el store', () => {
  it('alinea en un solo paso de historial y respeta los bloqueados', () => {
    const a = add(100, 0);
    const b = add(300, 40);
    const c = add(500, 80);
    st().updateElement(c, { locked: true });
    const before = st().past.length;
    st().alignElements([a, b, c], 'left');
    expect(st().past.length).toBe(before + 1);
    expect(xOf(a)).toBe(100);
    expect(xOf(b)).toBe(100);
    expect(xOf(c)).toBe(500);
  });
});

describe('textos de la interfaz', () => {
  it('toda clave editor.* existe en español e inglés y ninguna está vacía', () => {
    const es = Object.keys(editor.es).sort();
    const en = Object.keys(editor.en).sort();
    expect(en).toEqual(es);
    for (const k of es) {
      expect(editor.es[k].trim().length, k).toBeGreaterThan(0);
      expect(editor.en[k].trim().length, k).toBeGreaterThan(0);
      expect(k.startsWith('editor.'), k).toBe(true);
    }
  });

  it('el inglés realmente está traducido (no es copia del español) en los textos largos', () => {
    const same = Object.keys(editor.es).filter((k) => editor.es[k] === editor.en[k] && editor.es[k].length > 14);
    expect(same).toEqual([]);
  });

  it('todos los moldes tienen nombre en ES y EN (core)', () => {
    for (const t of COMPONENT_TYPES) {
      expect(core.es[`component.${t}`]).toBeTruthy();
      expect(core.en[`component.${t}`]).toBeTruthy();
    }
  });
});
