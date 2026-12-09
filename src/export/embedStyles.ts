// Estilos incrustados en un proyecto (.mmd): qué se incrusta al guardar y cómo se reciben al abrir.
// PURO (sin DOM ni store): la UI solo junta el estado y llama aquí.
import type { MMDDocument, StyleSelection } from '../types/document';
import type { StyleTokens } from '../types/style';
import { CATALOG_IDS } from '../styles/catalogData';
import { validateStyleTokens, type StyleIssue } from './styleFile';

/** Ids de estilo que usa una selección (base y partes de la combinación), sin repetir. */
export function selectionStyleIds(sel: StyleSelection): string[] {
  const ids = [sel.baseStyleId, ...Object.values(sel.mix ?? {})].filter((x): x is string => typeof x === 'string' && x !== '');
  return [...new Set(ids)];
}

/** Cambia ids en una selección (base y partes). Devuelve la misma si nada cambia. */
export function renameInSelection(sel: StyleSelection, renames: ReadonlyMap<string, string>): StyleSelection {
  if (renames.size === 0) return sel;
  const base = renames.get(sel.baseStyleId) ?? sel.baseStyleId;
  let changed = base !== sel.baseStyleId;
  let mix: StyleSelection['mix'];
  if (sel.mix) {
    mix = {};
    for (const [part, id] of Object.entries(sel.mix)) {
      const to = typeof id === 'string' ? (renames.get(id) ?? id) : id;
      if (to !== id) changed = true;
      (mix as Record<string, string | undefined>)[part] = to;
    }
  }
  return changed ? { baseStyleId: base, ...(mix ? { mix } : {}) } : sel;
}

export interface EmbeddedReport {
  /** Id tal como venía en el archivo. */
  id: string;
  issues: StyleIssue[];
  /** Por qué se descartó, si se descartó. */
  dropped?: 'invalid' | 'catalog';
  /** Id con el que quedó (si cambió). */
  renamedTo?: string;
}

export interface ReconcileResult {
  /** Documento listo para cargar: estilos incrustados normalizados y referencias al día. */
  doc: MMDDocument;
  /** Estilos propios que usa el proyecto y NO están en Mis estilos (se ofrece agregarlos). */
  offer: StyleTokens[];
  reports: EmbeddedReport[];
}

/**
 * Al abrir un .mmd: valida los estilos incrustados (un archivo ajeno o editado a mano no debe romper el
 * lienzo), descarta los que usan el id de un estilo de fábrica (manda el catálogo), y si un estilo
 * incrustado tiene el mismo id que uno de Mis estilos pero es distinto, lo renombra (`<id>-proyecto`)
 * para que el proyecto se vea como se guardó.
 */
export function reconcileEmbeddedStyles(doc: MMDDocument, userStyles: readonly StyleTokens[]): ReconcileResult {
  const reports: EmbeddedReport[] = [];
  const renames = new Map<string, string>();
  const userById = new Map(userStyles.map((s) => [s.id, s]));
  const kept: StyleTokens[] = [];
  const taken = new Set<string>([...CATALOG_IDS, ...userById.keys()]);

  for (const raw of doc.embeddedStyles ?? []) {
    const rawId = (raw as { id?: unknown })?.id;
    const origId = typeof rawId === 'string' ? rawId : '';
    if (origId && CATALOG_IDS.has(origId)) {
      reports.push({ id: origId, issues: [], dropped: 'catalog' });
      continue;
    }
    // el id repetido NO se renombra aquí: se decide abajo comparando con Mis estilos
    const v = validateStyleTokens(raw, { allowCatalogId: true });
    if (!v.ok || !v.tokens) {
      reports.push({ id: origId, issues: v.errors, dropped: 'invalid' });
      continue;
    }
    let tokens = v.tokens;
    if (CATALOG_IDS.has(tokens.id)) {
      reports.push({ id: origId, issues: v.warnings, dropped: 'catalog' });
      continue;
    }
    const report: EmbeddedReport = { id: origId, issues: v.warnings };
    if (origId && tokens.id !== origId) {
      renames.set(origId, tokens.id);
      report.renamedTo = tokens.id;
    }
    const mine = userById.get(tokens.id);
    if (mine && JSON.stringify(mine) !== JSON.stringify(tokens)) {
      let cand = `${tokens.id}-proyecto`;
      for (let n = 2; taken.has(cand) || kept.some((k) => k.id === cand); n++) cand = `${tokens.id}-proyecto-${n}`;
      renames.set(origId || tokens.id, cand);
      tokens = { ...tokens, id: cand };
      report.renamedTo = cand;
    }
    if (kept.some((k) => k.id === tokens.id)) {
      reports.push(report);
      continue; // repetido dentro del mismo archivo: queda el primero
    }
    kept.push(tokens);
    reports.push(report);
  }

  const style = renameInSelection(doc.style, renames);
  const used = new Set(selectionStyleIds(style));
  const offer = kept.filter((s) => used.has(s.id) && !userById.has(s.id));
  const changed = renames.size > 0 || kept.length !== (doc.embeddedStyles ?? []).length || kept.some((k, i) => k !== doc.embeddedStyles[i]);
  return { doc: changed ? { ...doc, style, embeddedStyles: kept } : doc, offer, reports };
}
