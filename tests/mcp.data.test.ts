// T15 · motor de datos del MCP: lectura (CSV/XLSX/JSON), tipos y formatos, perfil y consultas.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { loadTable, tableFromBuffer } from '../mcp/src/data/load';
import { profileTable } from '../mcp/src/data/profile';
import { runQuery } from '../mcp/src/data/query';
import { parseCsv, decodeText, detectDelimiter } from '../mcp/src/data/csv';
import { excelSerialToIso, isDateFormat } from '../mcp/src/data/xlsx';
import { inferColumn } from '../mcp/src/data/infer';
import { formatValue } from '../mcp/src/data/types';
import { UserError } from '../mcp/src/errors';

const FIX = path.resolve(__dirname, '../mcp/fixtures');
const csvPath = path.join(FIX, 'ventas.csv');

// ---- cálculo INDEPENDIENTE a partir del texto del CSV (sin usar el motor) -------------------------
interface Raw {
  fecha: string; region: string; producto: string; canal: string; unidades: number; importe: number; descuento: number; cliente: string;
}
function rawRows(): Raw[] {
  const text = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter(Boolean).slice(1);
  return lines.map((l) => {
    const m = /^([^,]*),([^,]*),([^,]*),([^,]*),(\d+),"\$([\d,.]+)",(\d+)%,(.*)$/.exec(l)!;
    const [d, mo, y] = m[1].split('/');
    return { fecha: `${y}-${mo}-${d}`, region: m[2], producto: m[3], canal: m[4], unidades: Number(m[5]), importe: Number(m[6].replace(/,/g, '')), descuento: Number(m[7]) / 100, cliente: m[8] };
  });
}
const R = rawRows();
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 4);

describe('lectura y detección de tipos (CSV con BOM, comillas y $1,234.50)', () => {
  const t = loadTable(csvPath);
  const col = (n: string) => t.columns.find((c) => c.name === n)!;
  it('2 000 filas, 8 columnas, codificación y delimitador', () => {
    expect(R).toHaveLength(2000);
    expect(t.totalRows).toBe(2000);
    expect(t.columns.map((c) => c.name)).toEqual(['fecha', 'región', 'producto', 'canal', 'unidades', 'importe', 'descuento', 'cliente']);
    expect(t.encoding).toBe('utf-8-bom');
    expect(t.delimiter).toBe(',');
  });
  it('tipos y formatos', () => {
    expect(col('fecha')).toMatchObject({ type: 'date', format: 'dd/mm/yyyy', dateOrder: 'dmy' });
    expect(col('región').type).toBe('category');
    expect(col('producto').type).toBe('category');
    expect(col('canal').type).toBe('category');
    expect(col('unidades').type).toBe('integer');
    expect(col('importe')).toMatchObject({ type: 'currency', format: '$#,##0.00', decimals: 2, currencySymbol: '$' });
    expect(col('descuento')).toMatchObject({ type: 'percent', format: '0%' });
    expect(['category', 'id']).toContain(col('cliente').type);
  });
  it('los valores quedan tipados: fecha ISO, importe número, % como fracción', () => {
    const i = t.columns.findIndex((c) => c.name === 'importe');
    const d = t.columns.findIndex((c) => c.name === 'descuento');
    const f = t.columns.findIndex((c) => c.name === 'fecha');
    expect(t.rows[0][f]).toBe(R[0].fecha);
    expect(t.rows[1][i]).toBe(R[1].importe);
    expect(t.rows[0][d]).toBe(R[0].descuento);
    expect(formatValue(t.rows[1][i], col('importe'))).toBe('$3,901.42');
    expect(formatValue(t.rows[0][d], col('descuento'))).toBe('15%');
    expect(formatValue(t.rows[0][f], col('fecha'))).toBe('02/01/2025');
  });
});

describe('el mismo archivo en XLSX y JSON da la misma tabla', () => {
  const tc = loadTable(csvPath);
  const tx = loadTable(path.join(FIX, 'ventas.xlsx'));
  const tj = loadTable(path.join(FIX, 'ventas.json'));
  it('XLSX: hojas, fechas (serial → ISO), moneda y % por el formato de celda', () => {
    expect(tx.kind).toBe('excel');
    expect(tx.sheets).toEqual(['Ventas', 'Notas']);
    expect(tx.sheet).toBe('Ventas');
    expect(tx.totalRows).toBe(2000);
    const c = (n: string) => tx.columns.find((x) => x.name === n)!;
    expect(c('fecha')).toMatchObject({ type: 'date' });
    expect(c('importe')).toMatchObject({ type: 'currency', decimals: 2, format: '$#,##0.00' });
    expect(c('descuento')).toMatchObject({ type: 'percent', format: '0%' });
    expect(c('unidades').type).toBe('integer');
  });
  it('XLSX: hoja por nombre y error claro si no existe', () => {
    const notas = loadTable(path.join(FIX, 'ventas.xlsx'), { sheet: 'Notas' });
    expect(notas.sheet).toBe('Notas');
    expect(() => loadTable(path.join(FIX, 'ventas.xlsx'), { sheet: 'Inexistente' })).toThrow(/Hojas disponibles: Ventas, Notas/);
  });
  it('JSON: importe "$1,234.50", % y fechas ISO se interpretan igual', () => {
    expect(tj.kind).toBe('json');
    expect(tj.totalRows).toBe(2000);
    const c = (n: string) => tj.columns.find((x) => x.name === n)!;
    expect(c('importe').type).toBe('currency');
    expect(c('descuento').type).toBe('percent');
    expect(c('fecha').type).toBe('date');
  });
  it('mismas filas, mismos valores (CSV = XLSX = JSON)', () => {
    for (const other of [tx, tj]) {
      expect(other.rows).toHaveLength(tc.rows.length);
      const ix = (t: typeof tc, n: string) => t.columns.findIndex((c) => c.name === n);
      for (const k of [0, 1, 777, 1999]) {
        for (const n of ['fecha', 'región', 'producto', 'unidades', 'cliente']) expect(other.rows[k][ix(other, n)]).toEqual(tc.rows[k][ix(tc, n)]);
        near(other.rows[k][ix(other, 'importe')] as number, tc.rows[k][ix(tc, 'importe')] as number);
        near(other.rows[k][ix(other, 'descuento')] as number, tc.rows[k][ix(tc, 'descuento')] as number);
      }
      const q = { measures: [{ field: 'importe', agg: 'sum' as const }] };
      near(runQuery(other, q).rows[0][0] as number, runQuery(tc, q).rows[0][0] as number);
    }
  });
});

describe('profile_data', () => {
  const p = profileTable(loadTable(csvPath), csvPath);
  it('estadísticas exactas', () => {
    expect(p.rows).toBe(2000);
    const imp = p.columns.find((c) => c.name === 'importe')!;
    near(imp.sum!, sum(R.map((r) => r.importe)));
    near(imp.mean!, sum(R.map((r) => r.importe)) / 2000);
    expect(imp.min).toBe(Math.min(...R.map((r) => r.importe)));
    expect(imp.max).toBe(Math.max(...R.map((r) => r.importe)));
    expect(imp.format).toBe('$#,##0.00');
    const reg = p.columns.find((c) => c.name === 'región')!;
    expect(reg.distinct).toBe(5);
    expect(reg.top!.length).toBe(5);
    expect(reg.top![0].count).toBe(Math.max(...['Norte', 'Sur', 'Centro', 'Occidente', 'Sureste'].map((x) => R.filter((r) => r.region === x).length)));
    const f = p.columns.find((c) => c.name === 'fecha')!;
    expect(f.dateRange).toEqual([R.map((r) => r.fecha).sort()[0], R.map((r) => r.fecha).sort()[1999]]);
    expect(p.columns.find((c) => c.name === 'producto')!.top!.length).toBe(8);
    expect(p.sample).toHaveLength(5);
  });
  it('tendencias mensuales de hasta 3 medidas', () => {
    expect(p.trends.length).toBeLessThanOrEqual(3);
    expect(p.trends[0].measure).toBe('importe');
    const m = new Map<string, number>();
    for (const r of R) m.set(r.fecha.slice(0, 7), (m.get(r.fecha.slice(0, 7)) ?? 0) + r.importe);
    const expected = [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    expect(p.trends[0].byMonth.length).toBe(expected.length);
    expect(p.trends[0].byMonth[0][0]).toBe(expected[0][0]);
    near(p.trends[0].byMonth[3][1], expected[3][1]);
  });
});

describe('query_data == cálculo independiente', () => {
  const t = loadTable(csvPath);
  it('suma por región, ordenada', () => {
    const res = runQuery(t, { measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }], dimensions: ['región'], sort: [{ by: 'Ventas', dir: 'desc' }] });
    expect(res.columns).toEqual(['región', 'Ventas']);
    const exp = new Map<string, number>();
    for (const r of R) exp.set(r.region, (exp.get(r.region) ?? 0) + r.importe);
    const sorted = [...exp.entries()].sort((a, b) => b[1] - a[1]);
    expect(res.rows.map((r) => r[0])).toEqual(sorted.map((x) => x[0]));
    res.rows.forEach((r, i) => near(r[1] as number, sorted[i][1]));
    expect(res.totalRows).toBe(5);
  });
  it('todas las agregaciones (sin dimensiones)', () => {
    const imp = R.map((r) => r.importe);
    const sorted = [...imp].sort((a, b) => a - b);
    const res = runQuery(t, {
      measures: [
        { field: 'importe', agg: 'sum' }, { field: 'importe', agg: 'avg' }, { field: 'importe', agg: 'count' }, { field: 'cliente', agg: 'count-distinct', label: 'clientes' },
        { field: 'importe', agg: 'min' }, { field: 'importe', agg: 'max' }, { field: 'importe', agg: 'median', label: 'mediana' }, { field: 'unidades', agg: 'first', label: 'primera' }, { field: 'unidades', agg: 'last', label: 'ultima' },
      ],
    });
    const row = res.rows[0];
    near(row[0] as number, sum(imp));
    near(row[1] as number, sum(imp) / 2000);
    expect(row[2]).toBe(2000);
    expect(row[3]).toBe(new Set(R.map((r) => r.cliente)).size);
    expect(row[4]).toBe(sorted[0]);
    expect(row[5]).toBe(sorted[1999]);
    near(row[6] as number, (sorted[999] + sorted[1000]) / 2);
    expect(row[7]).toBe(R[0].unidades);
    expect(row[8]).toBe(R[1999].unidades);
  });
  it('timeGrain mensual, trimestral, anual y semanal', () => {
    const month = runQuery(t, { measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'month' });
    const m = new Map<string, number>();
    for (const r of R) m.set(r.fecha.slice(0, 7), (m.get(r.fecha.slice(0, 7)) ?? 0) + r.importe);
    expect(month.rows.map((r) => r[0])).toEqual([...m.keys()].sort());
    month.rows.forEach((r) => near(r[1] as number, m.get(r[0] as string)!));
    const q = runQuery(t, { measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'quarter' });
    expect(q.rows.map((r) => r[0])).toEqual(['2025-Q1', '2025-Q2', '2025-Q3', '2025-Q4', '2026-Q1', '2026-Q2']);
    const y = runQuery(t, { measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'year' });
    expect(y.rows.map((r) => r[0])).toEqual(['2025', '2026']);
    near(y.rows[1][1] as number, sum(R.filter((r) => r.fecha.startsWith('2026')).map((r) => r.unidades)));
    const w = runQuery(t, { measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'week' });
    expect(w.rows[0][0]).toBe('2025-W01'); // 02/01/2025 es jueves de la semana ISO 1
    near(sum(w.rows.map((r) => r[1] as number)), sum(R.map((r) => r.unidades)));
    const d = runQuery(t, { measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['fecha'], timeGrain: 'day', limit: 3 });
    expect(d.rows).toHaveLength(3);
    expect(d.totalRows).toBeGreaterThan(300);
  });
  it('filtros: =, !=, >, >=, <, <=, in, between, contains; fechas dd/mm/aaaa y número "1,000"', () => {
    const cnt = (f: object[]) => runQuery(t, { measures: [{ field: '*', agg: 'count' }], filters: f as never }).rows[0][0];
    expect(cnt([{ field: 'región', op: '=', value: 'norte' }])).toBe(R.filter((r) => r.region === 'Norte').length);
    expect(cnt([{ field: 'región', op: '!=', value: 'Norte' }])).toBe(R.filter((r) => r.region !== 'Norte').length);
    expect(cnt([{ field: 'importe', op: '>', value: 10000 }])).toBe(R.filter((r) => r.importe > 10000).length);
    expect(cnt([{ field: 'importe', op: '>=', value: '$10,000' }])).toBe(R.filter((r) => r.importe >= 10000).length);
    expect(cnt([{ field: 'unidades', op: '<', value: 3 }])).toBe(R.filter((r) => r.unidades < 3).length);
    expect(cnt([{ field: 'unidades', op: '<=', value: 3 }])).toBe(R.filter((r) => r.unidades <= 3).length);
    expect(cnt([{ field: 'región', op: 'in', value: ['Norte', 'Sur'] }])).toBe(R.filter((r) => ['Norte', 'Sur'].includes(r.region)).length);
    expect(cnt([{ field: 'fecha', op: 'between', value: ['2026-01-01', '2026-03-31'] }])).toBe(R.filter((r) => r.fecha >= '2026-01-01' && r.fecha <= '2026-03-31').length);
    expect(cnt([{ field: 'fecha', op: '>=', value: '01/06/2026' }])).toBe(R.filter((r) => r.fecha >= '2026-06-01').length);
    expect(cnt([{ field: 'producto', op: 'contains', value: 'monitor' }])).toBe(R.filter((r) => r.producto.toLowerCase().includes('monitor')).length);
    expect(cnt([{ field: 'región', op: '=', value: 'Norte' }, { field: 'canal', op: '=', value: 'Tienda' }])).toBe(R.filter((r) => r.region === 'Norte' && r.canal === 'Tienda').length);
  });
  it('top N con orden por medida y dos dimensiones', () => {
    const res = runQuery(t, { measures: [{ field: 'importe', agg: 'sum' }], dimensions: ['producto'], sort: [{ by: 'importe', dir: 'desc' }], limit: 3 });
    const m = new Map<string, number>();
    for (const r of R) m.set(r.producto, (m.get(r.producto) ?? 0) + r.importe);
    const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    expect(res.rows.map((r) => r[0])).toEqual(top.map((x) => x[0]));
    expect(res.totalRows).toBe(8);
    const two = runQuery(t, { measures: [{ field: 'unidades', agg: 'sum' }], dimensions: ['región', 'canal'] });
    expect(two.totalRows).toBe(15);
    const total = two.rows.reduce((a, r) => a + (r[2] as number), 0);
    expect(total).toBe(sum(R.map((r) => r.unidades)));
  });
  it('errores claros: columna inexistente, suma de texto', () => {
    expect(() => runQuery(t, { measures: [{ field: 'ventas', agg: 'sum' }] })).toThrow(/No existe la columna «ventas».*Columnas disponibles: fecha/);
    expect(() => runQuery(t, { measures: [{ field: 'cliente', agg: 'sum' }] })).toThrow(/no es numérica/);
    try {
      runQuery(t, { measures: [{ field: 'x', agg: 'sum' }] });
    } catch (e) {
      expect(e).toBeInstanceOf(UserError);
      expect((e as UserError).en).toMatch(/does not exist/);
    }
  });
});

describe('detección de formatos y codificaciones', () => {
  it('latin1 con ; y coma decimal; miles con punto; fechas dd-mm-aaaa', () => {
    const text = 'Fecha;Ciudad;Monto\r\n15-03-2026;Mérida;1.234,50\r\n20-03-2026;León;2.000,00\r\n21-03-2026;Cancún;999,99\r\n';
    const buf = Buffer.from(text, 'latin1');
    expect(decodeText(new Uint8Array(buf)).encoding).toBe('latin1');
    const t = tableFromBuffer(buf, 'datos.csv');
    expect(t.delimiter).toBe(';');
    expect(t.encoding).toBe('latin1');
    expect(t.columns[0]).toMatchObject({ type: 'date', dateOrder: 'dmy' });
    expect(t.columns[1].name).toBe('Ciudad');
    expect(t.rows[0][1]).toBe('Mérida');
    expect(t.columns[2]).toMatchObject({ type: 'number', decimals: 2, decimalSep: ',', thousandsSep: '.' });
    expect(t.rows.map((r) => r[2])).toEqual([1234.5, 2000, 999.99]);
    expect(formatValue(1234.5, t.columns[2])).toBe('1.234,50');
  });
  it('fechas mm/dd/aaaa por evidencia (día > 12 en el segundo campo) y dd/mm cuando hay evidencia', () => {
    const us = inferColumn('d', ['03/15/2026', '04/02/2026', '12/31/2026']);
    expect(us.meta).toMatchObject({ type: 'date', dateOrder: 'mdy', format: 'mm/dd/yyyy' });
    expect(us.values).toEqual(['2026-03-15', '2026-04-02', '2026-12-31']);
    const eu = inferColumn('d', ['15/03/2026', '04/02/2026']);
    expect(eu.meta.dateOrder).toBe('dmy');
    expect(eu.values).toEqual(['2026-03-15', '2026-02-04']);
    const amb = inferColumn('d', ['03/04/2026', '05/06/2026']);
    expect(amb.meta.dateOrderGuessed).toBe(true);
  });
  it('moneda MXN/USD/€, miles y negativos entre paréntesis', () => {
    const mxn = inferColumn('m', ['$1,234.50 MXN', '$99.00 MXN', '($10.25) MXN']);
    expect(mxn.meta).toMatchObject({ type: 'currency', unit: 'MXN', decimals: 2 });
    expect(mxn.values).toEqual([1234.5, 99, -10.25]);
    expect(inferColumn('m', ['USD 1,000', 'USD 2,500']).meta).toMatchObject({ type: 'currency', unit: 'USD' });
    const eur = inferColumn('m', ['€1.234,56', '€78,90']);
    expect(eur.meta).toMatchObject({ type: 'currency', unit: 'EUR', decimalSep: ',', thousandsSep: '.' });
    expect(eur.values).toEqual([1234.56, 78.9]);
  });
  it('porcentajes, booleanos, ids y códigos con ceros a la izquierda', () => {
    expect(inferColumn('p', ['12.5%', '8%', '100%']).meta).toMatchObject({ type: 'percent', decimals: 1 });
    expect(inferColumn('p', ['12.5%', '8%']).values).toEqual([0.125, 0.08]);
    expect(inferColumn('b', ['Sí', 'No', 'Sí']).meta.type).toBe('boolean');
    expect(inferColumn('b', [true, false]).meta.type).toBe('boolean');
    expect(inferColumn('folio', ['1001', '1002', '1003', '1004']).meta.type).toBe('id');
    expect(inferColumn('cp', ['01234', '00567', '04100']).meta.type).not.toBe('integer');
  });
  it('serial de Excel y formatos de fecha', () => {
    expect(excelSerialToIso(45658)).toBe('2025-01-01');
    expect(excelSerialToIso(45658.5)).toBe('2025-01-01T12:00:00');
    expect(isDateFormat('dd/mm/yyyy')).toBe(true);
    expect(isDateFormat('"$"#,##0.00')).toBe(false);
    expect(isDateFormat('0.0%')).toBe(false);
    expect(isDateFormat('General')).toBe(false);
  });
  it('CSV: comillas, saltos de línea dentro de comillas, "" escapado, detección de delimitador', () => {
    const r = parseCsv('a|b|c\n1|"x|y"|"dice ""hola""\nlinea2"\n');
    expect(r.delimiter).toBe('|');
    expect(r.rows).toEqual([['a', 'b', 'c'], ['1', 'x|y', 'dice "hola"\nlinea2']]);
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
  });
  it('errores: archivo inexistente, .xls antiguo, JSON inválido', () => {
    expect(() => loadTable(path.join(FIX, 'no-existe.csv'))).toThrow(/No encuentro el archivo de datos/);
    expect(() => tableFromBuffer(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), 'viejo.xls')).toThrow(/Excel antiguo/);
    expect(() => tableFromBuffer(Buffer.from('{no json'), 'x.json')).toThrow(/JSON no es válido/);
  });
});
