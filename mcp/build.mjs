// Empaqueta el servidor MCP en UN solo archivo: mcp/dist/meet-my-data-mcp.mjs (Node >= 18, sin dependencias en ejecución).
//   npm run mcp:build
import { build } from 'esbuild';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(root, '..');
const srcI18nDir = path.join(repo, 'src', 'i18n');
const shim = path.join(root, 'src', 'shims', 'i18n.ts');
const EMBED_WEIGHTS = [400, 500, 600, 700, 800];

// src/i18n/index.ts arrastra zustand y la store de la app: el MCP usa el mismo `translate` pero puro (shims/i18n.ts).
const i18nShim = {
  name: 'i18n-puro',
  setup(b) {
    b.onResolve({ filter: /(^|\/)i18n(\/index)?$/ }, (args) => {
      if (!args.importer) return null;
      const r = path.resolve(args.resolveDir, args.path).toLowerCase();
      return r === srcI18nDir.toLowerCase() || r === path.join(srcI18nDir, 'index').toLowerCase() ? { path: shim } : null;
    });
  },
};

// Fuentes (OFL): en el .mjs van ya en base64, para que el servidor no necesite node_modules.
const fontsPlugin = {
  name: 'fuentes-incrustadas',
  setup(b) {
    b.onResolve({ filter: /(^|\/)fontsData$/ }, (args) => (args.importer ? { path: 'fonts', namespace: 'mmd-fonts' } : null));
    b.onLoad({ filter: /.*/, namespace: 'mmd-fonts' }, () => {
      const base = path.join(repo, 'node_modules', '@fontsource');
      const data = {};
      for (const slug of fs.readdirSync(base).sort()) {
        const dir = path.join(base, slug, 'files');
        if (!fs.existsSync(dir)) continue;
        for (const w of EMBED_WEIGHTS) {
          const f = path.join(dir, `${slug}-latin-${w}-normal.woff2`);
          if (fs.existsSync(f)) (data[slug] ??= {})[w] = fs.readFileSync(f).toString('base64');
        }
      }
      const contents = `const DATA = ${JSON.stringify(data)};\nexport const EMBED_WEIGHTS = ${JSON.stringify(EMBED_WEIGHTS)};\nexport function fontData(family) { return DATA[family.toLowerCase().replace(/\\s+/g, '-')] ?? null; }\n`;
      return { contents, loader: 'js' };
    });
  },
};

// En el navegador no hace falta leer .xlsx: se sustituye por un módulo mínimo (ahorra el lector de zip).
const stubXlsx = {
  name: 'sin-xlsx-en-navegador',
  setup(b) {
    b.onResolve({ filter: /(^|\/)xlsx$/ }, (args) => (args.importer ? { path: 'xlsx', namespace: 'mmd-stub' } : null));
    b.onLoad({ filter: /.*/, namespace: 'mmd-stub' }, () => ({ contents: 'export const excelSerialToIso = () => null;', loader: 'js' }));
  },
};

// ---- 1) el programa que corre dentro del .html (navegador) ------------------------------------
async function buildRuntime() {
  const r = await build({
    entryPoints: [path.join(root, 'src', 'html', 'runtime', 'main.ts')],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    minify: true,
    legalComments: 'none',
    logLevel: 'error',
    plugins: [stubXlsx],
  });
  const code = r.outputFiles[0].text;
  const out = path.join(root, 'src', 'html', 'runtime.generated.ts');
  const next = `// GENERADO por mcp/build.mjs (npm run mcp:build): el programa que corre dentro del HTML final. No editar a mano.\nexport const RUNTIME_JS = ${JSON.stringify(code)};\n`;
  if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== next) fs.writeFileSync(out, next);
  console.log(`runtime del HTML: ${(code.length / 1024).toFixed(1)} KB`);
}

await buildRuntime();
if (process.argv.includes('--runtime-only')) process.exit(0);

// ---- 2) el servidor ---------------------------------------------------------------------------
const out = path.join(root, 'dist', 'meet-my-data-mcp.mjs');
const result = await build({
  entryPoints: [path.join(root, 'src', 'server.ts')],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  sourcemap: false,
  minify: false,
  legalComments: 'none',
  logLevel: 'info',
  metafile: true,
  plugins: [i18nShim, fontsPlugin],
  define: { 'import.meta.env.DEV': 'false' },
  banner: { js: '#!/usr/bin/env node\nimport { createRequire as __createRequire } from "node:module";\nconst require = __createRequire(import.meta.url);' },
});

// la lista de paquetes empaquetados (para las licencias de la ENTREGA)
const pkgs = new Set();
for (const f of Object.keys(result.metafile.inputs)) {
  const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(f.replace(/\\/g, '/'));
  if (m) pkgs.add(m[1]);
}
fs.writeFileSync(path.join(root, 'dist', 'bundled-packages.txt'), [...pkgs].sort().join('\n') + '\n');
fs.writeFileSync(path.join(root, 'dist', 'metafile.json'), JSON.stringify(result.metafile));
console.log(`listo: ${path.relative(repo, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} KB, ${pkgs.size} paquetes)`);
