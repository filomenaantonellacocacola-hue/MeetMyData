// Catálogo de estilos y resolutor. DUEÑO: Mez.
// CONTRATO (firmas que usa el editor; no cambiar sin avisar al Lead):
//   listStyles(): StyleTokens[]                  -> todos, ordenados por FAMILY_ORDER
//   getStyle(id): StyleTokens                    -> el estilo o el de por defecto si no existe
//   resolveTokens(sel: StyleSelection): StyleTokens -> estilo final (Fase 2: aplicará sel.mix)
import type { StyleSelection } from '../types/document';
import { FAMILY_ORDER, type StyleFamily, type StyleTokens, type StyleUse } from '../types/style';
import { lightStyles } from './sets/light';
import { darkStyles } from './sets/dark';
import { brutalStyles } from './sets/brutal';

/** Id del estilo por defecto (el mismo que usa src/store/doc.ts). */
export const FALLBACK_STYLE_ID = 'saas-limpio';

const familyIndex = (f: StyleFamily) => FAMILY_ORDER.indexOf(f);

// Orden estable: por familia (de suave a crudo) y, dentro de ella, el orden en que se declararon.
const ALL: StyleTokens[] = [...lightStyles, ...darkStyles, ...brutalStyles]
  .map((s, i) => ({ s, i }))
  .sort((a, b) => familyIndex(a.s.family) - familyIndex(b.s.family) || a.i - b.i)
  .map((x) => x.s);

export function listStyles(): StyleTokens[] {
  return ALL;
}

export function getStyle(id: string): StyleTokens {
  return ALL.find((s) => s.id === id) ?? ALL.find((s) => s.id === FALLBACK_STYLE_ID) ?? ALL[0];
}

export function resolveTokens(sel: StyleSelection): StyleTokens {
  return getStyle(sel.baseStyleId);
}

/** Familias que tienen al menos un estilo, en orden de suave a crudo. */
export function listFamilies(): StyleFamily[] {
  return FAMILY_ORDER.filter((f) => ALL.some((s) => s.family === f));
}

/** Usos recomendados que aparecen en el catálogo (para el filtro). */
export function listUses(): StyleUse[] {
  const set = new Set<StyleUse>();
  for (const s of ALL) for (const u of s.uses) set.add(u);
  return [...set];
}
