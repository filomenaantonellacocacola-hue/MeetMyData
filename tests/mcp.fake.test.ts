// T20 · datos falsos de series: total entre 0.6× y 1.6× el real; series en el tiempo = caminata aleatoria suave
// (±15 % entre puntos, entre 50 % y 160 % del promedio), sin copiar la forma real; partes = total; sin valores reales.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bindData, openSource, type Source } from '../mcp/src/binding';
import { createDashboard } from '../mcp/src/dashboard';
import { makeEnv } from '../mcp/src/env';
import { smoothWalk } from '../mcp/src/data/fake';
import { runQuery } from '../mcp/src/data/query';

const FIX = path.resolve(__dirname, '..', 'mcp', 'fixtures');
const open = (f: string): Source => openSource({ id: 's', path: path.join(FIX, f) }, FIX);

interface Case {
  name: string;
  file: string;
  value: string;
  date: string;
  cat: string;
}
const CASES: Case[] = [
  { name: 'gastos (Lead)', file: 'lead/gastos.csv', value: 'Monto', date: 'Fecha', cat: 'Área' },
  { name: 'ventas', file: 'ventas.csv', value: 'importe', date: 'fecha', cat: 'región' },
];

const sumSeries = (src: Source, c: Case, side: 'real' | 'fake', grain: 'month' | 'quarter' = 'month') => {
  const b = bindData(src, { sourceId: 's', measures: [{ field: c.value, agg: 'sum' }], dimensions: [c.date], timeGrain: grain });
  const rows = side === 'real' ? b.real.rows : b.binding.snapshot!.rows;
  return rows.map((r) => r[1] as number);
};
const total = (src: Source, c: Case, side: 'real' | 'fake') => {
  const b = bindData(src, { sourceId: 's', measures: [{ field: c.value, agg: 'sum' }] });
  return (side === 'real' ? b.real.rows : b.binding.snapshot!.rows)[0][0] as number;
};

describe('smoothWalk', () => {
  it('±12 % por paso, entre 50 % y 160 % del promedio (que vale 1), determinista', () => {
    for (const len of [2, 3, 6, 12, 18, 24, 36, 60]) {
      for (const seed of ['a', 'gastos|Monto', 'ventas|importe', 'x'.repeat(5) + len]) {
        const w = smoothWalk(len, seed);
        expect(w).toHaveLength(len);
        expect(w.reduce((a, b) => a + b, 0) / len).toBeCloseTo(1, 6);
        expect(Math.min(...w)).toBeGreaterThanOrEqual(0.5);
        expect(Math.max(...w)).toBeLessThanOrEqual(1.6);
        for (let i = 1; i < len; i++) expect(Math.abs(w[i] / w[i - 1] - 1)).toBeLessThanOrEqual(0.12 + 1e-9);
        expect(smoothWalk(len, seed)).toEqual(w);
      }
    }
  });
});

for (const c of CASES) {
  describe(`datos falsos de series · ${c.name}`, () => {
    const src = open(c.file);

    it('el total falso está entre 0.6× y 1.6× el real, y no es igual', () => {
      const r = total(src, c, 'real');
      const f = total(src, c, 'fake');
      expect(f / r).toBeGreaterThanOrEqual(0.6);
      expect(f / r).toBeLessThanOrEqual(1.6);
      expect(Math.abs(f / r - 1)).toBeGreaterThan(0.05);
    });

    it('la serie mensual falsa no cae ni sube más de 15 % entre puntos consecutivos y se queda entre 50 % y 160 % de su promedio', () => {
      const f = sumSeries(src, c, 'fake');
      expect(f.length).toBeGreaterThanOrEqual(12);
      for (let i = 1; i < f.length; i++) expect(Math.abs(f[i] / f[i - 1] - 1), `punto ${i}: ${f[i - 1]} → ${f[i]}`).toBeLessThanOrEqual(0.15);
      const mean = f.reduce((a, b) => a + b, 0) / f.length;
      expect(Math.min(...f) / mean).toBeGreaterThanOrEqual(0.5);
      expect(Math.max(...f) / mean).toBeLessThanOrEqual(1.6);
    });

    it('las partes suman el total (meses = total; categorías = total)', () => {
      const f = sumSeries(src, c, 'fake');
      const t = total(src, c, 'fake');
      expect(f.reduce((a, b) => a + b, 0)).toBeCloseTo(t, -1);
      const bc = bindData(src, { sourceId: 's', measures: [{ field: c.value, agg: 'sum' }], dimensions: [c.cat] }).binding.snapshot!.rows;
      expect(bc.reduce((a, r) => a + (r[1] as number), 0)).toBeCloseTo(t, -1);
    });

    it('no copia la forma real: la serie falsa no es proporcional a la real', () => {
      const r = sumSeries(src, c, 'real');
      const f = sumSeries(src, c, 'fake');
      expect(f).toHaveLength(r.length);
      const ratios = r.map((v, i) => f[i] / v);
      const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
      const sd = Math.sqrt(ratios.reduce((a, b) => a + (b - mean) ** 2, 0) / ratios.length);
      expect(sd / mean).toBeGreaterThan(0.05); // un escalado exacto tendría cociente constante
      // y ningún valor falso coincide con uno real
      const rs = new Set(r.map((v) => Math.round(v)));
      expect(f.some((v) => rs.has(Math.round(v)))).toBe(false);
    });

    it('el trimestre y el conteo mensual también son razonables', () => {
      const q = sumSeries(src, c, 'fake', 'quarter');
      for (let i = 1; i < q.length; i++) expect(Math.abs(q[i] / q[i - 1] - 1)).toBeLessThanOrEqual(0.3);
      const cnt = bindData(src, { sourceId: 's', measures: [{ field: '*', agg: 'count' }], dimensions: [c.date], timeGrain: 'month' }).binding.snapshot!.rows.map((x) => x[1] as number);
      for (let i = 1; i < cnt.length; i++) expect(Math.abs(cnt[i] / cnt[i - 1] - 1)).toBeLessThanOrEqual(0.15);
    });

    it('es estable: mismo archivo ⇒ mismos falsos', () => {
      const again = open(c.file);
      expect(sumSeries(again, c, 'fake')).toEqual(sumSeries(src, c, 'fake'));
    });

    it('la tabla falsa conserva los meses (estructura) y los formatos', () => {
      const r = bindData(src, { sourceId: 's', measures: [{ field: c.value, agg: 'sum' }], dimensions: [c.date], timeGrain: 'month' });
      expect(r.binding.snapshot!.rows.map((x) => x[0])).toEqual(r.real.rows.map((x) => x[0]));
      const dec = src.table.columns.find((x) => x.name === c.value)!.decimals;
      for (const row of runQuery(src.fake.table, { measures: [], dimensions: [c.value] }).rows.slice(0, 50)) {
        const s = String(row[0]);
        expect((s.split('.')[1] ?? '').length).toBeLessThanOrEqual(dec);
      }
    });
  });
}

describe('datos falsos de series · privacidad con el .mmd completo (gastos del Lead)', () => {
  it('ningún total, mes ni área real aparece en el .mmd; la serie falsa del KPI/gráfica cumple la regla', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-t20-'));
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(path.join(FIX, 'lead', 'gastos.csv'), path.join(dir, 'datos', 'gastos.csv'));
    const env = makeEnv({ cwd: dir, home: null });
    const r = createDashboard(env, {
      name: 'Gastos',
      sources: [{ id: 'g', path: 'datos/gastos.csv' }],
      pages: [{ name: 'Uno', elements: [{ type: 'kpi', title: 'Total', width: 3, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }] } }, { type: 'chart-line', title: 'Gasto por mes', width: 9, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Fecha'], timeGrain: 'month' } }, { type: 'chart-bar', title: 'Por área', width: 6, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Área'] } }] }],
    });
    const mmd = fs.readFileSync(r.mmdPath, 'utf8');
    const doc = JSON.parse(mmd);
    const els = doc.pages[0].elements;
    const serie = els[1].data.snapshot.rows.map((x: (string | number)[]) => x[1] as number);
    for (let i = 1; i < serie.length; i++) expect(Math.abs(serie[i] / serie[i - 1] - 1)).toBeLessThanOrEqual(0.15);
    const real = 109185031.3;
    const ft = els[0].data.snapshot.rows[0][0] as number;
    expect(ft / real).toBeGreaterThanOrEqual(0.6);
    expect(ft / real).toBeLessThanOrEqual(1.6);
    for (const lit of ['109185031', '109,185,031', '109.185.031', 'Tecnología', 'Logística Norte', 'Marketing Digital', 'Finanzas Corporativas', '34159934', '34.159.934']) expect(mmd, lit).not.toContain(lit);
  });
});
