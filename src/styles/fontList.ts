// Fuentes que trae la app empaquetadas (licencia OFL, sin internet) y cómo se reemplaza una que no está.
// PURO: lo usan la validación de .mmstyle, la app y el servidor MCP. Si se agrega una fuente en
// src/styles/fonts.ts (o main.tsx), agrégala aquí también (hay una prueba que lo vigila).

export type FontClass = 'sans' | 'serif' | 'mono' | 'display';

export interface AllowedFont {
  name: string;
  cls: FontClass;
  /** Pesos que están empaquetados. */
  weights: number[];
  /** Para qué sirve, en una línea (le sirve a la skill para escoger). */
  feel: string;
}

export const ALLOWED_FONTS: AllowedFont[] = [
  { name: 'Inter', cls: 'sans', weights: [400, 600, 700], feel: 'neutral, tipo Helvetica/Arial moderna' },
  { name: 'DM Sans', cls: 'sans', weights: [400, 500, 700], feel: 'geométrica limpia y amable' },
  { name: 'Manrope', cls: 'sans', weights: [400, 600, 700, 800], feel: 'moderna, tipo fintech' },
  { name: 'Nunito', cls: 'sans', weights: [400, 600, 700, 800], feel: 'redondeada, suave' },
  { name: 'Poppins', cls: 'sans', weights: [400, 500, 600], feel: 'geométrica, redonda y amplia' },
  { name: 'IBM Plex Sans', cls: 'sans', weights: [400, 500, 600], feel: 'técnica y corporativa' },
  { name: 'Source Sans 3', cls: 'sans', weights: [400, 600], feel: 'humanista, muy legible en texto' },
  { name: 'Space Grotesk', cls: 'display', weights: [400, 500, 700], feel: 'grotesca con carácter, tipo tecnología' },
  { name: 'Fraunces', cls: 'serif', weights: [400, 600], feel: 'serif editorial con carácter' },
  { name: 'Playfair Display', cls: 'display', weights: [400, 700], feel: 'serif de contraste alto, tipo revista' },
  { name: 'JetBrains Mono', cls: 'mono', weights: [400, 700], feel: 'monoespaciada moderna' },
  { name: 'IBM Plex Mono', cls: 'mono', weights: [400, 500, 700], feel: 'monoespaciada sobria' },
  { name: 'Space Mono', cls: 'mono', weights: [400, 700], feel: 'monoespaciada retro' },
];

export const ALLOWED_FONT_NAMES: string[] = ALLOWED_FONTS.map((f) => f.name);

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const BY_SQUASH = new Map(ALLOWED_FONTS.map((f) => [squash(f.name), f]));
// alias frecuentes de los mismos nombres
for (const [alias, name] of [['sourcesanspro', 'Source Sans 3'], ['sourcesans', 'Source Sans 3'], ['plexsans', 'IBM Plex Sans'], ['plexmono', 'IBM Plex Mono'], ['dmsans', 'DM Sans'], ['spacegrotesque', 'Space Grotesk']] as const) {
  const f = ALLOWED_FONTS.find((x) => x.name === name);
  if (f) BY_SQUASH.set(alias, f);
}

export const isAllowedFont = (name: string): boolean => ALLOWED_FONT_NAMES.includes(name);

/** Peso empaquetado más cercano a `w` (empata hacia el más grueso). */
export function snapWeight(font: string, w: number): number {
  const f = ALLOWED_FONTS.find((x) => x.name === font);
  if (!f) return w;
  return f.weights.reduce((best, c) => {
    const db = Math.abs(best - w);
    const dc = Math.abs(c - w);
    return dc < db || (dc === db && c > best) ? c : best;
  }, f.weights[0]);
}

const test = (re: RegExp, s: string) => re.test(s);

/** Clase tipográfica de un nombre o pila CSS desconocida. */
export function classifyFont(raw: string): FontClass {
  const s = raw.toLowerCase();
  if (test(/mono|courier|consolas|menlo|monaco|code|terminal|typewriter|inconsolata|cascadia|\bhack\b|lucida console/, s)) return 'mono';
  if (test(/bebas|anton|oswald|impact|abril|righteous|lobster|pacifico|poster|ultra|fjalla|bungee|titan|alfa slab|rockwell|slab|display|black/, s)) return 'display';
  if (test(/\bserif\b|georgia|times|garamond|merriweather|\blora\b|baskerville|cambria|palatino|didot|bodoni|cormorant|crimson|caslon|book antiqua|constantia|charter|spectral|newsreader|literata|domine|bitter|vollkorn|playfair|fraunces|\bpt serif|noto serif|source serif|dm serif/, s) && !test(/sans[- ]?serif|\bsans\b/, s)) return 'serif';
  return 'sans';
}

export interface FontMatch {
  name: string;
  /** true si ya era una fuente empaquetada (nada que avisar). */
  exact: boolean;
  cls: FontClass;
}

const SANS_RULES: [RegExp, string][] = [
  [/nunito|quicksand|varela|comfortaa|rounded|baloo|fredoka|mulish|m plus/, 'Nunito'],
  [/montserrat|raleway|poppins|josefin|futura|avenir|century gothic|lexend|outfit|sora|urbanist|jost|gotham|proxima|questrial|didact|spartan/, 'Poppins'],
  [/open sans|lato|segoe|calibri|fira sans|pt sans|noto sans|ubuntu|source sans|tahoma|verdana|trebuchet|myriad|optima|gill sans|cabin|karla|hind|asap/, 'Source Sans 3'],
  [/space grotesk|archivo|familjen|syne|bricolage|unbounded|chakra|clash|satoshi|cabinet/, 'Space Grotesk'],
  [/roboto|rubik|barlow|chivo|titillium|\bexo\b|ibm|arimo|work sans|public sans|overpass/, 'IBM Plex Sans'],
  [/manrope|figtree|jakarta|general sans|geist|dm sans|red hat|albert/, 'Manrope'],
];

/** Fuente empaquetada para un nombre (o pila CSS "Helvetica Neue, Arial, sans-serif"). */
export function mapFont(raw: string): FontMatch {
  const stack = String(raw)
    .split(',')
    .map((x) => x.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
  for (const fam of stack) {
    const hit = BY_SQUASH.get(squash(fam));
    if (hit) return { name: hit.name, exact: stack.length === 1 && fam === hit.name, cls: hit.cls };
  }
  const joined = stack.join(', ');
  const cls = classifyFont(joined);
  const low = joined.toLowerCase();
  if (cls === 'mono') {
    if (/plex|ibm/.test(low)) return { name: 'IBM Plex Mono', exact: false, cls };
    if (/\bspace\b|courier|typewriter|retro/.test(low)) return { name: 'Space Mono', exact: false, cls };
    return { name: 'JetBrains Mono', exact: false, cls };
  }
  if (cls === 'serif') {
    if (/didot|bodoni|playfair|high.?contrast|vogue/.test(low)) return { name: 'Playfair Display', exact: false, cls };
    return { name: 'Fraunces', exact: false, cls };
  }
  if (cls === 'display') {
    if (/serif|abril|slab|rockwell|bodoni|didot/.test(low) && !/sans/.test(low)) return { name: 'Playfair Display', exact: false, cls };
    return { name: 'Space Grotesk', exact: false, cls };
  }
  for (const [re, name] of SANS_RULES) if (re.test(low)) return { name, exact: false, cls };
  // Helvetica, Arial, SF, system-ui, etc. y lo desconocido: la sans neutral.
  return { name: 'Inter', exact: false, cls };
}
