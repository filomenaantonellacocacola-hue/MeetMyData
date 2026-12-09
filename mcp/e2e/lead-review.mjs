// Revisión del Lead T15: cliente MCP real contra el bundle, con MIS datos (gastos.csv, ; y coma decimal).
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const work = 'C:/Users/PC/AppData/Local/hermes/cache/scratch/mmd/lead_mcp';
const server = 'D:/MeetMyData/codigo/mcp/dist/meet-my-data-mcp.mjs';
const truth = JSON.parse(fs.readFileSync(path.join(work, 'truth.json'), 'utf8'));
fs.rmSync(path.join(work, 'meet-my-data'), { recursive: true, force: true });
const env = { ...process.env, MEETMYDATA_HOME: path.join(work, 'no-existe-compartida') };
const client = new Client({ name: 'lead-review', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], cwd: work, env, stderr: 'pipe' }));
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? '';
  if (r.isError) return { __error: text };
  return JSON.parse(text);
};
const out = [];
const check = (n, c, x = '') => out.push((c ? 'OK  ' : 'MAL ') + n + (x !== '' ? ' → ' + x : ''));
const near = (a, b) => Math.abs(a - b) < 0.011;

const tools = (await client.listTools()).tools.map((t) => t.name);
check('11 herramientas', tools.length === 11, tools.join(','));

const prof = await call('profile_data', { path: 'datos/gastos.csv' });
if (prof.__error) { console.log('profile error', prof.__error); process.exit(1); }
const col = (n) => prof.columns.find((c) => c.name === n);
check('perfil: 1500 filas', prof.rows === 1500, String(prof.rows));
check('Fecha → date', col('Fecha')?.type === 'date', col('Fecha')?.type + ' ' + col('Fecha')?.format);
check('Monto (coma decimal) → number/currency con suma exacta', ['number', 'currency'].includes(col('Monto')?.type) && near(col('Monto')?.sum, truth.total), `${col('Monto')?.type} ${col('Monto')?.format} sum=${col('Monto')?.sum} real=${truth.total}`);
check('Área → category con top', col('Área')?.type === 'category' && (col('Área')?.top ?? []).length === 5, col('Área')?.type);
check('Pagado → boolean', col('Pagado')?.type === 'boolean', col('Pagado')?.type);
check('tendencia mensual (12 meses)', prof.trends?.[0]?.byMonth?.length === 12, JSON.stringify(prof.trends?.map((t) => t.measure)));

const q = await call('query_data', { path: 'datos/gastos.csv', measures: [{ field: 'Monto', agg: 'sum', label: 'Gasto' }], dimensions: ['Área'], sort: [{ by: 'Gasto', dir: 'desc' }] });
const qa = Object.fromEntries(q.rows.map((r) => [r[0], r[1]]));
check('query por área == cálculo independiente', Object.entries(truth.by_area).every(([k, v]) => near(qa[k], v)), JSON.stringify(q.rows[0]));
const qm = await call('query_data', { path: 'datos/gastos.csv', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Fecha'], timeGrain: 'month' });
check('query por mes == cálculo independiente', qm.rows.length === 12 && qm.rows.every((r) => near(r[1], truth.by_month[r[0]])), `${qm.rows.length} filas, ${JSON.stringify(qm.rows[0])}`);
const qf = await call('query_data', { path: 'datos/gastos.csv', measures: [{ field: 'Monto', agg: 'count' }], filters: [{ field: 'Pagado', op: '=', value: 'Sí' }] });
check('filtro Pagado = Sí', qf.rows[0][0] === truth.pagado_si, `${qf.rows[0][0]} vs ${truth.pagado_si}`);

const styles = await call('list_styles', { lang: 'es' });
check('list_styles ≥ 28', styles.length >= 28, String(styles.length));

const spec = {
  name: 'Gastos operativos', description: 'Control de gastos por área', lang: 'es',
  style: { baseStyleId: 'oscuro-bosque' }, canvas: 'desktop', nav: 'tabs', header: true,
  sources: [{ id: 'g', path: 'datos/gastos.csv', name: 'Gastos' }],
  pages: [
    { name: 'Resumen', elements: [
      { type: 'kpi', title: 'Gasto total', data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }] } },
      { type: 'kpi', title: 'Facturas', data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'count' }] } },
      { type: 'chart-line', title: 'Gasto por mes', width: 8, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Fecha'], timeGrain: 'month' } },
      { type: 'chart-bar', title: 'Gasto por área', width: 4, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Área'], sort: 'Monto desc' } },
    ] },
    { name: 'Proveedores', elements: [
      { type: 'table', title: 'Top proveedores', width: 12, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum', label: 'Gasto' }], dimensions: ['Proveedor'], sort: 'Gasto desc', limit: 7 } },
    ] },
  ],
};
const cd = await call('create_dashboard', spec);
if (cd.__error) { console.log('create error', cd.__error); process.exit(1); }
check('create_dashboard escribe .mmd en ./meet-my-data/<slug>/', fs.existsSync(cd.mmdPath) && cd.mmdPath.replace(/\\/g, '/').includes('/meet-my-data/'), cd.mmdPath);
check('no crea la carpeta compartida si no existe', !fs.existsSync(env.MEETMYDATA_HOME) && !cd.sharedCopy);
const mmd = fs.readFileSync(cd.mmdPath, 'utf8');
const doc = JSON.parse(mmd);
check('2 páginas + nav', doc.pages.length === 2, doc.pages.map((p) => p.name + ':' + p.elements.length).join(' '));
// realData: total real
const kpiEl = cd.pages[0].elements.find((e) => e.title === 'Gasto total');
const realKpi = cd.realData[kpiEl.id];
check('realData del KPI == total real', realKpi && near(realKpi.rows[0][0], truth.total), JSON.stringify(realKpi?.rows));
// privacidad: buscar reales en el .mmd
const fmtVariants = (v) => {
  const s2 = v.toFixed(2);
  const [i, d] = s2.split('.');
  const us = Number(i).toLocaleString('en-US') + '.' + d;
  const es = Number(i).toLocaleString('en-US').replace(/,/g, '.') + ',' + d;
  return [s2, us, es, '$' + us, String(v), String(Math.round(v)), Number(Math.round(v)).toLocaleString('en-US')];
};
const realNums = [truth.total, ...Object.values(truth.by_area), ...Object.values(truth.by_month)];
const leaksN = realNums.flatMap((v) => fmtVariants(v).filter((f) => f.length >= 4 && mmd.includes(f)).map((f) => f));
check('ningún total/área/mes real en el .mmd', leaksN.length === 0, leaksN.slice(0, 5).join(' | '));
const names = [...Object.keys(truth.by_area), 'Papelería El Águila', 'Grupo Transmex', 'Nube Azteca SA', 'Consultores Ibarra', 'Café Monteverde', 'Rentas Polanco', 'Imprenta Lumen'];
const leaksT = names.filter((n) => mmd.includes(n));
check('ningún nombre real de área/proveedor en el .mmd', leaksT.length === 0, leaksT.join(', '));
const snap = doc.pages[0].elements.find((e) => e.label === 'Gasto total')?.data?.snapshot;
check('snapshot del .mmd es falso y de escala parecida', snap?.synthetic === true && snap.rows[0][0] > truth.total / 10 && snap.rows[0][0] < truth.total * 10, JSON.stringify(snap?.rows));
const fields = doc.dataSources[0].fields.map((f) => `${f.name}:${f.type}:${f.format ?? ''}:${f.example ?? ''}`);
console.log('fields', fields.join(' | '));
const side = fs.readdirSync(path.dirname(cd.mmdPath));
console.log('archivos en la carpeta:', side.join(', '));
const v = await call('validate_project', { path: cd.mmdPath });
check('validate_project ok', v.ok === true, JSON.stringify(v.errors ?? v.__error));
const rb = await call('rebuild_dashboard', { mmdPath: cd.mmdPath });
check('rebuild recalcula el total real', near(rb.realData?.[kpiEl.id]?.rows?.[0]?.[0], truth.total), JSON.stringify(rb.__error ?? rb.missingData));
fs.copyFileSync(cd.mmdPath, 'D:/MeetMyData/notas/pruebas/T15/lead-gastos.mmd');
console.log(out.join('\n'));
console.log('MAL:', out.filter((l) => l.startsWith('MAL')).length);
await client.close();
