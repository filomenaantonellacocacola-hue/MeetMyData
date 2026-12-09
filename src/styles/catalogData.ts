// Datos del catálogo de estilos (los de fábrica), ordenados. PURO: sin i18n, React ni store.
// El resolutor y el registro de estilos propios están en catalog.ts.
import { FAMILY_ORDER, type StyleFamily, type StyleTokens } from '../types/style';
import { lightStyles } from './sets/light';
import { darkStyles } from './sets/dark';
import { brutalStyles } from './sets/brutal';
import { extraStyles } from './sets/extra';

/** Id del estilo por defecto (el mismo que usa src/store/doc.ts). */
export const FALLBACK_STYLE_ID = 'saas-limpio';

const familyIndex = (f: StyleFamily) => FAMILY_ORDER.indexOf(f);

// Orden estable: por familia (de suave a crudo) y, dentro de ella, el orden en que se declararon.
export const CATALOG_STYLES: StyleTokens[] = [...lightStyles, ...darkStyles, ...brutalStyles, ...extraStyles]
  .map((s, i) => ({ s, i }))
  .sort((a, b) => familyIndex(a.s.family) - familyIndex(b.s.family) || a.i - b.i)
  .map((x) => x.s);

export const CATALOG_BY_ID: ReadonlyMap<string, StyleTokens> = new Map(CATALOG_STYLES.map((s) => [s.id, s]));

/** Ids reservados: un estilo propio no puede llamarse igual que uno de fábrica. */
export const CATALOG_IDS: ReadonlySet<string> = new Set(CATALOG_STYLES.map((s) => s.id));
