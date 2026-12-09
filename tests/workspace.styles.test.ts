// T11 ↔ T13: Mis estilos con pestañas de proyectos (web, sin carpeta compartida).
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import type { StyleTokens } from '../src/types/style';

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
const mem = new MemStorage();
(globalThis as unknown as Record<string, unknown>).localStorage = mem;
(globalThis as unknown as Record<string, unknown>).window = {}; // web

vi.mock('../src/lib/idb', async (orig) => {
  const o = await orig<typeof import('../src/lib/idb')>();
  return { ...o, idb: o.memoryKV() };
});

let US: typeof import('../src/styles/userStyles');
let CAT: typeof import('../src/styles/catalog');
let SF: typeof import('../src/export/styleFile');
let DOC: typeof import('../src/store/doc');
let WS: typeof import('../src/store/workspace');
let TA: typeof import('../src/editor/tabActions');
let OP: typeof import('../src/editor/openProject');
let SS: typeof import('../src/store/session');
let PR: typeof import('../src/store/projects');
let DLG: typeof import('../src/ui/dialogs');

const mk = (id: string, primary: string): StyleTokens => {
  const base = JSON.parse(JSON.stringify(CAT.listStyles()[0]));
  base.palette = { ...base.palette, primary };
  return SF.validateStyleTokens({ ...base, id, name: { es: `Estilo ${id}`, en: `Style ${id}` } }).tokens!;
};
const mmstyle = (t: StyleTokens) => SF.serializeStyleFile(t, 'web', '2026-12-08T00:00:00.000Z');
const st = () => DOC.useDocStore.getState();
const ws = () => WS.useWorkspace.getState();
const primary = () => CAT.resolveTokens(st().doc.style).palette.primary;

beforeAll(async () => {
  US = await import('../src/styles/userStyles');
  CAT = await import('../src/styles/catalog');
  SF = await import('../src/export/styleFile');
  DOC = await import('../src/store/doc');
  WS = await import('../src/store/workspace');
  TA = await import('../src/editor/tabActions');
  OP = await import('../src/editor/openProject');
  SS = await import('../src/store/session');
  PR = await import('../src/store/projects');
  DLG = await import('../src/ui/dialogs');
  US.startUserStyles();
});

beforeEach(async () => {
  mem.clear();
  US.resetUserStylesForTests();
  await US.reloadUserStyles();
  DLG.useDialogStore.getState().close();
  st().newDocument('es');
  WS.resetWorkspace();
});

describe('estilos propios con varias pestañas', () => {
  it('cada pestaña se repinta con SU estilo al cambiar', async () => {
    await US.importStyleText(mmstyle(mk('sa', '#aa0000')), 'a.mmstyle');
    await US.importStyleText(mmstyle(mk('sb', '#0000bb')), 'b.mmstyle');
    st().setStyle({ baseStyleId: 'sa' });
    const a = ws().activeId;
    const b = ws().newTab();
    st().setStyle({ baseStyleId: 'sb' });
    expect(primary()).toBe('#0000bb');
    ws().switchTo(a);
    expect(primary()).toBe('#aa0000');
    ws().switchTo(b);
    expect(primary()).toBe('#0000bb');
  });

  it('borrar un estilo de Mis estilos NO cambia el aspecto de una pestaña que se quedó atrás', async () => {
    await US.importStyleText(mmstyle(mk('sa', '#aa0000')), 'a.mmstyle');
    await US.importStyleText(mmstyle(mk('sb', '#0000bb')), 'b.mmstyle');
    st().setStyle({ baseStyleId: 'sa' });
    const a = ws().activeId;
    const b = ws().newTab();
    st().setStyle({ baseStyleId: 'sb' });
    ws().switchTo(a); // B queda atrás con su estilo incrustado
    expect(ws().tabs.find((t) => t.id === b)!.session.doc.embeddedStyles.map((s) => s.id)).toEqual(['sb']);
    expect(await US.removeUserStyle('sb')).toBe(true); // A no lo usa: no se "clava" en A
    expect(US.isUserStyle('sb')).toBe(false);
    ws().switchTo(b);
    expect(primary()).toBe('#0000bb'); // se ve igual
    expect(st().dirty).toBe(true); // (B ya tenía cambios por el setStyle) y el incrustado no creó pasos nuevos
    expect(st().past).toHaveLength(1);
  });

  it('el incrustado al cambiar de pestaña no marca cambios ni crea pasos de deshacer', async () => {
    await US.importStyleText(mmstyle(mk('sa', '#aa0000')), 'a.mmstyle');
    st().setStyle({ baseStyleId: 'sa' });
    st().markSaved();
    const a = ws().activeId;
    const past = st().past.length;
    ws().newTab();
    ws().switchTo(a);
    expect(st().dirty).toBe(false);
    expect(st().past).toHaveLength(past);
  });
});

describe('Guardar en Mis proyectos → borrar el estilo → reabrir', () => {
  it('se incrusta al guardar, se ve igual al reabrir y se ofrece agregarlo', async () => {
    await US.importStyleText(mmstyle(mk('marca', '#12aa77')), 'marca.mmstyle');
    st().setStyle({ baseStyleId: 'marca' });
    expect(await TA.saveToBrowser()).toBe(true);
    const id = ws().tabs[0].browserId!;
    const rec = await PR.getBrowserProject(id);
    expect(rec!.doc.embeddedStyles.map((s) => s.id)).toEqual(['marca']);
    expect(st().dirty).toBe(false);
    expect(st().doc.embeddedStyles).toEqual([]); // el store no se toca al guardar

    // se cierra la pestaña y se borra el estilo de Mis estilos
    ws().newTab();
    ws().closeTabNow(ws().tabs[0].id);
    expect(await US.removeUserStyle('marca')).toBe(true);
    expect(US.isUserStyle('marca')).toBe(false);

    // reabrir desde Mis proyectos
    expect(await OP.openBrowserProject(id)).toBe(true);
    expect(primary()).toBe('#12aa77'); // se ve igual
    expect(US.isUserStyle('marca')).toBe(false);
    await vi.waitFor(() => expect(DLG.useDialogStore.getState().dialog?.kind).toBe('confirm'));
    const d = DLG.useDialogStore.getState().dialog;
    expect(d && d.kind === 'confirm' && d.message).toContain('Estilo marca');
    DLG.useDialogStore.getState().close();
    if (d?.kind === 'confirm') d.resolve(true); // "Agregar a Mis estilos"
    await vi.waitFor(() => expect(US.isUserStyle('marca')).toBe(true));
  });

  it('"Ahora no": se ve igual y no se agrega', async () => {
    await US.importStyleText(mmstyle(mk('marca', '#12aa77')), 'marca.mmstyle');
    st().setStyle({ baseStyleId: 'marca' });
    await TA.saveToBrowser();
    const id = ws().tabs[0].browserId!;
    ws().newTab();
    ws().closeTabNow(ws().tabs[0].id);
    await US.removeUserStyle('marca');
    await OP.openBrowserProject(id);
    await vi.waitFor(() => expect(DLG.useDialogStore.getState().dialog?.kind).toBe('confirm'));
    const d = DLG.useDialogStore.getState().dialog;
    DLG.useDialogStore.getState().close();
    if (d?.kind === 'confirm') d.resolve(false);
    await Promise.resolve();
    expect(US.isUserStyle('marca')).toBe(false);
    expect(primary()).toBe('#12aa77');
  });

  it('si el estilo SÍ está en Mis estilos no se ofrece nada', async () => {
    await US.importStyleText(mmstyle(mk('marca', '#12aa77')), 'marca.mmstyle');
    st().setStyle({ baseStyleId: 'marca' });
    await TA.saveToBrowser();
    const id = ws().tabs[0].browserId!;
    ws().newTab();
    ws().closeTabNow(ws().tabs[0].id);
    await OP.openBrowserProject(id);
    await Promise.resolve();
    expect(DLG.useDialogStore.getState().dialog).toBeNull();
    expect(primary()).toBe('#12aa77');
  });
});

describe('restaurar la sesión', () => {
  it('se ve igual aunque el estilo ya no esté en Mis estilos, y NO pregunta nada', async () => {
    await US.importStyleText(mmstyle(mk('marca', '#12aa77')), 'marca.mmstyle');
    st().setStyle({ baseStyleId: 'marca' });
    const snap = SS.snapshotSession();
    expect(snap.tabs[0].doc.embeddedStyles.map((s) => s.id)).toEqual(['marca']);
    await US.removeUserStyle('marca');
    st().newDocument('es');
    WS.resetWorkspace();
    expect(CAT.lookupStyle('marca')).toBeUndefined();
    const restored = SS.restoreTabs(JSON.parse(JSON.stringify(snap)))!;
    ws().restore(restored.tabs, restored.activeId);
    expect(primary()).toBe('#12aa77');
    expect(DLG.useDialogStore.getState().dialog).toBeNull();
  });

  it('con dos pestañas de estilos distintos, las dos vuelven con su estilo', async () => {
    await US.importStyleText(mmstyle(mk('sa', '#aa0000')), 'a.mmstyle');
    await US.importStyleText(mmstyle(mk('sb', '#0000bb')), 'b.mmstyle');
    st().setStyle({ baseStyleId: 'sa' });
    const a = ws().activeId;
    const b = ws().newTab();
    st().setStyle({ baseStyleId: 'sb' });
    const snap = JSON.parse(JSON.stringify(SS.snapshotSession()));
    await US.removeUserStyle('sa');
    await US.removeUserStyle('sb');
    const r = SS.restoreTabs(snap)!;
    ws().restore(r.tabs, r.activeId);
    expect(primary()).toBe('#0000bb');
    ws().switchTo(a);
    expect(primary()).toBe('#aa0000');
    ws().switchTo(b);
    expect(primary()).toBe('#0000bb');
  });
});

describe('abrir un .mmd con estilo incrustado dañado', () => {
  it('se ignora el dañado, avisa y el proyecto abre', async () => {
    const good = mk('bueno', '#112233');
    const doc = { ...DOC.createEmptyDocument('es'), name: 'Ajeno', embeddedStyles: [good, { id: 'roto', nope: 1 } as unknown as StyleTokens], style: { baseStyleId: 'bueno' } };
    OP.openParsedDoc(doc, { source: 'new' });
    expect(st().doc.name).toBe('Ajeno');
    expect(st().doc.embeddedStyles.map((s) => s.id)).toEqual(['bueno']);
    expect(primary()).toBe('#112233');
    expect(PR).toBeTruthy();
  });
});
