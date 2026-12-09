import { describe, it, expect, beforeEach, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  electron: true,
  saved: [] as { defaultName: string; targetPath?: string; text?: string }[],
  nextSave: { canceled: false, filePath: 'C:/home/proyectos/ventas.mmd' } as { canceled: boolean; filePath?: string },
  nextOpen: { canceled: true } as { canceled: boolean; name?: string; filePath?: string; text?: string },
}));

vi.mock('../src/lib/bridge', () => ({
  isElectron: () => bridge.electron,
  workspace: () => (bridge.electron ? { root: async () => 'C:/home/', list: async () => [], read: async () => '', onChange: () => () => undefined } : null),
  saveFiles: async (req: { defaultName: string; targetPath?: string; main: { text?: string } }) => {
    bridge.saved.push({ defaultName: req.defaultName, targetPath: req.targetPath, text: req.main.text });
    return req.targetPath ? { canceled: false, filePath: req.targetPath } : bridge.nextSave;
  },
  openFile: async () => bridge.nextOpen,
  readPath: async () => ({ canceled: true }),
}));
vi.mock('../src/ui/dialogs', () => ({ showErrorDialog: vi.fn(async () => undefined), askDiscard: vi.fn(), useDialogStore: { getState: () => ({ dialog: null }) } }));

import { useDocStore, createEmptyDocument, selectElements } from '../src/store/doc';
import { useWorkspace, resetWorkspace, activeTab } from '../src/store/workspace';
import { downloadCopy, openProjectFile, saveActiveAs, saveToFile, defaultSavePath } from '../src/editor/projectFiles';
import { serializeProject } from '../src/export/project';
import { showErrorDialog } from '../src/ui/dialogs';

const st = () => useDocStore.getState();
const ws = () => useWorkspace.getState();
const base = { rotation: 0, label: '', note: '', style: {} } as const;
const rect = (id: string) => ({ id, kind: 'rect' as const, x: 0, y: 0, width: 50, height: 50, ...base });
const named = (name: string) => ({ ...createEmptyDocument('es'), name });

beforeEach(() => {
  bridge.electron = true;
  bridge.saved.length = 0;
  bridge.nextSave = { canceled: false, filePath: 'C:/home/proyectos/ventas.mmd' };
  bridge.nextOpen = { canceled: true };
  st().loadDocument(named('Ventas'));
  resetWorkspace();
  vi.mocked(showErrorDialog).mockClear();
});

describe('guardar por pestaña (escritorio)', () => {
  it('un proyecto nuevo propone proyectos/ de la carpeta compartida; luego "Guardar" va directo a SU archivo', async () => {
    expect(await defaultSavePath('ventas.mmd')).toBe('C:/home/proyectos/ventas.mmd');
    st().addElement(rect('a1'));
    expect(st().dirty).toBe(true);
    expect(await saveToFile()).toBe(true);
    expect(bridge.saved[0].defaultName).toBe('C:/home/proyectos/ventas.mmd');
    expect(bridge.saved[0].targetPath).toBeUndefined(); // primera vez: diálogo
    expect(activeTab().filePath).toBe('C:/home/proyectos/ventas.mmd');
    expect(activeTab().source).toBe('file');
    expect(st().dirty).toBe(false);
    st().addElement(rect('a2'));
    await saveToFile();
    expect(bridge.saved[1].targetPath).toBe('C:/home/proyectos/ventas.mmd'); // sin diálogo
    expect(JSON.parse(bridge.saved[1].text as string).pages[0].elements).toHaveLength(2);
  });

  it('cada pestaña guarda en SU ruta (no se mezclan)', async () => {
    const a = ws().activeId;
    st().addElement(rect('a1'));
    bridge.nextSave = { canceled: false, filePath: 'C:/x/a.mmd' };
    await saveToFile();
    const b = ws().openDocument(named('Costos'), { source: 'new' }).id;
    st().addElement(rect('b1'));
    bridge.nextSave = { canceled: false, filePath: 'C:/x/b.mmd' };
    await saveToFile();
    ws().switchTo(a);
    st().addElement(rect('a2'));
    await saveToFile();
    expect(bridge.saved[2].targetPath).toBe('C:/x/a.mmd');
    ws().switchTo(b);
    st().addElement(rect('b2'));
    await saveToFile();
    expect(bridge.saved[3].targetPath).toBe('C:/x/b.mmd');
    expect(ws().tabs.map((t) => t.filePath)).toEqual(['C:/x/a.mmd', 'C:/x/b.mmd']);
  });

  it('cancelar el diálogo no guarda ni marca; "Guardar como" siempre pregunta y cambia la ruta', async () => {
    st().addElement(rect('a1'));
    bridge.nextSave = { canceled: true };
    expect(await saveToFile()).toBe(false);
    expect(st().dirty).toBe(true);
    expect(activeTab().filePath).toBeUndefined();
    bridge.nextSave = { canceled: false, filePath: 'C:/x/uno.mmd' };
    await saveToFile();
    bridge.nextSave = { canceled: false, filePath: 'C:/x/dos.mmd' };
    expect(await saveActiveAs()).toBe(true);
    expect(bridge.saved.at(-1)?.targetPath).toBeUndefined();
    expect(activeTab().filePath).toBe('C:/x/dos.mmd');
  });
});

describe('web: descargar una copia', () => {
  it('no cambia dónde vive el proyecto ni lo marca como guardado', async () => {
    bridge.electron = false;
    st().addElement(rect('a1'));
    bridge.nextSave = { canceled: false, filePath: 'ventas.mmd' };
    expect(await saveActiveAs()).toBe(true); // en la web = descargar
    expect(bridge.saved[0].defaultName).toBe('ventas.mmd');
    expect(st().dirty).toBe(true);
    expect(activeTab().filePath).toBeUndefined();
    expect(await downloadCopy()).toBe(true);
  });
});

describe('Archivo → Abrir', () => {
  const file = (name: string, filePath?: string) => ({ canceled: false, name: `${name}.mmd`, filePath, text: serializeProject(named(name)) });

  it('abre en una pestaña nueva con su ruta, sin tocar la actual', async () => {
    st().addElement(rect('a1'));
    bridge.nextOpen = file('Costos', 'C:/x/costos.mmd');
    await openProjectFile();
    expect(ws().tabs).toHaveLength(2);
    expect(st().doc.name).toBe('Costos');
    expect(activeTab().filePath).toBe('C:/x/costos.mmd');
    expect(st().dirty).toBe(false);
    ws().switchTo(ws().tabs[0].id);
    expect(selectElements(st()).map((e) => e.id)).toEqual(['a1']); // la primera quedó como estaba
  });

  it('un archivo ya abierto no se duplica: va a su pestaña', async () => {
    st().addElement(rect('a1'));
    bridge.nextOpen = file('Costos', 'C:/x/costos.mmd');
    await openProjectFile();
    ws().switchTo(ws().tabs[0].id);
    await openProjectFile();
    expect(ws().tabs).toHaveLength(2);
    expect(st().doc.name).toBe('Costos');
  });

  it('web: sin ruta, queda como proyecto nuevo sin cambios; un archivo malo da error claro y no abre nada', async () => {
    bridge.electron = false;
    st().addElement(rect('a1'));
    bridge.nextOpen = file('Del disco');
    await openProjectFile();
    expect(ws().tabs).toHaveLength(2);
    expect(activeTab().filePath).toBeUndefined();
    expect(st().dirty).toBe(false);
    bridge.nextOpen = { canceled: false, name: 'malo.mmd', text: '{no es json' };
    await openProjectFile();
    expect(showErrorDialog).toHaveBeenCalled();
    expect(ws().tabs).toHaveLength(2);
    bridge.nextOpen = { canceled: true };
    await openProjectFile();
    expect(ws().tabs).toHaveLength(2);
  });
});
