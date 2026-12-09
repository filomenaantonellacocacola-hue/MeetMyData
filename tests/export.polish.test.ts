import { describe, it, expect } from 'vitest';
import { createEmptyDocument } from '../src/store/doc';
import { planMarkdown } from '../src/export/markdown';
import { grainNoun, isComparison } from '../src/export/planData';
import { componentStyleLines } from '../src/export/planStyle';
import { getStyle } from '../src/styles/catalog';
import { dataTexts } from '../src/i18n/data';
import type { ComponentElement, DashElement, DataBinding, DataSource, Lang, MMDDocument } from '../src/types/document';

const base = { rotation: 0, label: '', note: '', style: {} } as const;
const comp = (id: string, componentType: ComponentElement['componentType'], x: number, y: number, over: Partial<ComponentElement> = {}): ComponentElement =>
  ({ id, kind: 'component', componentType, x, y, width: 300, height: 120, ...base, props: {}, ...over }) as ComponentElement;
const opts = { appVersion: '1.0', date: '2026-12-09', imageName: 't.png', assetsDir: 't_assets' };
const tokens = getStyle('saas-limpio')!;
const md = (d: MMDDocument) => planMarkdown(d, tokens, opts).markdown;

const src = (over: Partial<DataSource> = {}): DataSource => ({
  id: 'v', name: 'Ventas', kind: 'excel', connection: '', note: '',
  fields: [
    { name: 'fecha', type: 'date', format: 'dd/mm/yyyy' },
    { name: 'region', type: 'category', label: 'Región' },
    { name: 'cliente', type: 'category' },
    { name: 'importe', type: 'currency', format: '$#.##0,00', unit: 'MXN' },
  ],
  ...over,
});
const snap = (columns: string[], rows: (string | number)[][], extra = {}) => ({ columns, rows, computedAt: 'x', synthetic: true, ...extra });
const bind = (over: Partial<DataBinding> = {}): DataBinding => ({ sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }], dimensions: [], ...over });
const docWith = (lang: Lang, sources: DataSource[], els: DashElement[]): MMDDocument => {
  const d = createEmptyDocument(lang);
  d.dataSources = sources;
  d.pages[0].elements = els;
  return d;
};
const block = (text: string, id: string) => {
  const i = text.indexOf(`### ${id} ·`);
  const j = text.indexOf('\n### ', i + 5);
  const k = text.indexOf('\n## ', i + 5);
  return text.slice(i, Math.min(...[j, k, text.length].filter((x) => x > 0)));
};

describe('T21-1 valores de ejemplo coherentes (un solo formato)', () => {
  it('el KPI toma su valor del snapshot con el formato de la medida, no de props.value', () => {
    const d = docWith('es', [src()], [comp('k', 'kpi', 24, 24, { props: { value: '2,111', delta: '+8.4%', deltaDirection: 'up' }, data: bind({ measures: [{ field: 'importe', agg: 'count' }], snapshot: snap(['importe'], [[2111]]) }) })]);
    const k = block(md(d), 'E1');
    expect(k).toContain('valor "2.111"');
    expect(k).not.toContain('2,111');
    expect(k).toContain('| 2.111 |');
  });
  it('mismo formato en la tabla y en el texto, también en inglés (patrón con coma)', () => {
    const s = src({ fields: [{ name: 'importe', type: 'currency', format: '$#,##0.00' }] });
    const d = docWith('en', [s], [comp('k', 'kpi', 24, 24, { props: { value: '$1.00' }, data: bind({ snapshot: snap(['importe'], [[18402117.4]]) }) })]);
    const k = block(md(d), 'E1');
    expect(k).toContain('value "$18,402,117.40"');
    expect(k).toContain('| $18,402,117.40 |');
    expect(k).not.toContain('$1.00');
  });
  it('sin snapshot el valor de props se respeta como siempre', () => {
    const d = docWith('es', [src()], [comp('k', 'kpi', 24, 24, { props: { value: '1,234' }, data: bind() })]);
    expect(block(md(d), 'E1')).toContain('valor "1,234"');
  });
  it('tabla y gráficas: filas, columnas, series y puntos salen del snapshot', () => {
    const d = docWith('es', [src()], [
      comp('t', 'table', 24, 24, { props: { rows: 99, columns: 9 }, data: bind({ dimensions: ['region'], snapshot: snap(['Región', 'importe'], [['A', 1], ['B', 2], ['C', 3]]) }) }),
      comp('l', 'chart-line', 24, 300, { props: { series: 4, points: 30 }, data: bind({ dimensions: ['fecha'], timeGrain: 'month', snapshot: snap(['fecha', 'importe'], [['2026-01', 1], ['2026-02', 2]]) }) }),
    ]);
    const t = md(d);
    expect(block(t, 'E1')).toContain('3 filas × 2 columnas');
    expect(block(t, 'E1')).not.toContain('99');
    expect(block(t, 'E2')).toContain('1 serie · 2 puntos por serie');
    expect(block(t, 'E2')).not.toContain('30 puntos');
  });
});

describe('T21-2 variación del KPI', () => {
  const kpi = (data: Partial<DataBinding>, lang: Lang = 'es') => block(md(docWith(lang, [src()], [comp('k', 'kpi', 24, 24, { props: { value: '1', delta: '+8.4%', deltaDirection: 'up' }, data: bind({ snapshot: snap(['importe'], [[5]]), ...data }) })])), 'E1');
  it('con datos y sin cálculo no hay variación (ni la de adorno)', () => {
    const k = kpi({});
    expect(k).not.toMatch(/variaci|8\.4|sube/i);
  });
  it('con un cálculo comparativo se explica sin número', () => {
    const k = kpi({ calc: 'vs. mismo periodo del año anterior', timeGrain: 'month' });
    expect(k).toContain('Variación: vs. mismo periodo del año anterior (p. ej. último mes vs. anterior)');
    expect(k).not.toContain('8.4');
    expect(kpi({ calc: 'cambio contra el trimestre previo', timeGrain: 'quarter' })).toContain('último trimestre vs. anterior');
  });
  it('un cálculo que no compara no genera variación', () => {
    expect(kpi({ calc: 'sin IVA' })).not.toMatch(/Variaci/);
    expect(isComparison('sin IVA')).toBe(false);
    expect(isComparison('vs. mes anterior')).toBe(true);
    expect(isComparison('growth vs previous year')).toBe(true);
  });
  it('en inglés', () => {
    expect(kpi({ calc: 'vs. previous period', timeGrain: 'week' }, 'en')).toContain('Change: vs. previous period (e.g. last week vs. previous)');
  });
  it('sin datos (molde suelto) la variación de props se conserva', () => {
    const d = docWith('es', [], [comp('k', 'kpi', 24, 24, { props: { value: '1', delta: '+8.4%', deltaDirection: 'up' } })]);
    expect(block(md(d), 'E1')).toContain('variación "+8.4%" (sube)');
  });
});

describe('T21-3 conteos', () => {
  const line = (s: DataSource, m: DataBinding['measures'], lang: Lang = 'es') =>
    block(md(docWith(lang, [s], [comp('k', 'kpi', 24, 24, { data: bind({ measures: m }) })])), 'E1').split('\n').find((l) => l.startsWith('- Datos:') || l.startsWith('- Data:'))!;
  it('count sin grain: número de filas (registros)', () => {
    expect(line(src(), [{ field: 'importe', agg: 'count' }])).toBe('- Datos: número de filas (registros, #.##0) · fuente: Ventas');
  });
  it('count con grain: «número de ventas»', () => {
    expect(line(src({ grain: 'Una fila por venta' }), [{ field: 'importe', agg: 'count' }])).toContain('número de ventas (#.##0)');
    expect(line(src({ grain: 'una fila por línea de factura.' }), [{ field: '*', agg: 'count' }])).toContain('número de líneas de factura');
    expect(line(src({ grain: 'una fila por cliente' }), [{ field: 'importe', agg: 'count' }])).toContain('número de clientes');
    expect(line(src({ grain: 'una fila por mes' }), [{ field: 'importe', agg: 'count' }])).toContain('número de meses');
  });
  it('grain que no tiene esa forma: se cita tal cual', () => {
    expect(line(src({ grain: 'Ventas diarias por tienda' }), [{ field: 'importe', agg: 'count' }])).toContain('número de filas (Ventas diarias por tienda, #.##0)');
  });
  it('count-distinct: número de <columna> distintos', () => {
    expect(line(src(), [{ field: 'region', agg: 'count-distinct' }])).toContain('número de Región distintos');
  });
  it('en inglés', () => {
    expect(line(src({ grain: 'One row per customer' }), [{ field: 'importe', agg: 'count' }], 'en')).toContain('number of customers');
    expect(line(src(), [{ field: 'importe', agg: 'count' }], 'en')).toContain('number of rows (records, #.##0)');
    expect(line(src(), [{ field: 'cliente', agg: 'count-distinct' }], 'en')).toContain('number of distinct cliente');
    expect(grainNoun('one row per category', 'en')).toBe('categories');
  });
  it('las demás agregaciones no cambian', () => {
    expect(line(src(), [{ field: 'importe', agg: 'sum' }])).toContain('suma de importe (MXN, $#.##0,00)');
  });
});

describe('T21-4 minigráfica del KPI', () => {
  const kpi = (s: DataSource, sparkline: boolean, lang: Lang = 'es', grain?: DataBinding['timeGrain']) =>
    block(md(docWith(lang, [s], [comp('k', 'kpi', 24, 24, { props: { value: '1', sparkline }, data: bind({ timeGrain: grain }) })])), 'E1');
  it('dice de qué sale: misma medida agrupada por la columna de fecha', () => {
    expect(kpi(src(), true)).toContain('minigráfica: misma medida agrupada por fecha (mes)');
    expect(kpi(src(), true, 'es', 'week')).toContain('agrupada por fecha (semana)');
    expect(kpi(src(), true, 'en')).toContain('sparkline: same measure grouped by fecha (month)');
  });
  it('sin columna de fecha: sin minigráfica', () => {
    const s = src({ fields: [{ name: 'importe', type: 'currency' }] });
    expect(kpi(s, true)).toContain('sin minigráfica');
    expect(kpi(s, true, 'en')).toContain('no sparkline');
  });
  it('sparkline apagado: no se menciona', () => {
    expect(kpi(src(), false)).toContain('minigráfica de tendencia: no');
  });
});

describe('T21-5 leyenda con el nombre de cada serie', () => {
  const chart = (s: DataSource, bindx: Partial<DataBinding>, lang: Lang = 'es') =>
    block(md(docWith(lang, [s], [comp('c', 'chart-line', 24, 24, { props: { series: 1, points: 2, showLegend: true }, data: bind(bindx) })])), 'E1');
  it('una serie: nombre visible de la medida (label ?? columna)', () => {
    expect(chart(src(), { measures: [{ field: 'importe', agg: 'sum', label: 'Gasto' }], dimensions: ['fecha'], snapshot: snap(['fecha', 'Gasto'], [['2026-01', 1], ['2026-02', 2]]) })).toContain('leyenda: sí (serie «Gasto»)');
    expect(chart(src(), { dimensions: ['fecha'], snapshot: snap(['fecha', 'importe'], [['2026-01', 1], ['2026-02', 2]]) })).toContain('leyenda: sí (serie «importe»)');
  });
  it('sin snapshot también: label ?? nombre visible de la columna', () => {
    expect(chart(src(), { measures: [{ field: 'region', agg: 'count' }], dimensions: ['fecha'] })).toContain('(serie «Región»)');
  });
  it('varias series (segunda dimensión): una por serie', () => {
    const t = chart(src(), { dimensions: ['fecha', 'region'], snapshot: snap(['fecha', 'Región', 'importe'], [['2026-01', 'Norte', 1], ['2026-01', 'Sur', 2], ['2026-02', 'Norte', 3], ['2026-02', 'Sur', 4]]) });
    expect(t).toContain('leyenda: sí (series «Norte», «Sur»)');
    expect(t).toContain('2 series');
  });
  it('varias medidas sin dimensión de series; inglés', () => {
    expect(chart(src(), { measures: [{ field: 'importe', agg: 'sum', label: 'A' }, { field: 'importe', agg: 'avg', label: 'B' }], dimensions: ['fecha'] })).toContain('(series «A», «B»)');
    expect(chart(src(), { measures: [{ field: 'importe', agg: 'sum', label: 'Spend' }], dimensions: ['fecha'] }, 'en')).toContain('legend: yes (series «Spend»)');
  });
  it('leyenda apagada: nada nuevo', () => {
    const d = docWith('es', [src()], [comp('c', 'chart-line', 24, 24, { props: { showLegend: false }, data: bind({ dimensions: ['fecha'] }) })]);
    expect(block(md(d), 'E1')).toContain('leyenda: no');
  });
});

describe('T21-6 solo la navegación que existe', () => {
  const two = (navEls: (p: number) => DashElement[], lang: Lang = 'es'): MMDDocument => {
    const d = createEmptyDocument(lang);
    d.pages = [
      { id: 'p1', name: 'Uno', note: '', elements: navEls(1) },
      { id: 'p2', name: 'Dos', note: '', elements: navEls(2) },
    ];
    return d;
  };
  const tabs = (id: string) => comp(id, 'tabs', 24, 24, { props: { items: 'Uno,Dos' }, itemPageIds: ['p1', 'p2'] });
  const side = (id: string) => comp(id, 'sidebar', 24, 100, { props: { items: 'Uno,Dos' }, itemPageIds: ['p1', 'p2'] });
  const kpiLink = (id: string) => comp(id, 'kpi', 400, 24, { linkPageId: 'p2' });
  const mentions = (t: string) => ({
    s0: t.split('\n').filter((l) => /^- Este plano tiene|^- This blueprint has/.test(l)).join(''),
    check: t.split('\n').filter((l) => /^- \[ \] Todo en un solo HTML|^- \[ \] Everything in one HTML/.test(l)).join(''),
  });
  it('solo pestañas', () => {
    const m = mentions(md(two((p) => [tabs(`t${p}`)])));
    for (const s of [m.s0, m.check]) {
      expect(s).toContain('(pestañas)');
      expect(s).not.toMatch(/menú lateral|enlaces/);
    }
  });
  it('menú lateral y enlaces, sin pestañas', () => {
    const m = mentions(md(two((p) => (p === 1 ? [side('s1'), kpiLink('k1')] : [side('s2')]))));
    for (const s of [m.s0, m.check]) {
      expect(s).toContain('(menú lateral y enlaces al hacer clic)');
      expect(s).not.toContain('pestañas');
    }
  });
  it('las tres', () => {
    const m = mentions(md(two((p) => (p === 1 ? [tabs('t1'), side('s1'), kpiLink('k1')] : []))));
    expect(m.check).toContain('(pestañas, menú lateral y enlaces al hacer clic)');
  });
  it('sin controles de navegación: un selector sencillo', () => {
    const m = mentions(md(two(() => [])));
    expect(m.check).toContain('(un selector de página sencillo)');
    expect(m.s0).not.toMatch(/pestañas|menú lateral/);
  });
  it('la frase de «opción activa» solo si hay pestañas o menú lateral', () => {
    expect(md(two((p) => [tabs(`t${p}`)]))).toContain('- La opción activa de cada menú o pestañas');
    expect(md(two((p) => (p === 1 ? [kpiLink('k1')] : [])))).not.toContain('La opción activa de cada menú');
  });
  it('en inglés', () => {
    const m = mentions(md(two((p) => (p === 1 ? [side('s1')] : []), 'en')));
    expect(m.s0).toContain('(side menu)');
    expect(m.check).toContain('(side menu)');
  });
  it('una página: ni se habla de navegación', () => {
    const d = createEmptyDocument('es');
    d.pages[0].elements = [tabs('t1')];
    expect(md(d)).not.toMatch(/Este plano tiene|Todo en un solo HTML con/);
  });
});

describe('T21-6 estilo de pestañas, menú y encabezado en «2. Estilo visual»', () => {
  const lines = (radius: number, use = { tabs: true, sidebar: true, header: true }, lang: Lang = 'es') => {
    const t = structuredClone(tokens);
    t.shape.radius = radius;
    return componentStyleLines(t, lang, use);
  };
  it('pestañas en píldora (radio ≥ 12) con los colores del estilo', () => {
    const l = lines(14).join('\n');
    expect(l).toContain(`fondo primary (${tokens.palette.primary.toLowerCase()})`);
    expect(l).toContain(`textMuted (${tokens.palette.textMuted.toLowerCase()})`);
    expect(l).toContain('ACTIVA');
    expect(l).toContain('INACTIVAS');
  });
  it('pestañas con línea inferior (radio chico)', () => {
    const l = lines(4).join('\n');
    expect(l).toContain('línea inferior');
    expect(l).toContain(`text (${tokens.palette.text.toLowerCase()})`);
  });
  it('encabezado con primary, surfaceAlt, border y accent', () => {
    const h = lines(8).find((x) => x.startsWith('- Encabezado'))!;
    for (const k of ['primary', 'surfaceAlt', 'border', 'accent']) expect(h).toContain(k);
    expect(h).toContain(tokens.palette.surfaceAlt.toLowerCase());
  });
  it('una línea por componente y solo los que se usan', () => {
    expect(lines(8)).toHaveLength(1 + 3);
    expect(lines(8, { tabs: false, sidebar: false, header: false })).toEqual([]);
    expect(lines(8, { tabs: true, sidebar: false, header: false })).toHaveLength(2);
  });
  it('aparece dentro del .md (antes de la sección 3) solo si hay esos componentes', () => {
    const d = createEmptyDocument('es');
    d.pages[0].elements = [comp('h', 'header', 24, 24, { label: 'Título' }), comp('t', 'tabs', 24, 100, { props: { items: 'A,B' } })];
    const t = md(d);
    expect(t.indexOf('### Pestañas, menú y encabezado')).toBeGreaterThan(t.indexOf('## 2. '));
    expect(t.indexOf('### Pestañas, menú y encabezado')).toBeLessThan(t.indexOf('## 3. '));
    expect(t).not.toContain('- Menú lateral:');
    const d2 = createEmptyDocument('es');
    d2.pages[0].elements = [comp('k', 'kpi', 24, 24)];
    expect(md(d2)).not.toContain('Pestañas, menú y encabezado');
  });
  it('inglés', () => {
    const l = lines(14, { tabs: true, sidebar: false, header: true }, 'en').join('\n');
    expect(l).toContain('### Tabs, menu and header');
    expect(l).toContain('ACTIVE');
    expect(l).toContain('Header: bar with the title');
  });
});

describe('textos nuevos T21', () => {
  it('ES y EN con las mismas claves y {parámetros}', () => {
    expect(Object.keys(dataTexts.en).sort()).toEqual(Object.keys(dataTexts.es).sort());
    const vars = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
    for (const k of Object.keys(dataTexts.es)) expect(vars(dataTexts.en[k]), k).toBe(vars(dataTexts.es[k]));
  });
});
