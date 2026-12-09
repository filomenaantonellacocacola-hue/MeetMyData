// Estado del documento (plano) con deshacer/rehacer. Núcleo escrito por el Lead.
// DUEÑA: Astra (puede agregar acciones). Las FIRMAS existentes son contrato: no se cambian
// sin avisar al Lead, porque Mez las usa (loadDocument, setMeta, setStyle, getState().doc).
// v2 (Lead, T9): el documento tiene páginas; las acciones de elementos actúan sobre la página
// activa. Para leer elementos usa selectElements(s) — nunca s.doc.elements (ya no existe).

import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type {
  CanvasPreset, DashElement, DashPage, DataBinding, DataSource, GridSettings, Lang, MMDDocument, StyleSelection,
} from '../types/document';
import { CANVAS_PRESETS, DOC_VERSION } from '../types/document';
import type { StyleTokens } from '../types/style';
import {
  alignPatches, cloneElements, distributePatches, expandToGroups, groupsIn,
  type AlignMode, type DistributeAxis,
} from '../editor/geometry';
import { isPageMenu, setLinked, syncActiveOptions, syncPageLinks } from '../editor/pageLinks';
import { applyFieldRenames, sourceUsers } from '../editor/dataModel';

export const DEFAULT_STYLE_ID = 'saas-limpio';
const HISTORY_LIMIT = 100;
/** Tiempo sin cambios tras el cual una edición "en vivo" se convierte en un paso de historial. */
const LIVE_COMMIT_MS = 700;

export const defaultPageName = (lang: Lang, n = 1) => (lang === 'es' ? `Página ${n}` : `Page ${n}`);

export function createPage(name: string, elements: DashElement[] = []): DashPage {
  return { id: 'p' + nanoid(8), name, note: '', elements };
}

export function createEmptyDocument(lang: Lang = 'es', preset: Exclude<CanvasPreset, 'custom'> = 'desktop'): MMDDocument {
  const now = new Date().toISOString();
  const size = CANVAS_PRESETS[preset];
  return {
    app: 'meet-my-data',
    version: DOC_VERSION,
    name: lang === 'es' ? 'Mi dashboard' : 'My dashboard',
    description: '',
    lang,
    canvas: { preset, width: size.width, height: size.height },
    grid: { columns: 12, gutter: 16, margin: 24, snap: true, show: true },
    style: { baseStyleId: DEFAULT_STYLE_ID },
    pages: [createPage(defaultPageName(lang))],
    dataSources: [],
    embeddedStyles: [],
    createdAt: now,
    updatedAt: now,
  };
}

export type Tool =
  | 'select'
  | 'hand'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'text'
  | 'pencil'; // Fase 2

/** Omit que respeta la unión (cada tipo de elemento conserva sus campos propios). */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewElement = DistributiveOmit<DashElement, 'id'> & { id?: string };

type Patch = { id: string; patch: Partial<DashElement> };

export interface DocState {
  doc: MMDDocument;
  /** Página que se está editando. Todas las acciones de elementos actúan sobre ella. */
  activePageId: string;
  selectedIds: string[];
  tool: Tool;
  past: MMDDocument[];
  future: MMDDocument[];
  /** true si hay cambios sin guardar. */
  dirty: boolean;
  /** Documento tal como estaba antes de una edición "en vivo" (transient); null si no hay ninguna. */
  transientBase: MMDDocument | null;
  /** Portapapeles interno del editor (copiar/pegar elementos). */
  clipboard: DashElement[];
  pasteCount: number;

  // ---- documento completo (contrato) ----
  newDocument(lang?: Lang): void;
  loadDocument(doc: MMDDocument): void;
  markSaved(): void;
  setMeta(patch: Partial<Pick<MMDDocument, 'name' | 'description' | 'lang'>>): void;
  setCanvas(preset: CanvasPreset, width?: number, height?: number): void;
  setGrid(patch: Partial<GridSettings>): void;
  setStyle(sel: StyleSelection): void;

  // ---- elementos ----
  addElement(el: NewElement): string;
  updateElement(id: string, patch: Partial<DashElement>): void;
  updateElements(patches: { id: string; patch: Partial<DashElement> }[]): void;
  removeElements(ids: string[]): void;
  duplicateElements(ids: string[]): string[];
  reorder(id: string, where: 'up' | 'down' | 'top' | 'bottom'): void;

  // ---- agregados de Astra (T1) ----
  /** Edición en vivo: cambia el documento SIN crear paso de historial; los cambios seguidos se
   *  funden en un solo paso (se confirma a los 700 ms sin cambios, o con commitTransient();
   *  con { hold: true } solo se confirma con commitTransient() u otra acción). */
  transientUpdate(patches: Patch[], opts?: { hold?: boolean }): void;
  commitTransient(): void;
  cancelTransient(): void;
  nudge(ids: string[], dx: number, dy: number): void;
  groupElements(ids: string[]): string | null;
  ungroupElements(ids: string[]): void;
  alignElements(ids: string[], mode: AlignMode): void;
  distributeElements(ids: string[], axis: DistributeAxis): void;
  copySelection(ids?: string[]): void;
  cutSelection(ids?: string[]): void;
  pasteClipboard(): string[];
  selectAll(): void;
  /** Reemplaza elementos por otros (un solo paso de historial). Los reemplazos ocupan la capa del
   *  más alto de los reemplazados y quedan seleccionados. Devuelve sus ids. */
  replaceElements(ids: string[], replacements: NewElement[]): string[];

  // ---- páginas (subpestañas, v2) ----
  setActivePage(pageId: string): void;
  /** Agrega una página después de la activa (o al final) y la activa. Devuelve su id. */
  addPage(name?: string): string;
  renamePage(pageId: string, name: string): void;
  setPageNote(pageId: string, note: string): void;
  /** Copia la página con elementos nuevos (ids nuevos) y la activa. Devuelve su id. */
  duplicatePage(pageId: string): string | null;
  /** No borra la última página. */
  removePage(pageId: string): void;
  /** Mueve la página a la posición `index` (0 = primera). */
  movePage(pageId: string, index: number): void;
  /** Mueve elementos de la página activa a otra (al frente de esa página). */
  moveElementsToPage(ids: string[], pageId: string): void;
  /** (T10) "Al hacer clic, ir a la página": pone (o quita, con null) linkPageId en elementos de la página activa. */
  setLinkPage(ids: string[], pageId: string | null): void;
  /** (T10) Pestañas / Menú lateral: usar (o soltar) las páginas del dashboard como opciones. Con true,
   *  itemPageIds = todas las páginas y props.items = sus nombres; los cambios de páginas lo mantienen al día. */
  setPagesLinked(id: string, linked: boolean): void;

  // ---- datos y estilos incrustados (v2) ----
  setDataSources(sources: DataSource[]): void;
  setEmbeddedStyles(styles: StyleTokens[]): void;
  /** (T12) Crea o reemplaza una fuente (por id). `renames` = columnas que cambiaron de nombre (viejo → nuevo): los
   *  enlaces de los elementos que la usan se actualizan en el MISMO paso de historial. */
  saveDataSource(source: DataSource, renames?: Record<string, string>): void;
  /** (T12) Quita la fuente. Los elementos que la usaban conservan su `data` (queda un aviso en el inspector).
   *  Devuelve cuántos elementos la usaban. */
  removeDataSource(id: string): number;
  /** (T12) Pone (o quita, con null) el enlace de datos de elementos de la página activa. Un solo paso. */
  setElementData(ids: string[], data: DataBinding | null): void;

  // ---- selección y herramienta ----
  select(ids: string[]): void;
  setTool(tool: Tool): void;

  // ---- historial ----
  undo(): void;
  redo(): void;
}

let liveTimer: ReturnType<typeof setTimeout> | null = null;
function clearLiveTimer() {
  if (liveTimer !== null) {
    clearTimeout(liveTimer);
    liveTimer = null;
  }
}

/** Aplica un cambio guardando el estado anterior en el historial. Si había una edición en vivo
 *  pendiente, el paso parte del documento previo a ella (todo cuenta como un solo paso). */
function commit(state: DocState, next: MMDDocument): Partial<DocState> {
  const base = state.transientBase ?? state.doc;
  clearLiveTimer();
  return {
    doc: { ...syncActiveOptions(next), updatedAt: new Date().toISOString() },
    past: [...state.past, base].slice(-HISTORY_LIMIT),
    future: [],
    dirty: true,
    transientBase: null,
  };
}

/** Página activa (si el id ya no existe, la primera). */
export function activePageOf(doc: MMDDocument, pageId: string): DashPage {
  return doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
}
/** Elementos de la página activa. Úsalo como selector: useDocStore(selectElements). */
export const selectElements = (s: Pick<DocState, 'doc' | 'activePageId'>): DashElement[] => activePageOf(s.doc, s.activePageId).elements;
export const selectActivePage = (s: Pick<DocState, 'doc' | 'activePageId'>): DashPage => activePageOf(s.doc, s.activePageId);
/** Todos los elementos de todas las páginas (para imágenes, conteos, etc.). */
export const allElements = (doc: MMDDocument): DashElement[] => doc.pages.flatMap((p) => p.elements);

/** Documento con los elementos de una página reemplazados. */
export function withPageElements(doc: MMDDocument, pageId: string, elements: DashElement[]): MMDDocument {
  const target = activePageOf(doc, pageId).id;
  return { ...doc, pages: doc.pages.map((p) => (p.id === target ? { ...p, elements } : p)) };
}
const els = (s: DocState) => selectElements(s);
const setEls = (s: DocState, elements: DashElement[]) => withPageElements(s.doc, s.activePageId, elements);

const keepExisting = (ids: string[], doc: MMDDocument, pageId: string) =>
  ids.filter((id) => activePageOf(doc, pageId).elements.some((e) => e.id === id));

/** Tras deshacer/rehacer: queda activa la página que cambió (o la misma si sigue existiendo). */
function pageAfterHistory(from: MMDDocument, to: MMDDocument, current: string): string {
  const pick = (ids: string[]) => (ids.includes(current) ? current : ids[0]);
  const prev = (p: DashPage) => from.pages.find((q) => q.id === p.id);
  // 1) páginas nuevas o renombradas (cambios de estructura); 2) páginas con otros elementos.
  // Si la actual está entre las que cambiaron, se queda (un renombre puede tocar moldes de otras páginas).
  const structural = to.pages.filter((p) => !prev(p) || prev(p)!.name !== p.name).map((p) => p.id);
  if (structural.length) return pick(structural);
  if (!to.pages.some((p) => p.id === current)) {
    // La página actual ya no existe (se deshizo su creación o se rehízo su borrado): la vecina anterior.
    const i = from.pages.findIndex((p) => p.id === current);
    return to.pages[Math.min(Math.max(i - 1, 0), to.pages.length - 1)].id;
  }
  const changed = to.pages.filter((p) => prev(p)!.elements !== p.elements).map((p) => p.id);
  return changed.length ? pick(changed) : current;
}

/** Campos que forman la "sesión" de un proyecto abierto (para las pestañas de proyectos). */
export const DOC_SESSION_KEYS = ['doc', 'activePageId', 'selectedIds', 'past', 'future', 'dirty', 'transientBase'] as const;
export type DocSession = Pick<DocState, (typeof DOC_SESSION_KEYS)[number]>;

const initialDoc = createEmptyDocument();

export const useDocStore = create<DocState>((set, get) => ({
  doc: initialDoc,
  activePageId: initialDoc.pages[0].id,
  selectedIds: [],
  tool: 'select',
  past: [],
  future: [],
  dirty: false,
  transientBase: null,
  clipboard: [],
  pasteCount: 0,

  newDocument: (lang) => {
    clearLiveTimer();
    const doc = createEmptyDocument(lang ?? get().doc.lang);
    set({ doc, activePageId: doc.pages[0].id, selectedIds: [], past: [], future: [], dirty: false, transientBase: null });
  },
  loadDocument: (doc) => {
    clearLiveTimer();
    set({ doc, activePageId: doc.pages[0].id, selectedIds: [], past: [], future: [], dirty: false, transientBase: null });
  },
  markSaved: () => set({ dirty: false }),
  setMeta: (patch) => set((s) => commit(s, { ...s.doc, ...patch })),
  setCanvas: (preset, width, height) =>
    set((s) => {
      const size = preset === 'custom'
        ? { width: width ?? s.doc.canvas.width, height: height ?? s.doc.canvas.height }
        : CANVAS_PRESETS[preset];
      return commit(s, { ...s.doc, canvas: { preset, ...size } });
    }),
  setGrid: (patch) => set((s) => commit(s, { ...s.doc, grid: { ...s.doc.grid, ...patch } })),
  setStyle: (sel) => set((s) => commit(s, { ...s.doc, style: sel })),

  addElement: (el) => {
    const id = el.id ?? nanoid(8);
    set((s) => ({ ...commit(s, setEls(s, [...els(s), { ...el, id } as DashElement])), selectedIds: [id] }));
    return id;
  },
  updateElement: (id, patch) =>
    set((s) => commit(s, setEls(s, els(s).map((e) => (e.id === id ? ({ ...e, ...patch } as DashElement) : e))))),
  updateElements: (patches) =>
    set((s) => {
      const map = new Map(patches.map((p) => [p.id, p.patch]));
      return commit(s, setEls(s, els(s).map((e) => (map.has(e.id) ? ({ ...e, ...map.get(e.id) } as DashElement) : e))));
    }),
  removeElements: (ids) =>
    set((s) => ({
      ...commit(s, setEls(s, els(s).filter((e) => !ids.includes(e.id)))),
      selectedIds: s.selectedIds.filter((id) => !ids.includes(id)),
    })),
  duplicateElements: (ids) => {
    const s = get();
    // Las copias forman su propio grupo (no se unen al original).
    const copies = cloneElements(els(s).filter((e) => ids.includes(e.id)), () => nanoid(8), 24);
    set((st) => ({ ...commit(st, setEls(st, [...els(st), ...copies])), selectedIds: copies.map((c) => c.id) }));
    return copies.map((c) => c.id);
  },
  reorder: (id, where) =>
    set((s) => {
      const list = [...els(s)];
      const i = list.findIndex((e) => e.id === id);
      if (i < 0) return {};
      const [el] = list.splice(i, 1);
      const j = where === 'top' ? list.length : where === 'bottom' ? 0 : where === 'up' ? Math.min(i + 1, list.length) : Math.max(i - 1, 0);
      list.splice(j, 0, el);
      return commit(s, setEls(s, list));
    }),

  transientUpdate: (patches, opts) => {
    if (patches.length === 0) return;
    set((s) => {
      const map = new Map(patches.map((p) => [p.id, p.patch]));
      return {
        doc: {
          ...setEls(s, els(s).map((e) => (map.has(e.id) ? ({ ...e, ...map.get(e.id) } as DashElement) : e))),
          updatedAt: new Date().toISOString(),
        },
        transientBase: s.transientBase ?? s.doc,
        dirty: true,
      };
    });
    clearLiveTimer();
    // hold: no se confirma solo (campos del inspector: se confirma al salir del campo).
    if (!opts?.hold) liveTimer = setTimeout(() => get().commitTransient(), LIVE_COMMIT_MS);
  },
  commitTransient: () => {
    clearLiveTimer();
    set((s) => {
      if (!s.transientBase) return {};
      return { past: [...s.past, s.transientBase].slice(-HISTORY_LIMIT), future: [], transientBase: null, dirty: true };
    });
  },
  cancelTransient: () => {
    clearLiveTimer();
    set((s) => (s.transientBase ? { doc: s.transientBase, transientBase: null } : {}));
  },
  nudge: (ids, dx, dy) => {
    const moving = els(get()).filter((e) => ids.includes(e.id) && !e.locked);
    get().transientUpdate(moving.map((e) => ({ id: e.id, patch: { x: e.x + dx, y: e.y + dy } })));
  },
  groupElements: (ids) => {
    const members = new Set(els(get()).filter((e) => ids.includes(e.id)).map((e) => e.id));
    if (members.size < 2) return null;
    const gid = 'g' + nanoid(8);
    set((s) => commit(s, setEls(s, els(s).map((e) => (members.has(e.id) ? ({ ...e, groupId: gid } as DashElement) : e)))));
    return gid;
  },
  ungroupElements: (ids) => {
    const gids = groupsIn(els(get()), ids);
    if (gids.length === 0) return;
    set((s) => commit(s, setEls(s, els(s).map((e) => {
      if (!e.groupId || !gids.includes(e.groupId)) return e;
      const { groupId: _omit, ...rest } = e;
      return rest as DashElement;
    }))));
  },
  alignElements: (ids, mode) => {
    const patches = alignPatches(els(get()).filter((e) => ids.includes(e.id) && !e.locked), mode);
    if (patches.length) get().updateElements(patches);
  },
  distributeElements: (ids, axis) => {
    const patches = distributePatches(els(get()).filter((e) => ids.includes(e.id) && !e.locked), axis);
    if (patches.length) get().updateElements(patches);
  },
  copySelection: (ids) => {
    const s = get();
    const sel = expandToGroups(els(s), ids ?? s.selectedIds);
    if (sel.length === 0) return;
    set({ clipboard: structuredClone(els(s).filter((e) => sel.includes(e.id))), pasteCount: 0 });
  },
  cutSelection: (ids) => {
    const s = get();
    const sel = expandToGroups(els(s), ids ?? s.selectedIds);
    if (sel.length === 0) return;
    get().copySelection(sel);
    get().removeElements(sel);
  },
  pasteClipboard: () => {
    const s = get();
    if (s.clipboard.length === 0) return [];
    const n = s.pasteCount + 1;
    const copies = cloneElements(s.clipboard, () => nanoid(8), 24 * n);
    set((st) => ({
      ...commit(st, setEls(st, [...els(st), ...copies])),
      selectedIds: copies.map((c) => c.id),
      pasteCount: n,
    }));
    return copies.map((c) => c.id);
  },
  selectAll: () => set((s) => ({ selectedIds: els(s).filter((e) => !e.hidden && !e.locked).map((e) => e.id) })),
  replaceElements: (ids, replacements) => {
    const s = get();
    const gone = new Set(ids);
    const list = els(s);
    let at = -1;
    list.forEach((e, i) => {
      if (gone.has(e.id)) at = i;
    });
    if (at < 0 || replacements.length === 0) return [];
    const added = replacements.map((r) => ({ ...r, id: r.id ?? nanoid(8) }) as DashElement);
    const slot = list.slice(0, at).filter((e) => !gone.has(e.id)).length; // capa de la figura más alta
    const rest = list.filter((e) => !gone.has(e.id));
    rest.splice(slot, 0, ...added);
    const newIds = added.map((e) => e.id);
    set((st) => ({ ...commit(st, setEls(st, rest)), selectedIds: newIds }));
    return newIds;
  },

  setActivePage: (pageId) => {
    const s = get();
    if (!s.doc.pages.some((p) => p.id === pageId) || pageId === s.activePageId) return;
    if (s.transientBase) s.commitTransient();
    set({ activePageId: pageId, selectedIds: [] });
  },
  addPage: (name) => {
    const s = get();
    const page = createPage(name ?? defaultPageName(s.doc.lang, s.doc.pages.length + 1));
    const at = s.doc.pages.findIndex((p) => p.id === s.activePageId) + 1 || s.doc.pages.length;
    const pages = [...s.doc.pages];
    pages.splice(at, 0, page);
    set((st) => ({ ...commit(st, syncPageLinks(st.doc, { ...st.doc, pages })), activePageId: page.id, selectedIds: [] }));
    return page.id;
  },
  renamePage: (pageId, name) =>
    set((s) => commit(s, syncPageLinks(s.doc, { ...s.doc, pages: s.doc.pages.map((p) => (p.id === pageId ? { ...p, name } : p)) }))),
  setPageNote: (pageId, note) =>
    set((s) => commit(s, { ...s.doc, pages: s.doc.pages.map((p) => (p.id === pageId ? { ...p, note } : p)) })),
  duplicatePage: (pageId) => {
    const s = get();
    const i = s.doc.pages.findIndex((p) => p.id === pageId);
    if (i < 0) return null;
    const src = s.doc.pages[i];
    const copyName = s.doc.lang === 'es' ? `${src.name} (copia)` : `${src.name} (copy)`;
    const page = createPage(copyName, cloneElements(src.elements, () => nanoid(8), 0));
    page.note = src.note;
    const pages = [...s.doc.pages];
    pages.splice(i + 1, 0, page);
    set((st) => ({ ...commit(st, syncPageLinks(st.doc, { ...st.doc, pages })), activePageId: page.id, selectedIds: [] }));
    return page.id;
  },
  removePage: (pageId) =>
    set((s) => {
      if (s.doc.pages.length <= 1) return {};
      const i = s.doc.pages.findIndex((p) => p.id === pageId);
      if (i < 0) return {};
      const pages = s.doc.pages.filter((p) => p.id !== pageId);
      // Enlaces a la página borrada quedan sueltos: se limpian.
      const clean = pages.map((p) => ({
        ...p,
        elements: p.elements.map((e) => {
          let out = e;
          if (e.linkPageId === pageId) {
            const { linkPageId: _x, ...rest } = out;
            out = rest as DashElement;
          }
          if (out.kind === 'component' && out.itemPageIds?.includes(pageId)) {
            out = { ...out, itemPageIds: out.itemPageIds.map((id) => (id === pageId ? '' : id)) };
          }
          return out;
        }),
      }));
      const active = s.activePageId === pageId ? clean[Math.max(0, i - 1)].id : s.activePageId;
      return { ...commit(s, syncPageLinks(s.doc, { ...s.doc, pages: clean })), activePageId: active, selectedIds: s.activePageId === pageId ? [] : s.selectedIds };
    }),
  movePage: (pageId, index) =>
    set((s) => {
      const pages = [...s.doc.pages];
      const i = pages.findIndex((p) => p.id === pageId);
      if (i < 0) return {};
      const [pg] = pages.splice(i, 1);
      const j = Math.max(0, Math.min(index, pages.length));
      if (j === i) return {};
      pages.splice(j, 0, pg);
      return commit(s, syncPageLinks(s.doc, { ...s.doc, pages }));
    }),
  moveElementsToPage: (ids, pageId) =>
    set((s) => {
      if (pageId === activePageOf(s.doc, s.activePageId).id || !s.doc.pages.some((p) => p.id === pageId)) return {};
      const moving = expandToGroups(els(s), ids);
      if (moving.length === 0) return {};
      const take = els(s).filter((e) => moving.includes(e.id));
      const from = activePageOf(s.doc, s.activePageId).id;
      const pages = s.doc.pages.map((p) => {
        if (p.id === from) return { ...p, elements: p.elements.filter((e) => !moving.includes(e.id)) };
        if (p.id === pageId) return { ...p, elements: [...p.elements, ...take] };
        return p;
      });
      return { ...commit(s, { ...s.doc, pages }), selectedIds: [] };
    }),
  setLinkPage: (ids, pageId) =>
    set((s) => {
      if (pageId !== null && !s.doc.pages.some((p) => p.id === pageId)) return {};
      const target = new Set(ids);
      let changed = false;
      const next = els(s).map((e) => {
        if (!target.has(e.id) || (e.linkPageId ?? null) === pageId) return e;
        changed = true;
        if (pageId === null) {
          const { linkPageId: _drop, ...rest } = e;
          return rest as DashElement;
        }
        return { ...e, linkPageId: pageId } as DashElement;
      });
      return changed ? commit(s, setEls(s, next)) : {};
    }),
  setPagesLinked: (id, linked) =>
    set((s) => {
      const cur = els(s).find((e) => e.id === id);
      if (!cur || !isPageMenu(cur)) return {};
      return commit(s, setEls(s, els(s).map((e) => (e.id === id ? setLinked(cur, linked, s.doc.pages, s.doc.lang) : e))));
    }),

  setDataSources: (sources) => set((s) => commit(s, { ...s.doc, dataSources: sources })),
  setEmbeddedStyles: (styles) => set((s) => commit(s, { ...s.doc, embeddedStyles: styles })),
  saveDataSource: (source, renames) =>
    set((s) => {
      const exists = s.doc.dataSources.some((d) => d.id === source.id);
      const sources = exists ? s.doc.dataSources.map((d) => (d.id === source.id ? source : d)) : [...s.doc.dataSources, source];
      return commit(s, applyFieldRenames({ ...s.doc, dataSources: sources }, source.id, renames ?? {}));
    }),
  removeDataSource: (id) => {
    const n = sourceUsers(get().doc, id).length;
    set((s) => commit(s, { ...s.doc, dataSources: s.doc.dataSources.filter((d) => d.id !== id) }));
    return n;
  },
  setElementData: (ids, data) =>
    set((s) =>
      commit(
        s,
        setEls(
          s,
          els(s).map((e) => {
            if (!ids.includes(e.id)) return e;
            if (data) return { ...e, data } as DashElement;
            const { data: _gone, ...rest } = e;
            return rest as DashElement;
          }),
        ),
      ),
    ),

  select: (ids) => set({ selectedIds: ids }),
  setTool: (tool) => set({ tool }),

  undo: () => {
    clearLiveTimer();
    set((s) => {
      // Con una edición en vivo pendiente, deshacer = descartarla (un solo paso).
      if (s.transientBase) return { doc: s.transientBase, transientBase: null };
      if (s.past.length === 0) return {};
      const prev = s.past[s.past.length - 1];
      const page = pageAfterHistory(s.doc, prev, s.activePageId);
      return { doc: prev, activePageId: page, past: s.past.slice(0, -1), future: [s.doc, ...s.future], selectedIds: page === s.activePageId ? keepExisting(s.selectedIds, prev, page) : [], dirty: true };
    });
  },
  redo: () => {
    set((s) => {
      if (s.transientBase || s.future.length === 0) return {};
      const [next, ...rest] = s.future;
      const page = pageAfterHistory(s.doc, next, s.activePageId);
      return { doc: next, activePageId: page, past: [...s.past, s.doc], future: rest, selectedIds: page === s.activePageId ? keepExisting(s.selectedIds, next, page) : [], dirty: true };
    });
  },
}));
// ---- sesiones de proyecto (T11: pestañas de proyectos) ----
/** Sesión de un proyecto recién abierto: página inicial, sin selección ni historial. */
export function createSession(doc: MMDDocument, extra: Partial<DocSession> = {}): DocSession {
  return { doc, activePageId: doc.pages[0].id, selectedIds: [], past: [], future: [], dirty: false, transientBase: null, ...extra };
}

/** Foto del proyecto activo. Con `settle`, primero confirma la edición en vivo pendiente (un campo a medio escribir
 *  pasa a ser un paso del historial) para que la foto no pierda nada. */
export function captureSession(settle = true): DocSession {
  if (settle && useDocStore.getState().transientBase) useDocStore.getState().commitTransient();
  const s = useDocStore.getState();
  return { doc: s.doc, activePageId: s.activePageId, selectedIds: s.selectedIds, past: s.past, future: s.future, dirty: s.dirty, transientBase: s.transientBase };
}

/** Hace activo un proyecto: reemplaza doc, página, selección e historial del store. */
export function applySession(session: DocSession): void {
  clearLiveTimer();
  useDocStore.setState({ ...session, transientBase: null, pasteCount: 0 });
}
