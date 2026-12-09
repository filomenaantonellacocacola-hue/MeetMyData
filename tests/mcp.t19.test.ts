// T19 · ajustes del MCP: stale/huella en rebuild, sugerencia de moneda, rutas con espacios/acentos, Excel con títulos y varias hojas, errores accionables.
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDashboard, rebuildDashboard, setElementData, type DashboardSpec } from '../mcp/src/dashboard';
import { makeEnv } from '../mcp/src/env';
import { loadTable, tableFromBuffer } from '../mcp/src/data/load';
import { profileTable } from '../mcp/src/data/profile';
import { detectHeaderRow } from '../mcp/src/data/header';
import { looksLikeMoney, suggestCurrency } from '../mcp/src/data/suggest';
import { runQuery } from '../mcp/src/data/query';
import { UserError } from '../mcp/src/errors';
import { buildHtml } from '../mcp/src/html/build';
import { cleanUserPath, resolveUserPath } from '../mcp/src/paths';
import { readSidecar } from '../mcp/src/project';

const FIX = path.resolve(__dirname, '..', 'mcp', 'fixtures');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-t19-'));
const money = (n: number) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const readMmd = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeMmd = (p: string, d: unknown) => fs.writeFileSync(p, JSON.stringify(d, null, 2));

function ventasRows() {
  const lines = fs.readFileSync(path.join(FIX, 'ventas.csv'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).slice(1);
  return lines.map((l) => {
    const m = /^([^,]*),([^,]*),([^,]*),([^,]*),(\d+),"\$([\d,.]+)",(\d+)%,(.*)$/.exec(l)!;
    const [d, mo, y] = m[1].split('/');
    return { ym: `${y}-${mo}`, importe: Number(m[6].replace(/,/g, '')) };
  });
}

// ------------------------------------------------------------------------------------------------
describe('T19.1 rebuild_dashboard regenera el dato falso cuando el enlace cambió o está stale', () => {
  const dir = tmp();
  const env = makeEnv({ cwd: dir, home: null });
  const ventas = ventasRows();
  const total = ventas.reduce((a, v) => a + v.importe, 0);
  const avg = total / ventas.length;
  let mmd = '';
  let html = '';
  const spec: DashboardSpec = {
    name: 'Stale',
    sources: [{ id: 'v', path: 'datos/ventas.csv' }],
    pages: [
      {
        name: 'Uno',
        elements: [
          { type: 'kpi', title: 'Ventas', width: 3, data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }] } },
          { type: 'chart-bar', title: 'Por mes', width: 6, data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'month' } },
          { type: 'chart-bar', title: 'Por región', width: 3, data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['región'] } },
        ],
      },
    ],
  };
  const el = (doc: { pages: { elements: { label: string; data?: { snapshot?: Record<string, unknown>; measures: { agg: string }[]; timeGrain?: string } }[] }[] }, label: string) => doc.pages[0].elements.find((e) => e.label === label)!;

  beforeAll(() => {
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(path.join(FIX, 'ventas.csv'), path.join(dir, 'datos', 'ventas.csv'));
    mmd = createDashboard(env, spec).mmdPath;
    html = fs.readFileSync(mmd.replace(/\.mmd$/, '.html'), 'utf8');
  });

  it('un rebuild sin cambios no regenera nada (idempotente)', () => {
    const before = fs.readFileSync(mmd, 'utf8');
    const r = rebuildDashboard(env, { mmdPath: mmd });
    expect(r.refreshed).toEqual([]);
    expect(r.changed).toBe(false);
    expect(fs.readFileSync(mmd, 'utf8')).toBe(before);
  });

  it('la app cambia suma→promedio y marca stale: el falso nuevo es coherente con un promedio, sin stale, y el HTML trae el real', () => {
    const doc = readMmd(mmd);
    const k = el(doc, 'Ventas');
    const oldFake = (k.data!.snapshot!.rows as number[][])[0][0];
    k.data!.measures[0].agg = 'avg';
    k.data!.snapshot!.stale = true; // lo que hace la app
    writeMmd(mmd, doc);
    const r = rebuildDashboard(env, { mmdPath: mmd });
    expect(r.refreshed.map((x) => [x.elementId, x.reason])).toEqual([[doc.pages[0].elements[0].id, 'stale']]);
    const after = readMmd(mmd);
    const snap = el(after, 'Ventas').data!.snapshot as { rows: number[][]; stale?: boolean; synthetic: boolean };
    expect(snap.stale).toBeUndefined();
    expect(snap.synthetic).toBe(true);
    const fake = snap.rows[0][0];
    // un promedio es del orden del ticket (~29 mil), no del total (58 millones): el falso viejo (suma) era enorme
    expect(oldFake).toBeGreaterThan(avg * 100);
    expect(fake).toBeGreaterThan(avg * 0.3);
    expect(fake).toBeLessThan(avg * 3);
    expect(fake).not.toBeCloseTo(avg, 2); // y no es el real
    // el real devuelto es el promedio exacto
    expect((r.realData[doc.pages[0].elements[0].id].rows[0] as number[])[0]).toBeCloseTo(avg, 6);
    // y el HTML lleva el promedio real
    html = fs.readFileSync(mmd.replace(/\.mmd$/, '.html'), 'utf8');
    expect(html).toContain(money(Math.round(avg * 100) / 100));
    // el .mmd no filtra el real
    expect(fs.readFileSync(mmd, 'utf8')).not.toContain(avg.toFixed(2));
  });

  it('sin la marca stale (versión vieja de la app): cambió la agrupación mes→trimestre → se regenera por la huella', () => {
    const doc = readMmd(mmd);
    const c = el(doc, 'Por mes');
    const nBefore = (c.data!.snapshot!.rows as unknown[]).length;
    c.data!.timeGrain = 'quarter';
    writeMmd(mmd, doc);
    const r = rebuildDashboard(env, { mmdPath: mmd });
    expect(r.refreshed.map((x) => x.reason)).toEqual(['enlaceCambio']);
    const nAfter = (el(readMmd(mmd), 'Por mes').data!.snapshot!.rows as unknown[]).length;
    expect(nBefore).toBeGreaterThan(nAfter);
    expect(nAfter).toBeLessThanOrEqual(8); // trimestres, no meses
    expect(rebuildDashboard(env, { mmdPath: mmd }).refreshed).toEqual([]); // ya quedó al día
  });

  it('cambia la medida de una gráfica (suma→conteo) → regenera; cambia la dimensión → regenera', () => {
    const doc = readMmd(mmd);
    el(doc, 'Por región').data!.measures[0].agg = 'count';
    writeMmd(mmd, doc);
    expect(rebuildDashboard(env, { mmdPath: mmd }).refreshed.map((x) => x.reason)).toEqual(['enlaceCambio']);
    const d2 = readMmd(mmd);
    (el(d2, 'Por región').data as unknown as { dimensions: string[] }).dimensions = ['canal'];
    writeMmd(mmd, d2);
    const r = rebuildDashboard(env, { mmdPath: mmd });
    expect(r.refreshed.length).toBe(1);
    const snap = el(readMmd(mmd), 'Por región').data!.snapshot as { columns: string[] };
    expect(snap.columns[0]).toBe('canal');
  });

  it('sin el archivo local de huellas, un .mmd sin cambios no se toca y uno stale sí se regenera', () => {
    fs.rmSync(mmd.replace(/\.mmd$/, '.datos.json'));
    expect(rebuildDashboard(env, { mmdPath: mmd }).refreshed).toEqual([]);
    const doc = readMmd(mmd);
    el(doc, 'Por región').data!.snapshot!.stale = true;
    writeMmd(mmd, doc);
    expect(rebuildDashboard(env, { mmdPath: mmd }).refreshed.map((x) => x.reason)).toEqual(['stale']);
    expect(readSidecar(mmd)?.elements).toBeTruthy(); // vuelve a guardar las huellas
  });

  it('set_element_data actualiza la huella: el rebuild siguiente no regenera de más', () => {
    const doc = readMmd(mmd);
    const id = doc.pages[0].elements[0].id;
    setElementData(env, { mmdPath: mmd, elementId: id, data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'max' }] } });
    expect(rebuildDashboard(env, { mmdPath: mmd }).refreshed).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------
describe('T19.2 sugerencia de moneda por nombre de columna', () => {
  it('el nombre decide (sin acentos, sin importar mayúsculas)', () => {
    for (const n of ['Monto', 'IMPORTE', 'Total', 'Precio unitario', 'costo', 'Ventas', 'venta', 'Ingresos', 'gástos', 'Amount', 'price', 'Cost', 'Revenue', 'Sales', 'Monto_MXN', 'importe-neto']) expect(looksLikeMoney(n), n).toBe(true);
    for (const n of ['Unidades', 'Total unidades', 'Cantidad', 'Región', 'Descuento', 'Fecha', 'Cliente', 'Precio %', 'Porcentaje de ventas']) expect(looksLikeMoney(n), n).toBe(false);
  });

  const csv = (cols: string, rows: string[]) => Buffer.from([cols, ...rows].join('\n'), 'utf8');
  const t = tableFromBuffer(csv('Fecha,Monto,Total,Ingresos,Unidades,Costo', ['2026-01-02,10.50,1000,5.5,3,7.25', '2026-01-03,20.25,2000,6.5,4,8.10', '2026-01-04,30.00,3000,7.5,5,9.99']), 'x.csv');

  it('profile: número con 2 decimales y nombre de importe → suggestedType currency (type no cambia)', () => {
    const p = profileTable(t, 'x.csv');
    const by = Object.fromEntries(p.columns.map((c) => [c.name, c]));
    expect(by.Monto.type).toBe('number');
    expect(by.Monto.suggestedType).toBe('currency');
    expect(by.Monto.suggestedUnit).toBe('MXN');
    expect(by.Costo.suggestedType).toBe('currency');
    expect(by.Total.suggestedType).toBeUndefined(); // entero: sin 2 decimales
    expect(by.Ingresos.suggestedType).toBeUndefined(); // 1 decimal
    expect(by.Unidades.suggestedType).toBeUndefined();
  });

  it('idioma en y sin "$" en los datos → se sugiere moneda pero sin unidad; con una columna en "$" → MXN', () => {
    const en = profileTable(t, 'x.csv', 'en');
    expect(en.columns.find((c) => c.name === 'Monto')!.suggestedType).toBe('currency');
    expect(en.columns.find((c) => c.name === 'Monto')!.suggestedUnit).toBeUndefined();
    const conDolar = tableFromBuffer(csv('Monto,Neto', ['10.50,"$1,000.00"', '20.25,"$2,000.00"', '30.00,"$3,000.00"']), 'y.csv');
    expect(suggestCurrency(conDolar, 0, 'en')?.suggestedUnit).toBe('MXN');
  });

  it('la columna ya moneda ($) de ventas.csv no trae sugerencia', () => {
    const p = profileTable(loadTable(path.join(FIX, 'ventas.csv')), 'ventas.csv');
    expect(p.columns.find((c) => c.name === 'importe')!.type).toBe('currency');
    expect(p.columns.some((c) => c.suggestedType)).toBe(false);
  });

  it('profile no queda alterado por haber abierto el mismo archivo para un dashboard (caché)', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(path.join(FIX, 'reporte-con-titulo.csv'), path.join(dir, 'datos', 'r.csv'));
    const env = makeEnv({ cwd: dir, home: null });
    const f = path.join(dir, 'datos', 'r.csv');
    const before = profileTable(loadTable(f), f).columns.find((c) => c.name === 'Monto')!;
    createDashboard(env, { name: 'R', sources: [{ id: 'r', path: 'datos/r.csv' }], pages: [{ name: 'P', elements: [{ type: 'kpi', title: 'Total', width: 3, data: { sourceId: 'r', measures: [{ field: 'Monto', agg: 'sum' }] } }] }] });
    const after = profileTable(loadTable(f), f).columns.find((c) => c.name === 'Monto')!;
    expect(before.type).toBe('number');
    expect(after.type).toBe('number');
    expect(after.suggestedType).toBe('currency');
  });

  describe('create_dashboard usa moneda en el .mmd y en el HTML', () => {
    const dir = tmp();
    const env = makeEnv({ cwd: dir, home: null });
    let doc: ReturnType<typeof readMmd>;
    let html = '';
    beforeAll(() => {
      fs.mkdirSync(path.join(dir, 'datos'));
      fs.copyFileSync(path.join(FIX, 'reporte-con-titulo.xlsx'), path.join(dir, 'datos', 'r.xlsx'));
      const r = createDashboard(env, {
        name: 'Gastos',
        sources: [{ id: 'g', path: 'datos/r.xlsx' }],
        pages: [
          {
            name: 'Uno',
            elements: [
              { type: 'kpi', title: 'Gasto total', width: 3, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }] } },
              { type: 'kpi', title: 'Con formato propio', width: 3, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum', format: '0.0' }] } },
              { type: 'kpi', title: 'Registros', width: 3, data: { sourceId: 'g', measures: [{ field: '*', agg: 'count' }] } },
              { type: 'chart-bar', title: 'Por sucursal', width: 6, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Sucursal'] } },
            ],
          },
        ],
      });
      doc = readMmd(r.mmdPath);
      html = fs.readFileSync(r.htmlPath!, 'utf8');
    });

    it('el .mmd: la medida lleva formato de moneda y el campo de la fuente queda como moneda MXN', () => {
      const [k1, k2, k3] = doc.pages[0].elements;
      expect(k1.data.measures[0].format).toBe('$#,##0.00');
      expect(k2.data.measures[0].format).toBe('0.0');
      expect(k3.data.measures[0].format).toBeUndefined();
      const f = doc.dataSources[0].fields.find((x: { name: string }) => x.name === 'Monto');
      expect(f.type).toBe('currency');
      expect(f.unit).toBe('MXN');
      expect(f.format).toBe('$#,##0.00');
    });

    it('el HTML muestra el total real como moneda; la medida con formato propio no', () => {
      expect(html).toContain('$273,935.06');
      expect(html).toMatch(/data-tip="\$[\d,]+\.\d\d"/);
    });

    it('el tipo detectado de otras columnas no cambió (Unidades sigue siendo número, no moneda)', () => {
      const f = doc.dataSources[0].fields.find((x: { name: string }) => x.name === 'Unidades');
      expect(f.type).not.toBe('currency');
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe('T19.3 rutas con espacios, acentos y formas distintas de escribirlas', () => {
  const root = tmp();
  const folder = path.join(root, 'Mis documentos', 'Datos año');
  const xlsx = path.join(folder, 'ventas 2026.xlsx');
  const csvf = path.join(folder, 'reporte con título.csv');
  beforeAll(() => {
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(path.join(FIX, 'ventas.xlsx'), xlsx);
    fs.copyFileSync(path.join(FIX, 'reporte-con-titulo.csv'), csvf);
  });
  const rowsOf = (t: ReturnType<typeof loadTable>) => t.totalRows;

  it('absoluta con "/"', () => expect(rowsOf(loadTable(xlsx.replace(/\\/g, '/')))).toBe(2000));
  it('absoluta con "\\" (Windows)', () => {
    if (process.platform !== 'win32') return;
    expect(rowsOf(loadTable(xlsx.replace(/\//g, '\\')))).toBe(2000);
  });
  it('relativa a la carpeta de trabajo (con espacios y acentos)', () => {
    expect(rowsOf(loadTable('Datos año/ventas 2026.xlsx', { cwd: path.join(root, 'Mis documentos') }))).toBe(2000);
    expect(rowsOf(loadTable('./Datos año/reporte con título.csv', { cwd: path.join(root, 'Mis documentos') }))).toBe(60);
  });
  it('con comillas alrededor (Copiar como ruta de acceso) y con file://', () => {
    expect(rowsOf(loadTable(`"${xlsx}"`))).toBe(2000);
    expect(rowsOf(loadTable(`'${xlsx}'`))).toBe(2000);
    const url = 'file:///' + xlsx.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');
    expect(rowsOf(loadTable(url))).toBe(2000);
  });
  it('acentos escritos en otra forma de Unicode (NFD) encuentran el archivo', () => {
    expect(rowsOf(loadTable(xlsx.normalize('NFD')))).toBe(2000);
  });
  it('estilo Git Bash (/c/Users/…) en Windows', () => {
    if (process.platform !== 'win32') return;
    const m = /^([A-Za-z]):[\\/](.*)$/.exec(xlsx)!;
    expect(cleanUserPath(`/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}`).toLowerCase()).toBe(`${m[1]}:/${m[2].replace(/\\/g, '/')}`.toLowerCase());
    expect(rowsOf(loadTable(`/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}`))).toBe(2000);
  });
  it('resolveUserPath no inventa rutas: una inexistente devuelve la absoluta pedida', () => {
    expect(resolveUserPath('no existe/x.csv', root)).toBe(path.resolve(root, 'no existe/x.csv'));
  });

  it('create_dashboard → rebuild → build_html con carpeta de trabajo y archivo con espacios y acentos', () => {
    const cwd = path.join(root, 'Mis documentos');
    const env = makeEnv({ cwd, home: null });
    const r = createDashboard(env, {
      name: 'Ventas año 2026',
      sources: [{ id: 'v', path: xlsx, sheet: 'Ventas' }],
      pages: [{ name: 'Resumen', elements: [{ type: 'kpi', title: 'Ventas', width: 3, data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }] } }] }],
    });
    expect(r.mmdPath.startsWith(path.join(cwd, 'meet-my-data'))).toBe(true);
    expect(fs.existsSync(r.htmlPath!)).toBe(true);
    const rb = rebuildDashboard(env, { mmdPath: path.relative(cwd, r.mmdPath) });
    expect(rb.htmlPath).toBe(r.htmlPath);
    const h = buildHtml(env, { mmdPath: r.mmdPath, outPath: 'salida con espacios/ventas año.html' });
    expect(fs.existsSync(h.htmlPath)).toBe(true);
    expect(fs.readFileSync(h.htmlPath, 'utf8')).toContain('$58,008,359.21');
  });
});

// ------------------------------------------------------------------------------------------------
describe('T19.3 Excel con varias hojas y filas de título; CSV con título', () => {
  const xl = path.join(FIX, 'reporte-con-titulo.xlsx');
  const total = (t: ReturnType<typeof loadTable>) => runQuery(t, { measures: [{ field: 'Monto', agg: 'sum' }] }).rows[0][0] as number;

  it('toma la primera hoja que es tabla (Portada no lo es), detecta los encabezados en la fila 4 y avisa', () => {
    const t = loadTable(xl);
    expect(t.sheet).toBe('Reporte 2026');
    expect(t.headerRow).toBe(4);
    expect(t.columns.map((c) => c.name)).toEqual(['Fecha', 'Sucursal', 'Concepto', 'Monto', 'Unidades']);
    expect(t.totalRows).toBe(60);
    expect(total(t)).toBeCloseTo(273935.06, 2);
    expect(t.columns[0].type).toBe('date');
    const txt = (t.notes ?? []).map((n) => n.es).join(' | ');
    expect(txt).toMatch(/Portada/);
    expect(txt).toMatch(/fila 4 de la hoja «Reporte 2026»/);
    expect(t.sheetsInfo?.map((s) => s.name)).toEqual(['Portada', 'Reporte 2026', 'Catálogo']);
  });

  it('profile_data expone notes, headerRow y sheetsInfo', () => {
    const p = profileTable(loadTable(xl), xl);
    expect(p.headerRow).toBe(4);
    expect(p.sheetsInfo).toHaveLength(3);
    expect(p.notes!.length).toBeGreaterThanOrEqual(2);
    expect(p.columns.find((c) => c.name === 'Monto')!.suggestedType).toBe('currency');
    expect(profileTable(loadTable(xl), xl, 'en').notes!.join(' ')).toMatch(/title rows above were ignored/);
  });

  it('una hoja pedida por nombre se lee tal cual (sin aviso de hoja elegida)', () => {
    const t = loadTable(xl, { sheet: 'Catálogo' });
    expect(t.sheet).toBe('Catálogo');
    expect(t.headerRow).toBeUndefined();
    expect(t.columns.map((c) => c.name)).toEqual(['Concepto', 'Área']);
    expect((t.notes ?? []).length).toBe(0);
  });

  it('CSV con título arriba y delimitador ;', () => {
    const t = loadTable(path.join(FIX, 'reporte-con-titulo.csv'));
    expect(t.headerRow).toBe(4);
    expect(t.delimiter).toBe(';');
    expect(t.totalRows).toBe(60);
    expect(total(t)).toBeCloseTo(273935.06, 2);
    expect(t.notes![0].es).toMatch(/fila 4/);
  });

  it('archivos normales no cambian: sin headerRow y mismos datos (ventas csv/xlsx/json, gastos del jefe)', () => {
    for (const f of ['ventas.csv', 'ventas.xlsx', 'ventas.json', path.join('lead', 'gastos.csv')]) {
      const t = loadTable(path.join(FIX, f));
      expect(t.headerRow, f).toBeUndefined();
    }
    expect(loadTable(path.join(FIX, 'ventas.csv')).totalRows).toBe(2000);
    const vx = loadTable(path.join(FIX, 'ventas.xlsx'));
    expect(vx.sheet).toBe('Ventas'); // la primera hoja ya es tabla
    expect(vx.notes!.map((n) => n.code)).toEqual(['sheets']);
  });

  it('create_dashboard con ese Excel: usa la hoja elegida, la guarda en el archivo local y avisa', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(xl, path.join(dir, 'datos', 'r.xlsx'));
    const env = makeEnv({ cwd: dir, home: null });
    const r = createDashboard(env, { name: 'R', sources: [{ id: 'r', path: 'datos/r.xlsx' }], pages: [{ name: 'P', elements: [{ type: 'kpi', title: 'Total', width: 3, data: { sourceId: 'r', measures: [{ field: 'Monto', agg: 'sum' }] } }] }] });
    expect(r.warnings.join(' | ')).toMatch(/fila 4/);
    expect(readSidecar(r.mmdPath)?.sources.r.sheet).toBe('Reporte 2026');
    const rb = rebuildDashboard(env, { mmdPath: r.mmdPath });
    expect(rb.warnings.join(' | ')).toMatch(/fila 4/);
    expect(Object.values(rb.realData)[0].rows[0][0]).toBeCloseTo(273935.06, 2);
  });

  describe('detectHeaderRow', () => {
    const G = (rows: (string | number | null)[][]) => rows;
    it('título de una celda + línea en blanco + encabezados', () => {
      expect(detectHeaderRow(G([['Reporte'], [null], ['A', 'B', 'C'], [1, 'x', 3], [2, 'y', 4], [3, 'z', 5]]))).toBe(2);
    });
    it('título de dos celdas (más angosto que la tabla) no se toma como encabezado', () => {
      expect(detectHeaderRow(G([['Reporte', '2026'], ['Fecha', 'Región', 'Monto', 'Unidades'], ['2026-01-01', 'N', 10, 1], ['2026-01-02', 'S', 11, 2], ['2026-01-03', 'N', 12, 3]]))).toBe(1);
    });
    it('tabla normal (encabezados en la primera fila) → 0, también si todo es texto', () => {
      expect(detectHeaderRow(G([['A', 'B'], [1, 2], [3, 4], [5, 6]]))).toBe(0);
      expect(detectHeaderRow(G([['Nombre', 'Ciudad'], ['Ana', 'Puebla'], ['Luis', 'León'], ['Eva', 'Mérida']]))).toBe(0);
    });
    it('una columna con valores mezclados no hace saltar filas de datos', () => {
      expect(detectHeaderRow(G([['Producto', 'Precio'], ['a', 10], ['b', 'n/d'], ['c', 20], ['d', 'n/d'], ['e', 30]]))).toBe(0);
    });
    it('sin encabezados claros (puros números) → 0', () => {
      expect(detectHeaderRow(G([[1, 2], [3, 4], [5, 6], [7, 8]]))).toBe(0);
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe('T19 avisos del Lead: etiquetas largas, rótulo de comparación, measures opcional', () => {
  const dir = tmp();
  const env = makeEnv({ cwd: dir, home: null });
  let html = '';
  const productos = [...new Set(fs.readFileSync(path.join(FIX, 'ventas.csv'), 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split(',')[2]))];
  beforeAll(() => {
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(path.join(FIX, 'ventas.csv'), path.join(dir, 'datos', 'ventas.csv'));
    const r = createDashboard(env, {
      name: 'Etiquetas',
      sources: [{ id: 'v', path: 'datos/ventas.csv' }],
      pages: [
        {
          name: 'Uno',
          elements: [
            { type: 'kpi', title: 'Ventas', width: 3, data: { sourceId: 'v', calc: 'vs. mes anterior', measures: [{ field: 'importe', agg: 'sum' }], dimensions: [] } },
            { type: 'chart-bar', title: 'Por producto', width: 6, props: { orientation: 'horizontal' }, data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['producto'] } },
            { type: 'chart-heatmap', title: 'Producto por canal', width: 6, data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['producto', 'canal'] } },
          ],
        },
      ],
    });
    html = fs.readFileSync(r.htmlPath!, 'utf8');
  });

  it('barras horizontales y mapa de calor: el nombre largo se ve completo si cabe (no "Escritorio Ajusta…")', () => {
    expect(productos.some((p) => p.length >= 22)).toBe(true);
    for (const p of productos) {
      const esc = p.replace(/&/g, '&amp;');
      // en cada gráfica el nombre aparece completo como texto de la etiqueta, o abreviado pero con el nombre completo de tooltip
      const completo = html.split(`>${esc}<`).length - 1;
      const conTip = html.split(`<g data-tip="${esc}">`).length - 1;
      expect(completo + conTip, p).toBeGreaterThanOrEqual(2);
    }
    expect(html).not.toContain('Escritorio Ajusta…');
  });

  it('KPI con "vs. mes anterior": junto a la variación va el rótulo corto "jun vs. may"', () => {
    const months = [...new Set(ventasRows().map((v) => v.ym))].sort();
    const nm = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const cur = nm[Number(months[months.length - 1].slice(5, 7)) - 1];
    const prev = nm[Number(months[months.length - 2].slice(5, 7)) - 1];
    expect(html).toContain(`${cur} vs. ${prev}`);
    expect(html).not.toContain('vs. mes anterior<');
  });

  it('un filtro sin "measures" es válido en el esquema (cliente MCP real)', async () => {
    // lo cubre mcp/e2e/demo.mjs ("filtro sin measures"); aquí se comprueba que el motor lo acepta
    const r = createDashboard(env, { name: 'Filtro', sources: [{ id: 'v', path: 'datos/ventas.csv' }], pages: [{ name: 'Uno', elements: [{ type: 'filter-dropdown', title: 'Región', data: { sourceId: 'v', measures: [], dimensions: ['región'] } }] }] });
    expect(fs.existsSync(r.mmdPath)).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------
describe('T19.4 errores: cada uno dice qué hacer', () => {
  const dir = tmp();
  const env = makeEnv({ cwd: dir, home: null });
  const msg = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      if (e instanceof UserError) return e.es + ' || ' + e.en;
      throw e;
    }
    throw new Error('no falló');
  };
  const ACCION_ES = "(Revisa|Usa|Agrega|Agrégala|Corrige|Ciérralo|Guarda|Guárdalo|Vuelve|Indica|Pasa|Exporta|Expórtalo|Ábrelo|Cambia|divídelo|Cambia|Elige|Escribe|Pide|Para otras)";
  const ACCION_EN = /(Check|Use|Add|Fix|Close|Save|Open|Give|Pass|Export|Re-create|Try|Ask|Choose|Write|For other|split)/;
  const casos: [string, () => unknown][] = [
    ['archivo de datos inexistente', () => loadTable('no-existe.csv', { cwd: dir })],
    ['carpeta en vez de archivo', () => loadTable(dir)],
    ['hoja inexistente', () => loadTable(path.join(FIX, 'ventas.xlsx'), { sheet: 'Nope' })],
    ['xlsx corrupto', () => tableFromBuffer(Buffer.from('PK\u0003\u0004basura'), 'x.xlsx')],
    ['json inválido', () => tableFromBuffer(Buffer.from('{no'), 'x.json')],
    ['json que no es lista', () => tableFromBuffer(Buffer.from('{"a":1}'), 'x.json')],
    ['archivo vacío', () => tableFromBuffer(Buffer.from(''), 'x.csv')],
    ['columna inexistente', () => runQuery(loadTable(path.join(FIX, 'ventas.csv')), { measures: [{ field: 'nada', agg: 'sum' }] })],
    ['operador desconocido', () => runQuery(loadTable(path.join(FIX, 'ventas.csv')), { measures: [{ field: 'importe', agg: 'sum' }], filters: [{ field: 'región', op: '~' as never, value: 'x' }] })],
    ['consulta sin medidas ni dimensiones', () => runQuery(loadTable(path.join(FIX, 'ventas.csv')), { measures: [] })],
    ['sumar un texto', () => runQuery(loadTable(path.join(FIX, 'ventas.csv')), { measures: [{ field: 'región', agg: 'sum' }] })],
    ['crear sin nombre', () => createDashboard(env, { name: '', pages: [{ name: 'a', elements: [] }] })],
    ['crear sin páginas', () => createDashboard(env, { name: 'x', pages: [] })],
    ['fuente inexistente en un elemento', () => createDashboard(env, { name: 'x', pages: [{ name: 'a', elements: [{ type: 'kpi', title: 'k', data: { sourceId: 'zz', measures: [{ field: 'a', agg: 'sum' }] } }] }] })],
    ['estilo inexistente', () => createDashboard(env, { name: 'x', style: { baseStyleId: 'no-existe' }, pages: [{ name: 'a', elements: [] }] })],
    ['escribir fuera de la carpeta de trabajo', () => createDashboard(env, { name: 'x', outDir: '../fuera', pages: [{ name: 'a', elements: [] }] })],
    ['.mmd inexistente', () => rebuildDashboard(env, { mmdPath: 'no-existe.mmd' })],
    ['.mmd inválido', () => {
      fs.writeFileSync(path.join(dir, 'malo.mmd'), '{"hola":1}');
      return rebuildDashboard(env, { mmdPath: 'malo.mmd' });
    }],
  ];
  for (const [nombre, fn] of casos) {
    it(`${nombre}: el mensaje dice qué hacer (es y en)`, () => {
      const m = msg(fn);
      const [es, en] = m.split(' || ');
      expect(es, es).toMatch(new RegExp(ACCION_ES, "i"));
      expect(en, en).toMatch(new RegExp(ACCION_EN, "i"));
      expect(es.length).toBeLessThan(420);
    });
  }
});
