// Fuentes de los estilos del catálogo, empaquetadas localmente (@fontsource, licencia OFL),
// para que la app funcione sin internet. Solo el subconjunto latino y los pesos que se usan.
// DUEÑO: Mez.
import '@fontsource/nunito/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/dm-sans/latin-700.css';
import '@fontsource/manrope/latin-400.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/latin-700.css';
import '@fontsource/manrope/latin-800.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/source-sans-3/latin-400.css';
import '@fontsource/source-sans-3/latin-600.css';
import '@fontsource/fraunces/latin-400.css';
import '@fontsource/fraunces/latin-600.css';
import '@fontsource/space-grotesk/latin-400.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-700.css';
import '@fontsource/playfair-display/latin-400.css';
import '@fontsource/playfair-display/latin-700.css';
import '@fontsource/space-mono/latin-400.css';
import '@fontsource/space-mono/latin-700.css';

import { useSyncExternalStore } from 'react';
import type { StyleTokens } from '../types/style';
import { listStyles } from './catalog';

export { fontStack } from './fontStack';

/** Pesos que usa un estilo (los que hay que tener cargados antes de pintar). */
export function weightsOf(t: StyleTokens): number[] {
  return [...new Set([400, 500, 600, t.typography.headingWeight, t.typography.numberWeight])].sort((a, b) => a - b);
}

// ---- versión de fuentes: sube cuando termina de cargar alguna, para forzar el redibujo ----
let version = 0;
const listeners = new Set<() => void>();

function bump() {
  version++;
  listeners.forEach((l) => l());
}

export function useFontVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => 0,
  );
}

/** Konva guarda el texto ya medido; si la fuente llega tarde hay que obligarlo a medir de nuevo. */
async function refreshKonvaText() {
  try {
    const { default: Konva } = await import('konva');
    for (const stage of Konva.stages) {
      stage.find('Text').forEach((n) => {
        const t = n as import('konva').default.Text;
        const f = t.fontFamily();
        t.fontFamily(f + ' ');
        t.fontFamily(f);
      });
      stage.batchDraw();
    }
  } catch {
    /* sin Konva (pruebas): nada que repintar */
  }
}

const loaded = new Set<string>();

/** Espera a que las fuentes de un estilo estén listas y avisa para repintar. */
export async function ensureStyleFonts(t: StyleTokens): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const fams = [...new Set([t.typography.headingFamily, t.typography.bodyFamily, t.typography.numberFamily])];
  const jobs: Promise<unknown>[] = [];
  for (const fam of fams) {
    for (const w of weightsOf(t)) {
      const key = `${w} ${fam}`;
      if (loaded.has(key)) continue;
      loaded.add(key);
      jobs.push(document.fonts.load(`${w} 16px "${fam}"`).catch(() => []));
    }
  }
  if (jobs.length === 0) return;
  await Promise.all(jobs);
  await refreshKonvaText();
  bump();
}

/** Carga las fuentes de todo el catálogo (se llama al abrir la app y el muestrario). */
export function preloadAllFonts(): Promise<void> {
  return Promise.all(listStyles().map(ensureStyleFonts)).then(() => undefined);
}

if (typeof document !== 'undefined') void preloadAllFonts();
