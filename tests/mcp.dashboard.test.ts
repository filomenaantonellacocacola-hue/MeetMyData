// T15 · create_dashboard / rebuild / set_element_data / validate / estilos / rutas peligrosas del MCP.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDashboard, rebuildDashboard, setElementData, validateProject, sidecarPath, type DashboardSpec } from '../mcp/src/dashboard';
import { findHome, makeEnv, type Env } from '../mcp/src/env';
import { createStyleTool, getStyleTool, installStyleTool, listStylesTool } from '../mcp/src/styles';
import { listComponents } from '../mcp/src/components';
import { UserError } from '../mcp/src/errors';
import { parseProject } from '../src/export/project';
import { AGGREGATIONS, COMPONENT_TYPES, type DashElement, type MMDDocument } from '../src/types/document';
import { AGG_NAMES } from '../mcp/src/server';
import { useDocStore } from '../src/store/doc';

const FIX = path.resolve(__dirname, '../mcp/fixtures');

// ---- datos reales (cálculo independiente sobre el texto del CSV) ------------------------------------
interface Row { fecha: string; region: string; producto: string; canal: string; unidades: number; importe: number; descuento: number; cliente: string }
const R: Row[] = fs
  .readFileSync(path.join(FIX, 'ventas.csv'), 'utf8')
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .filter(Boolean)
  .slice(1)
  .map((l) => {
    const m = /^([^,]*),([^,]*),([^,]*),([^,]*),(\d+),"\$([\d,.]+)",(\d+)%,(.*)$/.exec(l)!;
    const [d, mo, y] = m[1].split('/');
    return { fecha: `${y}-${mo}-${d}`, region: m[2], producto: m[3], canal: m[4], unidades: Number(m[5]), importe: Number(m[6].replace(/,/g, '')), descuento: Number(m[7]) / 100, cliente: m[8] };
  });
const sumBy = <K extends keyof Row>(key: K, f: (r: Row) => number) => {
  const m = new Map<string, number>();
  for (const r of R) m.set(String(r[key]), (m.get(String(r[key])) ?? 0) + f(r));
  return m;
};
const TOTAL = R.reduce((a, r) => a + r.importe, 0);

let tmpRoot = '';
let n = 0;
function work(opts: { home?: boolean } = {}): { env: Env; cwd: string; home: string | null } {
  if (!tmpRoot) tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-mcp-'));
  const cwd = path.join(tmpRoot, `w${++n}`);
  fs.mkdirSync(path.join(cwd, 'datos'), { recursive: true });
  for (const f of ['ventas.csv', 'ventas.xlsx', 'ventas.json']) fs.copyFileSync(path.join(FIX, f), path.join(cwd, 'datos', f));
  let home: string | null = null;
  if (opts.home) {
    home = path.join(tmpRoot, `home${n}`);
    fs.mkdirSync(home, { recursive: true });
  }
  return { env: makeEnv({ cwd, home }), cwd, home };
}

const sum = (f: string, extra: object = {}) => ({ sourceId: 'v', measures: [{ field: f, agg: 'sum' as const }], ...extra });
function baseSpec(extra: Partial<DashboardSpec> = {}): DashboardSpec {
  return {
    name: 'Ventas 2026',
    description: 'Seguimiento para dirección comercial',
    style: { baseStyleId: 'corporativo-azul-marino' },
    nav: 'tabs',
    header: true,
    sources: [{ id: 'v', path: 'datos/ventas.csv', name: 'Ventas' }],
    pages: [
      {
        name: 'Resumen',
        note: 'Vista general',
        elements: [
          { type: 'kpi', title: 'Ventas del periodo', width: 3, data: sum('importe') },
          { type: 'kpi', title: 'Unidades vendidas', width: 3, data: sum('unidades') },
          { type: 'kpi', title: 'Clientes activos', width: 3, data: { sourceId: 'v', measures: [{ field: 'cliente', agg: 'count-distinct' }] } },
          { type: 'kpi', title: 'Descuento promedio', width: 3, data: { sourceId: 'v', measures: [{ field: 'descuento', agg: 'avg' }] } },
          { type: 'chart-line', title: 'Ventas por mes', width: 8, data: sum('importe', { dimensions: ['fecha'], timeGrain: 'month' }) },
          { type: 'chart-donut', title: 'Ventas por canal', width: 4, data: sum('importe', { dimensions: ['canal'] }) },
          { type: 'chart-bar', title: 'Ventas por región', width: 6, data: sum('importe', { dimensions: ['región'] }) },
          { type: 'chart-bar', title: 'Productos más vendidos', width: 6, data: sum('importe', { dimensions: ['producto'], sort: [{ by: 'importe', dir: 'desc' }], limit: 5 }) },
        ],
      },
      {
        name: 'Detalle',
        note: 'Detalle por producto y cliente',
        elements: [
          { type: 'table', title: 'Detalle por producto', width: 12, height: 'L', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }, { field: 'unidades', agg: 'sum', label: 'Unidades' }], dimensions: ['producto', 'canal'], sort: [{ by: 'Ventas', dir: 'desc' }], limit: 12 } },
          { type: 'table', title: 'Principales clientes', width: 12, height: 'L', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum', label: 'Compras' }], dimensions: ['cliente'], sort: [{ by: 'Compras', dir: 'desc' }], limit: 10 } },
        ],
      },
    ],
    ...extra,
  };
}

const readDoc = (file: string): MMDDocument => {
  const r = parseProject(fs.readFileSync(file, 'utf8'));
  if (!r.ok) throw new Error(r.error.code + ' ' + r.error.detail);
  return r.doc;
};
const allEls = (d: MMDDocument): DashElement[] => d.pages.flatMap((p) => p.elements);
const byLabel = (d: MMDDocument, label: string) => allEls(d).find((e) => e.label === label)!;
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 4);

describe('create_dashboard: el .mmd', () => {
  const w = work({ home: true });
  const res = createDashboard(w.env, baseSpec());
  const doc = readDoc(res.mmdPath);

  it('escribe el .mmd (y la copia en la carpeta compartida) y pasa parseProject', () => {
    expect(res.mmdPath).toBe(path.join(w.cwd, 'meet-my-data', 'ventas-2026', 'ventas-2026.mmd'));
    expect(res.slug).toBe('ventas-2026');
    expect(res.sharedCopy).toBe(path.join(w.home!, 'proyectos', 'ventas-2026.mmd'));
    expect(fs.readFileSync(res.sharedCopy!, 'utf8')).toBe(fs.readFileSync(res.mmdPath, 'utf8'));
    expect(doc.version).toBe(2);
    expect(doc.generator).toMatch(/meet-my-data-mcp/);
  });
  it('NO crea la carpeta compartida si no existe', () => {
    const w2 = work();
    const r2 = createDashboard({ ...w2.env, home: findHome(path.join(tmpRoot, 'no-existe')) }, baseSpec());
    expect(r2.sharedCopy).toBeUndefined();
    expect(fs.existsSync(path.join(tmpRoot, 'no-existe'))).toBe(false);
  });
  it('páginas, encabezado y navegación enlazada en cada página', () => {
    expect(doc.pages.map((p) => p.name)).toEqual(['Resumen', 'Detalle']);
    expect(doc.pages.map((p) => p.id)).toEqual(['p1', 'p2']);
    for (const [i, p] of doc.pages.entries()) {
      const header = p.elements.find((e) => e.kind === 'component' && e.componentType === 'header');
      const tabs = p.elements.find((e) => e.kind === 'component' && e.componentType === 'tabs');
      expect(header?.label).toBe('Ventas 2026');
      expect(tabs).toMatchObject({ props: { items: 'Resumen,Detalle', active: i }, itemPageIds: ['p1', 'p2'] });
    }
  });
  it('carga en la store de la app (loadDocument) sin tronar', () => {
    const st = useDocStore.getState();
    expect(() => st.loadDocument(doc)).not.toThrow();
    expect(useDocStore.getState().doc.pages).toHaveLength(2);
    expect(useDocStore.getState().doc.name).toBe('Ventas 2026');
  });
  it('acomodo en la cuadrícula (margen 24, separación 16, 12 columnas): KPIs juntos arriba, sin empalmes, dentro del lienzo', () => {
    const els = doc.pages[0].elements.filter((e) => e.kind === 'component' && e.componentType === 'kpi');
    expect(els).toHaveLength(4);
    expect(new Set(els.map((e) => e.y)).size).toBe(1);
    expect(els.map((e) => e.x)).toEqual([24, 376, 728, 1080]); // 4 × 3 columnas en 1440 px
    expect(els.every((e) => e.width === 336)).toBe(true);
    for (const p of doc.pages) {
      const list = p.elements;
      for (const e of list) {
        expect(e.x).toBeGreaterThanOrEqual(24);
        expect(e.x + e.width).toBeLessThanOrEqual(doc.canvas.width - 24 + 1);
        expect(e.y + e.height).toBeLessThanOrEqual(doc.canvas.height);
      }
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
          expect(overlap, `${a.id} y ${b.id} se empalman`).toBe(false);
        }
    }
    const kpiY = els[0].y;
    const others = doc.pages[0].elements.filter((e) => e.kind === 'component' && !['kpi', 'header', 'tabs'].includes(e.componentType));
    expect(others.every((e) => e.y > kpiY)).toBe(true);
    const lineEl = byLabel(doc, 'Ventas por mes');
    const donut = byLabel(doc, 'Ventas por canal');
    expect(lineEl.y).toBe(donut.y); // 8 + 4 columnas en la misma fila
    expect(lineEl.width + donut.width + 16).toBe(1392);
  });
  it('el lienzo crece en alto (preset custom, mismo ancho) si no cabe', () => {
    const w2 = work();
    const spec = baseSpec();
    spec.pages[0].elements.push({ type: 'chart-area', title: 'Extra', width: 12, height: 'XL', data: sum('importe', { dimensions: ['fecha'], timeGrain: 'month' }) });
    const r = createDashboard(w2.env, spec);
    const d = readDoc(r.mmdPath);
    expect(d.canvas.preset).toBe('custom');
    expect(d.canvas.width).toBe(1440);
    expect(d.canvas.height).toBeGreaterThan(900);
    expect(r.warnings.some((x) => /creció/.test(x))).toBe(true);
  });
  it('las fuentes (DataSource) llevan location tal como la dio el usuario, tipos, formatos y ejemplos', () => {
    const ds = doc.dataSources[0];
    expect(ds).toMatchObject({ id: 'v', name: 'Ventas', kind: 'csv', connection: 'archivo local', location: 'datos/ventas.csv' });
    expect(ds.fields.map((f) => f.name)).toEqual(['fecha', 'región', 'producto', 'canal', 'unidades', 'importe', 'descuento', 'cliente']);
    expect(ds.fields.find((f) => f.name === 'importe')).toMatchObject({ type: 'currency', format: '$#,##0.00' });
    expect(ds.fields.find((f) => f.name === 'importe')!.example).toMatch(/^\$[\d,]+\.\d{2}$/);
    expect(ds.fields.find((f) => f.name === 'descuento')!.example).toMatch(/^\d+%$/);
    expect(ds.fields.find((f) => f.name === 'fecha')!.format).toBe('dd/mm/yyyy');
  });
  it('props de los moldes salen de los datos (series, points, items, value)', () => {
    const kpi = byLabel(doc, 'Ventas del periodo');
    expect(kpi.kind === 'component' && kpi.props.value).toMatch(/^\$[\d,]+\.\d{2}$/);
    expect(byLabel(doc, 'Ventas por mes')).toMatchObject({ props: { series: 1, points: 18 } });
    expect(byLabel(doc, 'Ventas por canal')).toMatchObject({ props: { items: 'Canal A,Canal B,Canal C' } });
    expect(byLabel(doc, 'Principales clientes')).toMatchObject({ props: { rows: 10, columns: 2 } });
  });
  it('la respuesta lista páginas y elementos, y los datos REALES por id', () => {
    expect(res.pages).toHaveLength(2);
    const k = res.pages[0].elements.find((e) => e.title === 'Ventas del periodo')!;
    expect(k).toMatchObject({ type: 'kpi', cols: 3 });
    near(res.realData[k.id].rows[0][0] as number, TOTAL);
    expect(res.realData[k.id]).toMatchObject({ synthetic: false, columns: ['importe'] });
    const bar = res.pages[0].elements.find((e) => e.title === 'Ventas por región')!;
    const exp = [...sumBy('region', (r) => r.importe).entries()].sort((a, b) => b[1] - a[1]);
    expect(res.realData[bar.id].rows.map((r) => r[0])).toEqual(exp.map((x) => x[0]));
    const top = res.pages[0].elements.find((e) => e.title === 'Productos más vendidos')!;
    expect(res.realData[top.id].rows).toHaveLength(5);
    const clients = res.pages[1].elements.find((e) => e.title === 'Principales clientes')!;
    expect(res.realData[clients.id].columns).toEqual(['cliente', 'Compras']);
  });
});

describe('PRIVACIDAD: ningún valor real dentro del .mmd', () => {
  const w = work();
  const res = createDashboard(w.env, baseSpec());
  const text = fs.readFileSync(res.mmdPath, 'utf8');
  const doc = readDoc(res.mmdPath);
  const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasNum = (s: string) => new RegExp(`(?<![\\d.,])${esc(s)}(?!\\d)`).test(text);
  const group = (v: number) => v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  /** Formas en que se vería un importe real: con decimales, con miles, con $ (y entero solo si es muy grande). */
  const fmt = (v: number) => [v.toFixed(2), group(v), '$' + group(v), ...(v >= 1e6 ? [String(Math.round(v)), Math.round(v).toLocaleString('en-US')] : [])];

  it('el .mmd no contiene los importes ni totales reales (literal ni con formato)', () => {
    const monthly = new Map<string, number>();
    for (const r of R) monthly.set(r.fecha.slice(0, 7), (monthly.get(r.fecha.slice(0, 7)) ?? 0) + r.importe);
    const reals: number[] = [TOTAL, ...sumBy('region', (r) => r.importe).values(), ...sumBy('producto', (r) => r.importe).values(), ...sumBy('canal', (r) => r.importe).values(), ...sumBy('cliente', (r) => r.importe).values(), ...sumBy('fecha', (r) => r.importe).values(), ...monthly.values(), ...R.map((r) => r.importe)];
    let checked = 0;
    for (const v of reals) {
      for (const s of fmt(v)) {
        checked++;
        expect(hasNum(s), `aparece el valor real ${s}`).toBe(false);
      }
    }
    expect(checked).toBeGreaterThan(8000);
    const units = R.reduce((a, r) => a + r.unidades, 0);
    const dataBits = JSON.stringify(allEls(doc).flatMap((e) => (e.data ? [e.data.snapshot, e.kind === 'component' ? e.props : null] : [])));
    expect(new RegExp(`(?<![\\d.])${units}(?!\\d)|(?<![\\d.])${units.toLocaleString('en-US')}(?!\\d)`).test(dataBits)).toBe(false);
  });
  it('ningún nombre real de región, producto, canal ni cliente aparece en el .mmd', () => {
    const names = new Set<string>();
    for (const r of R) [r.region, r.producto, r.canal, r.cliente].forEach((v) => names.add(v));
    expect(names.size).toBeGreaterThan(150);
    const hay = strip(text);
    for (const v of names) expect(new RegExp(`(?<![a-z0-9])${esc(strip(v))}(?![a-z0-9])`).test(hay), `aparece «${v}»`).toBe(false);
  });
  it('ningún ejemplo de campo es un valor real de texto o importe', () => {
    const ds = doc.dataSources[0];
    const realTexts = new Set(R.flatMap((r) => [r.region, r.producto, r.canal, r.cliente]));
    const realMoney = new Set(R.map((r) => '$' + r.importe.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')));
    for (const f of ds.fields) {
      expect(realTexts.has(f.example ?? '')).toBe(false);
      expect(realMoney.has(f.example ?? '')).toBe(false);
    }
    expect(ds.fields.find((f) => f.name === 'región')!.example).toMatch(/^Región [A-Z]$/);
    expect(ds.fields.find((f) => f.name === 'cliente')!.example).toMatch(/^Cliente \d{3}$/);
  });
  it('celda por celda: ningún número ≥ 10 del snapshot falso coincide con el real del mismo elemento y columna', () => {
    for (const p of res.pages) for (const e of p.elements) {
      const real = res.realData[e.id];
      if (!real) continue;
      const fake = allEls(doc).find((x) => x.id === e.id)!.data!.snapshot!;
      expect(fake.synthetic).toBe(true);
      expect(fake.columns).toEqual(real.columns);
      real.columns.forEach((_, c) => {
        const realNums = new Set(real.rows.map((r) => r[c]).filter((v): v is number => typeof v === 'number' && Math.abs(v) >= 10));
        for (const r of fake.rows) if (typeof r[c] === 'number') expect(realNums.has(r[c] as number), `${e.title} col ${c}: ${r[c]}`).toBe(false);
      });
    }
  });
  it('los falsos tienen la misma escala y formato (orden de magnitud, moneda con 2 decimales)', () => {
    const k = res.pages[0].elements.find((e) => e.title === 'Ventas del periodo')!;
    const fakeTotal = allEls(doc).find((x) => x.id === k.id)!.data!.snapshot!.rows[0][0] as number;
    expect(fakeTotal / TOTAL).toBeGreaterThan(0.3);
    expect(fakeTotal / TOTAL).toBeLessThan(3);
    expect(Math.abs(fakeTotal - TOTAL)).toBeGreaterThan(TOTAL * 0.02);
    const val = (byLabel(doc, 'Ventas del periodo') as unknown as { props: { value: string } }).props.value;
    expect(val).toMatch(/^\$\d{1,3}(,\d{3})+\.\d{2}$/);
    const pct = allEls(doc).find((x) => x.label === 'Descuento promedio')!.data!.snapshot!.rows[0][0] as number;
    expect(pct).toBeGreaterThan(0);
    expect(pct).toBeLessThan(1);
    const cd = allEls(doc).find((x) => x.label === 'Clientes activos')!.data!.snapshot!.rows[0][0] as number;
    expect(cd).not.toBe(new Set(R.map((r) => r.cliente)).size);
  });
  it('las fechas se conservan (son estructura) y la serie mensual tiene el mismo número de meses', () => {
    const fake = allEls(doc).find((x) => x.label === 'Ventas por mes')!.data!.snapshot!;
    const months = [...new Set(R.map((r) => r.fecha.slice(0, 7)))].sort();
    expect(fake.rows.map((r) => r[0])).toEqual(months);
  });
  it('serie en el tiempo (contrato 2026-12-09): caminata suave que NO copia la forma real (ya no "sube" porque lo real sube)', () => {
    const real = new Map<string, number>();
    for (const r of R) real.set(r.fecha.slice(0, 7), (real.get(r.fecha.slice(0, 7)) ?? 0) + r.importe);
    const fake = allEls(doc).find((x) => x.label === 'Ventas por mes')!.data!.snapshot!.rows.map((r) => r[1] as number);
    const rv = [...real.values()];
    for (let i = 1; i < fake.length; i++) expect(Math.abs(fake[i] / fake[i - 1] - 1)).toBeLessThanOrEqual(0.15);
    const ratio = rv.map((v, i) => fake[i] / v);
    expect(Math.max(...ratio) / Math.min(...ratio)).toBeGreaterThan(1.15); // no es un escalado exacto
    const fsum = fake.reduce((a, b) => a + b, 0);
    const rsum = rv.reduce((a, b) => a + b, 0);
    expect(fsum / rsum).toBeGreaterThanOrEqual(0.6);
    expect(fsum / rsum).toBeLessThanOrEqual(1.6);
  });
  it('categorías falsas estables: mismo .mmd ⇒ mismos falsos; mismo valor real ⇒ mismo falso en todo el documento', () => {
    const w2 = work();
    const res2 = createDashboard(w2.env, baseSpec());
    const d2 = readDoc(res2.mmdPath);
    const strip2 = (d: MMDDocument) => JSON.stringify(allEls(d).map((e) => e.data?.snapshot?.rows ?? null));
    expect(strip2(d2)).toBe(strip2(doc));
    const reg1 = allEls(doc).find((x) => x.label === 'Ventas por región')!.data!.snapshot!.rows.map((r) => r[0]);
    expect(new Set(reg1).size).toBe(5);
    expect(reg1.every((x) => /^Región [A-E]$/.test(String(x)))).toBe(true);
  });
  it('un título que revela un dato real se avisa (el .mmd debe llevar solo datos falsos)', () => {
    const w2 = work();
    const spec = baseSpec();
    spec.pages[0].elements.push({ type: 'text', title: 'Las ventas de Norte cayeron en marzo', width: 12 });
    const r = createDashboard(w2.env, spec);
    expect(r.warnings.some((x) => /Posible dato real.*«Norte»/.test(x))).toBe(true);
    expect(createDashboard(work().env, baseSpec()).warnings.some((x) => /Posible dato real/.test(x))).toBe(false);
  });
});

describe('filtros estructurados, hojas y otros formatos', () => {
  it('filtro por región: el real se filtra, el .mmd lleva el filtro con valores FALSOS y el real queda en el archivo local', () => {
    const w = work();
    const spec = baseSpec();
    spec.pages[0].elements.push({ type: 'kpi', title: 'Ventas de una región', width: 3, data: sum('importe', { filters: [{ field: 'región', op: '=', value: 'Norte' }] }) });
    const r = createDashboard(w.env, spec);
    const id = r.pages[0].elements.find((e) => e.title === 'Ventas de una región')!.id;
    near(r.realData[id].rows[0][0] as number, R.filter((x) => x.region === 'Norte').reduce((a, x) => a + x.importe, 0));
    const doc = readDoc(r.mmdPath);
    const el = allEls(doc).find((e) => e.id === id)!;
    expect(el.data!.filters).toMatch(/^región = Región [A-E]$/);
    expect(fs.readFileSync(r.mmdPath, 'utf8')).not.toContain('Norte');
    const side = JSON.parse(fs.readFileSync(sidecarPath(r.mmdPath), 'utf8'));
    expect(side.elements[id].filters).toEqual([{ field: 'región', op: '=', value: 'Norte' }]);
    // rebuild reproduce el real con el filtro
    const rb = rebuildDashboard(w.env, { mmdPath: r.mmdPath });
    near(rb.realData[id].rows[0][0] as number, r.realData[id].rows[0][0] as number);
  });
  it('XLSX con hoja por nombre: mismo resultado que el CSV; la hoja se recuerda para recalcular', () => {
    const w = work();
    const spec = baseSpec({ sources: [{ id: 'v', path: 'datos/ventas.xlsx', sheet: 'Ventas', name: 'Ventas' }] });
    const r = createDashboard(w.env, spec);
    const doc = readDoc(r.mmdPath);
    expect(doc.dataSources[0]).toMatchObject({ kind: 'excel', location: 'datos/ventas.xlsx' });
    expect(doc.dataSources[0].connection).toContain('Ventas');
    const k = r.pages[0].elements.find((e) => e.title === 'Ventas del periodo')!;
    near(r.realData[k.id].rows[0][0] as number, TOTAL);
    const rb = rebuildDashboard(w.env, { mmdPath: r.mmdPath });
    near(rb.realData[k.id].rows[0][0] as number, TOTAL);
    expect(JSON.parse(fs.readFileSync(sidecarPath(r.mmdPath), 'utf8')).sources.v.sheet).toBe('Ventas');
  });
  it('JSON: mismo total', () => {
    const w = work();
    const r = createDashboard(w.env, baseSpec({ sources: [{ id: 'v', path: 'datos/ventas.json', name: 'Ventas' }] }));
    const k = r.pages[0].elements.find((e) => e.title === 'Ventas del periodo')!;
    near(r.realData[k.id].rows[0][0] as number, TOTAL);
    expect(readDoc(r.mmdPath).dataSources[0].kind).toBe('json');
  });
  it('estilo propio (.mmstyle) y estilo mezclado: se incrusta solo lo que se usa', () => {
    const w = work();
    const cs = createStyleTool(w.env, { tokens: { id: 'marca-x', name: { es: 'Marca X', en: 'Brand X' }, mode: 'light', palette: { background: '#fafafa', surface: '#ffffff', text: '#111111', primary: '#0a7' } } });
    expect(cs.errors).toEqual([]);
    const r = createDashboard(w.env, baseSpec({ style: { baseStyleId: 'marca-x', mix: { charts: 'corporativo-azul-marino' } } }));
    const doc = readDoc(r.mmdPath);
    expect(doc.style).toEqual({ baseStyleId: 'marca-x', mix: { charts: 'corporativo-azul-marino' } });
    expect(doc.embeddedStyles.map((s) => s.id)).toEqual(['marca-x']);
    const r2 = createDashboard(w.env, baseSpec({ name: 'Con archivo', styleFile: path.join(w.cwd, 'meet-my-data', 'estilos', 'marca-x.mmstyle') }));
    expect(readDoc(r2.mmdPath).embeddedStyles.map((s) => s.id)).toEqual(['marca-x']);
    expect(readDoc(createDashboard(w.env, baseSpec({ name: 'Catalogo' })).mmdPath).embeddedStyles).toEqual([]);
  });
});

describe('errores claros (es/en) en create_dashboard', () => {
  const w = work();
  const expectErr = (fn: () => unknown, es: RegExp, en?: RegExp) => {
    try {
      fn();
      expect.unreachable('debía fallar');
    } catch (e) {
      expect(e).toBeInstanceOf(UserError);
      expect((e as UserError).es).toMatch(es);
      if (en) expect((e as UserError).en).toMatch(en);
    }
  };
  it('columna inexistente, fuente inexistente, tipo inexistente, estilo inexistente, archivo inexistente', () => {
    const bad = (el: object) => baseSpec({ pages: [{ name: 'P', elements: [el as never] }] });
    expectErr(() => createDashboard(w.env, bad({ type: 'kpi', title: 'X', data: sum('ventas') })), /Página «P», elemento «X».*No existe la columna «ventas».*Columnas disponibles/, /does not exist/);
    expectErr(() => createDashboard(w.env, bad({ type: 'kpi', data: { sourceId: 'zzz', measures: [{ field: 'importe', agg: 'sum' }] } })), /la fuente «zzz» no existe/);
    expectErr(() => createDashboard(w.env, bad({ type: 'grafica-rara' })), /el tipo «grafica-rara» no existe/);
    expectErr(() => createDashboard(w.env, baseSpec({ style: { baseStyleId: 'saas-limpo' } })), /No existe el estilo «saas-limpo».*saas-limpio/);
    expectErr(() => createDashboard(w.env, baseSpec({ sources: [{ id: 'v', path: 'datos/nada.csv' }] })), /No encuentro el archivo de datos/);
    expectErr(() => createDashboard(w.env, baseSpec({ pages: [] })), /al menos una página/);
    expectErr(() => createDashboard(w.env, baseSpec({ name: '  ' })), /nombre/);
    expectErr(() => createDashboard(w.env, bad({ type: 'chart-bar', linkPage: 'No existe', data: sum('importe', { dimensions: ['región'] }) })), /linkPage/);
  });
  it('avisos (no errores) de forma: molde que usa 1 medida, timeGrain sin sentido, fecha sin timeGrain', () => {
    const r = createDashboard(
      work().env,
      baseSpec({
        pages: [{ name: 'P', elements: [{ type: 'kpi', title: 'K', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }, { field: 'unidades', agg: 'sum' }], timeGrain: 'month' } }, { type: 'chart-line', title: 'L', data: sum('importe', { dimensions: ['fecha'] }) }] }],
      }),
    );
    expect(r.warnings.some((x) => /usa 1 medida/.test(x))).toBe(true);
    expect(r.warnings.some((x) => /no agrupa por fechas/.test(x))).toBe(true);
    expect(r.warnings.some((x) => /sin timeGrain|no tiene timeGrain/.test(x))).toBe(true);
  });
});

describe('rebuild_dashboard y set_element_data', () => {
  it('tras mover y agregar elementos: recalcula los reales, avisa de los elementos sin datos y rellena los nuevos', () => {
    const w = work();
    const r = createDashboard(w.env, baseSpec());
    const doc = readDoc(r.mmdPath);
    // el usuario mueve un KPI, cambia el tamaño de otro y agrega dos elementos
    const k = byLabel(doc, 'Ventas del periodo');
    k.x = 100; k.y = 700;
    byLabel(doc, 'Ventas por mes').width = 500;
    doc.pages[0].elements.push({ id: 'n-1', kind: 'component', componentType: 'chart-pie', x: 24, y: 1100, width: 336, height: 300, rotation: 0, label: 'Ventas por producto', note: '', style: {}, props: {} });
    doc.pages[1].elements.push({ id: 'n-2', kind: 'component', componentType: 'chart-bar', x: 24, y: 900, width: 453, height: 300, rotation: 0, label: 'Unidades por canal', note: 'agregar', style: {}, props: {}, data: { sourceId: 'v', measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['canal'] } });
    fs.writeFileSync(r.mmdPath, JSON.stringify(doc, null, 2));

    const rb = rebuildDashboard(w.env, { mmdPath: r.mmdPath });
    expect(rb.missingData).toEqual([{ elementId: 'n-1', page: 'Resumen', type: 'chart-pie', title: 'Ventas por producto' }]);
    expect(rb.changed).toBe(true); // n-2 trae data sin snapshot → se genera el falso
    expect(Object.keys(rb.realData)).toHaveLength(Object.keys(r.realData).length + 1);
    near(rb.realData[k.id].rows[0][0] as number, TOTAL);
    const units = sumBy('canal', (x) => x.unidades);
    expect(Object.fromEntries(rb.realData['n-2'].rows as [string, number][])).toEqual(Object.fromEntries(units));
    const after = readDoc(r.mmdPath);
    const n2 = allEls(after).find((e) => e.id === 'n-2')!;
    expect(n2.data!.snapshot!.synthetic).toBe(true);
    const rowsOf = (e: DashElement) => e.data!.snapshot!.rows.map((x) => String(x[0])).sort();
    expect(rowsOf(n2)).toEqual(rowsOf(n2).filter((c) => /^Canal [A-C]$/.test(c)));
    expect(n2.kind === 'component' && n2.props).toMatchObject({ series: 1, points: 3 });
    expect(r.warnings).toEqual(expect.any(Array));
    expect(byLabel(after, 'Ventas del periodo')).toMatchObject({ x: 100, y: 700 }); // lo que movió el usuario se respeta
    // segunda corrida: ya nada cambia
    const rb2 = rebuildDashboard(w.env, { mmdPath: r.mmdPath });
    expect(rb2.changed).toBe(false);
    // set_element_data para el que faltaba
    const set = setElementData(w.env, { mmdPath: r.mmdPath, elementId: 'n-1', data: sum('importe', { dimensions: ['producto'], limit: 4 }) });
    expect(set.realData.synthetic).toBe(false);
    expect(set.realData.rows).toHaveLength(4);
    const prod = [...sumBy('producto', (x) => x.importe).entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    expect(set.realData.rows.map((x) => x[0])).toEqual(prod.map((x) => x[0]));
    prod.forEach((p, i) => near(set.realData.rows[i][1] as number, p[1]));
    const fin = readDoc(r.mmdPath);
    const n1 = allEls(fin).find((e) => e.id === 'n-1')!;
    expect(n1.data!.snapshot!.synthetic).toBe(true);
    expect(n1.kind === 'component' && String(n1.props.items).split(',')).toHaveLength(4);
    expect(fs.readFileSync(r.mmdPath, 'utf8')).not.toContain('Laptop');
    expect(rebuildDashboard(w.env, { mmdPath: r.mmdPath }).missingData).toEqual([]);
  });
  it('cambiar el enlace de un elemento hace que el falso se regenere con las columnas nuevas', () => {
    const w = work();
    const r = createDashboard(w.env, baseSpec());
    const doc = readDoc(r.mmdPath);
    const bar = byLabel(doc, 'Ventas por región');
    bar.data!.dimensions = ['canal'];
    fs.writeFileSync(r.mmdPath, JSON.stringify(doc));
    const rb = rebuildDashboard(w.env, { mmdPath: r.mmdPath });
    expect(rb.changed).toBe(true);
    expect(allEls(readDoc(r.mmdPath)).find((e) => e.id === bar.id)!.data!.snapshot!.columns).toEqual(['canal', 'importe']);
    expect(rb.realData[bar.id].rows).toHaveLength(3);
  });
  it('errores: elemento inexistente, fuente inexistente, columna inexistente, fuente sin archivo', () => {
    const w = work();
    const r = createDashboard(w.env, baseSpec());
    expect(() => setElementData(w.env, { mmdPath: r.mmdPath, elementId: 'zzz', data: sum('importe') })).toThrow(/No existe el elemento «zzz»/);
    expect(() => setElementData(w.env, { mmdPath: r.mmdPath, elementId: 'kpi-1', data: { sourceId: 'otra', measures: [{ field: 'importe', agg: 'sum' }] } })).toThrow(/La fuente «otra» no está en el proyecto/);
    expect(() => setElementData(w.env, { mmdPath: r.mmdPath, elementId: 'kpi-1', data: sum('monto') })).toThrow(/No existe la columna «monto»/);
    fs.rmSync(path.join(w.cwd, 'datos', 'ventas.csv'));
    const rb = rebuildDashboard(w.env, { mmdPath: r.mmdPath });
    expect(rb.warnings.length).toBeGreaterThan(0);
    expect(rb.warnings[0]).toMatch(/No encuentro el archivo de datos/);
    expect(Object.keys(rb.realData)).toHaveLength(0);
  });
});

describe('validate_project', () => {
  it('un .mmd bueno: ok y sin errores', () => {
    const w = work();
    const r = createDashboard(w.env, baseSpec());
    const v = validateProject(w.env, { path: r.mmdPath });
    expect(v.ok).toBe(true);
    expect(v.errors).toEqual([]);
  });
  it('errores: fuente, campos, enlaces de página; avisos: fuera del lienzo, sin datos, datos reales, estilo', () => {
    const w = work();
    const r = createDashboard(w.env, baseSpec());
    const doc = readDoc(r.mmdPath);
    const k = byLabel(doc, 'Ventas del periodo');
    k.data!.sourceId = 'fantasma';
    const l = byLabel(doc, 'Ventas por mes');
    l.data!.measures[0].field = 'monto';
    l.data!.dimensions = ['fechaa'];
    byLabel(doc, 'Ventas por canal').linkPageId = 'p99';
    const tabs = doc.pages[0].elements.find((e) => e.kind === 'component' && e.componentType === 'tabs')!;
    if (tabs.kind === 'component') tabs.itemPageIds = ['p1', 'p9'];
    const out = byLabel(doc, 'Ventas por región');
    out.x = doc.canvas.width - 100;
    doc.pages[0].elements.push({ id: 'sin-datos', kind: 'component', componentType: 'chart-pie', x: 24, y: 24, width: 100, height: 100, rotation: 0, label: 'Pastel', note: '', style: {}, props: {} });
    byLabel(doc, 'Ventas por canal').data!.snapshot!.synthetic = false;
    doc.style.baseStyleId = 'no-existe';
    fs.writeFileSync(r.mmdPath, JSON.stringify(doc));
    const v = validateProject(w.env, { path: r.mmdPath });
    expect(v.ok).toBe(false);
    const codes = v.errors.map((x) => x.code).sort();
    expect(codes).toEqual(['badLink', 'badLink', 'noField', 'noField', 'noSource']);
    expect(v.errors.find((x) => x.code === 'noSource')!.message).toMatch(/Ventas del periodo.*«fantasma»/);
    expect(v.warnings.map((x) => x.code).sort()).toEqual(['noData', 'outOfCanvas', 'realInMmd', 'styleMissing']);
    const en = validateProject(w.env, { path: r.mmdPath, lang: 'en' });
    expect(en.errors.find((x) => x.code === 'noSource')!.message).toMatch(/does not exist in dataSources/);
  });
  it('archivo que no es un .mmd, JSON roto o versión rara: error claro, sin tronar', () => {
    const w = work();
    const f = (name: string, content: string) => {
      const p = path.join(w.cwd, name);
      fs.writeFileSync(p, content);
      return p;
    };
    expect(validateProject(w.env, { path: f('a.mmd', 'no es json') }).errors[0].code).toBe('notJson');
    expect(validateProject(w.env, { path: f('b.mmd', '{"app":"otra"}') }).errors[0].code).toBe('notMmd');
    expect(validateProject(w.env, { path: f('c.mmd', '{"app":"meet-my-data","version":9}') }).errors[0].code).toBe('badVersion');
    expect(() => validateProject(w.env, { path: path.join(w.cwd, 'no-hay.mmd') })).toThrow(/No encuentro o no puedo leer/);
  });
});

describe('estilos: list_styles, get_style, create_style con tokens sucios, install_style', () => {
  it('list_styles incluye el catálogo y los propios, y filtra', () => {
    const w = work();
    const all = listStylesTool(w.env, {});
    expect(all.length).toBeGreaterThanOrEqual(28);
    expect(all.every((s) => s.source === 'catalog')).toBe(true);
    expect(all[0].colors.series).toHaveLength(4);
    const dark = listStylesTool(w.env, { mode: 'dark', lang: 'en' });
    expect(dark.length).toBeGreaterThan(3);
    expect(dark.every((s) => s.mode === 'dark')).toBe(true);
    expect(listStylesTool(w.env, { use: 'finanzas' }).every((s) => s.uses.includes('finanzas'))).toBe(true);
    expect(listStylesTool(w.env, { family: 'terminal' }).every((s) => s.family === 'terminal')).toBe(true);
    createStyleTool(w.env, { tokens: { id: 'mi-marca', name: 'Mi marca', palette: { background: '#fff', surface: '#f5f5f5', text: '#222', primary: '#e60' } } });
    const after = listStylesTool(w.env, {});
    expect(after.find((s) => s.id === 'mi-marca')).toMatchObject({ source: 'user', name: 'Mi marca' });
  });
  it('get_style devuelve los tokens completos; un id inexistente sugiere', () => {
    const w = work();
    const s = getStyleTool(w.env, { id: 'saas-limpio' });
    expect(s.palette.primary).toMatch(/^#/);
    expect(Object.keys(s)).toEqual(expect.arrayContaining(['palette', 'typography', 'shape', 'layout', 'charts']));
    expect(() => getStyleTool(w.env, { id: 'saas' })).toThrow(/¿Quisiste decir: .*saas-limpio/);
  });
  it('create_style con tokens sucios: corrige, avisa y escribe; sin lo esencial no escribe', () => {
    const w = work({ home: true });
    const r = createStyleTool(w.env, {
      tokens: {
        id: 'Marca Ñandú 2026!', name: { es: 'Marca ñandú' }, family: 'SaaS', mode: 'dark',
        palette: { background: 'rgb(255, 247, 237)', surface: 'white', text: '#fff', primary: 'hsl(210,80%,45%)', series: ['#c00', 'navy', 'teal'] },
        typography: { headingFamily: 'Helvetica Neue', bodyFamily: 'Segoe UI', numberFamily: 'Consolas' },
        shape: { cornerRadius: 120 },
      },
      source: 'captura de pantalla',
    });
    expect(r.errors).toEqual([]);
    expect(r.id).toBe('marca-nandu-2026');
    const codes = r.warnings.map((x) => x.code);
    expect(codes).toEqual(expect.arrayContaining(['idNormalized', 'nameFilled', 'seriesFilled', 'fontMapped', 'contrastFixed', 'modeFixed', 'fieldsDefaulted']));
    expect(r.warnings.every((x) => x.message.length > 10)).toBe(true);
    expect(r.path).toBe(path.join(w.cwd, 'meet-my-data', 'estilos', 'marca-nandu-2026.mmstyle'));
    expect(r.sharedCopy).toBe(path.join(w.home!, 'estilos', 'marca-nandu-2026.mmstyle'));
    const file = JSON.parse(fs.readFileSync(r.path!, 'utf8'));
    expect(file).toMatchObject({ app: 'meet-my-data-style', version: 1, source: 'captura de pantalla' });
    expect(file.style.palette.series.length).toBeGreaterThanOrEqual(6);
    expect(file.style.typography.headingFamily).not.toBe('Helvetica Neue');
    // choca con el catálogo → se renombra
    const dup = createStyleTool(w.env, { tokens: { id: 'saas-limpio', palette: { background: '#fff', surface: '#fff', text: '#000', primary: '#06c' } } });
    expect(dup.id).toBe('saas-limpio-propio');
    expect(dup.warnings.map((x) => x.code)).toContain('idCollision');
    // falta lo esencial
    const bad = createStyleTool(w.env, { tokens: { id: 'roto', palette: { background: '#fff' } }, lang: 'en' });
    expect(bad.path).toBeNull();
    expect(bad.errors.map((x) => x.code)).toContain('missingEssential');
    expect(fs.existsSync(path.join(w.cwd, 'meet-my-data', 'estilos', 'roto.mmstyle'))).toBe(false);
  });
  it('install_style: copia un .mmstyle del usuario (validado) a estilos/ y a la compartida', () => {
    const w = work({ home: true });
    const cs = createStyleTool(work().env, { tokens: { id: 'externo', name: { es: 'Externo', en: 'External' }, palette: { background: '#101418', surface: '#1a2027', text: '#f0f4f8', primary: '#4da3ff' }, mode: 'dark' } });
    const src = path.join(w.cwd, 'Descargas', 'externo.mmstyle');
    fs.mkdirSync(path.dirname(src), { recursive: true });
    fs.copyFileSync(cs.path!, src);
    const r = installStyleTool(w.env, { path: 'Descargas/externo.mmstyle' });
    expect(r.errors).toEqual([]);
    expect(r.path).toBe(path.join(w.cwd, 'meet-my-data', 'estilos', 'externo.mmstyle'));
    expect(fs.existsSync(path.join(w.home!, 'estilos', 'externo.mmstyle'))).toBe(true);
    expect(listStylesTool(w.env, {}).find((s) => s.id === 'externo')?.source).toBe('user');
    fs.writeFileSync(path.join(w.cwd, 'malo.mmstyle'), '{"app":"meet-my-data-style","version":1,"style":{"id":"x","palette":{}}}');
    const bad = installStyleTool(w.env, { path: 'malo.mmstyle' });
    expect(bad.path).toBeNull();
    expect(bad.errors.length).toBeGreaterThan(0);
    expect(() => installStyleTool(w.env, { path: 'no-hay.mmstyle' })).toThrow(/No encuentro/);
  });
});

describe('seguridad: rutas peligrosas rechazadas', () => {
  const w = work();
  it('outDir fuera de la carpeta de trabajo (../, absoluta) se rechaza y no se escribe nada', () => {
    const outside = path.join(tmpRoot, 'fuera');
    expect(() => createDashboard(w.env, baseSpec({ outDir: '../fuera' }))).toThrow(/Por seguridad no escribo en/);
    expect(() => createDashboard(w.env, baseSpec({ outDir: outside }))).toThrow(/Por seguridad no escribo/);
    expect(() => createDashboard(w.env, baseSpec({ outDir: 'meet-my-data/../../fuera2' }))).toThrow(/Por seguridad/);
    expect(fs.existsSync(outside)).toBe(false);
    expect(fs.existsSync(path.join(tmpRoot, 'fuera2'))).toBe(false);
    const en = (() => {
      try {
        createDashboard(w.env, baseSpec({ outDir: '../fuera' }));
      } catch (e) {
        return (e as UserError).en;
      }
      return '';
    })();
    expect(en).toMatch(/For safety I will not write/);
  });
  it('outDir dentro de la carpeta de trabajo sí se permite', () => {
    const r = createDashboard(w.env, baseSpec({ outDir: 'meet-my-data/ventas-especial' }));
    expect(r.mmdPath).toBe(path.join(w.cwd, 'meet-my-data', 'ventas-especial', 'ventas-2026.mmd'));
  });
  it('rebuild / set_element_data sobre un .mmd FUERA de las carpetas no lo modifican', () => {
    const other = work();
    const r = createDashboard(other.env, baseSpec());
    const outsideFile = path.join(tmpRoot, 'ajeno.mmd');
    const doc = readDoc(r.mmdPath);
    doc.pages[0].elements.push({ id: 'n-9', kind: 'component', componentType: 'chart-pie', x: 24, y: 1100, width: 336, height: 300, rotation: 0, label: 'P', note: '', style: {}, props: {}, data: { sourceId: 'v', measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['canal'] } });
    doc.dataSources[0].location = path.join(other.cwd, 'datos', 'ventas.csv');
    fs.writeFileSync(outsideFile, JSON.stringify(doc));
    const before = fs.readFileSync(outsideFile, 'utf8');
    expect(() => rebuildDashboard(w.env, { mmdPath: outsideFile })).toThrow(/Por seguridad no escribo/);
    expect(() => setElementData(w.env, { mmdPath: outsideFile, elementId: 'n-9', data: sum('importe') })).toThrow(/Por seguridad no escribo/);
    expect(fs.readFileSync(outsideFile, 'utf8')).toBe(before);
    expect(() => rebuildDashboard(w.env, { mmdPath: outsideFile, outDir: '../x' })).toThrow(/Por seguridad/);
  });
  it('un id de estilo con ../ no puede escapar de la carpeta de estilos', () => {
    const r = createStyleTool(w.env, { tokens: { id: '../../evil', palette: { background: '#fff', surface: '#fff', text: '#000', primary: '#06c' } } });
    expect(r.id).not.toMatch(/[\\/]/);
    expect(path.dirname(r.path!)).toBe(path.join(w.cwd, 'meet-my-data', 'estilos'));
    expect(fs.existsSync(path.join(w.cwd, 'evil.mmstyle'))).toBe(false);
  });
  it('un nombre de dashboard con ../ se vuelve un nombre de archivo seguro', () => {
    const r = createDashboard(w.env, baseSpec({ name: '../../Mi Ventas/..\\x' }));
    expect(path.dirname(r.mmdPath).startsWith(path.join(w.cwd, 'meet-my-data'))).toBe(true);
    expect(path.basename(r.mmdPath)).toMatch(/^[a-z0-9-]+\.mmd$/);
  });
  it('rutas de datos pueden ser absolutas o relativas; solo se LEEN (no se modifican)', () => {
    const abs = path.join(w.cwd, 'datos', 'ventas.csv');
    const before = fs.readFileSync(abs);
    const r = createDashboard(w.env, baseSpec({ name: 'Con ruta absoluta', sources: [{ id: 'v', path: abs }] }));
    expect(readDoc(r.mmdPath).dataSources[0].location).toBe(abs);
    expect(fs.readFileSync(abs).equals(before)).toBe(true);
  });
});

describe('coherencia con el contrato', () => {
  it('list_components: los 24 moldes con tamaño, datos y props', () => {
    const list = listComponents('es');
    expect(list.map((c) => c.type)).toEqual(COMPONENT_TYPES);
    const kpi = list.find((c) => c.type === 'kpi')!;
    expect(kpi.defaultSize).toEqual({ w: 336, h: 132 });
    expect(kpi.data).toEqual({ measures: '1', dimensions: '0', timeGrainOk: false });
    expect(Object.keys(kpi.props)).toEqual(expect.arrayContaining(['value', 'delta', 'sparkline']));
    expect(list.find((c) => c.type === 'chart-line')!.data.timeGrainOk).toBe(true);
    expect(list.find((c) => c.type === 'tabs')!.props.active).toMatch(/índice/i);
    expect(listComponents('en').find((c) => c.type === 'kpi')!.name).toBe('KPI');
    expect(listComponents('en').find((c) => c.type === 'table')!.use).toMatch(/Row-by-row/);
  });
  it('las agregaciones del esquema coinciden con las del contrato de la app', () => {
    expect([...AGG_NAMES]).toEqual([...AGGREGATIONS]);
  });
  beforeAll(() => {
    // la store de la app necesita un entorno sin ventana: ya se probó arriba; este bloque solo comprueba que importar no falla
    expect(useDocStore).toBeDefined();
  });
});
