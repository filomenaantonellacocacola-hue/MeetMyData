// T18 · Fuentes empaquetadas (OFL) para incrustarlas en el HTML.
// Esta versión (desarrollo y pruebas) lee node_modules/@fontsource. Al empaquetar el MCP, mcp/build.mjs reemplaza
// este módulo por uno con los archivos woff2 ya en base64 (así el .mjs no necesita node_modules).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Pesos que se incluyen por familia (los que existan). */
export const EMBED_WEIGHTS = [400, 500, 600, 700, 800];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../node_modules/@fontsource');

/** peso → woff2 (subconjunto latino) en base64; null si la familia no está. */
export function fontData(family: string): Record<number, string> | null {
  const slug = family.toLowerCase().replace(/\s+/g, '-');
  const dir = path.join(root, slug, 'files');
  if (!fs.existsSync(dir)) return null;
  const out: Record<number, string> = {};
  for (const w of EMBED_WEIGHTS) {
    const f = path.join(dir, `${slug}-latin-${w}-normal.woff2`);
    if (fs.existsSync(f)) out[w] = fs.readFileSync(f).toString('base64');
  }
  return Object.keys(out).length ? out : null;
}
