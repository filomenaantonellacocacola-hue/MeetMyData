// Lista CSS de una fuente con respaldo. Pura (sin CSS ni React) para poder usarla en pruebas y exportaciones.
const MONO = new Set(['JetBrains Mono', 'IBM Plex Mono', 'Space Mono']);
const SERIF = new Set(['Fraunces', 'Playfair Display']);

/** Nombre de fuente → lista CSS con respaldo (para Konva y para CSS). */
export function fontStack(family: string): string {
  const q = /\s/.test(family) ? `"${family}"` : family;
  const fallback = MONO.has(family)
    ? 'ui-monospace, Consolas, monospace'
    : SERIF.has(family)
      ? 'Georgia, serif'
      : 'system-ui, "Segoe UI", sans-serif';
  return `${q}, ${fallback}`;
}
