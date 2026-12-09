// Moldes Pestañas / Menú lateral enlazados a las páginas del dashboard. DUEÑA: Astra.
// "Enlazado" = itemPageIds contiene exactamente todas las páginas del dashboard (sin huecos). Cada vez que
// cambian las páginas (agregar, renombrar, borrar, mover, duplicar) el store llama a syncPageLinks, que
// deja itemPageIds en el orden de las páginas y props.items con sus nombres, en el MISMO paso de historial.
// Función pura (sin store): se prueba sola.
import type { ComponentElement, DashElement, DashPage, Lang, MMDDocument } from '../types/document';

export const isPageMenu = (e: DashElement): e is ComponentElement =>
  e.kind === 'component' && (e.componentType === 'tabs' || e.componentType === 'sidebar');

/** Texto de la opción de un molde para una página: sin comas (la lista es "a, b, c") y nunca vacío. */
export function pageLabel(name: string, index: number, lang: Lang): string {
  const clean = name.replace(/[,\n\r]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || (lang === 'es' ? `Página ${index + 1}` : `Page ${index + 1}`);
}

const splitItems = (v: unknown): string[] =>
  typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : [];

/** ¿Este molde usa las páginas del dashboard? (cubre todas las páginas dadas, en cualquier orden). */
export function linksAllPages(el: DashElement, pages: Pick<DashPage, 'id'>[]): boolean {
  if (!isPageMenu(el) || !el.itemPageIds || el.itemPageIds.length !== pages.length) return false;
  const set = new Set(el.itemPageIds);
  return set.size === pages.length && pages.every((p) => set.has(p.id));
}

/** Datos de un molde enlazado a TODAS las páginas: ids en orden y textos (props.items). */
export function pageMenuFields(pages: Pick<DashPage, 'id' | 'name'>[], lang: Lang): { itemPageIds: string[]; items: string } {
  return { itemPageIds: pages.map((p) => p.id), items: pages.map((p, i) => pageLabel(p.name, i, lang)).join(', ') };
}

/** Enlaza un molde a todas las páginas (o lo suelta: las opciones quedan como texto fijo). */
export function setLinked(el: ComponentElement, linked: boolean, pages: Pick<DashPage, 'id' | 'name'>[], lang: Lang): ComponentElement {
  if (!linked) {
    const { itemPageIds: _drop, ...rest } = el;
    const { active: _a, ...props } = rest.props; // `active` lo mantiene la app solo mientras está enlazado
    return { ...rest, props };
  }
  const f = pageMenuFields(pages, lang);
  return { ...el, itemPageIds: f.itemPageIds, props: { ...el.props, items: f.items } };
}

/** Ajusta los moldes enlazados de `after` a las páginas de `after`, usando `before` para saber cuáles lo
 *  estaban y qué textos eran automáticos (los que el usuario escribió a mano se conservan). */
export function syncPageLinks(before: MMDDocument, after: MMDDocument): MMDDocument {
  return syncActiveOptions(syncLinkedItems(before, after));
}

/** Contrato `props.active` (T11): en un molde Pestañas / Menú lateral enlazado a TODAS las páginas, índice
 *  (desde 0) de la opción de la página donde vive el molde. render lo lee para marcar la opción activa.
 *  Un molde sin enlace no se toca. Devuelve el mismo objeto si nada cambia. */
export function syncActiveOptions(doc: MMDDocument): MMDDocument {
  let touched = false;
  const pages = doc.pages.map((page) => {
    let pageTouched = false;
    const elements = page.elements.map((e) => {
      if (!isPageMenu(e) || !linksAllPages(e, doc.pages)) return e;
      const idx = (e.itemPageIds as string[]).indexOf(page.id);
      if (e.props.active === idx) return e;
      pageTouched = true;
      return { ...e, props: { ...e.props, active: idx } };
    });
    if (!pageTouched) return page;
    touched = true;
    return { ...page, elements };
  });
  return touched ? { ...doc, pages } : doc;
}

function syncLinkedItems(before: MMDDocument, after: MMDDocument): MMDDocument {
  const same =
    before.pages.length === after.pages.length && before.pages.every((p, i) => p.id === after.pages[i].id && p.name === after.pages[i].name);
  if (same) return after;

  const lang = after.lang;
  const oldAuto = new Map(before.pages.map((p, i) => [p.id, pageLabel(p.name, i, lang)]));
  const beforeEls = new Map<string, DashElement>();
  for (const p of before.pages) for (const e of p.elements) beforeEls.set(e.id, e);

  let touched = false;
  const pages = after.pages.map((page) => {
    let pageTouched = false;
    const elements = page.elements.map((e) => {
      if (!isPageMenu(e)) return e;
      const prev = beforeEls.get(e.id) ?? e; // un molde copiado (duplicar página) se mide contra sí mismo
      if (!linksAllPages(prev, before.pages)) return e;
      const prevIds = (prev as ComponentElement).itemPageIds as string[];
      const prevItems = splitItems((prev as ComponentElement).props.items);
      const aligned = prevItems.length === prevIds.length;
      const labels = after.pages.map((p, i) => {
        const j = prevIds.indexOf(p.id);
        const auto = pageLabel(p.name, i, lang);
        if (j < 0 || !aligned) return auto;
        return prevItems[j] === oldAuto.get(p.id) ? auto : prevItems[j]; // personalizado: se respeta
      });
      const out: ComponentElement = { ...e, itemPageIds: after.pages.map((p) => p.id), props: { ...e.props, items: labels.join(', ') } };
      pageTouched = true;
      return out;
    });
    if (!pageTouched) return page;
    touched = true;
    return { ...page, elements };
  });
  return touched ? { ...after, pages } : after;
}
