// Revisión del Lead T19: ruta con espacios/acentos, stale → rebuild, sugerencia de moneda.
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const base = 'C:/Users/PC/AppData/Local/hermes/cache/scratch/mmd/lead_t19';
const work = path.join(base, 'Mis documentos', 'Año fiscal');
fs.rmSync(base, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'Datos ñandú'), { recursive: true });
const dataFile = path.join(work, 'Datos ñandú', 'gastos de operación 2026.csv');
fs.copyFileSync('C:/Users/PC/AppData/Local/hermes/cache/scratch/mmd/lead_mcp/datos/gastos.csv', dataFile);
const truth = JSON.parse(fs.readFileSync('C:/Users/PC/AppData/Local/hermes/cache/scratch/mmd/lead_mcp/truth.json', 'utf8'));

const client = new Client({ name: 'lead-t19', version: '1' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['D:/MeetMyData/codigo/mcp/dist/meet-my-data-mcp.mjs'], cwd: work, env: { ...process.env, MEETMYDATA_HOME: path.join(base, 'sin-compartida') }, stderr: 'pipe' }));
const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); const t = r.content?.[0]?.text ?? ''; return r.isError ? { __error: t } : JSON.parse(t); };
const out = []; const check = (n, c, x = '') => out.push((c ? 'OK  ' : 'MAL ') + n + (x !== '' ? ' → ' + x : ''));
const near = (a, b) => Math.abs(a - b) < 0.011;

// ruta absoluta con barras invertidas, espacios, acentos y ñ
const prof = await call('profile_data', { path: dataFile.replace(/\//g, '\\') });
check('perfil con ruta rara (\\\\, espacios, ñ, acentos)', !prof.__error && prof.rows === 1500, prof.__error ?? String(prof.rows));
const monto = prof.columns?.find((c) => c.name === 'Monto');
check('Monto: sugerencia de moneda sin cambiar el tipo', monto?.type === 'number' && monto?.suggestedType === 'currency', `${monto?.type} ${monto?.suggestedType} ${monto?.suggestedUnit ?? ''}`);
// ruta relativa al cwd
const prof2 = await call('profile_data', { path: 'Datos ñandú/gastos de operación 2026.csv' });
check('ruta relativa con acentos', !prof2.__error && prof2.rows === 1500, prof2.__error ?? '');
// error claro
const bad = await call('profile_data', { path: 'Datos ñandú/no-existe.csv' });
check('error claro al no existir', !!bad.__error && /no (existe|encuentro|encontr)/i.test(bad.__error), (bad.__error ?? '').slice(0, 140));

const cd = await call('create_dashboard', {
  name: 'Gastos con acentos', lang: 'es', style: { baseStyleId: 'saas-limpio' },
  sources: [{ id: 'g', path: 'Datos ñandú/gastos de operación 2026.csv' }],
  pages: [{ name: 'Resumen', elements: [
    { type: 'kpi', title: 'Gasto', data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }] } },
    { type: 'chart-bar', title: 'Gasto por área', width: 6, data: { sourceId: 'g', measures: [{ field: 'Monto', agg: 'sum' }], dimensions: ['Área'] } },
    { type: 'filter-dropdown', title: 'Área', width: 3, data: { sourceId: 'g', dimensions: ['Área'] } },
  ] }],
});
check('create_dashboard con filtro sin measures', !cd.__error && fs.existsSync(cd.mmdPath) && fs.existsSync(cd.htmlPath), cd.__error ?? '');
const html = fs.readFileSync(cd.htmlPath, 'utf8');
check('HTML con total real en formato de moneda', /\$\s?109[.,]185[.,]031[.,]30|\$\s?109[.,]2\s?M/.test(html), (html.match(/\$\s?109[^<]{0,14}/) ?? [''])[0]);

// el usuario cambia suma → promedio en la app (la app pone stale)
const doc = JSON.parse(fs.readFileSync(cd.mmdPath, 'utf8'));
const bar = doc.pages[0].elements.find((e) => e.label === 'Gasto por área');
const fakeBefore = JSON.stringify(bar.data.snapshot.rows);
bar.data.measures[0].agg = 'avg';
bar.data.snapshot.stale = true;
fs.writeFileSync(cd.mmdPath, JSON.stringify(doc, null, 2));
const rb = await call('rebuild_dashboard', { mmdPath: cd.mmdPath });
const after = JSON.parse(fs.readFileSync(cd.mmdPath, 'utf8')).pages[0].elements.find((e) => e.id === bar.id);
check('rebuild quita stale', after.data.snapshot.stale === undefined, JSON.stringify(after.data.snapshot.stale));
check('rebuild regenera el falso', JSON.stringify(after.data.snapshot.rows) !== fakeBefore && after.data.snapshot.synthetic === true);
const realAvg = rb.realData?.[bar.id];
const n = 1500 / 5;
check('el real ahora es promedio (no suma)', realAvg && realAvg.rows.every((r) => r[1] < 200000), JSON.stringify(realAvg?.rows?.[0]));
const mmdTxt = fs.readFileSync(cd.mmdPath, 'utf8');
check('sigue sin nombres reales en el .mmd', !['Tecnología', 'Recursos Humanos', 'Marketing Digital'].some((x) => mmdTxt.includes(x)));
console.log(out.join('\n')); console.log('MAL:', out.filter((l) => l.startsWith('MAL')).length);
await client.close();
