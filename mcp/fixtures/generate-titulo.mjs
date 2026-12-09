// Datos de PRUEBA (inventados, semilla fija) de un Excel "de oficina": varias hojas y filas de título arriba de los encabezados.
// Genera reporte-con-titulo.xlsx (hojas Portada, Reporte 2026, Catálogo) y reporte-con-titulo.csv (título + encabezados en la fila 4).
//   node mcp/fixtures/generate-titulo.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const dir = path.dirname(fileURLToPath(import.meta.url));
let seed = 20261208;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const sucursales = ['Centro', 'Norte', 'Sur', 'Poniente'];
const conceptos = ['Renta', 'Papelería', 'Limpieza', 'Mantenimiento', 'Publicidad', 'Transporte'];
const HEAD = ['Fecha', 'Sucursal', 'Concepto', 'Monto', 'Unidades'];
const rows = [];
for (let i = 0; i < 60; i++) {
  const d = new Date(Date.UTC(2026, 0, 1 + Math.floor(i * 5.5)));
  rows.push({ d, sucursal: sucursales[Math.floor(rnd() * 4)], concepto: conceptos[Math.floor(rnd() * 6)], monto: Math.round((200 + rnd() * 9800) * 100) / 100, unidades: 1 + Math.floor(rnd() * 20) });
}
const pad = (n) => String(n).padStart(2, '0');
const dmy = (d) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;

// ---- CSV con título
const csv = ['Reporte de gastos 2026;;;;', 'Generado por Finanzas;;;;', ';;;;', HEAD.join(';'), ...rows.map((r) => [dmy(r.d), r.sucursal, r.concepto, r.monto.toFixed(2).replace('.', ','), r.unidades].join(';'))];
fs.writeFileSync(path.join(dir, 'reporte-con-titulo.csv'), csv.join('\r\n') + '\r\n', 'utf8');

// ---- XLSX
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const shared = [];
const sIdx = new Map();
const sst = (s) => (sIdx.has(s) || (sIdx.set(s, shared.length), shared.push(s)), sIdx.get(s));
const col = (i) => String.fromCharCode(65 + i);
const serial = (d) => d.getTime() / 86400000 + 25569;
const text = (ref, s) => `<c r="${ref}" t="s"><v>${sst(s)}</v></c>`;
const ws = (rowsXml) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`;

const portada = ws(`<row r="2">${text('B2', 'Reporte anual de gastos')}</row><row r="4">${text('B4', 'Hojas: Reporte 2026, Catálogo')}</row>`);

let rep = `<row r="1">${text('A1', 'Reporte de gastos 2026')}</row><row r="2">${text('A2', 'Generado por Finanzas el 05/12/2026')}</row>`;
rep += `<row r="4">${HEAD.map((h, i) => text(`${col(i)}4`, h)).join('')}</row>`;
rows.forEach((r, k) => {
  const n = k + 5;
  rep += `<row r="${n}"><c r="A${n}" s="1"><v>${serial(r.d)}</v></c>${text(`B${n}`, r.sucursal)}${text(`C${n}`, r.concepto)}<c r="D${n}" s="2"><v>${r.monto}</v></c><c r="E${n}"><v>${r.unidades}</v></c></row>`;
});
const reporte = ws(rep);
const cat = ws(`<row r="1">${text('A1', 'Concepto')}${text('B1', 'Área')}</row>` + conceptos.map((c, i) => `<row r="${i + 2}">${text(`A${i + 2}`, c)}${text(`B${i + 2}`, i % 2 ? 'Operación' : 'Administración')}</row>`).join(''));

const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const sheets = [['Portada', portada], ['Reporte 2026', reporte], ['Catálogo', cat]];
const files = {
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${T}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${T}"><sheets>${sheets.map(([n], i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${T}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId90" Type="${T}/styles" Target="styles.xml"/><Relationship Id="rId91" Type="${T}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  // s=1 fecha dd/mm/yyyy · s=2 número con 2 decimales y miles (#,##0.00), SIN símbolo de moneda
  'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
  ...Object.fromEntries(sheets.map(([, x], i) => [`xl/worksheets/sheet${i + 1}.xml`, x])),
};
fs.writeFileSync(path.join(dir, 'reporte-con-titulo.xlsx'), zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6, mtime: new Date(2026, 0, 1) }));
console.log('listo:', rows.length, 'filas; total monto', rows.reduce((a, r) => a + r.monto, 0).toFixed(2));
