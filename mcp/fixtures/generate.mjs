// Genera los datos de PRUEBA del MCP (inventados, con semilla fija): ventas.csv, ventas.xlsx y ventas.json.
// Uso: node mcp/fixtures/generate.mjs      (ya están generados; se vuelven a crear idénticos)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const dir = path.dirname(fileURLToPath(import.meta.url));
let seed = 20260607;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pickOf = (arr) => arr[Math.floor(rnd() * arr.length)];

const regiones = ['Norte', 'Sur', 'Centro', 'Occidente', 'Sureste'];
const regionW = [0.3, 0.15, 0.25, 0.2, 0.1];
const productos = [
  ['Laptop Pro 14', 24500], ['Monitor Curvo 27', 7800], ['Teclado Mecánico Zafiro', 1650], ['Mouse Inalámbrico Quasar', 780],
  ['Silla Ergonómica Atlas', 5400], ['Escritorio Ajustable Nimbo', 9200], ['Audífonos Studio Eco', 2900], ['Webcam HD Lumen', 1350],
];
const canales = ['Tienda', 'En línea', 'Distribuidor'];
const pref = ['Comercial', 'Distribuidora', 'Grupo', 'Abarrotes', 'Tecnologías', 'Servicios', 'Importadora', 'Corporativo'];
const suf = ['Álvarez', 'Benítez', 'Cárdenas', 'Domínguez', 'Espinosa', 'Fuentes', 'Guzmán', 'Herrera', 'Ibarra', 'Juárez', 'Kuri', 'Lozano', 'Montoya', 'Navarro', 'Ortega', 'Pineda', 'Quiroz', 'Rangel', 'Salgado', 'Treviño'];
const clientes = [];
for (const p of pref) for (const s of suf) clientes.push(`${p} ${s}`);
clientes.length = 150;

function weighted(w) {
  let r = rnd();
  for (let i = 0; i < w.length; i++) {
    r -= w[i];
    if (r <= 0) return i;
  }
  return w.length - 1;
}

const rows = [];
const start = Date.UTC(2025, 0, 1);
const days = 546; // hasta 30/jun/2026
for (let i = 0; i < 2000; i++) {
  // más ventas hacia el final (tendencia al alza) y estacionalidad suave
  let d;
  for (;;) {
    d = Math.floor(rnd() * days);
    const trend = 0.45 + 0.55 * (d / days);
    const month = new Date(start + d * 86400000).getUTCMonth();
    const season = 1 + 0.25 * Math.sin(((month - 9) / 12) * 2 * Math.PI);
    if (rnd() < (trend * season) / 1.4) break;
  }
  const date = new Date(start + d * 86400000);
  const pi = weighted([0.12, 0.12, 0.16, 0.2, 0.08, 0.06, 0.14, 0.12]);
  const [producto, price] = productos[pi];
  const unidades = 1 + Math.floor(rnd() ** 2 * 14);
  const descuento = pickOf([0, 0, 0, 0.05, 0.05, 0.1, 0.15]);
  const importe = Math.round(unidades * price * (1 - descuento) * (0.97 + rnd() * 0.06) * 100) / 100;
  rows.push({ date, region: regiones[weighted(regionW)], producto, canal: pickOf(canales), unidades, importe, descuento, cliente: clientes[Math.floor(rnd() ** 1.5 * clientes.length)] });
}
rows.sort((a, b) => a.date - b.date);

const pad = (n) => String(n).padStart(2, '0');
const dmy = (d) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const money = (n) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pct = (n) => `${Math.round(n * 100)}%`;
const HEAD = ['fecha', 'región', 'producto', 'canal', 'unidades', 'importe', 'descuento', 'cliente'];

// CSV (UTF-8 con BOM, como lo guarda Excel)
const csvLines = [HEAD.join(',')];
for (const r of rows) csvLines.push([dmy(r.date), r.region, r.producto, r.canal, r.unidades, `"${money(r.importe)}"`, pct(r.descuento), r.cliente].join(','));
fs.writeFileSync(path.join(dir, 'ventas.csv'), '\uFEFF' + csvLines.join('\r\n') + '\r\n', 'utf8');

// JSON
fs.writeFileSync(
  path.join(dir, 'ventas.json'),
  JSON.stringify(rows.map((r) => ({ fecha: iso(r.date), 'región': r.region, producto: r.producto, canal: r.canal, unidades: r.unidades, importe: money(r.importe), descuento: pct(r.descuento), cliente: r.cliente })), null, 1),
  'utf8',
);

// XLSX (hoja "Ventas" con fechas reales, moneda y %; hoja "Notas")
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const shared = [];
const sIdx = new Map();
const sst = (s) => {
  if (!sIdx.has(s)) (sIdx.set(s, shared.length), shared.push(s));
  return sIdx.get(s);
};
const col = (i) => String.fromCharCode(65 + i);
const serial = (d) => d.getTime() / 86400000 + 25569;
let sheetRows = '';
sheetRows += `<row r="1">${HEAD.map((h, i) => `<c r="${col(i)}1" t="s"><v>${sst(h)}</v></c>`).join('')}</row>`;
rows.forEach((r, k) => {
  const n = k + 2;
  sheetRows +=
    `<row r="${n}">` +
    `<c r="A${n}" s="1"><v>${serial(r.date)}</v></c>` +
    `<c r="B${n}" t="s"><v>${sst(r.region)}</v></c>` +
    `<c r="C${n}" t="s"><v>${sst(r.producto)}</v></c>` +
    `<c r="D${n}" t="s"><v>${sst(r.canal)}</v></c>` +
    `<c r="E${n}"><v>${r.unidades}</v></c>` +
    `<c r="F${n}" s="2"><v>${r.importe}</v></c>` +
    `<c r="G${n}" s="3"><v>${r.descuento}</v></c>` +
    `<c r="H${n}" t="s"><v>${sst(r.cliente)}</v></c>` +
    `</row>`;
});
const sheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
const sheet2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Notas</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Datos de prueba inventados</t></is></c></row></sheetData></worksheet>`;
const files = {
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ventas" sheetId="1" r:id="rId1"/><sheet name="Notas" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
  'xl/worksheets/sheet1.xml': sheet1,
  'xl/worksheets/sheet2.xml': sheet2,
};
const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6, mtime: new Date(2026, 0, 1) });
fs.writeFileSync(path.join(dir, 'ventas.xlsx'), zipped);
console.log('listo:', rows.length, 'filas');
