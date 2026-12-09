// T18 · @font-face de las fuentes que usa el estilo (solo esas), con los archivos woff2 en base64.
import type { StyleTokens } from '../../../src/types/style';
import { fontData } from './fontsData';

export interface FontPlan {
  css: string;
  /** Familias incrustadas. */
  embedded: string[];
  /** Familias que no se encontraron (se usa la pila de respaldo del sistema). */
  missing: string[];
  bytes: number;
}

const nearest = (have: number[], w: number): number => have.reduce((best, x) => (Math.abs(x - w) < Math.abs(best - w) ? x : best), have[0]);

export function fontPlan(t: StyleTokens): FontPlan {
  const ty = t.typography;
  const want = new Map<string, Set<number>>();
  const add = (f: string, ...ws: number[]) => {
    if (!want.has(f)) want.set(f, new Set());
    for (const w of ws) want.get(f)!.add(w);
  };
  add(ty.bodyFamily, 400, 600);
  add(ty.headingFamily, ty.headingWeight, 500, 600);
  add(ty.numberFamily, ty.numberWeight, 600);
  const faces: string[] = [];
  const embedded: string[] = [];
  const missing: string[] = [];
  let bytes = 0;
  for (const [family, ws] of want) {
    const data = fontData(family);
    if (!data) {
      missing.push(family);
      continue;
    }
    embedded.push(family);
    const have = Object.keys(data).map(Number);
    const files = new Set([...ws].map((w) => nearest(have, w)));
    for (const w of [...files].sort((a, b) => a - b)) {
      bytes += data[w].length;
      faces.push(`@font-face{font-family:"${family}";font-style:normal;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${data[w]}) format("woff2")}`);
    }
  }
  return { css: faces.join('\n'), embedded, missing, bytes };
}
