// Lectura tolerante de colores (hex corto/largo, rgb(), hsl(), nombres CSS comunes) y utilidades HSL.
// PURO: sin DOM ni React (lo reutiliza el servidor MCP).
import { hexToRgb, rgbToHex, type RGB } from '../render/color';

/** Nombres CSS comunes → hex. (No hace falta la lista completa: la skill casi siempre manda hex.) */
export const CSS_COLOR_NAMES: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a', gray: '#808080', grey: '#808080',
  silver: '#c0c0c0', gold: '#ffd700', navy: '#000080', teal: '#008080', cyan: '#00ffff', aqua: '#00ffff',
  magenta: '#ff00ff', fuchsia: '#ff00ff', lime: '#00ff00', maroon: '#800000', olive: '#808000', indigo: '#4b0082',
  violet: '#ee82ee', turquoise: '#40e0d0', coral: '#ff7f50', salmon: '#fa8072', crimson: '#dc143c', tomato: '#ff6347',
  khaki: '#f0e68c', beige: '#f5f5dc', ivory: '#fffff0', lavender: '#e6e6fa', plum: '#dda0dd', orchid: '#da70d6',
  tan: '#d2b48c', chocolate: '#d2691e', sienna: '#a0522d', skyblue: '#87ceeb', steelblue: '#4682b4',
  royalblue: '#4169e1', dodgerblue: '#1e90ff', slateblue: '#6a5acd', midnightblue: '#191970', darkblue: '#00008b',
  lightblue: '#add8e6', darkgreen: '#006400', forestgreen: '#228b22', seagreen: '#2e8b57', limegreen: '#32cd32',
  lightgreen: '#90ee90', springgreen: '#00ff7f', darkred: '#8b0000', firebrick: '#b22222', hotpink: '#ff69b4',
  deeppink: '#ff1493', darkorange: '#ff8c00', goldenrod: '#daa520', slategray: '#708090', slategrey: '#708090',
  dimgray: '#696969', dimgrey: '#696969', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3', gainsboro: '#dcdcdc', whitesmoke: '#f5f5f5', snow: '#fffafa', linen: '#faf0e6',
  mintcream: '#f5fffa', aliceblue: '#f0f8ff', ghostwhite: '#f8f8ff', honeydew: '#f0fff0', azure: '#f0ffff',
  cornflowerblue: '#6495ed', darkslategray: '#2f4f4f', darkslategrey: '#2f4f4f', rebeccapurple: '#663399',
};

const clamp255 = (v: number) => Math.max(0, Math.min(255, v));

function num(s: string): number {
  const t = s.trim();
  if (t.endsWith('%')) return (parseFloat(t) / 100) * 255;
  return parseFloat(t);
}

export interface ParsedColor {
  /** Siempre #rrggbb en minúsculas. */
  hex: string;
  /** true si el texto original NO era ya un #rrggbb en minúsculas. */
  converted: boolean;
  /** Transparencia (0..1) si traía; se descarta al convertir. */
  alpha: number;
}

/** Lee un color de texto. Devuelve null si no se entiende. */
export function parseColor(input: unknown): ParsedColor | null {
  if (typeof input !== 'string') return null;
  const s = input.trim().toLowerCase();
  if (!s) return null;
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m && (s.startsWith('#') || m[1].length === 6)) {
    let h = m[1];
    let alpha = 1;
    if (h.length === 4) {
      alpha = parseInt(h[3] + h[3], 16) / 255;
      h = h.slice(0, 3);
    } else if (h.length === 8) {
      alpha = parseInt(h.slice(6), 16) / 255;
      h = h.slice(0, 6);
    }
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const hex = `#${h}`;
    return { hex, converted: hex !== s, alpha };
  }
  m = /^rgba?\(\s*([^)]*)\)$/.exec(s);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const [r, g, b] = parts.slice(0, 3).map(num);
    if ([r, g, b].some((v) => !Number.isFinite(v))) return null;
    let alpha = 1;
    if (parts[3] !== undefined) {
      alpha = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
      if (!Number.isFinite(alpha)) alpha = 1;
    }
    return { hex: rgbToHex([clamp255(r), clamp255(g), clamp255(b)]), converted: true, alpha: Math.max(0, Math.min(1, alpha)) };
  }
  m = /^hsla?\(\s*([^)]*)\)$/.exec(s);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const h = parseFloat(parts[0]);
    const sat = parseFloat(parts[1]) / (parts[1].endsWith('%') ? 100 : 1);
    const lig = parseFloat(parts[2]) / (parts[2].endsWith('%') ? 100 : 1);
    if (![h, sat, lig].every(Number.isFinite)) return null;
    let alpha = 1;
    if (parts[3] !== undefined) {
      alpha = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
      if (!Number.isFinite(alpha)) alpha = 1;
    }
    return { hex: hslToHex(h, sat, lig), converted: true, alpha: Math.max(0, Math.min(1, alpha)) };
  }
  const named = CSS_COLOR_NAMES[s.replace(/[\s_-]/g, '')];
  if (named) return { hex: named, converted: true, alpha: 1 };
  return null;
}

// ---------------------------------------------------------------- HSL
export type HSL = [number, number, number]; // h 0..360, s 0..1, l 0..1

export function hexToHsl(hex: string): HSL {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255) as RGB;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const hh = (((h % 360) + 360) % 360) / 360;
  const ss = Math.max(0, Math.min(1, s));
  const ll = Math.max(0, Math.min(1, l));
  if (ss === 0) return rgbToHex([ll * 255, ll * 255, ll * 255]);
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  const f = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return rgbToHex([f(hh + 1 / 3) * 255, f(hh) * 255, f(hh - 1 / 3) * 255]);
}

/** Distancia circular entre dos tonos (0..180). */
export const hueDistance = (a: number, b: number): number => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
};
