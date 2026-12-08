// Datos de muestra DETERMINISTAS: se generan a partir del id del elemento, así no cambian
// al redibujar, mover o cambiar de estilo.

export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Generador pseudoaleatorio mulberry32: mismo seed → misma secuencia. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngFor(id: string, salt = ''): () => number {
  return mulberry32(hashString(`${id}|${salt}`));
}

/** Series de valores 0..1 con tendencia suave (caminata aleatoria acotada). */
export function walkSeries(rng: () => number, points: number, series: number): number[][] {
  const out: number[][] = [];
  for (let s = 0; s < series; s++) {
    let v = 0.3 + rng() * 0.4;
    const drift = (rng() - 0.35) * 0.04;
    const row: number[] = [];
    for (let i = 0; i < points; i++) {
      v += drift + (rng() - 0.5) * 0.22;
      v = Math.max(0.1, Math.min(0.95, v));
      row.push(v);
    }
    out.push(row);
  }
  return out;
}

/** Valores 0..1 para barras (categorías independientes). */
export function barSeries(rng: () => number, points: number, series: number): number[][] {
  const out: number[][] = [];
  for (let s = 0; s < series; s++) {
    const row: number[] = [];
    for (let i = 0; i < points; i++) row.push(0.18 + rng() * 0.75);
    out.push(row);
  }
  return out;
}

/** Valores decrecientes (embudo, barras ordenadas). */
export function descending(rng: () => number, n: number): number[] {
  const out: number[] = [];
  let v = 1;
  for (let i = 0; i < n; i++) {
    out.push(v);
    v *= 0.55 + rng() * 0.3;
  }
  return out;
}

/** Reparte 1 en n partes con pesos aleatorios (pastel, dona). */
export function shares(rng: () => number, n: number): number[] {
  const raw = Array.from({ length: n }, () => 0.5 + rng());
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => v / total);
}
