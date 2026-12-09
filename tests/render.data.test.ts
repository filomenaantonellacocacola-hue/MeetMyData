import { describe, it, expect } from 'vitest';
import type { ComponentElement, DataBinding, DataSource, DataSnapshot } from '../src/types/document';
import { getStyle } from '../src/styles/catalog';
import { buildCtx } from '../src/render/theme';
import {
  dataViewOf, extent, levelsFromView, niceScale, progressOf, sampleIndexes, seriesOf,
} from '../src/render/dataView';
import {
  BarData, DropdownData, FunnelData, GaugeData, HeatData, KpiData, LineData, PieData, ProgressData, ScatterData, SparkData, TableData, dateRangeText, distinctOptions,
} from '../src/render/charts/dataCharts';
import { activeOf } from '../src/render/charts/controls';
import { COMPONENT_TYPES } from '../src/types/document';

const tokens = getStyle('saas-limpio')!;
const src: DataSource[] = [
  {
    id: 'v', name: 'Ventas', kind: 'excel', connection: '', note: '',
    fields: [
      { name: 'fecha', type: 'date', format: 'dd/mm/yyyy' },
      { name: 'region', type: 'category' },
      { name: 'importe', type: 'currency', format: '$#,##0.00', unit: 'MXN' },
      { name: 'monto', type: 'number', format: '#.##0,00' },
      { name: 'pct', type: 'percent', format: '0.0%' },
    ],
  },
];
const snap = (columns: string[], rows: DataSnapshot['rows'], extra: Partial<DataSnapshot> = {}): DataSnapshot => ({ columns, rows, computedAt: 'x', synthetic: true, ...extra });
const el = (componentType: ComponentElement['componentType'], data?: DataBinding, over: Partial<ComponentElement> = {}): ComponentElement => ({
  id: 'e1', kind: 'component', componentType, x: 0, y: 0, width: 420, height: 300, rotation: 0, label: 'T', note: '', style: {}, props: {}, ...(data ? { data } : {}), ...over,
}) as ComponentElement;
const bind = (over: Partial<DataBinding>): DataBinding => ({ sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }], dimensions: [], ...over });
const ctxOf = (e: ComponentElement, lang: 'es' | 'en' = 'es') => buildCtx(e, tokens, lang);
const box = { x: 12, y: 12, w: 396, h: 276 };
const view = (e: ComponentElement, lang: 'es' | 'en' = 'es') => dataViewOf(e, src, lang)!;

describe('vista de datos (formato por columna)', () => {
  it('KPI: valor con el formato de moneda de la columna, en el idioma del documento', () => {
    const e = el('kpi', bind({ snapshot: snap(['Ventas'], [[18402117.4]]) }));
    const v = view(e);
    expect(v.fmt(0, 18402117.4)).toBe('$18,402,117.40');
    const out = KpiData({ ctx: ctxOf(e), box, view: v }) as { props: { ctx: { props: Record<string, unknown> } } };
    expect(out.props.ctx.props.value).toBe('$18,402,117.40');
    expect(out.props.ctx.props.sparkline).toBe(false);
    expect(out.props.ctx.props.delta).toBe('');
  });
  it('conteo = entero; promedio de entero = decimales; formato de la medida manda; coma decimal', () => {
    const e = el('table', bind({ measures: [{ field: 'monto', agg: 'count' }, { field: 'monto', agg: 'sum' }, { field: 'importe', agg: 'sum', format: '0.0%' }], dimensions: ['region'], snapshot: snap(['region', 'n', 'm', 'p'], [['A', 2111, 1234567.891, 0.153]]) }));
    const v = view(e);
    expect(v.fmt(1, 2111)).toBe('2.111');
    expect(v.fmt(2, 1234567.891)).toBe('1.234.567,89');
    expect(v.fmt(3, 0.153)).toBe('15.3%');
    expect(v.compact(2, 48871923)).toBe('48,9M');
  });
  it('periodos agrupados salen en el idioma del documento', () => {
    const e = el('chart-line', bind({ dimensions: ['fecha'], timeGrain: 'month', snapshot: snap(['fecha', 'V'], [['2025-07', 1], ['2025-08', 2]]) }));
    expect(view(e, 'es').fmt(0, '2025-07')).toBe('jul 2025');
    expect(dataViewOf(e, src, 'en')!.fmt(0, '2025-07')).toBe('Jul 2025');
  });
  it('sin snapshot no hay vista; la vista se memoiza por enlace/fuentes/idioma', () => {
    expect(dataViewOf(el('kpi', bind({})), src, 'es')).toBeNull();
    expect(dataViewOf(el('kpi'), src, 'es')).toBeNull();
    const e = el('kpi', bind({ snapshot: snap(['V'], [[1]]) }));
    expect(dataViewOf(e, src, 'es')).toBe(dataViewOf(e, src, 'es'));
    expect(dataViewOf(e, src, 'en')).not.toBe(dataViewOf(e, src, 'es'));
    expect(dataViewOf(e, [...src], 'es')).not.toBe(dataViewOf(e, src, 'es'));
  });
  it('fuente borrada: se dibuja igual (números con formato por omisión)', () => {
    const e = el('kpi', bind({ sourceId: 'zzz', snapshot: snap(['V'], [[1234.5]]) }));
    expect(dataViewOf(e, [], 'es')!.fmt(0, 1234.5)).toBe('1,234.50');
    expect(dataViewOf(e, [], 'es')!.fmt(0, 12)).toBe('12');
  });
});

describe('escalas y series', () => {
  it('niceScale: marcas redondas, siempre min < max', () => {
    expect(niceScale(0, 48871923, 5)).toMatchObject({ min: 0 });
    expect(niceScale(0, 48871923, 5).ticks.length).toBeGreaterThan(2);
    for (const [a, b] of [[0, 0], [5, 5], [-3, -3], [NaN, NaN], [0, 1e-9], [-10, 10], [1e12, 1e12 + 1]] as const) {
      const s = niceScale(a, b);
      expect(s.max, `${a},${b}`).toBeGreaterThan(s.min);
      expect(s.ticks.length).toBeGreaterThanOrEqual(2);
    }
    expect(niceScale(0, 97, 4).max).toBe(100);
  });
  it('extent ignora NaN y vacío', () => {
    expect(extent([[1, NaN, 5], [3]])).toEqual([1, 5]);
    expect(extent([[]])).toEqual([0, 1]);
    expect(extent([[NaN]])).toEqual([0, 1]);
  });
  it('sampleIndexes conserva primero y último', () => {
    const idx = sampleIndexes(1000, 50);
    expect(idx[0]).toBe(0);
    expect(idx[idx.length - 1]).toBe(999);
    expect(idx.length).toBeLessThanOrEqual(50);
    expect(sampleIndexes(3, 50)).toEqual([0, 1, 2]);
    expect(sampleIndexes(0, 50)).toEqual([]);
  });
  it('seriesOf: 1 dimensión, 2 dimensiones y sin dimensión', () => {
    const one = view(el('chart-bar', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['A', 1], ['B', 2]]) })));
    expect(seriesOf(one)).toMatchObject({ cats: ['A', 'B'], values: [[1, 2]] });
    const two = view(el('chart-bar', bind({ dimensions: ['region', 'fecha'], snapshot: snap(['region', 'fecha', 'V'], [['A', 'x', 1], ['A', 'y', 2], ['B', 'x', 3]]) })));
    const sd = seriesOf(two)!;
    expect(sd.cats).toEqual(['A', 'B']);
    expect(sd.names).toEqual(['x', 'y']);
    expect(sd.values[0]).toEqual([1, 3]);
    expect(sd.values[1][0]).toBe(2);
    expect(Number.isNaN(sd.values[1][1])).toBe(true);
    const none = view(el('chart-bar', bind({ measures: [{ field: 'importe', agg: 'sum' }, { field: 'monto', agg: 'sum' }], snapshot: snap(['a', 'b'], [[1, 2]]) })));
    expect(seriesOf(none)!.cats).toEqual(['a', 'b']);
  });
  it('progressOf: porcentaje, meta de 2 medidas, valor absoluto', () => {
    const p = view(el('chart-gauge', bind({ measures: [{ field: 'pct', agg: 'avg' }], snapshot: snap(['P'], [[0.72]]) })));
    expect(progressOf(p)).toMatchObject({ p: 0.72 });
    const m = view(el('chart-gauge', bind({ measures: [{ field: 'importe', agg: 'sum' }, { field: 'importe', agg: 'max' }], snapshot: snap(['a', 'b'], [[50, 200]]) })));
    expect(progressOf(m)).toMatchObject({ p: 0.25, max: 200 });
    const a = view(el('chart-gauge', bind({ snapshot: snap(['a'], [[70]]) })));
    expect(progressOf(a)!.p).toBeGreaterThan(0);
    expect(progressOf(a)!.p).toBeLessThanOrEqual(1);
    expect(progressOf(view(el('chart-gauge', bind({ snapshot: snap(['a'], []) }))))).toBeNull();
    expect(progressOf(view(el('chart-gauge', bind({ snapshot: snap(['a'], [[null]]) }))))).toBeNull();
  });
  it('levelsFromView: niveles 0..4', () => {
    const v = view(el('chart-map', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['A', 1], ['B', 50], ['C', 100]]) })));
    const l = levelsFromView(v, 10);
    expect(l).toHaveLength(10);
    expect(Math.min(...l)).toBe(0);
    expect(Math.max(...l)).toBeLessThanOrEqual(4);
    expect(levelsFromView(view(el('chart-map', bind({ snapshot: snap(['a'], []) }))), 3)).toEqual([0, 0, 0]);
  });
  it('opciones de filtro = valores distintos de la primera dimensión; rango de fechas', () => {
    const f = view(el('filter-dropdown', bind({ measures: [], dimensions: ['region'], snapshot: snap(['region'], [['A'], ['B'], ['A'], [null], ['C']]) })));
    expect(distinctOptions(f)).toEqual(['A', 'B', 'C']);
    const d = view(el('filter-date', bind({ measures: [], dimensions: ['fecha'], snapshot: snap(['fecha'], [['2026-03-01'], ['2026-01-15'], ['2026-02-02']]) })));
    expect(dateRangeText(d)).toBe('15/01/2026 – 01/03/2026');
  });
  it('active de Pestañas / Menú lateral: índice válido o la primera', () => {
    const t = (active: unknown) => ctxOf(el('tabs', undefined, { props: { items: 'A, B, C', active: active as number } }));
    expect(activeOf(t(2), 3)).toBe(2);
    expect(activeOf(t('1'), 3)).toBe(1);
    expect(activeOf(t(7), 3)).toBe(0);
    expect(activeOf(t(-1), 3)).toBe(0);
    expect(activeOf(t(undefined), 3)).toBe(0);
    expect(activeOf(t('x'), 3)).toBe(0);
  });
});

// ---- no truena con casos raros: se llama a cada molde como función y se mira que devuelva árbol ----
const RENDER: Record<string, (p: { ctx: ReturnType<typeof ctxOf>; box: typeof box; view: ReturnType<typeof view> }) => unknown> = {
  'chart-bar': (p) => BarData(p),
  'chart-column-stacked': (p) => BarData({ ...p, stacked: true }),
  'chart-line': (p) => LineData(p),
  'chart-area': (p) => LineData({ ...p, area: true }),
  'chart-scatter': (p) => ScatterData(p),
  'chart-pie': (p) => PieData(p),
  'chart-donut': (p) => PieData({ ...p, donut: true }),
  'chart-funnel': (p) => FunnelData(p),
  'chart-heatmap': (p) => HeatData(p),
  sparkline: (p) => SparkData({ ...p, color: '#000' }),
  'chart-gauge': (p) => GaugeData(p),
  'chart-progress': (p) => ProgressData(p),
  kpi: (p) => KpiData(p),
  table: (p) => TableData(p),
};

const CASES: [string, DataBinding][] = [
  ['sin columnas', bind({ measures: [], dimensions: [], snapshot: snap([], []) })],
  ['sin filas', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], []) })],
  ['1 fila', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['A', 5]]) })],
  ['nulls', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [[null, null], ['B', null], [null, 3]]) })],
  ['filas cortas', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['A'], [], ['B', 2, 99]]) })],
  ['ceros y negativos', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['A', 0], ['B', -5], ['C', 0]]) })],
  ['valores enormes', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['A', 1e15], ['B', 1e-9]]) })],
  ['todos NaN/Infinity', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['A', NaN], ['B', Infinity]]) })],
  ['2 dimensiones', bind({ dimensions: ['region', 'fecha'], snapshot: snap(['region', 'fecha', 'V'], [['A', '2026-01', 1], ['A', '2026-02', 2], ['B', '2026-01', 3]]) })],
  ['200 filas', bind({ dimensions: ['fecha'], timeGrain: 'day', snapshot: snap(['fecha', 'V'], Array.from({ length: 200 }, (_, i) => [`2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`, Math.sin(i / 7) * 1000 + 2000])) })],
  ['texto largo', bind({ dimensions: ['region'], snapshot: snap(['region', 'V'], [['x'.repeat(300), 1], ['y'.repeat(200), 2]]) })],
  ['columnas de más', bind({ dimensions: ['region'], snapshot: snap(Array.from({ length: 30 }, (_, i) => 'c' + i), [Array.from({ length: 30 }, (_, i) => i)]) })],
];

describe('render con snapshot: nunca truena', () => {
  const sizes: [number, number][] = [[420, 300], [60, 40], [20, 20], [1000, 60], [90, 500]];
  for (const [name, b] of CASES) {
    it(name, () => {
      for (const [type, fn] of Object.entries(RENDER)) {
        for (const [w, h] of sizes) {
          const e = el(type as ComponentElement['componentType'], b, { width: w, height: h });
          const v = view(e);
          const bx = { x: 4, y: 4, w: Math.max(1, w - 8), h: Math.max(1, h - 8) };
          expect(() => fn({ ctx: ctxOf(e), box: bx, view: v }), `${type} ${w}×${h}`).not.toThrow();
        }
      }
      const f = el('filter-dropdown', { ...b, measures: [] });
      expect(() => DropdownData({ ctx: ctxOf(f), view: view(f) })).not.toThrow();
    });
  }
  it('en inglés también', () => {
    for (const [, b] of CASES.slice(0, 4)) for (const [type, fn] of Object.entries(RENDER)) {
      const e = el(type as ComponentElement['componentType'], b);
      expect(() => fn({ ctx: ctxOf(e, 'en'), box, view: view(e, 'en') })).not.toThrow();
    }
  });
  it('todos los tipos de molde de datos están cubiertos', () => {
    const covered = new Set([...Object.keys(RENDER), 'chart-map', 'filter-dropdown', 'filter-date']);
    for (const t of COMPONENT_TYPES) if (/^(chart|kpi|table|sparkline|filter)/.test(t)) expect(covered.has(t), t).toBe(true);
  });
});

describe('rendimiento', () => {
  it('15 moldes con 200 filas: la vista se calcula una vez y el redibujo es barato', () => {
    const rows = Array.from({ length: 200 }, (_, i) => [`2026-01-${String((i % 28) + 1).padStart(2, '0')}`, i * 10.5]);
    const els = Array.from({ length: 15 }, (_, i) => el(i % 2 ? 'chart-line' : 'chart-bar', bind({ dimensions: ['fecha'], snapshot: snap(['fecha', 'V'], rows) }), { id: 'p' + i }));
    const t0 = performance.now();
    for (const e of els) view(e);
    const first = performance.now() - t0;
    const t1 = performance.now();
    for (let k = 0; k < 20; k++) for (const e of els) view(e); // 20 "arrastres": todo desde caché
    const cached = performance.now() - t1;
    expect(els.every((e) => view(e) === view(e))).toBe(true);
    expect(cached).toBeLessThan(Math.max(30, first));
    const t2 = performance.now();
    for (const e of els) (e.componentType === 'chart-line' ? LineData : BarData)({ ctx: ctxOf(e), box, view: view(e) });
    expect(performance.now() - t2).toBeLessThan(400);
  });
});
