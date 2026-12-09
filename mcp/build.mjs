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
  plugins: [i18nShim],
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
