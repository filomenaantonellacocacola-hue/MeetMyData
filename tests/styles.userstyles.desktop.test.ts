// Mis estilos en ESCRITORIO: carpeta compartida simulada (list/read/write/remove/onChange), registro del catálogo,
// incrustar al guardar y recibir al abrir. La app real se prueba aparte con Electron.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { MMDDocument } from '../src/types/document';
import type { StyleTokens } from '../src/types/style';

interface FakeFile { text: string; mtimeMs: number }
const files = new Map<string, FakeFile>();
let clock = 1_000_000;
const listeners = new Set<(e: unknown[]) => void>();
const writes: string[] = [];
const removed: string[] = [];
const saved: { defaultName: string; text: string; targetPath?: string }[] = [];

const entryOf = (relPath: string, f: FakeFile) => ({ kind: 'style', name: relPath.split('/').pop()!, relPath, filePath: `C:/Meet my data/${relPath}`, mtimeMs: f.mtimeMs, size: f.text.length });
const fakeWs = {
  root: async () => 'C:/Meet my data',
  list: async () => [...files].map(([p, f]) => entryOf(p, f)),
  read: async (p: string) => {
    const f = files.get(p);
    if (!f) throw new Error('ENOENT ' + p);
    return f.text;
  },
  write: async (p: string, text: string) => {
    files.set(p, { text, mtimeMs: ++clock });
    writes.push(p);
    return `C:/Meet my data/${p}`;
  },
  remove: async (p: string) => {
    files.delete(p);
    removed.push(p);
  },
  onChange: (cb: (e: unknown[]) => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
};
/** Algo (la skill) cambió la carpeta por fuera de la app. */
const outside = (relPath: string, text: string) => files.set(relPath, { text, mtimeMs: ++clock });
const fire = () => listeners.forEach((cb) => cb([]));

(globalThis as unknown as { window: unknown }).window = {
  mmdNative: {
    workspace: fakeWs,
    saveFiles: async (req: { defaultName: string; main: { text: string }; targetPath?: string }) => {
      saved.push({ defaultName: req.defaultName, text: req.main.text, targetPath: req.targetPath });
      return { canceled: false, filePath: `C:/out/${req.defaultName}` };
    },
  },
};

let US: typeof import('../src/styles/userStyles');
let CAT: typeof import('../src/styles/catalog');
let DOC: typeof import('../src/store/doc');
let UI: typeof import('../src/store/ui');
let SF: typeof import('../src/export/styleFile');
let FA: typeof import('../src/ui/fileActions');
let PF: typeof import('../src/editor/projectFiles');
let GUIDE: typeof import('../src/export/styleGuide');

const mk = (id: string, over: Record<string, unknown> = {}): StyleTokens => {
  const t = JSON.parse(JSON.stringify(CAT.listStyles().find((s) => s.id === 'saas-limpio')!));
  const r = SF.validateStyleTokens({ ...t, id, name: { es: `Estilo ${id}`, en: `Style ${id}` }, ...over });
  return r.tokens!;
};
const mmstyle = (t: StyleTokens, source?: string) => SF.serializeStyleFile(t, source, '2026-12-08T00:00:00.000Z');
const settle = async () => {
  fire();
  await US.whenUserStylesIdle();
};
const toast = () => UI.useUiStore.getState().toast;
const ids = () => US.useUserStyles.getState().items.map((i) => i.tokens.id);

beforeAll(async () => {
  US = await import('../src/styles/userStyles');
  CAT = await import('../src/styles/catalog');
  DOC = await import('../src/store/doc');
  UI = await import('../src/store/ui');
  SF = await import('../src/export/styleFile');
  FA = await import('../src/ui/fileActions');
  PF = await import('../src/editor/projectFiles');
  GUIDE = await import('../src/export/styleGuide');
});

beforeEach(async () => {
  files.clear();
  writes.length = 0;
  removed.length = 0;
  saved.length = 0;
  US.resetUserStylesForTests();
  UI.useUiStore.setState({ toast: null, lang: 'es' });
  DOC.useDocStore.getState().newDocument('es');
});

describe('escritorio: la carpeta estilos/ de la carpeta compartida', () => {
  it('al abrir lista los .mmstyle, sin avisos de "nuevo"', async () => {
    outside('estilos/uno.mmstyle', mmstyle(mk('uno')));
    outside('estilos/dos.mmstyle', mmstyle(mk('dos')));
    files.set('proyectos/x.mmd', { text: '{}', mtimeMs: 1 }); // un proyecto no es un estilo
    await US.reloadUserStyles();
    expect(ids().sort()).toEqual(['dos', 'uno']);
    expect(toast()).toBeNull();
    expect(US.useUserStyles.getState().ready).toBe(true);
    expect(US.useUserStyles.getState().root).toBe('C:/Meet my data');
    expect(CAT.lookupStyle('uno')?.id).toBe('uno');
    expect(CAT.getStyle('dos').id).toBe('dos');
  });

  it('un estilo que deja la skill en la carpeta aparece solo, con el aviso "Nuevo estilo: X"', async () => {
    await US.reloadUserStyles();
    expect(ids()).toEqual([]);
    outside('estilos/oceano.mmstyle', mmstyle(mk('oceano', { name: { es: 'Océano', en: 'Ocean' } })));
    await settle();
    expect(ids()).toEqual(['oceano']);
    expect(toast()).toBe('Nuevo estilo: Océano');
    expect(CAT.lookupStyle('oceano')).toBeTruthy();
    // en inglés
    UI.useUiStore.setState({ lang: 'en', toast: null });
    outside('estilos/dos.mmstyle', mmstyle(mk('dos', { name: { es: 'Dos', en: 'Two' } })));
    await settle();
    expect(toast()).toBe('New style: Two');
  });

  it('un archivo sucio de la skill se corrige y deja un informe con lo corregido', async () => {
    await US.reloadUserStyles();
    const dirty = { app: 'meet-my-data-style', version: 1, style: { ...mk('sucio'), id: 'Sucio Raro', palette: { ...mk('x').palette, text: '#dddddd', series: ['red', 'blue'] }, typography: { ...mk('x').typography, headingFamily: 'Helvetica Neue' } } };
    outside('estilos/sucio.mmstyle', JSON.stringify(dirty));
    await settle();
    expect(ids()).toEqual(['sucio-raro']);
    const rep = US.useUserStyles.getState().reports.at(-1)!;
    expect(rep.ok).toBe(true);
    expect(rep.fileName).toBe('sucio.mmstyle');
    const codes = rep.warnings.map((w) => w.code);
    expect(codes).toEqual(expect.arrayContaining(['idNormalized', 'contrastFixed', 'seriesFilled', 'fontMapped']));
    expect(toast()).toMatch(/^Nuevo estilo:/);
  });

  it('un archivo roto no entra, avisa y no tumba a los demás', async () => {
    await US.reloadUserStyles();
    outside('estilos/roto.mmstyle', '{ esto no es json');
    outside('estilos/bueno.mmstyle', mmstyle(mk('bueno')));
    await settle();
    expect(ids()).toEqual(['bueno']);
    const bad = US.useUserStyles.getState().reports.find((r) => !r.ok)!;
    expect(bad.fileName).toBe('roto.mmstyle');
    expect(bad.errors[0].code).toBe('notJson');
  });

  it('un estilo cuyo id choca con uno de fábrica entra renombrado (-propio) y con informe', async () => {
    await US.reloadUserStyles();
    outside('estilos/choca.mmstyle', mmstyle({ ...mk('x'), id: 'saas-limpio' } as StyleTokens));
    await settle();
    expect(ids()).toEqual(['saas-limpio-propio']);
    expect(CAT.lookupStyle('saas-limpio')!.name.es).not.toBe('Estilo x'); // el de fábrica no se pisa
    expect(US.useUserStyles.getState().reports.at(-1)!.warnings.map((w) => w.code)).toContain('idCollision');
  });

  it('dos archivos con el mismo id: el segundo queda como -2 (estable)', async () => {
    outside('estilos/a.mmstyle', mmstyle(mk('repetido')));
    outside('estilos/b.mmstyle', mmstyle(mk('repetido', { name: { es: 'Otro', en: 'Other' } })));
    await US.reloadUserStyles();
    expect(ids().sort()).toEqual(['repetido', 'repetido-2']);
  });

  it('si se borra el archivo por fuera, desaparece de Mis estilos y del registro', async () => {
    outside('estilos/uno.mmstyle', mmstyle(mk('uno')));
    await US.reloadUserStyles();
    expect(CAT.lookupStyle('uno')).toBeTruthy();
    files.delete('estilos/uno.mmstyle');
    await settle();
    expect(ids()).toEqual([]);
    expect(CAT.lookupStyle('uno')).toBeUndefined();
  });

  it('si el archivo se borra por fuera mientras el dashboard lo usa, el dashboard conserva el estilo (queda clavado)', async () => {
    outside('estilos/en-uso.mmstyle', mmstyle(mk('en-uso', { palette: { ...mk('x').palette, primary: '#ab12cd' } })));
    await US.reloadUserStyles();
    DOC.useDocStore.getState().setStyle({ baseStyleId: 'en-uso' });
    files.delete('estilos/en-uso.mmstyle');
    await settle();
    expect(ids()).toEqual([]);
    expect(CAT.resolveTokens(DOC.useDocStore.getState().doc.style).palette.primary).toBe('#ab12cd');
    expect(CAT.docWithEmbeddedStyles(DOC.useDocStore.getState().doc).embeddedStyles.map((s) => s.id)).toEqual(['en-uso']);
    expect(CAT.listDocStyles().map((s) => s.id)).toEqual(['en-uso']); // aparece como "Del proyecto" para poder volver a agregarlo
  });

  it('si el archivo se borra por fuera y nadie lo usa, simplemente desaparece', async () => {
    outside('estilos/suelto.mmstyle', mmstyle(mk('suelto')));
    await US.reloadUserStyles();
    files.delete('estilos/suelto.mmstyle');
    await settle();
    expect(CAT.listDocStyles()).toEqual([]);
    expect(CAT.lookupStyle('suelto')).toBeUndefined();
  });

  it('importar copia el archivo (normalizado) a estilos/ y no duplica el aviso cuando la carpeta avisa del cambio', async () => {
    await US.reloadUserStyles();
    const rep = await US.importStyleText(mmstyle(mk('importado'), 'captura.png'), 'importado.mmstyle');
    expect(rep.ok).toBe(true);
    expect(writes).toEqual(['estilos/importado.mmstyle']);
    const onDisk = SF.parseStyleFile(files.get('estilos/importado.mmstyle')!.text);
    expect(onDisk.ok && onDisk.tokens!.id).toBe('importado');
    expect(onDisk.source).toBe('captura.png');
    expect(toast()).toBe('Estilo importado: Estilo importado');
    UI.useUiStore.setState({ toast: null });
    await settle(); // eco del watcher
    expect(toast()).toBeNull();
    expect(ids()).toEqual(['importado']);
    expect(US.useUserStyles.getState().reports.filter((r) => r.ok && r.id === 'importado')).toHaveLength(1);
  });

  it('importar un estilo con id repetido lo reemplaza en el mismo archivo ("actualizado")', async () => {
    await US.reloadUserStyles();
    await US.importStyleText(mmstyle(mk('mio')), 'mio.mmstyle');
    const nuevo = mk('mio', { name: { es: 'Versión 2', en: 'Version 2' } });
    const rep = await US.importStyleText(mmstyle(nuevo), 'mio.mmstyle');
    expect(rep.replaced).toBe(true);
    expect(ids()).toEqual(['mio']);
    expect(CAT.getStyle('mio').name.es).toBe('Versión 2');
    expect(toast()).toBe('Estilo actualizado: Versión 2');
    expect(writes.filter((w) => w === 'estilos/mio.mmstyle')).toHaveLength(2);
  });

  it('importar un archivo inválido no escribe nada y explica por qué', async () => {
    await US.reloadUserStyles();
    const rep = await US.importStyleText('{"app":"meet-my-data-style","version":1,"style":{"palette":{"background":"#fff"}}}', 'malo.mmstyle');
    expect(rep.ok).toBe(false);
    expect(rep.errors.map((e) => e.path)).toEqual(['palette.surface', 'palette.text', 'palette.primary']);
    expect(writes).toEqual([]);
    expect(toast()).toBe('No se pudo importar «malo.mmstyle»');
  });

  it('borrar quita el archivo de estilos/ y el estilo del registro', async () => {
    await US.reloadUserStyles();
    await US.importStyleText(mmstyle(mk('borrame')), 'borrame.mmstyle');
    expect(await US.removeUserStyle('borrame')).toBe(true);
    expect(removed).toEqual(['estilos/borrame.mmstyle']);
    expect(files.has('estilos/borrame.mmstyle')).toBe(false);
    expect(ids()).toEqual([]);
    expect(CAT.lookupStyle('borrame')).toBeUndefined();
    expect(toast()).toBe('Estilo borrado: Estilo borrame');
    await settle();
    expect(ids()).toEqual([]);
  });
});

describe('registro: catálogo → Mis estilos → incrustados del documento → respaldo', () => {
  it('el orden de resolución', () => {
    const a = mk('orden');
    const b = mk('orden', { name: { es: 'Del documento', en: 'From doc' } });
    CAT.setExtraStyles('doc', [b]);
    expect(CAT.getStyle('orden').name.es).toBe('Del documento');
    CAT.setExtraStyles('user', [a]);
    expect(CAT.getStyle('orden').name.es).toBe('Estilo orden'); // Mis estilos gana al incrustado
    CAT.setExtraStyles('user', []);
    CAT.setExtraStyles('doc', []);
    expect(CAT.getStyle('orden').id).toBe('saas-limpio'); // respaldo
    // el catálogo nunca se pisa
    CAT.setExtraStyles('user', [{ ...a, id: 'saas-limpio' }]);
    expect(CAT.getStyle('saas-limpio').name.es).toBe(CAT.listStyles().find((s) => s.id === 'saas-limpio')!.name.es);
    expect(CAT.listUserStyles()).toEqual([]);
  });

  it('listStyles() sigue siendo solo el catálogo; listAllStyles() suma lo propio', () => {
    const n = CAT.listStyles().length;
    CAT.setExtraStyles('user', [mk('propio-1')]);
    CAT.setExtraStyles('doc', [mk('propio-1'), mk('propio-2')]);
    expect(CAT.listStyles()).toHaveLength(n);
    expect(CAT.listAllStyles().map((s) => s.id).slice(n)).toEqual(['propio-1', 'propio-2']);
  });

  it('cambiar el registro avisa a los suscriptores', () => {
    let calls = 0;
    const off = CAT.subscribeRegistry(() => calls++);
    const v = CAT.registryVersion();
    CAT.setExtraStyles('user', [mk('v1')]);
    CAT.setExtraStyles('user', CAT.listUserStyles()); // mismo contenido: no avisa
    expect(calls).toBe(1);
    expect(CAT.registryVersion()).toBe(v + 1);
    off();
    CAT.setExtraStyles('user', []);
    expect(calls).toBe(1);
  });

  it('combinar funciona con estilos propios (base, partes, id y guía)', () => {
    const own = mk('mi-marca', { palette: { ...mk('x').palette, primary: '#ff0066' } });
    CAT.setExtraStyles('user', [own]);
    const sel = CAT.withMixPart({ baseStyleId: 'saas-limpio' }, 'palette', 'mi-marca');
    expect(sel.mix).toEqual({ palette: 'mi-marca' });
    const t = CAT.resolveTokens(sel);
    expect(t.palette.primary).toBe('#ff0066');
    expect(t.id).toBe('saas-limpio+palette:mi-marca');
    expect(t.name.es).toContain('Estilo mi-marca');
    expect(CAT.getStyle(t.id)).toBe(t); // la vista previa del muestrario usa getStyle(id de la combinación)
    expect(CAT.isMixTokens(t)).toBe(true);
    expect(CAT.isMixTokens(own)).toBe(false);
    // propio como base + parte de uno de fábrica
    const sel2 = CAT.withMixPart({ baseStyleId: 'mi-marca' }, 'typography', 'editorial-periodico');
    const t2 = CAT.resolveTokens(sel2);
    expect(t2.typography.headingFamily).toBe('Playfair Display');
    expect(t2.palette.primary).toBe('#ff0066');
    expect(CAT.mixParts(sel2).map((p) => p.style.id)).toEqual(['editorial-periodico']);
    // un id propio que ya no existe se descarta de la combinación
    CAT.setExtraStyles('user', []);
    expect(CAT.cleanMix(sel)).toEqual({});
    // la guía de un estilo propio sale igual que la de uno de fábrica
    CAT.setExtraStyles('user', [own]);
    expect(GUIDE.guideSlug(own, 'es')).toBe('mi-marca');
    const md = GUIDE.styleGuideMarkdown(own, 'es', { cssName: 'mi-marca.css' });
    expect(md).toContain('Estilo mi-marca');
    expect(GUIDE.styleCss(own)).toContain('--primary: #');
  });

  it('un estilo propio deja de contar como "combinación" cuando se registra', () => {
    const own = mk('solo-mio');
    expect(CAT.isMixTokens(own)).toBe(true); // todavía no registrado
    CAT.setExtraStyles('user', [own]);
    expect(CAT.isMixTokens(own)).toBe(false);
  });
});

describe('incrustar en el proyecto (.mmd)', () => {
  const docWith = (style: MMDDocument['style'], createdAt = '2026-12-08T00:00:00.000Z'): MMDDocument => ({ ...DOC.createEmptyDocument('es'), style, createdAt });

  it('docWithEmbeddedStyles lleva SOLO los estilos propios que usa (base o combinación)', async () => {
    await US.reloadUserStyles();
    await US.importStyleText(mmstyle(mk('p1')), 'p1.mmstyle');
    await US.importStyleText(mmstyle(mk('p2')), 'p2.mmstyle');
    await US.importStyleText(mmstyle(mk('p3')), 'p3.mmstyle');
    expect(CAT.docWithEmbeddedStyles(docWith({ baseStyleId: 'saas-limpio' })).embeddedStyles).toEqual([]);
    expect(CAT.docWithEmbeddedStyles(docWith({ baseStyleId: 'p1' })).embeddedStyles.map((s) => s.id)).toEqual(['p1']);
    const mix = docWith({ baseStyleId: 'p1', mix: { palette: 'p2', typography: 'editorial-periodico', shape: 'p2' } });
    expect(CAT.docWithEmbeddedStyles(mix).embeddedStyles.map((s) => s.id)).toEqual(['p1', 'p2']);
    expect(CAT.embeddedStylesFor({ baseStyleId: 'saas-limpio', mix: { charts: 'p3' } }).map((s) => s.id)).toEqual(['p3']);
  });

  it('guardar un .mmd lo incrusta sin tocar el documento ni crear un paso de deshacer', async () => {
    await US.reloadUserStyles();
    await US.importStyleText(mmstyle(mk('marca')), 'marca.mmstyle');
    DOC.useDocStore.getState().setStyle({ baseStyleId: 'marca' });
    DOC.useDocStore.getState().markSaved();
    const before = DOC.useDocStore.getState();
    const past = before.past.length;
    expect(await PF.saveToFile(true)).toBe(true);
    const after = DOC.useDocStore.getState();
    expect(after.past.length).toBe(past);
    expect(after.doc.embeddedStyles).toEqual([]); // el store no se toca
    expect(after.dirty).toBe(false);
    const file = JSON.parse(saved.at(-1)!.text);
    expect(file.embeddedStyles.map((s: StyleTokens) => s.id)).toEqual(['marca']);
    expect(file.style).toEqual({ baseStyleId: 'marca' });
    // con un estilo de fábrica no se incrusta nada
    DOC.useDocStore.getState().setStyle({ baseStyleId: 'neon-ciano-electrico' });
    await PF.saveToFile(true);
    expect(JSON.parse(saved.at(-1)!.text).embeddedStyles).toEqual([]);
  });

  it('abrir un .mmd con estilos incrustados que no están en Mis estilos: se ven bien y se ofrecen', async () => {
    const { reconcileEmbeddedStyles } = await import('../src/export/embedStyles');
    await US.reloadUserStyles();
    const own = mk('del-archivo', { palette: { ...mk('x').palette, primary: '#00aa55' } });
    const doc = { ...docWith({ baseStyleId: 'del-archivo' }), embeddedStyles: [own] };
    const rec = reconcileEmbeddedStyles(doc, US.useUserStyles.getState().items.map((i) => i.tokens));
    expect(rec.offer.map((s) => s.id)).toEqual(['del-archivo']);
    DOC.useDocStore.getState().loadDocument(rec.doc);
    expect(CAT.resolveTokens(rec.doc.style).palette.primary).toBe('#00aa55'); // registrado para este documento
    expect(CAT.listDocStyles().map((s) => s.id)).toEqual(['del-archivo']);
    expect(CAT.listUserStyles()).toEqual([]); // pero NO está en Mis estilos
    expect(US.isUserStyle('del-archivo')).toBe(false);
    // "Agregar a Mis estilos"
    const r = await US.addEmbeddedToUserStyles(rec.offer[0]);
    expect(r.ok).toBe(true);
    expect(ids()).toEqual(['del-archivo']);
    expect(files.has('estilos/del-archivo.mmstyle')).toBe(true);
  });

  it('guardar → borrar de Mis estilos → reabrir: se ve igual y ofrece agregarlo (ciclo completo)', async () => {
    const { parseProject } = await import('../src/export/project');
    const { reconcileEmbeddedStyles } = await import('../src/export/embedStyles');
    await US.reloadUserStyles();
    const own = mk('ciclo', { palette: { ...mk('x').palette, primary: '#7a1fa2', accent: '#ffb400' } });
    await US.importStyleText(mmstyle(own), 'ciclo.mmstyle');
    DOC.useDocStore.getState().setStyle({ baseStyleId: 'ciclo' });
    const seenBefore = CAT.resolveTokens(DOC.useDocStore.getState().doc.style);
    await PF.saveToFile(true);
    const text = saved.at(-1)!.text;

    // se borra de Mis estilos (el documento abierto lo usa → se queda "clavado" y se ve igual)
    expect(await US.removeUserStyle('ciclo')).toBe(true);
    expect(CAT.resolveTokens(DOC.useDocStore.getState().doc.style)).toEqual(seenBefore);
    expect(CAT.docWithEmbeddedStyles(DOC.useDocStore.getState().doc).embeddedStyles.map((s) => s.id)).toEqual(['ciclo']); // sigue incrustándose

    // se abre otro documento: el estilo ya no existe
    DOC.useDocStore.getState().newDocument('es');
    expect(CAT.lookupStyle('ciclo')).toBeUndefined();

    // se reabre el archivo guardado
    const parsed = parseProject(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const rec = reconcileEmbeddedStyles(parsed.doc, US.useUserStyles.getState().items.map((i) => i.tokens));
    DOC.useDocStore.getState().loadDocument(rec.doc);
    expect(CAT.resolveTokens(DOC.useDocStore.getState().doc.style)).toEqual(seenBefore);
    expect(rec.offer.map((s) => s.id)).toEqual(['ciclo']);
  });

  it('un estilo incrustado dañado no rompe el lienzo (el registro lo ignora)', async () => {
    const broken = { id: 'dañado', palette: { background: '#fff' } } as unknown as StyleTokens;
    const doc = { ...docWith({ baseStyleId: 'dañado' }), embeddedStyles: [broken] };
    DOC.useDocStore.getState().loadDocument(doc);
    expect(CAT.lookupStyle('dañado')).toBeUndefined();
    expect(CAT.resolveTokens(doc.style).id).toBe('saas-limpio');
  });

  it('exportar un estilo propio guarda <id>.mmstyle con su origen', async () => {
    await US.reloadUserStyles();
    await US.importStyleText(mmstyle(mk('para-compartir'), 'guía de la marca'), 'x.mmstyle');
    await FA.exportStyleFile('para-compartir');
    const out = saved.at(-1)!;
    expect(out.defaultName).toBe('para-compartir.mmstyle');
    const p = SF.parseStyleFile(out.text);
    expect(p.ok && p.warnings.length === 0 && p.tokens!.id).toBe('para-compartir');
    expect(p.source).toBe('guía de la marca');
  });
});

describe('Exportar catálogo de estilos', () => {
  it('el .md trae catálogo + Mis estilos con nombre ES/EN, id, familia, modo, usos, descripción y colores', async () => {
    await US.reloadUserStyles();
    await US.importStyleText(mmstyle(mk('mi-estilo-md', { name: { es: 'Mi marca', en: 'My brand' } })), 'a.mmstyle');
    await FA.exportStyleCatalog();
    const out = saved.at(-1)!;
    expect(out.defaultName).toBe('catalogo-de-estilos.md');
    const md = out.text;
    for (const s of CAT.listStyles()) {
      expect(md, s.id).toContain(`\`${s.id}\``);
      expect(md, s.id).toContain(s.name.es);
      expect(md, s.id).toContain(s.name.en);
      expect(md, s.id).toContain(s.palette.primary.toLowerCase());
    }
    expect(md).toContain('`mi-estilo-md` ★');
    expect(md).toContain('Mi marca / My brand');
    expect(md).toMatch(/## Mis estilos\n\n### Mi marca \/ My brand — Mío/);
    expect(md).toContain('Familia:');
    expect(md).toContain('Usos recomendados:');
    expect(md.indexOf('## Mis estilos')).toBeLessThan(md.indexOf('## Suave'));
    // en inglés
    UI.useUiStore.setState({ lang: 'en' });
    await FA.exportStyleCatalog();
    expect(saved.at(-1)!.defaultName).toBe('style-catalog.md');
    expect(saved.at(-1)!.text).toContain('## My styles');
  });

  it('sin estilos propios lo dice', async () => {
    await US.reloadUserStyles();
    await FA.exportStyleCatalog();
    expect(saved.at(-1)!.text).toContain('Todavía no hay estilos propios.');
  });
});
