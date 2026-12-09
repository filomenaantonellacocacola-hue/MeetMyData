// Herramientas de estilos: list_styles, get_style, create_style, install_style.
import fs from 'node:fs';
import path from 'node:path';
import type { Lang } from '../../src/types/document';
import type { StyleTokens } from '../../src/types/style';
import { describeIssue, parseStyleFile, serializeStyleFile, styleFileName, validateStyleTokens, type StyleIssue } from '../../src/export/styleFile';
import { listAllStyles, lookupStyle, setExtraStyles, isCatalogStyle } from '../../src/styles/catalog';
import { UserError, pick } from './errors';
import { homeStylesDir, readText, userStylesDir, writeFileSafe, type Env } from './env';

export interface LoadedUserStyle {
  tokens: StyleTokens;
  file: string;
}

/** Lee los .mmstyle de <cwd>/meet-my-data/estilos y de la carpeta compartida (inválidos se ignoran). */
export function loadUserStyles(env: Env): LoadedUserStyle[] {
  const out: LoadedUserStyle[] = [];
  const seen = new Set<string>();
  for (const dir of [userStylesDir(env), homeStylesDir(env)]) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.toLowerCase().endsWith('.mmstyle')) continue;
      try {
        const res = parseStyleFile(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (res.ok && res.tokens && !seen.has(res.tokens.id)) {
          seen.add(res.tokens.id);
          out.push({ tokens: res.tokens, file: path.join(dir, f) });
        }
      } catch {
        /* archivo ilegible: se ignora */
      }
    }
  }
  return out;
}

/** Deja los estilos del usuario registrados en el catálogo (para resolver y para incrustar). */
export function registerUserStyles(env: Env): StyleTokens[] {
  const list = loadUserStyles(env).map((x) => x.tokens);
  setExtraStyles('user', list);
  setExtraStyles('doc', []);
  return list;
}

export interface StyleListItem {
  id: string;
  name: string;
  family: string;
  mode: string;
  uses: string[];
  description: string;
  colors: { background: string; surface: string; text: string; primary: string; accent: string; series: string[] };
  source: 'catalog' | 'user';
}

export function listStylesTool(env: Env, a: { lang?: Lang; family?: string; mode?: 'light' | 'dark'; use?: string } = {}): StyleListItem[] {
  const lang = a.lang ?? 'es';
  registerUserStyles(env);
  return listAllStyles()
    .filter((s) => (!a.family || s.family === a.family) && (!a.mode || s.mode === a.mode) && (!a.use || s.uses.includes(a.use as never)))
    .map((s) => ({
      id: s.id,
      name: s.name[lang],
      family: s.family,
      mode: s.mode,
      uses: [...s.uses],
      description: s.description[lang],
      colors: { background: s.palette.background, surface: s.palette.surface, text: s.palette.text, primary: s.palette.primary, accent: s.palette.accent, series: s.palette.series.slice(0, 4) },
      source: isCatalogStyle(s.id) ? 'catalog' : 'user',
    }));
}

/** Distancia de edición (para sugerir el id correcto cuando hay un error de dedo). */
function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Ids parecidos a `id` (contiene / es contenido / a pocas letras de distancia). */
export function suggestStyleIds(id: string, ids: string[] = listAllStyles().map((s) => s.id)): string[] {
  const limit = Math.max(2, Math.round(id.length * 0.25));
  return ids
    .map((i) => ({ i, d: i.includes(id) || id.includes(i) ? 0 : editDistance(id, i) }))
    .filter((x) => x.d <= limit)
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map((x) => x.i);
}

export function getStyleTool(env: Env, a: { id: string; lang?: Lang }): StyleTokens {
  registerUserStyles(env);
  const s = lookupStyle(a.id);
  if (!s) {
    const near = suggestStyleIds(a.id);
    throw new UserError(
      `No existe el estilo «${a.id}».${near.length ? ` ¿Quisiste decir: ${near.join(', ')}?` : ''} Usa list_styles para ver los disponibles.`,
      `Style "${a.id}" does not exist.${near.length ? ` Did you mean: ${near.join(', ')}?` : ''} Use list_styles to see the available ones.`,
      'noStyle',
    );
  }
  return s;
}

export interface IssueOut {
  code: string;
  path?: string;
  message: string;
}
export const issuesOut = (list: StyleIssue[], lang: Lang): IssueOut[] => list.map((i) => ({ code: i.code, path: i.path, message: describeIssue(i, lang) }));

function writeStyle(env: Env, tokens: StyleTokens, source: string | undefined): { path: string; sharedCopy?: string } {
  const text = serializeStyleFile(tokens, source);
  const file = writeFileSafe(env, path.join(userStylesDir(env), styleFileName(tokens)), text);
  const hs = homeStylesDir(env);
  let sharedCopy: string | undefined;
  if (hs) sharedCopy = writeFileSafe(env, path.join(hs, styleFileName(tokens)), text);
  return { path: file, sharedCopy };
}

export function createStyleTool(env: Env, a: { tokens: unknown; source?: string; lang?: Lang }) {
  const lang = a.lang ?? 'es';
  const res = validateStyleTokens(a.tokens);
  if (!res.ok || !res.tokens) {
    return { path: null, id: null, warnings: issuesOut(res.warnings, lang), errors: issuesOut(res.errors, lang), hint: pick(lang, 'No se creó el estilo: corrige los errores (faltan colores esenciales: background, surface, text, primary).', 'The style was not created: fix the errors (essential colors missing: background, surface, text, primary).') };
  }
  const w = writeStyle(env, res.tokens, a.source);
  return { path: w.path, sharedCopy: w.sharedCopy, id: res.tokens.id, warnings: issuesOut(res.warnings, lang), errors: [] as IssueOut[] };
}

export function installStyleTool(env: Env, a: { path: string; lang?: Lang }) {
  const lang = a.lang ?? 'es';
  const { text, abs } = readText(a.path, env);
  const res = parseStyleFile(text);
  if (!res.ok || !res.tokens) {
    return { path: null, id: null, source: abs, warnings: issuesOut(res.warnings, lang), errors: issuesOut(res.errors, lang) };
  }
  const w = writeStyle(env, res.tokens, res.source);
  return { path: w.path, sharedCopy: w.sharedCopy, id: res.tokens.id, warnings: issuesOut(res.warnings, lang), errors: [] as IssueOut[] };
}
