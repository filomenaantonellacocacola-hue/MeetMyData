import { describe, it, expect, beforeEach } from 'vitest';
import { parseProject, serializeProject } from '../src/export/project';
import { createEmptyDocument, selectElements, useDocStore, allElements } from '../src/store/doc';
import type { DashElement } from '../src/types/document';

const rect = (id: string, x = 0): DashElement => ({ id, kind: 'rect', x, y: 0, width: 100, height: 50, rotation: 0, label: id, note: '', style: {} });
const st = () => useDocStore.getState();

describe('T9 contrato v2: archivo .mmd', () => {
  it('un .mmd v1 se abre como v2 con una página y sin perder nada', () => {
    const v1 = { app: 'meet-my-data', version: 1, name: 'Viejo', description: 'd', lang: 'es', canvas: { preset: 'desktop', width: 1440, height: 900 },
      grid: { columns: 12, gutter: 16, margin: 24, snap: true, show: true }, style: { baseStyleId: 'saas-limpio' }, elements: [rect('a'), rect('b', 200)],
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const r = parseProject(JSON.stringify(v1));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.version).toBe(2);
    expect(r.doc.pages).toHaveLength(1);
    expect(r.doc.pages[0].name).toBe('Página 1');
    expect(r.doc.pages[0].elements.map((e) => e.id)).toEqual(['a', 'b']);
    expect(r.doc.dataSources).toEqual([]);
    expect(r.doc.embeddedStyles).toEqual([]);
    expect('elements' in r.doc).toBe(false);
  });

  it('v2 completo: ida y vuelta idéntica (páginas, datos, enlaces)', () => {
    const doc = createEmptyDocument('es');
    doc.pages = [
      { id: 'p1', name: 'Resumen', note: 'vista general', elements: [{ ...rect('k1'), linkPageId: 'p2', data: { sourceId: 's1', measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }], dimensions: [], timeGrain: 'month' } }] },
      { id: 'p2', name: 'Detalle', note: '', elements: [{ id: 't1', kind: 'component', componentType: 'tabs', x: 0, y: 0, width: 300, height: 40, rotation: 0, label: '', note: '', style: {}, props: {}, itemPageIds: ['p1', 'p2'] }] },
    ];
    doc.dataSources = [{ id: 's1', name: 'ventas.csv', kind: 'csv', connection: 'archivo local', grain: 'una fila por venta', fields: [
      { name: 'fecha', type: 'date', format: 'dd/mm/yyyy', example: '05/03/2026' },
      { name: 'importe', type: 'currency', format: '$#,##0.00', unit: 'MXN', example: '$1,250.00' },
    ], note: '' }];
    const r = parseProject(serializeProject(doc));
    expect(r.ok && r.doc).toEqual(doc);
  });

  it('rechaza páginas, datos y estilos incrustados mal formados con la ruta del campo', () => {
    const base = () => JSON.parse(serializeProject(createEmptyDocument('es')));
    const err = (fn: (d: any) => void) => { const d = base(); fn(d); const r = parseProject(JSON.stringify(d)); return r.ok ? null : r.error; };
    expect(err((d) => (d.pages = []))).toEqual({ code: 'badField', detail: 'pages' });
    expect(err((d) => (d.pages[0].name = 3))?.detail).toBe('pages[0].name');
    expect(err((d) => d.pages.push({ ...d.pages[0] }))?.detail).toBe('pages[1].id (duplicado)');
    expect(err((d) => (d.pages[0].elements = [rect('a'), { ...rect('b'), data: { sourceId: 's', measures: [{ field: 'x', agg: 'promedio' }], dimensions: [] } }]))?.detail).toBe('pages[0].elements[1].data.measures[0]');
    // ids únicos en TODO el documento, no solo por página
    expect(err((d) => d.pages.push({ id: 'p2', name: 'B', note: '', elements: [rect('a')] }) && d.pages[0].elements.push(rect('a')))?.code).toBe('badElement');
    expect(err((d) => (d.dataSources = [{ id: 's', name: 'x', kind: 'csv', fields: [{ name: 'f', type: 'dinero' }] }]))?.detail).toBe('dataSources[0].fields[0]');
    expect(err((d) => (d.embeddedStyles = [{ id: 'mi-estilo', palette: {} }]))?.detail).toBe('embeddedStyles[0].typography');
    const snap = (snapshot: unknown) => (d: any) => (d.pages[0].elements = [{ ...rect('a'), data: { sourceId: 's', measures: [], dimensions: [], snapshot } }]);
    expect(err(snap({ columns: ['mes', 'ventas'], rows: [['ene', 10], ['feb', null]], computedAt: 'x' }))).toBeNull();
    expect(err(snap({ columns: ['mes', 'ventas'], rows: [['ene']], computedAt: 'x' }))?.detail).toBe('pages[0].elements[0].data.snapshot.rows[0]');
    expect(err(snap({ columns: 'mes', rows: [] }))?.detail).toBe('pages[0].elements[0].data.snapshot');
  });
});

describe('T9 contrato v2: páginas en el store', () => {
  beforeEach(() => st().newDocument('es'));

  it('documento nuevo: una página "Página 1" activa', () => {
    expect(st().doc.pages.map((p) => p.name)).toEqual(['Página 1']);
    expect(st().activePageId).toBe(st().doc.pages[0].id);
  });

  it('los elementos van a la página activa y cada página tiene los suyos', () => {
    st().addElement(rect('a'));
    const p2 = st().addPage('Ventas');
    expect(st().activePageId).toBe(p2);
    expect(selectElements(st())).toEqual([]);
    st().addElement(rect('b'));
    expect(selectElements(st()).map((e) => e.id)).toEqual(['b']);
    st().setActivePage(st().doc.pages[0].id);
    expect(selectElements(st()).map((e) => e.id)).toEqual(['a']);
    expect(allElements(st().doc).map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('deshacer regresa a la página donde fue el cambio', () => {
    const p1 = st().activePageId;
    st().addPage('B');
    st().addElement(rect('b'));
    st().setActivePage(p1);
    st().undo(); // deshace el alta de "b" en la página B
    expect(st().activePageId).not.toBe(p1);
    expect(selectElements(st())).toEqual([]);
  });

  it('duplicar, mover, renombrar y borrar (nunca la última; limpia enlaces)', () => {
    const p1 = st().activePageId;
    st().addElement(rect('a'));
    const p2 = st().duplicatePage(p1)!;
    expect(st().doc.pages.map((p) => p.name)).toEqual(['Página 1', 'Página 1 (copia)']);
    expect(selectElements(st())[0].id).not.toBe('a'); // ids nuevos
    st().renamePage(p2, 'Detalle');
    st().movePage(p2, 0);
    expect(st().doc.pages.map((p) => p.name)).toEqual(['Detalle', 'Página 1']);
    st().setActivePage(p1);
    st().updateElement('a', { linkPageId: p2 });
    st().removePage(p2);
    expect(st().doc.pages).toHaveLength(1);
    expect(selectElements(st())[0].linkPageId).toBeUndefined();
    st().removePage(p1);
    expect(st().doc.pages).toHaveLength(1);
  });

  it('mover elementos a otra página (con su grupo)', () => {
    const p1 = st().activePageId;
    st().addElement(rect('a'));
    st().addElement(rect('b'));
    st().groupElements(['a', 'b']);
    st().addElement(rect('c'));
    const p2 = st().addPage('B');
    st().setActivePage(p1);
    st().moveElementsToPage(['a'], p2);
    expect(selectElements(st()).map((e) => e.id)).toEqual(['c']);
    expect(st().doc.pages[1].elements.map((e) => e.id)).toEqual(['a', 'b']);
  });
});
