// Resumen legible de un .mmd (páginas, elementos, posiciones, props y primeras filas del dato falso).  node mcp/e2e/inspect.mjs archivo.mmd
import fs from 'node:fs';
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
console.log('canvas', JSON.stringify(d.canvas), 'estilo', JSON.stringify(d.style), 'incrustados', d.embeddedStyles.length);
for (const p of d.pages) {
  console.log('PÁGINA', p.id, p.name);
  for (const e of p.elements) {
    const s = e.data?.snapshot;
    console.log(' ', e.id, e.componentType ?? e.kind, `@${e.x},${e.y} ${e.width}x${e.height}`, JSON.stringify(e.label).slice(0, 34), JSON.stringify(e.props ?? {}));
    if (s) console.log('      ', JSON.stringify(s.columns), JSON.stringify(s.rows.slice(0, 3)), 'sintético=' + s.synthetic);
  }
}
for (const ds of d.dataSources) console.log('FUENTE', JSON.stringify(ds).slice(0, 1200));
