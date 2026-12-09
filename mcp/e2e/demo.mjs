// Prueba de punta a punta con un cliente MCP REAL: lanza `node dist/meet-my-data-mcp.mjs` por stdio con el cliente del SDK,
// lista herramientas y hace profile → query → create_dashboard → validate → rebuild. Deja el .mmd de ejemplo en la carpeta de salida.
//   node mcp/e2e/demo.mjs [carpetaDeSalida]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const mcpDir = path.resolve(here, '..');
const serverFile = path.join(mcpDir, 'dist', 'meet-my-data-mcp.mjs');
const outRoot = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'mmd-e2e'));

// carpeta de trabajo de la "IA": datos adentro; carpeta compartida de prueba (existe → se copian los archivos)
const work = path.join(outRoot, 'trabajo');
const home = path.join(outRoot, 'compartida');
fs.rmSync(outRoot, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'datos'), { recursive: true });
fs.mkdirSync(home, { recursive: true });
for (const f of ['ventas.csv', 'ventas.xlsx', 'ventas.json']) fs.copyFileSync(path.join(mcpDir, 'fixtures', f), path.join(work, 'datos', f));

// el servidor no arranca solo dentro de vitest (VITEST=true): se quita de lo que hereda
const childEnv = { ...process.env, MEETMYDATA_HOME: home };
delete childEnv.VITEST;
const transport = new StdioClientTransport({ command: process.execPath, args: [serverFile], cwd: work, env: childEnv, stderr: 'pipe' });
const client = new Client({ name: 'mmd-e2e', version: '1.0.0' });
await client.connect(transport);

const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? '';
  if (r.isError) throw new Error(`${name}: ${text}`);
  return JSON.parse(text);
};

const steps = [];
const ok = (name, cond, extra = '') => {
  steps.push([name, !!cond]);
  console.log(cond ? 'OK   ' : 'FALLA', name, extra);
};

const tools = (await client.listTools()).tools;
const names = tools.map((t) => t.name).sort();
const expected = ['build_html', 'create_dashboard', 'create_style', 'get_style', 'install_style', 'list_components', 'list_styles', 'profile_data', 'query_data', 'rebuild_dashboard', 'set_element_data', 'validate_project'];
ok('lista las 12 herramientas del contrato', JSON.stringify(names) === JSON.stringify(expected), names.join(','));
ok('todas traen descripción útil (con ejemplo)', tools.every((t) => (t.description ?? '').length > 120 && /Ejemplo|ejemplo/.test(t.description ?? '')));

const styles = await call('list_styles', { mode: 'light', family: 'corporativo' });
ok('list_styles filtra por familia y modo', styles.length >= 1 && styles.every((s) => s.mode === 'light' && s.family === 'corporativo' && s.source === 'catalog'), styles.map((s) => s.id).join(','));
const comps = await call('list_components', {});
ok('list_components devuelve los 24 moldes', comps.length === 24 && comps.find((c) => c.type === 'kpi').defaultSize.w === 336);

const prof = await call('profile_data', { path: 'datos/ventas.xlsx' });
ok('profile_data (xlsx): 2000 filas, importe moneda, fecha date', prof.rows === 2000 && prof.columns.find((c) => c.name === 'importe').type === 'currency' && prof.columns.find((c) => c.name === 'fecha').type === 'date', `hojas=${prof.sheets}`);
const q = await call('query_data', { path: 'datos/ventas.csv', measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }], dimensions: ['región'], sort: [{ by: 'Ventas', dir: 'desc' }], limit: 3 });
ok('query_data: top 3 regiones', q.rows.length === 3 && q.totalRows === 5 && q.columns.join() === 'región,Ventas', JSON.stringify(q.rows[0]));

const sum = (f, extra = {}) => ({ sourceId: 'v', measures: [{ field: f, agg: 'sum' }], ...extra });
const spec = {
  name: 'Ventas 2026',
  description: 'Seguimiento de ventas para dirección comercial',
  lang: 'es',
  style: { baseStyleId: styles[0].id },
  canvas: 'desktop',
  nav: 'tabs',
  header: true,
  sources: [{ id: 'v', path: 'datos/ventas.csv', name: 'Ventas' }],
  pages: [
    {
      name: 'Resumen',
      note: 'Vista general para la junta semanal',
      elements: [
        { type: 'kpi', title: 'Ventas del periodo', width: 3, data: sum('importe'), props: { sparkline: true }, note: 'Resaltar en rojo si cae' },
        { type: 'kpi', title: 'Unidades vendidas', width: 3, data: sum('unidades') },
        { type: 'kpi', title: 'Clientes activos', width: 3, data: { sourceId: 'v', measures: [{ field: 'cliente', agg: 'count-distinct' }] } },
        { type: 'kpi', title: 'Descuento promedio', width: 3, data: { sourceId: 'v', measures: [{ field: 'descuento', agg: 'avg' }] } },
        { type: 'chart-line', title: 'Ventas por mes', width: 8, data: sum('importe', { dimensions: ['fecha'], timeGrain: 'month' }) },
        { type: 'chart-donut', title: 'Ventas por canal', width: 4, data: sum('importe', { dimensions: ['canal'] }) },
        { type: 'chart-bar', title: 'Ventas por región', width: 6, data: sum('importe', { dimensions: ['región'] }) },
        { type: 'chart-bar', title: 'Productos más vendidos', width: 6, props: { orientation: 'horizontal' }, data: sum('importe', { dimensions: ['producto'], sort: [{ by: 'importe', dir: 'desc' }], limit: 5 }) },
        { type: 'text', title: 'Los hallazgos van en la respuesta de la IA, no en el archivo', width: 12, height: 'S' },
      ],
    },
    {
      name: 'Productos',
      note: 'Detalle por producto y canal',
      elements: [
        { type: 'table', title: 'Detalle por producto', width: 12, height: 'L', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum', label: 'Ventas' }, { field: 'unidades', agg: 'sum', label: 'Unidades' }], dimensions: ['producto', 'canal'], sort: [{ by: 'Ventas', dir: 'desc' }], limit: 12 } },
        { type: 'chart-column-stacked', title: 'Unidades por región y canal', width: 6, data: sum('unidades', { dimensions: ['región', 'canal'] }) },
        { type: 'chart-heatmap', title: 'Ventas por región y trimestre', width: 6, data: sum('importe', { dimensions: ['región', 'fecha'], timeGrain: 'quarter' }) },
      ],
    },
    {
      name: 'Clientes',
      note: 'Los clientes que más compran',
      elements: [
        { type: 'filter-dropdown', title: 'Región', width: 3, data: { sourceId: 'v', measures: [], dimensions: ['región'] } },
        { type: 'filter-date', title: 'Periodo', width: 3, data: { sourceId: 'v', measures: [], dimensions: ['fecha'] } },
        { type: 'chart-progress', title: 'Avance de la meta', width: 3, data: sum('importe') },
        { type: 'table', title: 'Principales clientes', width: 12, height: 'L', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum', label: 'Compras' }], dimensions: ['cliente'], sort: [{ by: 'Compras', dir: 'desc' }], limit: 10 } },
      ],
    },
  ],
};
const created = await call('create_dashboard', spec);
ok('create_dashboard escribe el .mmd', fs.existsSync(created.mmdPath) && created.mmdPath.endsWith('ventas-2026.mmd'), created.mmdPath);
ok('copia en la carpeta compartida (existe)', created.sharedCopy && fs.existsSync(created.sharedCopy), created.sharedCopy);
ok('3 páginas con navegación y encabezado', created.pages.length === 3 && created.pages.every((p) => p.elements.some((e) => e.type === 'tabs') && p.elements.some((e) => e.type === 'header')));
const nData = Object.keys(created.realData).length;
ok('devuelve datos REALES por elemento (todos los de datos)', nData >= 14 && Object.values(created.realData).every((s) => s.synthetic === false), `${nData} elementos`);
console.log('   avisos:', created.warnings.length ? created.warnings.join(' | ') : '(ninguno)');
const mmdText = fs.readFileSync(created.mmdPath, 'utf8');
fs.copyFileSync(created.mmdPath, path.join(outRoot, 'ventas-2026.mmd')); // copia limpia (antes de la "edición" de abajo) para abrirla en la app
const doc = JSON.parse(mmdText);
ok('el .mmd es v2 con 3 páginas y snapshots falsos', doc.version === 2 && doc.pages.length === 3 && doc.pages.flatMap((p) => p.elements).filter((e) => e.data).every((e) => e.data.snapshot.synthetic === true));

const val = await call('validate_project', { path: created.mmdPath });
ok('validate_project: ok y sin errores', val.ok && val.errors.length === 0, `avisos: ${val.warnings.map((w) => w.code).join(',') || 'ninguno'}`);

// ---- T18: el HTML final con datos reales
const xOf = (html, id) => new RegExp(`id="e-${id}"[^>]*style="--x:([\\d.]+)%`).exec(html)?.[1];
ok('create_dashboard devuelve htmlPath y el archivo existe', created.htmlPath && created.htmlPath.endsWith('ventas-2026.html') && fs.existsSync(created.htmlPath), created.htmlPath);
const html0 = fs.readFileSync(created.htmlPath, 'utf8');
ok('el HTML es autocontenido (sin red) y trae los 3 nombres de página', !/(src|href)="https?:/.test(html0) && ['Resumen', 'Productos', 'Clientes'].every((n) => html0.includes(`>${n}<`)), `${(html0.length / 1024).toFixed(0)} KB`);
ok('el HTML NO se copia a la carpeta compartida (lleva datos reales)', !fs.existsSync(path.join(home, 'proyectos', 'ventas-2026.html')) && fs.readdirSync(path.join(home, 'proyectos')).every((f) => !f.endsWith('.html')));
const home0 = xOf(html0, 'kpi-1');

// el usuario mueve un KPI y agrega un elemento nuevo: el HTML refleja el cambio
const moved = JSON.parse(fs.readFileSync(created.mmdPath, 'utf8'));
moved.pages[0].elements.find((e) => e.id === 'kpi-1').x = 100;
fs.writeFileSync(created.mmdPath, JSON.stringify(moved, null, 2));
const rbMoved = await call('rebuild_dashboard', { mmdPath: created.mmdPath });
const html1 = fs.readFileSync(created.htmlPath, 'utf8');
ok('rebuild_dashboard re-genera el HTML y refleja el elemento movido', rbMoved.htmlPath === created.htmlPath && xOf(html1, 'kpi-1') === String(Math.round((100 / 1440) * 10000) / 100) && home0 !== xOf(html1, 'kpi-1'), `antes ${home0}% → ahora ${xOf(html1, 'kpi-1')}%`);
const bh = await call('build_html', { mmdPath: created.mmdPath, outPath: 'salida/ventas-copia.html', lang: 'es' });
ok('build_html escribe en la ruta pedida y reporta páginas/elementos', fs.existsSync(bh.htmlPath) && bh.pages === 3 && bh.elements > 20 && bh.filtersLive === true && bh.fonts.length >= 1, `${bh.pages} páginas, ${bh.elements} elementos, fuentes: ${bh.fonts.join(',')}, ${(bh.bytes / 1024).toFixed(0)} KB`);
const refuse = await client.callTool({ name: 'build_html', arguments: { mmdPath: created.mmdPath, outPath: path.join(home, 'proyectos', 'x.html') } });
ok('build_html rechaza guardar el HTML (datos reales) en la carpeta compartida', refuse.isError === true && /carpeta compartida/.test(refuse.content?.[0]?.text ?? ''), (refuse.content?.[0]?.text ?? '').slice(0, 90));
const refuse2 = await client.callTool({ name: 'build_html', arguments: { mmdPath: created.mmdPath, outPath: '../fuera.html' } });
ok('build_html rechaza rutas fuera de la carpeta de trabajo', refuse2.isError === true, (refuse2.content?.[0]?.text ?? '').slice(0, 80));

// el usuario "edita" el .mmd: agrega un elemento de datos nuevo sin datos y la IA reconstruye
const edited = JSON.parse(mmdText);
edited.pages[0].elements.push({ id: 'nuevo-1', kind: 'component', componentType: 'chart-pie', x: 24, y: 1200, width: 336, height: 300, rotation: 0, label: 'Ventas por producto', note: '', style: {}, props: {} });
fs.writeFileSync(created.mmdPath, JSON.stringify(edited, null, 2));
let rb = await call('rebuild_dashboard', { mmdPath: created.mmdPath });
ok('rebuild_dashboard detecta el elemento nuevo sin datos', rb.missingData.length === 1 && rb.missingData[0].elementId === 'nuevo-1' && rb.changed === false, JSON.stringify(rb.missingData));
ok('rebuild_dashboard recalcula los reales de lo demás', Object.keys(rb.realData).length === nData, `${Object.keys(rb.realData).length} elementos`);
const set = await call('set_element_data', { mmdPath: created.mmdPath, elementId: 'nuevo-1', data: sum('importe', { dimensions: ['producto'] }) });
ok('set_element_data devuelve el real de ese elemento', set.realData.synthetic === false && set.realData.rows.length === 8, `${set.realData.rows.length} filas`);
rb = await call('rebuild_dashboard', { mmdPath: created.mmdPath });
ok('rebuild_dashboard ya no tiene elementos sin datos', rb.missingData.length === 0 && Object.keys(rb.realData).length === nData + 1);
const after = JSON.parse(fs.readFileSync(created.mmdPath, 'utf8'));
const nuevo = after.pages[0].elements.find((e) => e.id === 'nuevo-1');
ok('el elemento nuevo quedó con dato falso y props', nuevo.data.snapshot.synthetic === true && nuevo.props.items.split(',').length >= 3, nuevo.props.items);
const html2 = fs.readFileSync(created.htmlPath, 'utf8');
ok('el HTML incluye el elemento agregado (con sus datos reales)', html2.includes('id="e-nuevo-1"') && html2.length > html1.length, '');

// estilo propio por MCP
const st = await call('create_style', { tokens: { id: 'marca-demo', name: { es: 'Marca demo', en: 'Demo brand' }, mode: 'light', palette: { background: 'rgb(250,250,252)', surface: '#fff', text: '#111', primary: 'teal' } }, source: 'prueba e2e' });
ok('create_style acepta tokens sueltos y avisa lo corregido', st.id === 'marca-demo' && st.errors.length === 0 && st.warnings.length > 0 && fs.existsSync(st.path) && fs.existsSync(st.sharedCopy), `${st.warnings.length} avisos`);
const st2 = await call('list_styles', { lang: 'en' });
ok('el estilo nuevo aparece en list_styles (source user)', st2.find((s) => s.id === 'marca-demo')?.source === 'user');

// ---- T19: ruta con espacios y acentos (con "\" en Windows), Excel con varias hojas y título, moneda sugerida, stale
const folder = path.join(work, 'Mis documentos', 'Datos año');
fs.mkdirSync(folder, { recursive: true });
const xl = path.join(folder, 'reporte gastos 2026.xlsx');
fs.copyFileSync(path.join(mcpDir, 'fixtures', 'reporte-con-titulo.xlsx'), xl);
const px = await call('profile_data', { path: xl, lang: 'es' });
ok('profile_data con ruta con espacios y acentos: hoja con tabla, encabezados en la fila 4, 60 filas', px.sheet === 'Reporte 2026' && px.headerRow === 4 && px.rows === 60 && px.sheetsInfo.length === 3, `${px.sheet} fila ${px.headerRow}`);
ok('profile_data avisa con notes (hoja elegida y fila de encabezados)', px.notes.length >= 2 && px.notes.some((n) => /fila 4/.test(n)), px.notes.join(' | ').slice(0, 160));
const monto = px.columns.find((c) => c.name === 'Monto');
ok('Monto: type number + suggestedType currency / suggestedUnit MXN', monto.type === 'number' && monto.suggestedType === 'currency' && monto.suggestedUnit === 'MXN', JSON.stringify([monto.type, monto.suggestedType, monto.suggestedUnit]));
const rel = path.join('Mis documentos', 'Datos año', 'reporte gastos 2026.xlsx');
const cx = await call('create_dashboard', { name: 'Gastos con título', lang: 'es', sources: [{ id: 'g', path: rel }], pages: [{ name: 'Resumen', elements: [{ type: 'kpi', title: 'Gasto total', data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }] } }, { type: 'chart-bar', title: 'Por sucursal', data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Sucursal'] } }] }] });
const cdoc = JSON.parse(fs.readFileSync(cx.mmdPath, 'utf8'));
ok('create_dashboard (ruta relativa con espacios): formato de moneda en el .mmd y avisos de lectura', cdoc.pages[0].elements[0].data.measures[0].format === '$#,##0.00' && cx.warnings.some((w) => /fila 4/.test(w)), cdoc.pages[0].elements[0].data.measures[0].format);
ok('el HTML muestra el gasto real con moneda', fs.readFileSync(cx.htmlPath, 'utf8').includes('$273,935.06'));
const cdoc2 = JSON.parse(fs.readFileSync(cx.mmdPath, 'utf8'));
cdoc2.pages[0].elements[0].data.measures[0].agg = 'avg';
cdoc2.pages[0].elements[0].data.snapshot.stale = true; // lo que hace la app al cambiar el enlace
fs.writeFileSync(cx.mmdPath, JSON.stringify(cdoc2, null, 2));
const rs = await call('rebuild_dashboard', { mmdPath: cx.mmdPath });
const cdoc3 = JSON.parse(fs.readFileSync(cx.mmdPath, 'utf8'));
ok('rebuild_dashboard: stale → dato falso nuevo (promedio), sin stale, y refreshed lo dice', rs.refreshed.length === 1 && rs.refreshed[0].reason === 'stale' && cdoc3.pages[0].elements[0].data.snapshot.stale === undefined && cdoc3.pages[0].elements[0].data.snapshot.rows[0][0] < 20000, JSON.stringify(rs.refreshed));
ok('el HTML refleja el promedio real (273935.06 / 60 = 4565.58)', fs.readFileSync(rs.htmlPath, 'utf8').includes('$4,565.58'));
const bad1 = await client.callTool({ name: 'profile_data', arguments: { path: 'no existe/datos año.xlsx' } });
ok('error de archivo inexistente dice qué hacer', bad1.isError === true && /Revisa la ruta/.test(bad1.content[0].text), bad1.content[0].text.slice(0, 120));
// avisos del Lead: "measures" opcional en filtros (create_dashboard y set_element_data)
const cf = await call('create_dashboard', { name: 'Con filtro', sources: [{ id: 'v', path: 'datos/ventas.csv' }], pages: [{ name: 'Uno', elements: [{ type: 'filter-dropdown', title: 'Región', data: { sourceId: 'v', dimensions: ['región'] } }, { type: 'kpi', title: 'Ventas', data: { sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }] } }] }] });
ok('create_dashboard acepta un filtro sin "measures"', fs.existsSync(cf.mmdPath), cf.mmdPath);
const sf = await call('set_element_data', { mmdPath: cf.mmdPath, elementId: JSON.parse(fs.readFileSync(cf.mmdPath, 'utf8')).pages[0].elements[0].id, data: { sourceId: 'v', dimensions: ['canal'] } });
ok('set_element_data acepta un filtro sin "measures" y devuelve los valores distintos', sf.realData.rows.length >= 2, `${sf.realData.rows.length} valores`);

await client.close();
const bad = steps.filter((s) => !s[1]);
console.log(`\nResumen: ${steps.length - bad.length}/${steps.length} OK`);
console.log('MMD:', created.mmdPath);
if (bad.length) process.exitCode = 1;
