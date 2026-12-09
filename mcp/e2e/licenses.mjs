// Versión y licencia exacta de cada paquete empaquetado en mcp/dist (lee node_modules/<pkg>/package.json)
import fs from 'node:fs';
const pk = fs.readFileSync('mcp/dist/bundled-packages.txt', 'utf8').split('\n').filter(Boolean);
for (const p of pk) {
  const j = JSON.parse(fs.readFileSync(`node_modules/${p}/package.json`, 'utf8'));
  console.log(`${p}\t${j.version}\t${typeof j.license === 'string' ? j.license : JSON.stringify(j.license ?? j.licenses)}`);
}
