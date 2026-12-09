import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useDocStore, createEmptyDocument, selectElements } from '../src/store/doc';
import { useWorkspace, resetWorkspace } from '../src/store/workspace';
import { restoreTabs, saveSession, loadSession, snapshotSession, startSessionPersistence } from '../src/store/session';
import {
  addRecent, readRecents, removeRecent, MAX_RECENTS, RECENTS_KEY,
  putBrowserProject, listBrowserProjects, getBrowserProject, renameBrowserProject, duplicateBrowserProject, deleteBrowserProject,
  startRecentsTracking,
} from '../src/store/projects';
import { memoryKV } from '../src/lib/idb';

const st = () => useDocStore.getState();
const ws = () => useWorkspace.getState();
const base = { rotation: 0, label: '', note: '', style: {} } as const;
const rect = (id: string) => ({ id, kind: 'rect' as const, x: 0, y: 0, width: 50, height: 50, ...base });
const named = (name: string) => ({ ...createEmptyDocument('es'), name });
const ids = () => selectElements(st()).map((e) => e.id);
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m };
};

beforeEach(() => {
  vi.useFakeTimers();
  st().loadDocument(named('Uno'));
  resetWorkspace();
});
afterEach(() => vi.useRealTimers());

describe('sesión: guardar y restaurar las pestañas', () => {
  it('3 pestañas viajan por el almacén: doc, página activa, archivo, sin guardar; sin historial', async () => {
    const kv = memoryKV();
    st().addElement(rect('a1'));
    const p2 = st().addPage('Detalle');
    st().addElement(rect('a2'));
    ws().setTabInfo(ws().activeId, { filePath: 'C:/x/uno.mmd', source: 'file' });
    ws().openDocument(named('Dos'), { source: 'new' });
    st().addElement(rect('b1'));
    const idC = ws().newTab();
    st().addElement(rect('c1'));
    st().select(['c1']);
    const idB = ws().tabs[1].id;
    ws().switchTo(idB);
    await saveSession(kv);

    // "cerrar y reabrir": todo en blanco, y se lee de lo guardado
    st().loadDocument(named('Vacío'));
    resetWorkspace();
    const saved = await loadSession(kv);
    expect(saved).not.toBeNull();
    ws().restore(saved!.tabs, saved!.activeId);

    expect(ws().tabs.map((t) => t.title)).toEqual(['Uno', 'Dos', ws().tabs[2].title]);
    expect(ws().tabs).toHaveLength(3);
    expect(ws().activeId).toBe(idB); // la pestaña activa también vuelve
    expect(st().doc.name).toBe('Dos');
    expect(ids()).toEqual(['b1']);
    expect(st().past).toHaveLength(0); // sin historial
    expect(st().dirty).toBe(true); // lo sin guardar sigue marcado
    ws().switchTo(ws().tabs[0].id);
    expect(st().activePageId).toBe(p2);
    expect(ids()).toEqual(['a2']);
    expect(ws().tabs[0].filePath).toBe('C:/x/uno.mmd');
    expect(ws().tabs[0].source).toBe('file');
    ws().switchTo(idC);
    expect(ids()).toEqual(['c1']);
  });

  it('un registro dañado o a medias nunca rompe el arranque', () => {
    expect(restoreTabs(undefined)).toBeNull();
    expect(restoreTabs('x')).toBeNull();
    expect(restoreTabs({ v: 2, tabs: [] })).toBeNull();
    expect(restoreTabs({ v: 1, tabs: [] })).toBeNull();
    expect(restoreTabs({ v: 1, tabs: [{ id: 'a', doc: { nope: 1 } }, null, 3] })).toBeNull();
    const ok = snapshotSession();
    const mixed = restoreTabs({ ...ok, activeId: 'no-existe', tabs: [{ id: 'z', doc: { bad: true } }, ...ok.tabs, { ...ok.tabs[0] }] });
    expect(mixed!.tabs).toHaveLength(1); // la mala y la repetida se descartan
    expect(mixed!.activeId).toBe(ok.tabs[0].id);
    const badPage = restoreTabs({ ...ok, tabs: [{ ...ok.tabs[0], activePageId: 'fantasma' }] });
    expect(badPage!.tabs[0].session.activePageId).toBe(ok.tabs[0].doc.pages[0].id);
  });

  it('el autoguardado escribe ~2 s después del último cambio (y no antes)', async () => {
    const kv = memoryKV();
    const stop = await startSessionPersistence({ kv });
    await vi.advanceTimersByTimeAsync(2100); // la sesión vacía inicial
    await kv.del('meta', 'session');
    st().addElement(rect('a1'));
    await vi.advanceTimersByTimeAsync(1500);
    expect(await kv.get('meta', 'session')).toBeUndefined();
    st().addElement(rect('a2')); // otro cambio reinicia la espera
    await vi.advanceTimersByTimeAsync(1500);
    expect(await kv.get('meta', 'session')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(700);
    const saved = (await kv.get<{ tabs: { doc: { pages: { elements: unknown[] }[] } }[] }>('meta', 'session'))!;
    expect(saved.tabs[0].doc.pages[0].elements).toHaveLength(2);
    stop();
  });

  it('con cambios continuos igual guarda antes de maxWait', async () => {
    const kv = memoryKV();
    const stop = await startSessionPersistence({ kv, delay: 2000, maxWait: 5000 });
    await vi.advanceTimersByTimeAsync(2100);
    await kv.del('meta', 'session');
    for (let i = 0; i < 12; i++) {
      st().addElement(rect('e' + i));
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(await kv.get('meta', 'session')).toBeDefined();
    stop();
  });

  it('al arrancar restaura lo guardado; si ya se empezó a trabajar, no se pisa', async () => {
    const kv = memoryKV();
    st().addElement(rect('a1'));
    st().setMeta({ name: 'Guardado' });
    await saveSession(kv);

    st().loadDocument(named('Nuevo'));
    resetWorkspace();
    const stop = await startSessionPersistence({ kv });
    expect(st().doc.name).toBe('Guardado');
    expect(ids()).toEqual(['a1']);
    stop();

    st().loadDocument(named('Trabajando'));
    resetWorkspace();
    st().addElement(rect('w1')); // ya hay algo hecho
    const stop2 = await startSessionPersistence({ kv });
    expect(st().doc.name).toBe('Trabajando');
    expect(ids()).toEqual(['w1']);
    stop2();
  });

  it('los errores del almacén no tiran la app (se avisan)', async () => {
    const kv = memoryKV();
    kv.put = async () => {
      throw new Error('sin espacio');
    };
    const onError = vi.fn();
    const stop = await startSessionPersistence({ kv, onError });
    await vi.advanceTimersByTimeAsync(2100);
    expect(onError).toHaveBeenCalled();
    stop();
  });
});

describe('Mis proyectos del navegador', () => {
  it('guardar, listar (más reciente primero), renombrar, duplicar, borrar', async () => {
    const kv = memoryKV();
    vi.setSystemTime(1_000);
    const a = await putBrowserProject(named('Ventas'), { kv });
    vi.setSystemTime(2_000);
    const b = await putBrowserProject({ ...named('Costos'), pages: [named('x').pages[0], { ...named('y').pages[0], id: 'otra' }] }, { kv, thumb: 'data:image/png;base64,AAA' });
    let list = await listBrowserProjects(kv);
    expect(list.map((p) => p.name)).toEqual(['Costos', 'Ventas']);
    expect(list[0]).toMatchObject({ id: b, pages: 2, thumb: 'data:image/png;base64,AAA' });
    expect('doc' in list[0]).toBe(false);

    vi.setSystemTime(3_000);
    await putBrowserProject(named('Ventas v2'), { id: a, kv }); // guardar de nuevo = reemplazar
    list = await listBrowserProjects(kv);
    expect(list.map((p) => p.name)).toEqual(['Ventas v2', 'Costos']);

    expect(await renameBrowserProject(a, '  Ventas 2026 ', kv)).toBe(true);
    expect((await getBrowserProject(a, kv))!.doc.name).toBe('Ventas 2026');
    expect(await renameBrowserProject(a, '   ', kv)).toBe(false);
    expect(await renameBrowserProject('nada', 'x', kv)).toBe(false);

    const copy = (await duplicateBrowserProject(a, kv))!;
    expect(copy).not.toBe(a);
    expect((await getBrowserProject(copy, kv))!.name).toBe('Ventas 2026 (copia)');
    expect(await duplicateBrowserProject('nada', kv)).toBeNull();

    await deleteBrowserProject(a, kv);
    expect((await listBrowserProjects(kv)).map((p) => p.id).sort()).toEqual([b, copy].sort());
  });

  it('abrir uno guardado ya abierto va a su pestaña (por browserId)', async () => {
    const kv = memoryKV();
    const id = await putBrowserProject(named('Ventas'), { kv });
    const r1 = ws().openDocument((await getBrowserProject(id, kv))!.doc, { browserId: id, source: 'browser' });
    ws().newTab();
    const r2 = ws().openDocument((await getBrowserProject(id, kv))!.doc, { browserId: id, source: 'browser' });
    expect(r2).toEqual({ id: r1.id, existed: true });
  });
});

describe('recientes (escritorio)', () => {
  it('sin repetidos (aunque cambie / o mayúsculas), el último primero, máximo 15', () => {
    const s = mem();
    addRecent('C:\\a\\uno.mmd', s, 1);
    addRecent('C:\\a\\dos.mmd', s, 2);
    addRecent('c:/a/UNO.mmd', s, 3);
    expect(readRecents(s).map((r) => r.path)).toEqual(['c:/a/UNO.mmd', 'C:\\a\\dos.mmd']);
    for (let i = 0; i < 30; i++) addRecent(`C:/p/${i}.mmd`, s, 10 + i);
    const list = readRecents(s);
    expect(list).toHaveLength(MAX_RECENTS);
    expect(list[0].path).toBe('C:/p/29.mmd');
    expect(removeRecent('c:/p/29.MMD', s)).toHaveLength(MAX_RECENTS - 1);
  });

  it('datos dañados = lista vacía', () => {
    const s = mem();
    s.setItem(RECENTS_KEY, '{no');
    expect(readRecents(s)).toEqual([]);
    s.setItem(RECENTS_KEY, '[1,{"path":"a","at":1},{"path":3}]');
    expect(readRecents(s)).toEqual([{ path: 'a', at: 1 }]);
    expect(readRecents(null)).toEqual([]);
  });

  it('cada pestaña que gana un archivo se anota sola', () => {
    const s = mem();
    const stop = startRecentsTracking(s);
    ws().openDocument(named('Uno'), { filePath: 'C:/x/uno.mmd', source: 'file' });
    expect(readRecents(s).map((r) => r.path)).toEqual(['C:/x/uno.mmd']);
    ws().setTabInfo(ws().activeId, { filePath: 'C:/x/otro.mmd' }); // "Guardar como"
    expect(readRecents(s).map((r) => r.path)).toEqual(['C:/x/otro.mmd', 'C:/x/uno.mmd']);
    stop();
  });
});
