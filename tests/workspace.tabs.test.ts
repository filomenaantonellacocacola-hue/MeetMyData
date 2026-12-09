import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useDocStore, createEmptyDocument, selectElements, selectActivePage } from '../src/store/doc';
import { useWorkspace, resetWorkspace, anyUnsaved, isDirty, activeTab, liveSession } from '../src/store/workspace';

const st = () => useDocStore.getState();
const ws = () => useWorkspace.getState();
const base = { rotation: 0, label: '', note: '', style: {} } as const;
const rect = (id: string) => ({ id, kind: 'rect' as const, x: 0, y: 0, width: 50, height: 50, ...base });
const ids = () => selectElements(st()).map((e) => e.id);
const named = (name: string) => ({ ...createEmptyDocument('es'), name });

beforeEach(() => {
  vi.useFakeTimers();
  st().loadDocument(named('Uno'));
  resetWorkspace();
});

describe('pestañas de proyectos: cada una conserva lo suyo', () => {
  it('3 proyectos: elementos, página activa, selección e historial no se mezclan', () => {
    // A: dos elementos en la página 1 y una página 2 con uno; selecciona a1
    st().addElement(rect('a1'));
    st().addElement(rect('a2'));
    const aP2 = st().addPage('A-detalle');
    st().addElement(rect('a3'));
    st().select(['a3']);
    const idA = ws().activeId;

    const idB = ws().openDocument(named('Dos'), { source: 'new' }).id; // A tiene contenido: no se reemplaza
    expect(ws().tabs).toHaveLength(2);
    expect(st().doc.name).toBe('Dos');
    expect(st().past).toHaveLength(0);
    st().addElement(rect('b1'));
    st().updateElement('b1', { x: 99 });
    expect(st().past).toHaveLength(2);

    const idC = ws().newTab();
    expect(st().doc.name).not.toBe('Dos');
    st().addElement(rect('c1'));
    st().select(['c1']);
    expect(ws().tabs.map((t) => t.id)).toEqual([idA, idB, idC]);

    // volver a A: su página 2 activa, su selección y su historial (4 pasos: 2 elementos, página, elemento)
    ws().switchTo(idA);
    expect(st().doc.name).toBe('Uno');
    expect(st().activePageId).toBe(aP2);
    expect(st().selectedIds).toEqual(['a3']);
    expect(ids()).toEqual(['a3']);
    expect(st().past).toHaveLength(4);
    st().undo(); // deshace a3 en A
    expect(ids()).toEqual([]);
    expect(st().doc.pages).toHaveLength(2);

    // B conserva sus 2 pasos y su edición
    ws().switchTo(idB);
    expect(ids()).toEqual(['b1']);
    expect(selectElements(st())[0].x).toBe(99);
    expect(st().past).toHaveLength(2);
    st().undo();
    expect(selectElements(st())[0].x).toBe(0);
    st().redo();
    expect(selectElements(st())[0].x).toBe(99);

    // C intacto; A sigue con su undo hecho (y se puede rehacer)
    ws().switchTo(idC);
    expect(ids()).toEqual(['c1']);
    expect(st().selectedIds).toEqual(['c1']);
    ws().switchTo(idA);
    expect(ids()).toEqual([]);
    expect(st().future).toHaveLength(1);
    st().redo();
    expect(ids()).toEqual(['a3']);
  });

  it('una edición en vivo pendiente se confirma al cambiar de pestaña (no se pierde)', () => {
    st().addElement(rect('a1'));
    const idA = ws().activeId;
    st().transientUpdate([{ id: 'a1', patch: { x: 123 } }], { hold: true });
    expect(st().transientBase).not.toBeNull();
    ws().openDocument(named('Dos'), { source: 'new' });
    expect(st().transientBase).toBeNull();
    ws().switchTo(idA);
    expect(selectElements(st())[0].x).toBe(123);
    expect(st().transientBase).toBeNull();
    expect(st().past).toHaveLength(2); // agregar + mover
    st().undo();
    expect(selectElements(st())[0].x).toBe(0);
  });

  it('dirty por pestaña; anyUnsaved mira todas (también las que no están activas)', () => {
    const idA = ws().activeId;
    expect(anyUnsaved()).toBe(false);
    st().addElement(rect('a1'));
    const idB = ws().openDocument(named('Dos'), { source: 'new' }).id;
    expect(st().dirty).toBe(false);
    expect(anyUnsaved()).toBe(true); // A está sucia aunque la activa (B) no
    const w = ws();
    const a = w.tabs.find((t) => t.id === idA)!;
    const b = w.tabs.find((t) => t.id === idB)!;
    expect(isDirty(a, w.activeId, st().dirty)).toBe(true);
    expect(isDirty(b, w.activeId, st().dirty)).toBe(false);
    ws().switchTo(idA);
    st().markSaved();
    expect(anyUnsaved()).toBe(false);
  });

  it('abrir un archivo ya abierto va a su pestaña; un proyecto nuevo intacto se reemplaza', () => {
    const r1 = ws().openDocument(named('Archivo'), { filePath: 'C:/x/a.mmd', source: 'file' });
    expect(r1.existed).toBe(false);
    expect(ws().tabs).toHaveLength(1); // la pestaña vacía de arranque se reemplazó
    expect(activeTab().filePath).toBe('C:/x/a.mmd');
    st().addElement(rect('a1'));
    ws().newTab();
    const r2 = ws().openDocument(named('Archivo (otra vez)'), { filePath: 'C:/x/a.mmd', source: 'file' });
    expect(r2).toEqual({ id: r1.id, existed: true });
    expect(ws().tabs).toHaveLength(2);
    expect(ws().activeId).toBe(r1.id);
    expect(st().doc.name).toBe('Archivo');
    expect(ids()).toEqual(['a1']);
    // lo mismo para proyectos guardados en el navegador
    const b1 = ws().openDocument(named('Guardado'), { browserId: 'bp1', source: 'browser' });
    expect(ws().openDocument(named('x'), { browserId: 'bp1' })).toEqual({ id: b1.id, existed: true });
  });
});

describe('cerrar pestañas', () => {
  it('cerrar la activa pasa a la vecina de la derecha, si no a la izquierda, con su estado', () => {
    st().addElement(rect('a1'));
    const idA = ws().activeId;
    const idB = ws().openDocument(named('Dos'), { source: 'new' }).id;
    st().addElement(rect('b1'));
    const idC = ws().newTab();
    st().addElement(rect('c1'));
    ws().switchTo(idB);
    ws().closeTabNow(idB);
    expect(ws().tabs.map((t) => t.id)).toEqual([idA, idC]);
    expect(ws().activeId).toBe(idC);
    expect(ids()).toEqual(['c1']);
    ws().closeTabNow(idC);
    expect(ws().activeId).toBe(idA);
    expect(ids()).toEqual(['a1']);
    expect(st().past).toHaveLength(1);
  });

  it('cerrar una que no es la activa no toca la activa; cerrar varias a la vez', () => {
    st().addElement(rect('a1'));
    const idA = ws().activeId;
    const idB = ws().openDocument(named('Dos'), { source: 'new' }).id;
    const idC = ws().newTab();
    st().addElement(rect('c1'));
    ws().closeTabNow(idB);
    expect(ws().activeId).toBe(idC);
    expect(ids()).toEqual(['c1']);
    ws().closeTabsNow([idA, idC]); // todas
    expect(ws().tabs).toHaveLength(1);
    expect(ids()).toEqual([]); // proyecto nuevo vacío
    expect(st().dirty).toBe(false);
    expect(ws().tabs[0].source).toBe('new');
  });

  it('cerrar la última deja un proyecto nuevo vacío', () => {
    st().addElement(rect('a1'));
    ws().closeTabNow(ws().activeId);
    expect(ws().tabs).toHaveLength(1);
    expect(ids()).toEqual([]);
    expect(st().past).toHaveLength(0);
  });
});

describe('reordenar, duplicar, datos de la pestaña', () => {
  it('moveTab reordena sin cambiar la activa', () => {
    const a = ws().activeId;
    st().addElement(rect('a1'));
    const b = ws().newTab();
    const c = ws().newTab();
    ws().moveTab(c, 0);
    expect(ws().tabs.map((t) => t.id)).toEqual([c, a, b]);
    expect(ws().activeId).toBe(c);
    ws().moveTab(c, 99);
    expect(ws().tabs.map((t) => t.id)).toEqual([a, b, c]);
  });

  it('duplicateTab: copia independiente, sin archivo, sin guardar, con su propio historial vacío', () => {
    st().addElement(rect('a1'));
    st().setMeta({ name: 'Ventas' });
    const idA = ws().activeId;
    ws().setTabInfo(idA, { filePath: 'C:/x/v.mmd', source: 'file' });
    const copy = ws().duplicateTab(idA)!;
    expect(ws().activeId).toBe(copy);
    expect(st().doc.name).toBe('Ventas (copia)');
    expect(ids()).toEqual(['a1']);
    expect(st().dirty).toBe(true);
    expect(st().past).toHaveLength(0);
    expect(activeTab().filePath).toBeUndefined();
    st().updateElement('a1', { x: 7 });
    ws().switchTo(idA);
    expect(selectElements(st())[0].x).toBe(0); // el original no cambió
    expect(st().doc.name).toBe('Ventas');
    expect(activeTab().filePath).toBe('C:/x/v.mmd');
  });

  it('liveSession del activo sale del store; el título sigue al nombre al cambiar de pestaña', () => {
    st().addElement(rect('a1'));
    const idA = ws().activeId;
    expect(liveSession(activeTab()).doc).toBe(st().doc);
    st().setMeta({ name: 'Renombrado' });
    ws().newTab();
    expect(ws().tabs.find((t) => t.id === idA)!.title).toBe('Renombrado');
    expect(selectActivePage(st()).elements).toHaveLength(0);
  });

  it('restore carga la pestaña activa en el store', () => {
    const t = (name: string, extra = {}) => ({ id: name, title: name, source: 'new' as const, session: { ...liveSession(activeTab()), doc: named(name), activePageId: '', ...extra } });
    const docB = named('B');
    const tabs = [t('A'), { ...t('B'), session: { doc: docB, activePageId: docB.pages[0].id, selectedIds: [], past: [], future: [], dirty: true, transientBase: null } }];
    ws().restore(tabs as never, 'B');
    expect(ws().activeId).toBe('B');
    expect(st().doc.name).toBe('B');
    expect(st().dirty).toBe(true);
  });
});
