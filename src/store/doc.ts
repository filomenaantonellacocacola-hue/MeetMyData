// Estado del documento (plano) con deshacer/rehacer. Núcleo escrito por el Lead.
// DUEÑA: Astra (puede agregar acciones). Las FIRMAS existentes son contrato: no se cambian
// sin avisar al Lead, porque Mez las usa (loadDocument, setMeta, setStyle, getState().doc).

import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type {
  CanvasPreset, DashElement, GridSettings, Lang, MMDDocument, StyleSelection,
} from '../types/document';
import { CANVAS_PRESETS } from '../types/document';
import {
  alignPatches, cloneElements, distributePatches, expandToGroups, groupsIn,
  type AlignMode, type DistributeAxis,
} from '../editor/geometry';

export const DEFAULT_STYLE_ID = 'saas-limpio';
const HISTORY_LIMIT = 100;
/** Tiempo sin cambios tras el cual una edición "en vivo" se convierte en un paso de historial. */
const LIVE_COMMIT_MS = 700;

export function createEmptyDocument(lang: Lang = 'es', preset: Exclude<CanvasPreset, 'custom'> = 'desktop'): MMDDocument {
  const now = new Date().toISOString();
  const size = CANVAS_PRESETS[preset];
  return {
    app: 'meet-my-data',
    version: 1,
    name: lang === 'es' ? 'Mi dashboard' : 'My dashboard',
    description: '',
    lang,
    canvas: { preset, width: size.width, height: size.height },
    grid: { columns: 12, gutter: 16, margin: 24, snap: true, show: true },
    style: { baseStyleId: DEFAULT_STYLE_ID },
    elements: [],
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

interface DocState {
  doc: MMDDocument;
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
    doc: { ...next, updatedAt: new Date().toISOString() },
    past: [...state.past, base].slice(-HISTORY_LIMIT),
    future: [],
    dirty: true,
    transientBase: null,
  };
}

const keepExisting = (ids: string[], doc: MMDDocument) => ids.filter((id) => doc.elements.some((e) => e.id === id));

export const useDocStore = create<DocState>((set, get) => ({
  doc: createEmptyDocument(),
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
    set({ doc: createEmptyDocument(lang ?? get().doc.lang), selectedIds: [], past: [], future: [], dirty: false, transientBase: null });
  },
  loadDocument: (doc) => {
    clearLiveTimer();
    set({ doc, selectedIds: [], past: [], future: [], dirty: false, transientBase: null });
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
    set((s) => ({ ...commit(s, { ...s.doc, elements: [...s.doc.elements, { ...el, id } as DashElement] }), selectedIds: [id] }));
    return id;
  },
  updateElement: (id, patch) =>
    set((s) => commit(s, {
      ...s.doc,
      elements: s.doc.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as DashElement) : e)),
    })),
  updateElements: (patches) =>
    set((s) => {
      const map = new Map(patches.map((p) => [p.id, p.patch]));
      return commit(s, {
        ...s.doc,
        elements: s.doc.elements.map((e) => (map.has(e.id) ? ({ ...e, ...map.get(e.id) } as DashElement) : e)),
      });
    }),
  removeElements: (ids) =>
    set((s) => ({
      ...commit(s, { ...s.doc, elements: s.doc.elements.filter((e) => !ids.includes(e.id)) }),
      selectedIds: s.selectedIds.filter((id) => !ids.includes(id)),
    })),
  duplicateElements: (ids) => {
    const s = get();
    // Las copias forman su propio grupo (no se unen al original).
    const copies = cloneElements(s.doc.elements.filter((e) => ids.includes(e.id)), () => nanoid(8), 24);
    set((st) => ({ ...commit(st, { ...st.doc, elements: [...st.doc.elements, ...copies] }), selectedIds: copies.map((c) => c.id) }));
    return copies.map((c) => c.id);
  },
  reorder: (id, where) =>
    set((s) => {
      const els = [...s.doc.elements];
      const i = els.findIndex((e) => e.id === id);
      if (i < 0) return {};
      const [el] = els.splice(i, 1);
      const j = where === 'top' ? els.length : where === 'bottom' ? 0 : where === 'up' ? Math.min(i + 1, els.length) : Math.max(i - 1, 0);
      els.splice(j, 0, el);
      return commit(s, { ...s.doc, elements: els });
    }),

  transientUpdate: (patches, opts) => {
    if (patches.length === 0) return;
    set((s) => {
      const map = new Map(patches.map((p) => [p.id, p.patch]));
      return {
        doc: {
          ...s.doc,
          updatedAt: new Date().toISOString(),
          elements: s.doc.elements.map((e) => (map.has(e.id) ? ({ ...e, ...map.get(e.id) } as DashElement) : e)),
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
    const els = get().doc.elements.filter((e) => ids.includes(e.id) && !e.locked);
    get().transientUpdate(els.map((e) => ({ id: e.id, patch: { x: e.x + dx, y: e.y + dy } })));
  },
  groupElements: (ids) => {
    const members = new Set(get().doc.elements.filter((e) => ids.includes(e.id)).map((e) => e.id));
    if (members.size < 2) return null;
    const gid = 'g' + nanoid(8);
    set((s) => commit(s, {
      ...s.doc,
      elements: s.doc.elements.map((e) => (members.has(e.id) ? ({ ...e, groupId: gid } as DashElement) : e)),
    }));
    return gid;
  },
  ungroupElements: (ids) => {
    const gids = groupsIn(get().doc.elements, ids);
    if (gids.length === 0) return;
    set((s) => commit(s, {
      ...s.doc,
      elements: s.doc.elements.map((e) => {
        if (!e.groupId || !gids.includes(e.groupId)) return e;
        const { groupId: _omit, ...rest } = e;
        return rest as DashElement;
      }),
    }));
  },
  alignElements: (ids, mode) => {
    const patches = alignPatches(get().doc.elements.filter((e) => ids.includes(e.id) && !e.locked), mode);
    if (patches.length) get().updateElements(patches);
  },
  distributeElements: (ids, axis) => {
    const patches = distributePatches(get().doc.elements.filter((e) => ids.includes(e.id) && !e.locked), axis);
    if (patches.length) get().updateElements(patches);
  },
  copySelection: (ids) => {
    const s = get();
    const sel = expandToGroups(s.doc.elements, ids ?? s.selectedIds);
    if (sel.length === 0) return;
    set({ clipboard: structuredClone(s.doc.elements.filter((e) => sel.includes(e.id))), pasteCount: 0 });
  },
  cutSelection: (ids) => {
    const s = get();
    const sel = expandToGroups(s.doc.elements, ids ?? s.selectedIds);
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
      ...commit(st, { ...st.doc, elements: [...st.doc.elements, ...copies] }),
      selectedIds: copies.map((c) => c.id),
      pasteCount: n,
    }));
    return copies.map((c) => c.id);
  },
  selectAll: () => set((s) => ({ selectedIds: s.doc.elements.filter((e) => !e.hidden && !e.locked).map((e) => e.id) })),
  replaceElements: (ids, replacements) => {
    const s = get();
    const gone = new Set(ids);
    const els = s.doc.elements;
    let at = -1;
    els.forEach((e, i) => {
      if (gone.has(e.id)) at = i;
    });
    if (at < 0 || replacements.length === 0) return [];
    const added = replacements.map((r) => ({ ...r, id: r.id ?? nanoid(8) }) as DashElement);
    const slot = els.slice(0, at).filter((e) => !gone.has(e.id)).length; // capa de la figura más alta
    const rest = els.filter((e) => !gone.has(e.id));
    rest.splice(slot, 0, ...added);
    const newIds = added.map((e) => e.id);
    set((st) => ({ ...commit(st, { ...st.doc, elements: rest }), selectedIds: newIds }));
    return newIds;
  },

  select: (ids) => set({ selectedIds: ids }),
  setTool: (tool) => set({ tool }),

  undo: () => {
    clearLiveTimer();
    set((s) => {
      // Con una edición en vivo pendiente, deshacer = descartarla (un solo paso).
      if (s.transientBase) return { doc: s.transientBase, transientBase: null };
      if (s.past.length === 0) return {};
      const prev = s.past[s.past.length - 1];
      return { doc: prev, past: s.past.slice(0, -1), future: [s.doc, ...s.future], selectedIds: keepExisting(s.selectedIds, prev), dirty: true };
    });
  },
  redo: () => {
    set((s) => {
      if (s.transientBase || s.future.length === 0) return {};
      const [next, ...rest] = s.future;
      return { doc: next, past: [...s.past, s.doc], future: rest, selectedIds: keepExisting(s.selectedIds, next), dirty: true };
    });
  },
}));
