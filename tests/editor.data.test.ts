import { describe, it, expect, beforeEach } from 'vitest';
import { useDocStore, createEmptyDocument } from '../src/store/doc';
import {
  applyFieldRenames, bindingIssues, describeBinding, expectedColumns, isDataElement, looksLikeSecret, needsOf, newSourceId, nextBinding,
  parseHeaderLine, snapshotStale, sourceUsers, type MaybeStale,
} from '../src/editor/dataModel';
import { parseProject, serializeProject } from '../src/export/project';
import { translate } from '../src/i18n';
import { editor } from '../src/i18n/editor';
import type { ComponentElement, DataBinding, DataSource, DashElement } from '../src/types/document';

const st = () => useDocStore.getState();
const tr = (key: string, vars?: Record<string, string | number>) => translate('es', key, vars);
const base = { rotation: 0, label: '', note: '', style: {} } as const;
const comp = (componentType: ComponentElement['componentType'], extra: Partial<ComponentElement> = {}) =>
  ({ kind: 'component' as const, componentType, x: 0, y: 0, width: 300, height: 160, ...base, props: {}, ...extra }) as Omit<ComponentElement, 'id'>;
const all = () => st().doc.pages.flatMap((p) => p.elements);
const get = (id: string) => all().find((e) => e.id === id) as DashElement;

const ventas = (): DataSource => ({
  id: 'ventas', name: 'Ventas 2026', kind: 'excel', connection: 'archivo local', note: '',
  fields: [
    { name: 'fecha', type: 'date', format: 'dd/mm/yyyy' },
    { name: 'region', type: 'category' },
    { name: 'producto', type: 'category' },
    { name: 'importe', type: 'currency', format: '$#,##0.00', unit: 'MXN', example: '$12,480.50' },
  ],
});
const bind = (over: Partial<DataBinding> = {}): DataBinding => ({ sourceId: 'ventas', measures: [{ field: 'importe', agg: 'sum' }], dimensions: [], ...over });

beforeEach(() => st().loadDocument(createEmptyDocument('es')));

describe('qué moldes llevan datos', () => {
  it('KPI, gráficas, tabla, filtros, minigráfica, completitud y velocímetro sí; los demás no', () => {
    for (const t of ['kpi', 'chart-line', 'chart-bar', 'chart-pie', 'chart-gauge', 'chart-progress', 'sparkline', 'table', 'filter-dropdown', 'filter-date'] as const)
      expect(isDataElement({ ...comp(t), id: 'x' } as DashElement), t).toBe(true);
    for (const t of ['tabs', 'header', 'sidebar', 'legend', 'button', 'search', 'card'] as const)
      expect(isDataElement({ ...comp(t), id: 'x' } as DashElement), t).toBe(false);
    expect(isDataElement({ id: 'r', kind: 'rect', x: 0, y: 0, width: 1, height: 1, ...base } as DashElement)).toBe(false);
    expect(needsOf({ ...comp('kpi'), id: 'k' } as DashElement)).toEqual({ measures: '1', dimensions: '0', timeGrainOk: false });
  });
});

describe('fuentes: guardar, borrar, usos', () => {
  it('saveDataSource agrega y reemplaza por id, cada una en un paso de historial', () => {
    st().saveDataSource(ventas());
    expect(st().doc.dataSources.map((s) => s.id)).toEqual(['ventas']);
    st().saveDataSource({ ...ventas(), name: 'Ventas (nuevo nombre)' });
    expect(st().doc.dataSources).toHaveLength(1);
    expect(st().doc.dataSources[0].name).toBe('Ventas (nuevo nombre)');
    st().undo();
    expect(st().doc.dataSources[0].name).toBe('Ventas 2026');
    st().undo();
    expect(st().doc.dataSources).toHaveLength(0);
    st().redo();
    expect(st().doc.dataSources).toHaveLength(1);
  });

  it('renombrar una columna actualiza los enlaces de todas las páginas EN EL MISMO PASO y conserva el snapshot', () => {
    st().saveDataSource(ventas());
    const k = st().addElement({ ...comp('kpi'), id: 'k1' });
    st().setElementData([k], bind({ snapshot: { columns: ['importe'], rows: [[10]], computedAt: 'x', synthetic: true } }));
    st().addPage('Otra');
    const l = st().addElement({ ...comp('chart-line'), id: 'l1' });
    st().setElementData([l], bind({ dimensions: ['fecha'], timeGrain: 'month', snapshot: { columns: ['fecha', 'importe'], rows: [['2026-01', 1]], computedAt: 'x', synthetic: true } }));
    const past = st().past.length;
    const src = ventas();
    src.fields[0].name = 'dia';
    src.fields[3].name = 'monto';
    st().saveDataSource(src, { fecha: 'dia', importe: 'monto' });
    expect(st().past.length).toBe(past + 1); // un solo paso
    expect((get('k1').data as DataBinding).measures[0].field).toBe('monto');
    expect((get('l1').data as DataBinding).dimensions).toEqual(['dia']);
    expect((get('l1').data as DataBinding).snapshot!.columns).toEqual(['dia', 'monto']);
    expect(bindingIssues(get('l1').data, st().doc)).toEqual([]);
    expect(snapshotStale(get('l1').data)).toBe(false);
    st().undo();
    expect((get('k1').data as DataBinding).measures[0].field).toBe('importe');
    expect(st().doc.dataSources[0].fields[3].name).toBe('importe');
  });

  it('applyFieldRenames: intercambiar dos nombres a la vez no se pisa', () => {
    st().saveDataSource({ ...ventas(), fields: [{ name: 'a', type: 'text' }, { name: 'b', type: 'text' }] });
    const t = st().addElement({ ...comp('table'), id: 't1' });
    st().setElementData([t], bind({ measures: [], dimensions: ['a', 'b'] }));
    const out = applyFieldRenames(st().doc, 'ventas', { a: 'b', b: 'a' });
    const d = out.pages[0].elements.find((e) => e.id === 't1')!.data!;
    expect(d.dimensions).toEqual(['b', 'a']);
  });

  it('removeDataSource devuelve cuántos la usaban y los elementos conservan su data, con aviso', () => {
    st().saveDataSource(ventas());
    const k = st().addElement({ ...comp('kpi'), id: 'k1' });
    st().setElementData([k], bind());
    st().addPage('P2');
    const b = st().addElement({ ...comp('chart-bar'), id: 'b1' });
    st().setElementData([b], bind({ dimensions: ['region'] }));
    expect(sourceUsers(st().doc, 'ventas')).toHaveLength(2);
    expect(st().removeDataSource('ventas')).toBe(2);
    expect(st().doc.dataSources).toEqual([]);
    expect((get('k1').data as DataBinding).sourceId).toBe('ventas');
    expect(bindingIssues(get('k1').data, st().doc)).toEqual([{ kind: 'source' }]);
    // y no truena al exportar y volver a leer
    const back = parseProject(serializeProject(st().doc));
    expect(back.ok).toBe(true);
    st().undo();
    expect(st().doc.dataSources).toHaveLength(1);
    expect(bindingIssues(get('k1').data, st().doc)).toEqual([]);
  });

  it('removeDataSource sin usos devuelve 0', () => {
    st().saveDataSource(ventas());
    expect(st().removeDataSource('ventas')).toBe(0);
  });
});

describe('datos de un elemento', () => {
  it('setElementData pone y quita el enlace en un paso, solo en los ids indicados', () => {
    st().saveDataSource(ventas());
    const a = st().addElement({ ...comp('kpi'), id: 'a' });
    const b = st().addElement({ ...comp('kpi'), id: 'b' });
    st().setElementData([a], bind());
    expect(get('a').data).toBeTruthy();
    expect(get('b').data).toBeUndefined();
    st().setElementData([a], null);
    expect('data' in get('a')).toBe(false);
    st().undo();
    expect(get('a').data).toBeTruthy();
    void b;
  });

  it('suma de importe por fecha agrupado por mes: se arma y se describe', () => {
    st().saveDataSource(ventas());
    const l = st().addElement({ ...comp('chart-line'), id: 'l1' });
    st().setElementData([l], bind({ dimensions: ['fecha'], timeGrain: 'month' }));
    const b = get('l1').data!;
    expect(describeBinding(b, st().doc, tr)).toBe('Ventas 2026 · suma de importe por mes');
    expect(describeBinding(bind(), st().doc, tr)).toBe('Ventas 2026 · suma de importe');
    expect(describeBinding(bind({ dimensions: ['region'] }), st().doc, tr)).toBe('Ventas 2026 · suma de importe por region');
    expect(describeBinding(bind({ measures: [], dimensions: ['region'] }), st().doc, tr)).toBe('Ventas 2026 · region');
    expect(describeBinding(bind({ sourceId: 'zzz' }), st().doc, tr)).toBe('fuente borrada · suma de importe');
    expect(translate('en', 'editor.data.agg.sum.of', { f: 'amount' })).toBe('sum of amount');
  });

  it('describeBinding usa el nombre visible de la columna', () => {
    const s = ventas();
    s.fields[3].label = 'Importe neto';
    st().saveDataSource(s);
    expect(describeBinding(bind(), st().doc, tr)).toBe('Ventas 2026 · suma de Importe neto');
  });
});

describe('valores de ejemplo desactualizados', () => {
  const snap = (cols: string[]): MaybeStale => ({ columns: cols, rows: [cols.map((_, i) => i + 1)], computedAt: 'x', synthetic: true });

  it('expectedColumns: dimensiones y luego medidas (nombre visible o columna)', () => {
    expect(expectedColumns(bind({ dimensions: ['fecha'], measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }] }))).toEqual(['fecha', 'Ventas']);
  });

  it('un snapshot que coincide con la consulta NO está desactualizado (como lo genera la skill)', () => {
    expect(snapshotStale(bind({ measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }], dimensions: ['fecha'], snapshot: snap(['fecha', 'Ventas']) }))).toBe(false);
    expect(snapshotStale(bind({ snapshot: snap(['importe']) }))).toBe(false);
    expect(snapshotStale(bind())).toBe(false);
    expect(snapshotStale(undefined)).toBe(false);
  });

  it('cambiar medidas, cálculo, agrupación, filtros, orden, límite o fuente lo marca; la nota no', () => {
    const b0 = bind({ dimensions: ['fecha'], timeGrain: 'month', snapshot: snap(['fecha', 'importe']) });
    expect(snapshotStale(b0)).toBe(false);
    for (const patch of [
      { measures: [{ field: 'importe', agg: 'avg' as const }] }, // misma columna, otro cálculo
      { timeGrain: 'year' as const },
      { calc: 'vs. año anterior' },
      { filters: 'año = 2026' },
      { sort: 'importe desc' },
      { limit: 5 },
      { dimensions: ['region'] },
      { sourceId: 'otra' },
    ]) {
      const n = nextBinding(b0, patch);
      expect(snapshotStale(n), JSON.stringify(patch)).toBe(true);
      expect(n.snapshot, 'no se borra').toBeTruthy();
      expect(n.snapshot!.rows).toEqual(b0.snapshot!.rows);
    }
    expect(snapshotStale(nextBinding(b0, { note: 'ojo' }))).toBe(false);
    expect(snapshotStale(nextBinding(b0, { measures: [...b0.measures] }))).toBe(false); // mismo contenido
  });

  it('sin snapshot no se inventa uno; un snapshot nuevo (de la skill) limpia la marca', () => {
    expect(nextBinding(bind(), { calc: 'x' }).snapshot).toBeUndefined();
    const stale = nextBinding(bind({ snapshot: snap(['importe']) }), { calc: 'x' });
    expect(snapshotStale(stale)).toBe(true);
    expect(snapshotStale({ ...stale, snapshot: snap(['importe']) })).toBe(false);
  });

  it('quitar una clave con undefined la elimina del enlace', () => {
    const n = nextBinding(bind({ calc: 'x', limit: 3 }), { calc: undefined, limit: undefined });
    expect('calc' in n).toBe(false);
    expect('limit' in n).toBe(false);
  });

  it('con una columna distinta a la esperada se avisa aunque no tenga marca', () => {
    expect(snapshotStale(bind({ dimensions: ['region'], snapshot: snap(['importe']) }))).toBe(true);
  });

  it('la marca sobrevive guardar y reabrir el .mmd; deshacer la quita', () => {
    st().saveDataSource(ventas());
    const k = st().addElement({ ...comp('kpi'), id: 'k1' });
    st().setElementData([k], bind({ snapshot: snap(['importe']) }));
    st().setElementData([k], nextBinding(get('k1').data!, { measures: [{ field: 'importe', agg: 'avg' }] }));
    expect(snapshotStale(get('k1').data)).toBe(true);
    const back = parseProject(serializeProject(st().doc));
    expect(back.ok).toBe(true);
    if (back.ok) expect(snapshotStale(back.doc.pages[0].elements[0].data)).toBe(true);
    st().undo();
    expect(snapshotStale(get('k1').data)).toBe(false);
  });
});

describe('problemas del enlace', () => {
  it('fuente que no existe, columnas que ya no existen; sin enlace no hay problemas', () => {
    st().saveDataSource(ventas());
    expect(bindingIssues(undefined, st().doc)).toEqual([]);
    expect(bindingIssues(bind(), st().doc)).toEqual([]);
    expect(bindingIssues(bind({ sourceId: 'x' }), st().doc)).toEqual([{ kind: 'source' }]);
    expect(bindingIssues(bind({ measures: [{ field: 'zzz', agg: 'sum' }, { field: '*', agg: 'count' }], dimensions: ['yyy', 'zzz'] }), st().doc)).toEqual([
      { kind: 'field', name: 'zzz' },
      { kind: 'field', name: 'yyy' },
    ]);
  });

  it('quitar una columna de la fuente deja el aviso en los elementos', () => {
    const s = ventas();
    st().saveDataSource(s);
    const k = st().addElement({ ...comp('kpi'), id: 'k1' });
    st().setElementData([k], bind());
    st().saveDataSource({ ...s, fields: s.fields.filter((f) => f.name !== 'importe') });
    expect(bindingIssues(get('k1').data, st().doc)).toEqual([{ kind: 'field', name: 'importe' }]);
  });
});

describe('pegar encabezados y otros ayudantes', () => {
  it('tabuladores (Excel)', () => {
    expect(parseHeaderLine('fecha\tregión\tproducto\timporte')).toEqual(['fecha', 'región', 'producto', 'importe']);
  });
  it('coma y punto y coma, comillas y espacios', () => {
    expect(parseHeaderLine('"fecha", "región" ,producto,importe')).toEqual(['fecha', 'región', 'producto', 'importe']);
    expect(parseHeaderLine('fecha;región;importe')).toEqual(['fecha', 'región', 'importe']);
  });
  it('usa solo la primera línea con texto, quita vacíos y repetidos', () => {
    expect(parseHeaderLine('\n\na\tb\t\ta\n1\t2\t3')).toEqual(['a', 'b']);
    expect(parseHeaderLine('   ')).toEqual([]);
  });
  it('newSourceId: slug sin acentos y sin repetir', () => {
    expect(newSourceId('Ventas 2026.xlsx', [])).toBe('ventas-2026-xlsx');
    expect(newSourceId('Ventas', ['ventas'])).toBe('ventas-2');
    expect(newSourceId('  ', [])).toBe('fuente');
    expect(newSourceId('Niño ñandú', [])).toBe('nino-nandu');
  });
  it('looksLikeSecret detecta contraseñas y llaves en la conexión, no texto normal', () => {
    expect(looksLikeSecret('PostgreSQL, esquema public, tabla ventas')).toBe(false);
    expect(looksLikeSecret('host=x password=1234')).toBe(true);
    expect(looksLikeSecret('postgres://admin:s3cr3t@db.local/ventas')).toBe(true);
    expect(looksLikeSecret('api_key: abc')).toBe(true);
    expect(looksLikeSecret('contraseña: abc')).toBe(true);
  });
});

describe('i18n de datos: ES y EN con las mismas claves', () => {
  const keys = (l: 'es' | 'en') => Object.keys(editor[l]).filter((k) => /^editor\.(ds|dse|ftype|data)\./.test(k)).sort();
  it('paridad', () => {
    expect(keys('en')).toEqual(keys('es'));
    expect(keys('es').length).toBeGreaterThan(100);
  });
  it('mismos {parámetros} en cada texto', () => {
    const vars = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
    for (const k of keys('es')) expect(vars(editor.en[k]), k).toBe(vars(editor.es[k]));
  });
  it('cubre todos los tipos de columna, cálculos, agrupaciones y tipos de fuente', () => {
    for (const k of ['number', 'integer', 'currency', 'percent', 'date', 'datetime', 'time', 'text', 'category', 'boolean', 'id', 'geo']) expect(editor.es[`editor.ftype.${k}`], k).toBeTruthy();
    for (const k of ['sum', 'avg', 'count', 'count-distinct', 'min', 'max', 'median', 'first', 'last', 'none']) {
      expect(editor.es[`editor.data.agg.${k}`], k).toBeTruthy();
      expect(editor.en[`editor.data.agg.${k}.of`], k).toBeTruthy();
    }
    for (const k of ['day', 'week', 'month', 'quarter', 'year']) expect(editor.en[`editor.data.grain.${k}`], k).toBeTruthy();
    for (const k of ['csv', 'excel', 'json', 'sql', 'sheets', 'api', 'other']) expect(editor.es[`editor.dse.kind.${k}`], k).toBeTruthy();
  });
});
