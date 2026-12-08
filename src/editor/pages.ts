// Ayudas puras de páginas para la interfaz (nombres, vecinas, destino de un arrastre). DUEÑA: Astra.
import type { DashPage, Lang } from '../types/document';
import { defaultPageName } from '../store/doc';

/** Nombre para una página nueva que no repita uno existente: "Página 3", "Página 4"… */
export function nextPageName(pages: Pick<DashPage, 'name'>[], lang: Lang): string {
  const used = new Set(pages.map((p) => p.name.trim().toLowerCase()));
  for (let n = pages.length + 1; n < pages.length + 1000; n++) {
    const name = defaultPageName(lang, n);
    if (!used.has(name.toLowerCase())) return name;
  }
  return defaultPageName(lang, pages.length + 1);
}

/** Id de la página vecina (dir −1/+1) dando la vuelta en los extremos. */
export function neighborPageId(pages: Pick<DashPage, 'id'>[], activeId: string, dir: -1 | 1): string | null {
  if (pages.length < 2) return null;
  const i = Math.max(0, pages.findIndex((p) => p.id === activeId));
  return pages[(i + dir + pages.length) % pages.length].id;
}

/** Posición final (índice para movePage) al soltar una pestaña arrastrada en la coordenada x.
 *  `rects` = cajas de las pestañas en pantalla, en el orden actual. */
export function dropIndexForX(rects: { left: number; right: number }[], dragIndex: number, x: number): number {
  // Cuántas pestañas (sin contar la arrastrada) tienen su centro a la izquierda del puntero.
  let before = 0;
  rects.forEach((r, i) => {
    if (i !== dragIndex && (r.left + r.right) / 2 < x) before++;
  });
  return before;
}
