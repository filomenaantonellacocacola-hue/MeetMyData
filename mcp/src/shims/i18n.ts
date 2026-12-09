// Sustituto PURO de src/i18n/index.ts para el servidor MCP: la misma función `translate` sin zustand ni la store de la app.
// El empaquetado (mcp/build.mjs) redirige cualquier import de '.../src/i18n' (el índice) a este archivo.
import type { Lang } from '../../../src/types/document';
import { core } from '../../../src/i18n/core';
import { editor } from '../../../src/i18n/editor';
import { styles } from '../../../src/i18n/styles';

export type Dict = Record<Lang, Record<string, string>>;
const dicts: Dict[] = [core, editor, styles];

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let text: string | undefined;
  for (const d of dicts) {
    text = d[lang][key];
    if (text !== undefined) break;
  }
  if (text === undefined) text = key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}
