// Estado del documento (plano) con deshacer/rehacer. Núcleo escrito por el Lead.
// DUEÑA: Astra (puede agregar acciones). Las FIRMAS existentes son contrato: no se cambian
// sin avisar al Lead, porque Mez las usa (loadDocument, setMeta, setStyle, getState().doc).

import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type {
  CanvasPreset, DashElement, GridSettings, Lang, MMDDocument, StyleSelection,
} from '../types/document';
import { CANVAS_PRESETS } from '../types/document';

export const DEFAULT_STYLE_ID = 'saas-limpio';
const HISTORY_LIMIT = 100;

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

interface DocState {
  doc: MMDDocument;
  selectedIds: string[];
  tool: Tool;
  past: MMDDocument[];
  future: MMDDocument[];
  /** true si hay cambios sin guardar. */
  dirty: boolean;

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

  // ---- selección y herramienta ----
  select(ids: string[]): void;
  setTool(tool: Tool): void;

  // ---- historial ----
  undo(): void;
  redo(): void;
}

/** Aplica un cambio guardando el estado anterior en el historial. */
function commit(state: DocState, next: MMDDocument): Partial<DocState> {
  return {
    doc: { ...next, updatedAt: new Date().toISOString() },
    past: [...state.past, state.doc].slice(-HISTORY_LIMIT),
    future: [],
    dirty: true,
  };
}

export const useDocStore = create<DocState>((set, get) => ({
  doc: createEmptyDocument(),
  selectedIds: [],
  tool: 'select',
  past: [],
  future: [],
  dirty: false,

  newDocument: (lang) => set({ doc: createEmptyDocument(lang ?? get().doc.lang), selectedIds: [], past: [], future: [], dirty: false }),
  loadDocument: (doc) => set({ doc, selectedIds: [], past: [], future: [], dirty: false }),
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
    const copies = s.doc.elements
      .filter((e) => ids.includes(e.id))
      .map((e) => ({ ...structuredClone(e), id: nanoid(8), x: e.x + 24, y: e.y + 24 }) as DashElement);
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

  select: (ids) => set({ selectedIds: ids }),
  setTool: (tool) => set({ tool }),

  undo: () =>
    set((s) => {
      if (s.past.length === 0) return {};
      const prev = s.past[s.past.length - 1];
      return { doc: prev, past: s.past.slice(0, -1), future: [s.doc, ...s.future], selectedIds: [], dirty: true };
    }),
  redo: () =>
    set((s) => {
      if (s.future.length === 0) return {};
      const [next, ...rest] = s.future;
      return { doc: next, past: [...s.past, s.doc], future: rest, selectedIds: [], dirty: true };
    }),
}));
