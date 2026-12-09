// T18 · build_html: el HTML final con datos REALES. Pruebas con cálculo independiente (no usan el motor de consultas).
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDashboard, rebuildDashboard } from '../mcp/src/dashboard';
import { buildHtml } from '../mcp/src/html/build';
import { makeEnv } from '../mcp/src/env';
import { listStylesTool } from '../mcp/src/styles';
import { UserError } from '../mcp/src/errors';
import { fullSpec } from './helpers/fullSpec';

const fx = (...p: string[]) => path.resolve(__dirname, '..', 'mcp', 'fixtures', ...p);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-html-'));
const money = (n: number) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// ---- ventas: fecha dd/mm/yyyy, importe "$1,234.50", descuento "15%"
interface Venta { iso: string; ym: string; region: string; canal: string; producto: string; unidades: number; importe: number; cliente: string }
function readVentas(): Venta[] {
  const lines = fs.readFileSync(fx('ventas.csv'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).slice(1);
  return lines.map((l) => {
    const m = /^([^,]*),([^,]*),([^,]*),([^,]*),(\d+),"\$([\d,.]+)",(\d+)%,(.*)$/.exec(l)!;
    const [d, mo, y] = m[1].split('/');
    return { iso: `${y}-${mo}-${d}`, ym: `${y}-${mo}`, region: m[2], producto: m[3], canal: m[4], unidades: Number(m[5]), importe: Number(m[6].replace(/,/g, '')), cliente: m[8] };
  });
}

describe('build_html · ventas (todos los moldes, 3 páginas)', () => {
  const dir = tmp();
  const env = makeEnv({ cwd: dir, home: null });
  const ventas = readVentas();
  let html = '';
  let htmlPath = '';

  beforeAll(() => {
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(fx('ventas.csv'), path.join(dir, 'datos', 'ventas.csv'));
    const r = createDashboard(env, fullSpec('saas-limpio', 'Ventas prueba'));
    htmlPath = r.htmlPath!;
    html = fs.readFileSync(htmlPath, 'utf8');
  });

  it('create_dashboard devuelve htmlPath junto al .mmd y el archivo existe', () => {
    expect(htmlPath).toBe(path.join(dir, 'meet-my-data', 'ventas-prueba', 'ventas-prueba.html'));
    expect(fs.existsSync(htmlPath)).toBe(true);
  });

  it('contiene el total REAL con formato completo (tooltip) y compacto (KPI)', () => {
    const total = ventas.reduce((a, v) => a + v.importe, 0);
    expect(html).toContain(money(total));
    expect(html).toMatch(/\$58 M/);
    const unidades = ventas.reduce((a, v) => a + v.unidades, 0);
    expect(html).toContain(unidades.toLocaleString('en-US'));
    expect(html).toContain(String(new Set(ventas.map((v) => v.cliente)).size));
  });

  it('cada barra por región trae su total real en el tooltip', () => {
    for (const reg of ['Norte', 'Centro', 'Occidente', 'Sur', 'Sureste']) {
      const t = ventas.filter((v) => v.region === reg).reduce((a, v) => a + v.importe, 0);
      expect(html, reg).toContain(`data-tip="${reg}&#10;${money(t)}"`);
    }
  });

  it('la variación del KPI es la real (último mes vs. mes anterior)', () => {
    const byMonth = new Map<string, number>();
    for (const v of ventas) byMonth.set(v.ym, (byMonth.get(v.ym) ?? 0) + v.importe);
    const months = [...byMonth.keys()].sort();
    const a = byMonth.get(months[months.length - 1])!;
    const b = byMonth.get(months[months.length - 2])!;
    const pct = (((a - b) / b) * 100).toFixed(1);
    expect(html).toContain(`${pct}%`);
  });

  it('no hace peticiones de red ni referencia recursos externos', () => {
    expect(html).not.toMatch(/(src|href|action)=["']https?:/i);
    expect(html).not.toMatch(/url\(\s*["']?https?:/i);
    expect(html).not.toMatch(/@import/i);
    expect(html).not.toMatch(/<link[^>]+rel=["']stylesheet/i);
    expect(html).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/);
    // "http" solo puede aparecer en el espacio de nombres SVG y en comentarios/licencias
    const sinNs = html.replace(/xmlns=["']http:\/\/www\.w3\.org\/2000\/svg["']/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const sueltos = sinNs.match(/https?:\/\/[^\s"'<>)]+/g) ?? [];
    // el único permitido es el enlace "Hecho con" si existiera; no debe haber ninguno hoy
    expect(sueltos.filter((u) => !/w3\.org/.test(u))).toEqual([]);
  });

  it('tamaño razonable y sin valores rotos', () => {
    expect(html.length).toBeLessThan(1_200_000);
    expect(html).not.toMatch(/\bNaN\b|undefined|Infinity|\[object Object\]/);
  });

  it('trae las 3 páginas con menú por hash, la cuadrícula que replica el plano y el pie', () => {
    for (const n of ['Resumen', 'Análisis', 'Detalle']) expect(html).toContain(`>${n}<`);
    expect(html.match(/<section[^>]+data-page=/g)?.length).toBe(3);
    expect(html).toContain('Hecho con Meet my data');
    expect(html).toMatch(/@media[^{]*max-width/);
    expect(html).toContain('lang="es"');
  });

  it('dibuja las gráficas como SVG (una por molde de datos) y avisa del molde sin datos', () => {
    const svgs = html.match(/<svg[^>]+role="img"/g)?.length ?? 0;
    expect(svgs).toBeGreaterThanOrEqual(15);
    expect(html).toContain('Sin datos enlazados');
  });

  it('los filtros quedan activos: el HTML lleva las filas necesarias y el motor de consultas', () => {
    const r = buildHtml(env, { mmdPath: 'meet-my-data/ventas-prueba/ventas-prueba.mmd' });
    expect(r.filtersLive).toBe(true);
    expect(html).toContain('data-f=');
    expect(html).toMatch(/type="date"/);
    expect(r.fonts.length).toBeGreaterThan(0);
  });

  it('incrusta fuentes del estilo en base64 (sin red) y con respaldo de sistema', () => {
    expect(html).toMatch(/@font-face[^}]+url\(data:font\/woff2;base64,/);
    expect(html).toMatch(/--font-body:[^;]*(sans-serif|serif|monospace)/);
  });

  it('el título y textos con HTML se escapan', () => {
    const d = tmp();
    fs.mkdirSync(path.join(d, 'datos'));
    fs.copyFileSync(fx('ventas.csv'), path.join(d, 'datos', 'ventas.csv'));
    const e = makeEnv({ cwd: d, home: null });
    const spec = fullSpec('saas-limpio', 'Ventas <script>alert(1)</script>');
    spec.pages[0].elements.push({ type: 'text', title: '<img src=x onerror=alert(2)> & "comillas"', width: 6 });
    const r = createDashboard(e, spec);
    const h = fs.readFileSync(r.htmlPath!, 'utf8');
    expect(h).not.toContain('<script>alert(1)');
    expect(h).not.toContain('<img src=x');
    expect(h).toContain('&lt;img src=x');
  });

  it('rebuild_dashboard tras mover un elemento regenera el HTML con la nueva posición', () => {
    const mmd = path.join(dir, 'meet-my-data', 'ventas-prueba', 'ventas-prueba.mmd');
    const doc = JSON.parse(fs.readFileSync(mmd, 'utf8'));
    const el = doc.pages[0].elements[3];
    const before = new RegExp(`id="e-${el.id}"[^>]*--x:([\\d.]+)%`).exec(html)![1];
    el.x += 120;
    fs.writeFileSync(mmd, JSON.stringify(doc));
    const r = rebuildDashboard(env, { mmdPath: mmd });
    expect(r.htmlPath).toBe(htmlPath);
    const h2 = fs.readFileSync(htmlPath, 'utf8');
    const after = new RegExp(`id="e-${el.id}"[^>]*--x:([\\d.]+)%`).exec(h2)![1];
    expect(Number(after)).toBeGreaterThan(Number(before));
  });

  it('build_html con outPath escribe donde se pide, pero solo dentro de la carpeta de trabajo', () => {
    const r = buildHtml(env, { mmdPath: 'meet-my-data/ventas-prueba/ventas-prueba.mmd', outPath: 'salida/copia.html' });
    expect(fs.existsSync(path.join(dir, 'salida', 'copia.html'))).toBe(true);
    expect(r.htmlPath).toBe(path.join(dir, 'salida', 'copia.html'));
    expect(() => buildHtml(env, { mmdPath: 'meet-my-data/ventas-prueba/ventas-prueba.mmd', outPath: '../fuera.html' })).toThrow(UserError);
  });

  it('el HTML con datos reales no se guarda en la carpeta compartida', () => {
    const home = tmp();
    fs.mkdirSync(path.join(home, 'proyectos'), { recursive: true });
    const e = makeEnv({ cwd: dir, home });
    expect(() => buildHtml(e, { mmdPath: 'meet-my-data/ventas-prueba/ventas-prueba.mmd', outPath: path.join(home, 'proyectos', 'x.html') })).toThrow(/compartida/);
  });

  it('un .mmd sin datos enlazados genera un HTML válido (solo diseño)', () => {
    const d = tmp();
    const e = makeEnv({ cwd: d, home: null });
    const r = createDashboard(e, { name: 'Solo diseño', pages: [{ name: 'Uno', elements: [{ type: 'kpi', title: 'Algo', width: 3 }, { type: 'chart-bar', title: 'Otra', width: 6 }] }] });
    const h = fs.readFileSync(r.htmlPath!, 'utf8');
    expect(h).toContain('Solo diseño');
    expect(h).not.toMatch(/\bNaN\b|undefined/);
  });
});

describe('build_html · los 28 estilos', () => {
  const dir = tmp();
  const env = makeEnv({ cwd: dir, home: null });
  beforeAll(() => {
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.copyFileSync(fx('ventas.csv'), path.join(dir, 'datos', 'ventas.csv'));
  });
  const styles = listStylesTool(env, {});

  it('hay 28 estilos de catálogo', () => expect(styles.length).toBeGreaterThanOrEqual(28));

  it('todos generan HTML sin valores rotos, con sus colores y sin red', () => {
    const problemas: string[] = [];
    for (const s of styles) {
      const r = createDashboard(env, fullSpec(s.id, `Estilo ${s.id}`));
      const h = fs.readFileSync(r.htmlPath!, 'utf8');
      if (/\bNaN\b|undefined|Infinity|\[object Object\]/.test(h)) problemas.push(`${s.id}: valores rotos`);
      if (/(src|href)=["']https?:|url\(\s*["']?https?:|@import/i.test(h)) problemas.push(`${s.id}: red`);
      if (!/@font-face/.test(h)) problemas.push(`${s.id}: sin fuentes`);
      if (h.length > 1_600_000) problemas.push(`${s.id}: ${h.length} bytes`);
      if ((h.match(/<svg[^>]+role="img"/g)?.length ?? 0) < 15) problemas.push(`${s.id}: pocas gráficas`);
    }
    expect(problemas).toEqual([]);
  }, 240_000);
});

describe('build_html · datos del jefe (gastos.csv: ; coma decimal, Sí/No)', () => {
  const dir = tmp();
  const env = makeEnv({ cwd: dir, home: null });
  let html = '';
  beforeAll(() => {
    fs.mkdirSync(path.join(dir, 'datos'));
    fs.mkdirSync(path.join(dir, 'meet-my-data', 'gastos'), { recursive: true });
    fs.copyFileSync(fx('lead', 'gastos.csv'), path.join(dir, 'datos', 'gastos.csv'));
    fs.copyFileSync(fx('lead', 'gastos.mmd'), path.join(dir, 'meet-my-data', 'gastos', 'gastos.mmd'));
    const r = buildHtml(env, { mmdPath: 'meet-my-data/gastos/gastos.mmd' });
    html = fs.readFileSync(r.htmlPath, 'utf8');
  });

  it('el total real aparece con el formato de los datos (punto de miles, coma decimal)', () => {
    expect(html).toContain('109.185.031,30');
  });

  it('el total por área (cálculo independiente) aparece formateado', () => {
    const csv = fs.readFileSync(fx('lead', 'gastos.csv'), 'utf8').split(/\r?\n/).filter(Boolean).slice(1);
    const por = new Map<string, number>();
    for (const l of csv) {
      const c = l.split(';');
      por.set(c[1], (por.get(c[1]) ?? 0) + Number(c[3].replace(/\./g, '').replace(',', '.')));
    }
    const fmt = (n: number) => n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d),)/g, '.');
    const faltan = [...por].filter(([, v]) => !html.includes(fmt(v))).map(([k]) => k);
    expect(faltan).toEqual([]);
  });

  it('sin red ni valores rotos', () => {
    expect(html).not.toMatch(/(src|href)=["']https?:|@import|url\(\s*["']?https?:/i);
    expect(html).not.toMatch(/\bNaN\b|undefined|Infinity|\[object Object\]/);
  });
});
