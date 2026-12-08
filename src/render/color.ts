// Utilidades de color (puras, sin dependencias). Colores en hex #rrggbb.

export type RGB = [number, number, number];

const HEX6 = /^#[0-9a-fA-F]{6}$/;

export function isHex(c: string): boolean {
  return HEX6.test(c);
}

export function hexToRgb(hex: string): RGB {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** "rgba(r,g,b,a)" a partir de un hex. Si no es hex (p. ej. 'transparent') lo devuelve igual. */
export function alpha(color: string, a: number): string {
  if (!/^#[0-9a-fA-F]{3,6}$/.test(color)) return color;
  const [r, g, b] = hexToRgb(color);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`;
}

/** Mezcla a (t=0) con b (t=1). */
export function mix(a: string, b: string, t: number): string {
  if (!/^#[0-9a-fA-F]{3,6}$/.test(a) || !/^#[0-9a-fA-F]{3,6}$/.test(b)) return a;
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

function lin(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Relación de contraste WCAG (1..21). */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Texto negro o blanco, el que se lea mejor sobre `bg`. */
export function readableOn(bg: string, dark = '#111111', light = '#ffffff'): string {
  if (!isHex(bg)) return dark;
  return contrast(bg, dark) >= contrast(bg, light) ? dark : light;
}

export function isDark(hex: string): boolean {
  return luminance(hex) < 0.25;
}
