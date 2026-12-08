// Catálogo de estilos y resolutor. DUEÑO: Mez.
// CONTRATO (firmas que usa el editor; no cambiar sin avisar al Lead):
//   listStyles(): StyleTokens[]                  -> todos, ordenados por FAMILY_ORDER
//   getStyle(id): StyleTokens                    -> el estilo, el de por defecto si no existe o, si el id es
//                                                   de una combinación (p. ej. "a+palette:b"), esa combinación
//   resolveTokens(sel: StyleSelection): StyleTokens -> estilo final (aplica sel.mix)
import type { Lang, StyleSelection } from '../types/document';
import { FAMILY_ORDER, type StyleFamily, type StylePart, type StyleTokens, type StyleUse } from '../types/style';
import { translate } from '../i18n';
import { lightStyles } from './sets/light';
import { darkStyles } from './sets/dark';
import { brutalStyles } from './sets/brutal';
import { extraStyles } from './sets/extra';

/** Id del estilo por defecto (el mismo que usa src/store/doc.ts). */
export const FALLBACK_STYLE_ID = 'saas-limpio';

const familyIndex = (f: StyleFamily) => FAMILY_ORDER.indexOf(f);

// Orden estable: por familia (de suave a crudo) y, dentro de ella, el orden en que se declararon.
const ALL: StyleTokens[] = [...lightStyles, ...darkStyles, ...brutalStyles, ...extraStyles]
  .map((s, i) => ({ s, i }))
  .sort((a, b) => familyIndex(a.s.family) - familyIndex(b.s.family) || a.i - b.i)
  .map((x) => x.s);

const BY_ID = new Map(ALL.map((s) => [s.id, s]));

export function listStyles(): StyleTokens[] {
  return ALL;
}

// ---------------------------------------------------------------- combinaciones
/** Partes que se pueden tomar de otro estilo, en el orden fijo en que aparecen en ids y textos. */
export const MIX_PARTS: readonly StylePart[] = ['palette', 'typography', 'shape', 'charts', 'layout'];

export type StyleMix = NonNullable<StyleSelection['mix']>;

/** Solo las partes válidas: con un id que existe en el catálogo y distinto de la base. */
export function cleanMix(sel: StyleSelection): StyleMix {
  const out: StyleMix = {};
  const mix = sel.mix;
  if (!mix || typeof mix !== 'object') return out;
  for (const part of MIX_PARTS) {
    const id = mix[part];
    if (typeof id === 'string' && id !== sel.baseStyleId && BY_ID.has(id)) out[part] = id;
  }
  return out;
}

/** Selección normalizada: sin partes inválidas ni repetidas; `mix` desaparece si queda vacío. */
export function normalizeSelection(sel: StyleSelection): StyleSelection {
  const mix = cleanMix(sel);
  return Object.keys(mix).length ? { baseStyleId: sel.baseStyleId, mix } : { baseStyleId: sel.baseStyleId };
}

export const hasMix = (sel: StyleSelection): boolean => Object.keys(cleanMix(sel)).length > 0;

/** Pone (o quita, si es la misma que la base) una parte de la mezcla. No modifica `sel`. */
export function withMixPart(sel: StyleSelection, part: StylePart, styleId: string): StyleSelection {
  const mix: StyleMix = { ...cleanMix(sel) };
  if (styleId === sel.baseStyleId || !BY_ID.has(styleId)) delete mix[part];
  else mix[part] = styleId;
  return normalizeSelection({ baseStyleId: sel.baseStyleId, mix });
}

/** Id estable de una selección: la base sola, o `base+palette:x+typography:y…` en orden fijo de partes. */
export function selectionId(sel: StyleSelection): string {
  const mix = cleanMix(sel);
  return [sel.baseStyleId, ...MIX_PARTS.filter((p) => mix[p]).map((p) => `${p}:${mix[p]}`)].join('+');
}

/** Inverso de selectionId (solo para ids con `+`); null si no tiene la forma de una combinación. */
export function parseSelectionId(id: string): StyleSelection | null {
  if (!id.includes('+')) return null;
  const [base, ...rest] = id.split('+');
  if (!BY_ID.has(base)) return null;
  const mix: StyleMix = {};
  for (const chunk of rest) {
    const [part, sid, ...extra] = chunk.split(':');
    if (extra.length || !(MIX_PARTS as readonly string[]).includes(part) || !sid) return null;
    mix[part as StylePart] = sid;
  }
  const norm = normalizeSelection({ baseStyleId: base, mix });
  return norm.mix ? norm : null;
}

/** Partes de la mezcla con el estilo que aporta cada una (en orden fijo). Vacío si no hay mezcla. */
export function mixParts(sel: StyleSelection): { part: StylePart; style: StyleTokens }[] {
  const mix = cleanMix(sel);
  return MIX_PARTS.filter((p) => mix[p]).map((p) => ({ part: p, style: BY_ID.get(mix[p]!)! }));
}

const from = (lang: Lang, part: StylePart) => translate(lang, `styles.mixfrom.${part}`);
const nameFrom = (lang: Lang, part: StylePart) => translate(lang, `styles.mixname.${part}`);

/** Texto "base X; paleta de Y; …" de una selección (vacío si no hay mezcla). Para el .md y las guías. */
export function mixSummary(sel: StyleSelection, lang: Lang): string {
  const parts = mixParts(sel);
  if (!parts.length) return '';
  const base = getBase(sel.baseStyleId).name[lang];
  return [translate(lang, 'styles.mixBase', { name: base }), ...parts.map((x) => `${from(lang, x.part)} ${x.style.name[lang]}`)].join('; ');
}

const resolved = new Map<string, StyleTokens>();

/**
 * Estilo final: parte de baseStyleId y reemplaza cada parte presente en `mix` por la de ese estilo.
 * mode = el del estilo que aporta la paleta; family y usos = los de la base. Determinista; devuelve
 * el mismo objeto para la misma selección (así el lienzo no se repinta de más).
 */
export function resolveTokens(sel: StyleSelection): StyleTokens {
  const base = getBase(sel.baseStyleId);
  const norm = normalizeSelection({ baseStyleId: base.id, mix: sel.mix });
  const mix = norm.mix;
  if (!mix) return base;
  const id = selectionId(norm);
  const cached = resolved.get(id);
  if (cached) return cached;
  const src = (p: StylePart) => BY_ID.get(mix[p] ?? base.id)!;
  const bits = (l: Lang) => MIX_PARTS.filter((p) => mix[p]).map((p) => `${nameFrom(l, p)} ${src(p).name[l]}`);
  const tokens: StyleTokens = {
    id,
    name: { es: `${base.name.es} + ${bits('es').join(', ')}`, en: `${base.name.en} + ${bits('en').join(', ')}` },
    family: base.family,
    description: { es: `${mixSummary(norm, 'es')}.`, en: `${mixSummary(norm, 'en')}.` },
    uses: base.uses,
    mode: src('palette').mode,
    palette: src('palette').palette,
    typography: src('typography').typography,
    shape: src('shape').shape,
    layout: src('layout').layout,
    charts: src('charts').charts,
  };
  if (resolved.size > 300) resolved.clear();
  resolved.set(id, tokens);
  return tokens;
}

function getBase(id: string): StyleTokens {
  return BY_ID.get(id) ?? BY_ID.get(FALLBACK_STYLE_ID) ?? ALL[0];
}

export function getStyle(id: string): StyleTokens {
  const direct = BY_ID.get(id);
  if (direct) return direct;
  const sel = parseSelectionId(id);
  return sel ? resolveTokens(sel) : getBase(id);
}

/** ¿El estilo es una combinación (y no un estilo del catálogo)? */
export const isMixTokens = (t: StyleTokens): boolean => !BY_ID.has(t.id);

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
