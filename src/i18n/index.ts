// Traducciones. DUEÑO: Lead. Cada dev escribe SOLO su diccionario:
//   Astra -> src/i18n/editor.ts   (claves "editor.*")
//   Mez   -> src/i18n/styles.ts   (claves "styles.*", "export.*", "file.*", "topbar.*")
// Uso: const t = useT();  t('editor.tool.rect')  ·  t('file.saved', { name })
import type { Lang } from '../types/document';
import { useUiStore } from '../store/ui';
import { core } from './core';
import { editor } from './editor';
import { styles } from './styles';
import { dataTexts } from './data';

export type Dict = Record<Lang, Record<string, string>>;

const dicts: Dict[] = [core, editor, styles, dataTexts];

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let text: string | undefined;
  for (const d of dicts) {
    text = d[lang][key];
    if (text !== undefined) break;
  }
  if (text === undefined) {
    if (import.meta.env.DEV) console.warn(`[i18n] falta la clave "${key}" (${lang})`);
    text = key;
  }
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

export function useT() {
  const lang = useUiStore((s) => s.lang);
  return (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
}
