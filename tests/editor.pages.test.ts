import { describe, it, expect, beforeEach } from 'vitest';
import { useDocStore, createEmptyDocument, selectElements } from '../src/store/doc';
import { linksAllPages, pageLabel, pageMenuFields, syncPageLinks } from '../src/editor/pageLinks';
import { dropIndexForX, neighborPageId, nextPageName } from '../src/editor/pages';
import { pageShortcutFor, panelShortcutFor, type KeyLike } from '../src/editor/keys';
import { PANELS_KEY, readPanelPrefs, writePanelPrefs } from '../src/store/ui';
import { editor } from '../src/i18n/editor';
import type { ComponentElement, DashElement } from '../src/types/document';

const st = () => useDocStore.getState();
const base = { rotation: 0, label: '', note: '', style: {} } as const;
const rect = (id: string) => ({ id, kind: 'rect' as const, x: 0, y: 0, width: 50, height: 50, ...base });
const menu = (type: 'tabs' | 'sidebar' = 'tabs', props: Record<string, string> = { items: 'A, B' }) =>
  ({ kind: 'component' as const, componentType: type, x: 0, y: 0, width: 300, height: 48, ...base, props }) as Omit<ComponentElement, 'id'>;
const names = () => st().doc.pages.map((p) => p.name);
const ids = () => st().doc.pages.map((p) => p.id);
const menuEl = (id: string): ComponentElement =>
  st().doc.pages.flatMap((p) => p.elements).find((e) => e.id === id) as ComponentElement;
const items = (id: string) => String(menuEl(id).props.items);

beforeEach(() => st().loadDocument(createEmptyDocument('es')));

describe('moldes enlazados a las páginas (Pestañas y Menú lateral)', () => {
  it('setPagesLinked: itemPageIds = todas las páginas y items = sus nombres', () => {
    st().renamePage(ids()[0], 'Resumen');
    st().addPage('Ventas');
    st().addPage('Costos');
    st().setActivePage(ids()[0]);
    const m = st().addElement({ ...menu(), id: 'm1' });
    st().setPagesLinked(m, true);
    expect(menuEl(m).itemPageIds).toEqual(ids());
    expect(items(m)).toBe('Resumen, Ventas, Costos');
    expect(linksAllPages(menuEl(m), st().doc.pages)).toBe(true);
  });

  it('se mantiene al día al renombrar, agregar, mover, duplicar y borrar páginas', () => {
    const p1 = ids()[0];
    const m = st().addElement({ ...menu('sidebar'), id: 'm1' });
    st().setPagesLinked(m, true);
    expect(items(m)).toBe('Página 1');

    const p2 = st().addPage('Ventas');
    st().setActivePage(p1);
    expect(items(m)).toBe('Página 1, Ventas');
    expect(menuEl(m).itemPageIds).toEqual([p1, p2]);

    st().renamePage(p2, 'Detalle');
    expect(items(m)).toBe('Página 1, Detalle');

    st().movePage(p2, 0);
    expect(items(m)).toBe('Detalle, Página 1');
    expect(menuEl(m).itemPageIds).toEqual([p2, p1]);

    const p3 = st().duplicatePage(p1)!; // copia de la página 1 (con su propio molde)
    expect(names()).toEqual(['Detalle', 'Página 1', 'Página 1 (copia)']);
    expect(items(m)).toBe('Detalle, Página 1, Página 1 (copia)');
    // el molde copiado también queda enlazado a las 3 páginas
    const copy = st().doc.pages[2].elements.find((e) => e.kind === 'component') as ComponentElement;
    expect(copy.id).not.toBe(m);
    expect(copy.itemPageIds).toEqual([p2, p1, p3]);
    expect(String(copy.props.items)).toBe('Detalle, Página 1, Página 1 (copia)');

    st().removePage(p2);
    expect(items(m)).toBe('Página 1, Página 1 (copia)');
    expect(menuEl(m).itemPageIds).toEqual([p1, p3]); // sin huecos ('' )
    expect(menuEl(m).itemPageIds).not.toContain('');
  });

  it('un renombre y su deshacer son UN paso y regresan los textos', () => {
    const m = st().addElement({ ...menu(), id: 'm1' });
    st().setPagesLinked(m, true);
    const p1 = ids()[0];
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    const n = st().past.length;
    st().renamePage(p2, 'Zeta');
    expect(st().past.length).toBe(n + 1);
    expect(items(m)).toBe('Página 1, Zeta');
    st().undo();
    expect(items(m)).toBe('Página 1, B');
    st().redo();
    expect(items(m)).toBe('Página 1, Zeta');
  });

  it('el molde puede estar en otra página que la renombrada; deshacer vuelve a la página renombrada', () => {
    const p1 = ids()[0];
    const m = st().addElement({ ...menu(), id: 'm1' }); // en la página 1
    st().setPagesLinked(m, true);
    const p2 = st().addPage('B'); // activa p2
    st().renamePage(p2, 'Nueva');
    expect(items(m)).toBe('Página 1, Nueva');
    st().setActivePage(p1);
    st().undo(); // deshace el renombre: la página del cambio es p2, no la del molde
    expect(st().activePageId).toBe(p2);
    expect(items(m)).toBe('Página 1, B');
  });

  it('un molde con textos personalizados los conserva; los automáticos se actualizan', () => {
    const p1 = ids()[0];
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    const m = st().addElement({ ...menu(), id: 'm1', itemPageIds: [p1, p2], props: { items: 'Inicio, B' } } as Omit<ComponentElement, 'id'>);
    expect(linksAllPages(menuEl(m), st().doc.pages)).toBe(true);
    st().renamePage(p2, 'Detalle'); // "B" era el nombre automático → se actualiza
    st().renamePage(p1, 'Resumen'); // "Inicio" era personalizado → se respeta
    expect(items(m)).toBe('Inicio, Detalle');
    st().addPage('C');
    expect(items(m)).toBe('Inicio, C, Detalle'); // la página nueva va después de la activa
  });

  it('un molde con solo algunas páginas enlazadas NO se toca (solo se limpia el id borrado)', () => {
    const p1 = ids()[0];
    const p2 = st().addPage('B');
    st().addPage('C');
    st().setActivePage(p1);
    const m = st().addElement({ ...menu(), id: 'm1', itemPageIds: [p1, p2], props: { items: 'X, Y' } } as Omit<ComponentElement, 'id'>);
    expect(linksAllPages(menuEl(m), st().doc.pages)).toBe(false);
    st().renamePage(p2, 'Otra');
    expect(items(m)).toBe('X, Y');
    expect(menuEl(m).itemPageIds).toEqual([p1, p2]);
    st().removePage(p2);
    expect(menuEl(m).itemPageIds).toEqual([p1, '']);
  });

  it('setPagesLinked(false) lo suelta: se quita itemPageIds y los textos quedan', () => {
    st().addPage('B');
    st().setActivePage(ids()[0]);
    const m = st().addElement({ ...menu(), id: 'm1' });
    st().setPagesLinked(m, true);
    st().setPagesLinked(m, false);
    expect(menuEl(m).itemPageIds).toBeUndefined();
    expect(items(m)).toBe('Página 1, B');
    st().renamePage(ids()[1], 'Z');
    expect(items(m)).toBe('Página 1, B'); // ya no se sincroniza
  });

  it('solo aplica a Pestañas y Menú lateral; las comas del nombre no rompen la lista', () => {
    const k = st().addElement({ kind: 'component', componentType: 'kpi', x: 0, y: 0, width: 100, height: 80, ...base, props: {} } as Omit<ComponentElement, 'id'>);
    st().setPagesLinked(k, true);
    expect(menuEl(k).itemPageIds).toBeUndefined();
    const m = st().addElement({ ...menu(), id: 'm1' });
    st().setPagesLinked(m, true);
    st().addPage('Ventas, 2026');
    expect(items(m)).toBe('Página 1, Ventas 2026');
    expect(items(m).split(',').length).toBe(menuEl(m).itemPageIds!.length);
    st().renamePage(ids()[1], '   ');
    expect(items(m)).toBe('Página 1, Página 2');
  });

  it('syncPageLinks no cambia nada (misma referencia) si las páginas no cambiaron', () => {
    const d = st().doc;
    expect(syncPageLinks(d, d)).toBe(d);
    expect(syncPageLinks(d, { ...d, pages: [...d.pages] })).toEqual(d);
  });

  it('pageMenuFields y pageLabel', () => {
    expect(pageMenuFields([{ id: 'a', name: 'Uno' }, { id: 'b', name: '' }], 'en')).toEqual({ itemPageIds: ['a', 'b'], items: 'Uno, Page 2' });
    expect(pageLabel('a,b\nc', 0, 'es')).toBe('a b c');
  });
});

describe('setLinkPage ("Al hacer clic, ir a la página")', () => {
  it('pone y quita linkPageId (un paso de historial, deshacer lo regresa)', () => {
    st().addElement(rect('a'));
    st().addElement(rect('b'));
    const p1 = st().activePageId;
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    const n = st().past.length;
    st().setLinkPage(['a', 'b'], p2);
    expect(st().past.length).toBe(n + 1);
    expect(selectElements(st()).map((e) => e.linkPageId)).toEqual([p2, p2]);
    st().setLinkPage(['a'], null);
    const a = selectElements(st()).find((e) => e.id === 'a') as DashElement;
    expect('linkPageId' in a).toBe(false);
    st().undo();
    expect(selectElements(st()).find((e) => e.id === 'a')!.linkPageId).toBe(p2);
  });

  it('ignora páginas que no existen y no crea pasos vacíos', () => {
    st().addElement(rect('a'));
    const n = st().past.length;
    st().setLinkPage(['a'], 'nope');
    st().setLinkPage(['a'], null); // ya no tenía
    expect(st().past.length).toBe(n);
    expect(st().dirty).toBe(true);
  });
});

describe('mover elementos a otra página y deshacer', () => {
  it('moveElementsToPage + deshacer regresa a la página de origen con el elemento', () => {
    st().addElement(rect('a'));
    const p1 = st().activePageId;
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    st().moveElementsToPage(['a'], p2);
    expect(selectElements(st())).toHaveLength(0);
    st().undo();
    expect(st().activePageId).toBe(p1);
    expect(selectElements(st()).map((e) => e.id)).toEqual(['a']);
  });
});

describe('deshacer entre páginas', () => {
  it('deshacer una página nueva cae en la vecina anterior', () => {
    const p1 = st().activePageId;
    const p2 = st().addPage('B');
    expect(st().activePageId).toBe(p2);
    st().undo();
    expect(st().doc.pages).toHaveLength(1);
    expect(st().activePageId).toBe(p1);
  });
  it('deshacer un borrado de página regresa a esa página', () => {
    const p1 = st().activePageId;
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    st().removePage(p2);
    st().undo();
    expect(ids()).toEqual([p1, p2]);
    expect(st().activePageId).toBe(p2);
  });
});

describe('ayudas de páginas', () => {
  it('nextPageName no repite nombres', () => {
    expect(nextPageName([{ name: 'Página 1' }], 'es')).toBe('Página 2');
    expect(nextPageName([{ name: 'Página 2' }, { name: 'Resumen' }], 'es')).toBe('Página 3');
    expect(nextPageName([{ name: 'Página 3' }, { name: 'x' }], 'en')).toBe('Page 3');
  });
  it('neighborPageId da la vuelta en los extremos', () => {
    const pgs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(neighborPageId(pgs, 'a', 1)).toBe('b');
    expect(neighborPageId(pgs, 'c', 1)).toBe('a');
    expect(neighborPageId(pgs, 'a', -1)).toBe('c');
    expect(neighborPageId([{ id: 'a' }], 'a', 1)).toBeNull();
  });
  it('dropIndexForX cuenta las pestañas cuyo centro queda a la izquierda', () => {
    const r = [{ left: 0, right: 100 }, { left: 100, right: 200 }, { left: 200, right: 300 }];
    expect(dropIndexForX(r, 0, 120)).toBe(0); // sigue a la izquierda del centro de la 2ª (150)
    expect(dropIndexForX(r, 0, 160)).toBe(1);
    expect(dropIndexForX(r, 0, 999)).toBe(2);
    expect(dropIndexForX(r, 2, -5)).toBe(0);
  });
});

describe('atajos de paneles y páginas', () => {
  const ev = (o: Partial<KeyLike>): KeyLike => ({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });
  it('Ctrl+B / Ctrl+Alt+B', () => {
    expect(panelShortcutFor(ev({ key: 'b', code: 'KeyB', ctrlKey: true }))).toBe('left');
    expect(panelShortcutFor(ev({ key: 'B', code: 'KeyB', ctrlKey: true }))).toBe('left');
    expect(panelShortcutFor(ev({ key: '∫', code: 'KeyB', ctrlKey: true, altKey: true }))).toBe('right');
    expect(panelShortcutFor(ev({ key: 'b', code: 'KeyB', ctrlKey: true, shiftKey: true }))).toBeNull(); // Chrome
    expect(panelShortcutFor(ev({ key: 'b', code: 'KeyB' }))).toBeNull();
    expect(panelShortcutFor(ev({ key: 'b', code: 'KeyB', metaKey: true, altKey: true }))).toBeNull(); // Cmd+Opción+B: marcadores de Chrome en Mac
    expect(panelShortcutFor(ev({ key: 'n', code: 'KeyN', ctrlKey: true }))).toBeNull();
  });
  it('Ctrl+RePág / Ctrl+AvPág (y Alt+ para el navegador)', () => {
    expect(pageShortcutFor(ev({ key: 'PageUp', ctrlKey: true }))).toBe(-1);
    expect(pageShortcutFor(ev({ key: 'PageDown', ctrlKey: true }))).toBe(1);
    expect(pageShortcutFor(ev({ key: 'PageDown', altKey: true }))).toBe(1);
    expect(pageShortcutFor(ev({ key: 'PageDown' }))).toBeNull();
    expect(pageShortcutFor(ev({ key: 'PageDown', ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(pageShortcutFor(ev({ key: 'PageDown', ctrlKey: true, altKey: true }))).toBeNull();
  });
  it('no chocan con los atajos de archivo (src/ui) ni con los del editor', async () => {
    const { shortcutFor } = await import('../src/ui/shortcuts');
    for (const [k, alt] of [['b', false], ['b', true]] as const) {
      expect(shortcutFor({ key: k, ctrlKey: true, metaKey: false, shiftKey: false, altKey: alt })).toBeNull();
    }
  });
});

describe('paneles ocultables: se recuerdan', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('lee y escribe en localStorage; datos dañados o ausentes = todo visible', () => {
    const s = mem();
    expect(readPanelPrefs(s)).toEqual({ leftHidden: false, rightHidden: false });
    writePanelPrefs({ leftHidden: true, rightHidden: false }, s);
    expect(readPanelPrefs(s)).toEqual({ leftHidden: true, rightHidden: false });
    s.setItem(PANELS_KEY, '{not json');
    expect(readPanelPrefs(s)).toEqual({ leftHidden: false, rightHidden: false });
    s.setItem(PANELS_KEY, '{"leftHidden":"yes","rightHidden":true}');
    expect(readPanelPrefs(s)).toEqual({ leftHidden: false, rightHidden: true });
    expect(readPanelPrefs(null)).toEqual({ leftHidden: false, rightHidden: false });
  });
});

describe('textos de la T10', () => {
  it('toda clave editor.page.* y editor.panel.* existe en ES y EN', () => {
    const keys = Object.keys(editor.es).filter((k) => /^editor\.(page|panel)\./.test(k));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) expect(editor.en[k], `en ${k}`).toBeTruthy();
    for (const k of Object.keys(editor.en).filter((k) => /^editor\.(page|panel)\./.test(k))) expect(editor.es[k], `es ${k}`).toBeTruthy();
  });
});

describe('props.active: opción activa = página donde vive el molde (contrato T11)', () => {
  const activeOf = (id: string) => menuEl(id).props.active;

  it('un molde enlazado marca la opción de su propia página y la sigue al mover páginas', () => {
    const p1 = ids()[0];
    const m = st().addElement({ ...menu(), id: 'm1' }); // vive en la página 1
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    st().setPagesLinked(m, true);
    expect(activeOf(m)).toBe(0);
    st().movePage(p2, 0); // B, Página 1
    expect(menuEl(m).itemPageIds).toEqual([p2, p1]);
    expect(activeOf(m)).toBe(1);
    st().addPage('C'); // se inserta después de la activa (Página 1)
    expect(activeOf(m)).toBe(1);
    st().movePage(ids()[2], 0);
    expect(activeOf(m)).toBe(2);
    st().undo();
    expect(activeOf(m)).toBe(1);
  });

  it('al mover el molde a otra página (o pegarlo en otra) la opción activa cambia, y deshacer la regresa', () => {
    const p1 = ids()[0];
    const m = st().addElement({ ...menu('sidebar'), id: 'm1' });
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    st().setPagesLinked(m, true);
    expect(activeOf(m)).toBe(0);
    st().moveElementsToPage([m], p2);
    expect(activeOf(m)).toBe(1);
    st().undo();
    expect(activeOf(m)).toBe(0);
    // copiar y pegar en la otra página
    st().select([m]);
    st().copySelection();
    st().setActivePage(p2);
    const [copyId] = st().pasteClipboard();
    expect(activeOf(copyId)).toBe(1);
    expect(activeOf(m)).toBe(0);
  });

  it('un molde sin enlace no se toca; al soltar el enlace se quita `active`', () => {
    st().addPage('B');
    st().setActivePage(ids()[0]);
    const m = st().addElement({ ...menu(), id: 'm1' });
    expect('active' in menuEl(m).props).toBe(false);
    st().renamePage(ids()[1], 'Z');
    expect('active' in menuEl(m).props).toBe(false);
    st().setPagesLinked(m, true);
    expect(activeOf(m)).toBe(0);
    st().setPagesLinked(m, false);
    expect('active' in menuEl(m).props).toBe(false);
    const k = st().addElement({ kind: 'component', componentType: 'kpi', x: 0, y: 0, width: 100, height: 80, ...base, props: { active: 7 } } as Omit<ComponentElement, 'id'>);
    st().addPage('C');
    expect(menuEl(k).props.active).toBe(7); // otros moldes, intactos
  });

  it('un molde con solo algunas páginas enlazadas no recibe `active`', () => {
    const p1 = ids()[0];
    st().addPage('B');
    st().addPage('C');
    st().setActivePage(p1);
    const m = st().addElement({ ...menu(), id: 'm1', itemPageIds: [p1, ids()[1]], props: { items: 'X, Y' } } as Omit<ComponentElement, 'id'>);
    st().renamePage(ids()[2], 'Q');
    expect('active' in menuEl(m).props).toBe(false);
  });
});
