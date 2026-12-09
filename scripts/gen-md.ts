// Genera el .md de un .mmd con el código real (npx vite-node scripts/gen-md.ts <entrada.mmd> <salida-dir>)
import fs from 'node:fs';
import path from 'node:path';
import { parseProject } from '../src/export/project';
import { planMarkdown, docSlug, pageImageNames } from '../src/export/markdown';
import { resolveTokens } from '../src/styles/catalog';

const [input, outDir] = process.argv.slice(2);
const r = parseProject(fs.readFileSync(input, 'utf8'));
if (!r.ok) throw new Error('no se pudo leer: ' + JSON.stringify(r.error));
const doc = r.doc;
const slug = docSlug(doc);
const names = pageImageNames(doc, slug);
const plan = planMarkdown(doc, resolveTokens(doc.style), { appVersion: 'test', date: '2026-12-09', imageName: names[0], imageNames: names, assetsDir: `${slug}_assets` });
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `${slug}.md`), plan.markdown);
console.log(path.join(outDir, `${slug}.md`), plan.markdown.length, 'caracteres;', plan.pageImages.map((p) => p.fileName).join(', '));
