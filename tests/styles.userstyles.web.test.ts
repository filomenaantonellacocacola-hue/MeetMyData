// Mis estilos en la WEB (sin carpeta compartida): se guardan en localStorage y sobreviven a recargar.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { StyleTokens } from '../src/types/style';

class MemStorage {
  private m = new Map<string, string>();
  quota = Infinity;
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (v.length > this.quota) throw new Error('QuotaExceededError');
    this.m.set(k, v);
  }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
const mem = new MemStorage();
(globalThis as unknown as Record<string, unknown>).localStorage = mem;
(globalThis as unknown as Record<string, unknown>).window = {}; // sin mmdNative: web

let US: typeof import('../src/styles/userStyles');
let CAT: typeof import('../src/styles/catalog');
let UI: typeof import('../src/store/ui');
let SF: typeof import('../src/export/styleFile');
let FS: typeof import('../src/lib/bridge');

const mk = (id: string): StyleTokens =>
  SF.validateStyleTokens({ ...JSON.parse(JSON.stringify(CAT.listStyles()[0])), id, name: { es: `Estilo ${id}`, en: `Style ${id}` } }).tokens!;
const mmstyle = (t: StyleTokens) => SF.serializeStyleFile(t, 'web', '2026-12-08T00:00:00.000Z');

beforeAll(async () => {
  US = await import('../src/styles/userStyles');
  CAT = await import('../src/styles/catalog');
  UI = await import('../src/store/ui');
  SF = await import('../src/export/styleFile');
  FS = await import('../src/lib/bridge');
});

beforeEach(() => {
  mem.clear();
  mem.quota = Infinity;
  US.resetUserStylesForTests();
  UI.useUiStore.setState({ toast: null, lang: 'es' });
});

describe('web: Mis estilos en localStorage', () => {
  it('sin carpeta compartida (workspace() = null)', () => {
    expect(FS.workspace()).toBeNull();
  });

  it('importar guarda en localStorage y al "recargar" vuelve igual', async () => {
    await US.reloadUserStyles();
    const rep = await US.importStyleText(mmstyle(mk('web-uno')), 'web-uno.mmstyle');
    expect(rep.ok).toBe(true);
    await US.importStyleText(mmstyle(mk('web-dos')), 'web-dos.mmstyle');
    expect(CAT.lookupStyle('web-uno')).toBeTruthy();
    const stored = JSON.parse(mem.getItem('mmd.userStyles.v1')!);
    expect(stored.map((s: { style: StyleTokens }) => s.style.id).sort()).toEqual(['web-dos', 'web-uno']);
    // recargar la página
    US.resetUserStylesForTests();
    expect(CAT.lookupStyle('web-uno')).toBeUndefined();
    await US.reloadUserStyles();
    expect(US.useUserStyles.getState().items.map((i) => i.tokens.id)).toEqual(['web-dos', 'web-uno']); // el último, primero
    expect(CAT.getStyle('web-dos').name.es).toBe('Estilo web-dos');
    expect(US.useUserStyles.getState().items.every((i) => !i.relPath)).toBe(true);
  });

  it('borrar lo quita de localStorage', async () => {
    await US.reloadUserStyles();
    await US.importStyleText(mmstyle(mk('web-borrar')), 'a.mmstyle');
    expect(await US.removeUserStyle('web-borrar')).toBe(true);
    expect(JSON.parse(mem.getItem('mmd.userStyles.v1')!)).toEqual([]);
    expect(CAT.lookupStyle('web-borrar')).toBeUndefined();
  });

  it('localStorage dañado o con estilos rotos no impide arrancar', async () => {
    mem.setItem('mmd.userStyles.v1', '{ no json');
    await US.reloadUserStyles();
    expect(US.useUserStyles.getState().items).toEqual([]);
    mem.setItem('mmd.userStyles.v1', JSON.stringify([{ style: { id: 'roto' } }, { style: mk('sano') }, 7, null]));
    await US.reloadUserStyles();
    expect(US.useUserStyles.getState().items.map((i) => i.tokens.id)).toEqual(['sano']);
  });

  it('si no cabe en el navegador, avisa (el estilo sigue disponible en esta sesión)', async () => {
    await US.reloadUserStyles();
    mem.quota = 10;
    const rep = await US.importStyleText(mmstyle(mk('grande')), 'grande.mmstyle');
    expect(rep.ok).toBe(true);
    expect(UI.useUiStore.getState().toast).toMatch(/No se pudo guardar Mis estilos en este navegador/);
    expect(CAT.lookupStyle('grande')).toBeTruthy();
  });

  it('un estilo de la skill con colores rgb() y 3 series se corrige al importarlo y queda guardado ya corregido', async () => {
    await US.reloadUserStyles();
    const dirty = JSON.stringify({
      app: 'meet-my-data-style', version: 1,
      style: { id: 'Web Sucio', name: { es: 'Sucio' }, palette: { background: 'rgb(10,12,20)', surface: 'rgb(20,24,36)', text: 'rgb(40,40,40)', primary: 'dodgerblue', series: ['red', 'lime', 'blue'] } },
    });
    const rep = await US.importStyleText(dirty, 'sucio.mmstyle');
    expect(rep.ok).toBe(true);
    expect(rep.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['idNormalized', 'colorsConverted', 'seriesFilled', 'contrastFixed', 'nameFilled']));
    const saved = JSON.parse(mem.getItem('mmd.userStyles.v1')!)[0].style as StyleTokens;
    expect(saved.id).toBe('web-sucio');
    expect(saved.palette.series).toHaveLength(6);
    expect(saved.mode).toBe('dark');
    expect(saved.palette.primary).toBe('#1e90ff');
  });
});
