// T20 · app y HTML formatean IGUAL: para cada celda de los datos reales, el texto del HTML (fmtCell con los metadatos de la columna)
// == el texto que dibuja la app (src/export/format.ts con el DataField y el formato de la medida que quedan en el .mmd).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DataField } from '../src/types/document';
import { formatValue } from '../src/export/format';
import { bindData, dataSourceFor, measureMetas, openSource } from '../mcp/src/binding';
import { findColumn } from '../mcp/src/data/query';
import { isDateType } from '../mcp/src/data/types';
import { fmtCell } from '../mcp/src/html/fmt';
import type { ColFmt } from '../mcp/src/html/model';
import { createDashboard } from '../mcp/src/dashboard';
import { makeEnv } from '../mcp/src/env';

const FIX = path.resolve(__dirname, '..', 'mcp', 'fixtures');

interface Q {
  measures: { field: string; agg: 'sum' | 'avg' | 'count' | 'count-distinct' | 'min' | 'max'; label?: string; format?: string }[];
  dimensions?: string[];
  timeGrain?: 'day' | 'month' | 'quarter' | 'year';
}

function compare(file: string, qs: Q[], lang: 'es' | 'en' = 'es'): { total: number; diffs: string[] } {
  const src = openSource({ id: 's', path: path.join(FIX, file) }, FIX, lang);
  const ds = dataSourceFor(src, lang);
  const fields = new Map<string, DataField>(ds.fields.map((f) => [f.name, f]));
  const diffs: string[] = [];
  let total = 0;
  for (const q of qs) {
    const b = bindData(src, { sourceId: 's', ...q });
    const dims = q.dimensions ?? [];
    const metas = measureMetas(src.table, q.measures);
    const fm: ColFmt[] = [
      ...dims.map((d): ColFmt => {
        const col = src.table.columns[findColumn(src.table, d)];
        return { role: 'dim', meta: col, grain: isDateType(col.type) ? q.timeGrain : undefined };
      }),
      ...metas.map((meta): ColFmt => ({ role: 'measure', meta })),
    ];
    const bm = b.binding.measures;
    for (const row of b.real.rows) {
      row.forEach((v, i) => {
        total++;
        const isDim = i < dims.length;
        const m = isDim ? undefined : bm[i - dims.length];
        const field = isDim ? fields.get(src.table.columns[findColumn(src.table, dims[i])].name) : m ? (m.field === '*' ? undefined : fields.get(src.table.columns[findColumn(src.table, m.field)].name)) : undefined;
        const app = formatValue(v, field, { lang, format: m?.format, agg: m?.agg, grain: isDim ? q.timeGrain : undefined });
        const html = fmtCell(v, fm[i], lang);
        if (app !== html) diffs.push(`${file} ${dims.join('/')}:${q.measures.map((x) => x.agg + '(' + x.field + ')').join(',')} col ${i}: app «${app}» ≠ html «${html}» (valor ${String(v)})`);
      });
    }
  }
  return { total, diffs };
}

describe('app y HTML formatean igual (src/export/format.ts)', () => {
  it('ventas: moneda $#,##0.00, %, enteros, fechas dd/mm/yyyy, periodos, conteos, promedios', () => {
    const r = compare('ventas.csv', [
      { measures: [{ field: 'importe', agg: 'sum' }] },
      { measures: [{ field: 'importe', agg: 'avg' }, { field: 'unidades', agg: 'avg' }, { field: 'descuento', agg: 'avg' }] },
      { measures: [{ field: 'unidades', agg: 'sum' }, { field: '*', agg: 'count' }, { field: 'cliente', agg: 'count-distinct' }] },
      { measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'month' },
      { measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'quarter' },
      { measures: [{ field: 'importe', agg: 'max' }, { field: 'importe', agg: 'min' }], dimensions: ['región'] },
      { measures: [{ field: 'importe', agg: 'sum', format: '$#,##0' }, { field: 'descuento', agg: 'avg', format: '0.0%' }], dimensions: ['canal'] },
      { measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'year' },
      { measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'day' },
    ]);
    expect(r.total).toBeGreaterThan(300);
    expect(r.diffs.slice(0, 8)).toEqual([]);
  });

  it('gastos del Lead (coma decimal, punto de miles): moneda sugerida, conteos con la convención de los datos', () => {
    const r = compare('lead/gastos.csv', [
      { measures: [{ field: 'Monto', agg: 'sum' }] },
      { measures: [{ field: 'Monto', agg: 'avg' }, { field: '*', agg: 'count' }] },
      { measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Fecha'], timeGrain: 'month' },
      { measures: [{ field: 'Monto', agg: 'sum', label: 'Gasto' }, { field: 'Proveedor', agg: 'count-distinct' }], dimensions: ['Área'] },
    ]);
    expect(r.total).toBeGreaterThan(30);
    expect(r.diffs.slice(0, 8)).toEqual([]);
  });

  it('Excel con título (importe sin símbolo, 2 decimales) en español y en inglés', () => {
    for (const lang of ['es', 'en'] as const) {
      const r = compare('reporte-con-titulo.xlsx', [
        { measures: [{ field: 'Monto', agg: 'sum' }] },
        { measures: [{ field: 'Monto', agg: 'avg' }, { field: 'Unidades', agg: 'sum' }], dimensions: ['Sucursal'] },
        { measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Fecha'], timeGrain: 'month' },
      ], lang);
      expect(r.diffs.slice(0, 8), lang).toEqual([]);
    }
  });

  it('el .mmd lleva el conteo con la convención de los datos (1.500 y no 1,500) para que la app lo dibuje igual', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-t20f-'));
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(path.join(FIX, 'lead', 'gastos.csv'), path.join(dir, 'datos', 'g.csv'));
    const r = createDashboard(makeEnv({ cwd: dir, home: null }), { name: 'G', sources: [{ id: 'g', path: 'datos/g.csv' }], pages: [{ name: 'P', elements: [{ type: 'kpi', title: 'Facturas', data: { sourceId: 'g', measures: [{ field: '*', agg: 'count' }] } }] }] });
    const doc = JSON.parse(fs.readFileSync(r.mmdPath, 'utf8'));
    const m = doc.pages[0].elements[0].data.measures[0];
    expect(m.format).toBe('#.##0');
    expect(formatValue(1501, undefined, { format: m.format })).toBe('1.501');
  });
});

describe('props de ejemplo coherentes con los datos falsos (lo que lee el .md y dibuja la app)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-t20p-'));
  fs.mkdirSync(path.join(dir, 'datos'));
  fs.copyFileSync(path.join(FIX, 'ventas.csv'), path.join(dir, 'datos', 'v.csv'));
  const r = createDashboard(makeEnv({ cwd: dir, home: null }), {
    name: 'P',
    sources: [{ id: 'v', path: 'datos/v.csv' }],
    pages: [
      {
        name: 'Uno',
        elements: [
          { type: 'kpi', title: 'Sin comparar', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }] } },
          { type: 'kpi', title: 'Comparado', data: { sourceId: 'v', calc: 'variación vs. mes anterior', measures: [{ field: 'importe', agg: 'sum' }] } },
          { type: 'chart-gauge', title: 'Medidor', data: { sourceId: 'v', measures: [{ field: 'descuento', agg: 'avg' }] } },
          { type: 'chart-progress', title: 'Avance', data: { sourceId: 'v', measures: [{ field: 'unidades', agg: 'avg' }, { field: 'unidades', agg: 'max' }] } },
          { type: 'filter-date', title: 'Periodo', data: { sourceId: 'v', measures: [], dimensions: ['fecha'] } },
        ],
      },
    ],
  });
  const els = JSON.parse(fs.readFileSync(r.mmdPath, 'utf8')).pages[0].elements;
  const by = (label: string) => els.find((e: { label: string }) => e.label === label);

  it('KPI: sin "vs. periodo anterior" no hay variación inventada; con él, una variación falsa coherente (±15 %)', () => {
    expect(by('Sin comparar').props.delta).toBe('');
    const d = by('Comparado').props.delta as string;
    expect(d).toMatch(/^[+-]\d+\.\d%$/);
    expect(Math.abs(parseFloat(d))).toBeLessThanOrEqual(15);
    expect(['up', 'down', 'flat']).toContain(by('Comparado').props.deltaDirection);
  });

  it('velocímetro y avance: el porcentaje sale de los datos falsos, no de un número al azar', () => {
    const g = by('Medidor');
    const pct = Math.round((g.data.snapshot.rows[0][0] as number) * 100);
    expect(g.props.progress).toBe(pct);
    expect(g.props.value).toBe(`${pct}%`);
    const a = by('Avance');
    const [v, goal] = a.data.snapshot.rows[0] as number[];
    expect(a.props.progress).toBe(Math.round((v / goal) * 100));
  });

  it('filtro de fechas: el rango es el de los datos (las fechas son estructura), con el formato de la columna', () => {
    expect(by('Periodo').props.value).toBe('02/01/2025 – 30/06/2026');
  });
});
