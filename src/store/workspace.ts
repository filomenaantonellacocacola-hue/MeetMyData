// Proyectos abiertos en pestañas (T11). useDocStore sigue siendo "el proyecto activo": al cambiar de pestaña se
// guarda la sesión del activo (doc, página, selección, historial) en su pestaña y se carga la de la otra.
// Cada pestaña conserva SU historial de deshacer. DUEÑA: Astra.
import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type { Lang, MMDDocument } from '../types/document';
import { applySession, captureSession, createEmptyDocument, createSession, useDocStore, type DocSession } from './doc';
import { useViewStore } from '../editor/view';
import { docWithEmbeddedStyles } from '../styles/catalog';

export type TabSource = 'new' | 'file' | 'browser' | 'workspace';

export interface ProjectTab {
  id: string;
  /** Nombre del proyecto (= doc.name). */
  title: string;
  /** Escritorio: ruta absoluta del .mmd donde se guarda con "Guardar". */
  filePath?: string;
  source: TabSource;
  /** Web: id del proyecto guardado en "Mis proyectos" del navegador. */
  browserId?: string;
  /** Foto del proyecto. La del activo está desactualizada: la verdad está en useDocStore (usa liveSession). */
  session: DocSession;
}

interface WorkspaceState {
  tabs: ProjectTab[];
  activeId: string;

  /** Cambia de pestaña (guarda la sesión del activo y carga la otra). */
  switchTo(id: string): void;
  /** Abre un proyecto en una pestaña nueva. Si ya hay una pestaña con ese filePath/browserId, va a ella.
   *  Si la única pestaña es un proyecto nuevo sin tocar, la reemplaza. Devuelve el id y si ya estaba abierto. */
  openDocument(doc: MMDDocument, opts?: OpenOpts): { id: string; existed: boolean };
  newTab(lang?: Lang): string;
  /** Cierra sin preguntar. Cerrar la última deja un proyecto nuevo vacío. */
  closeTabNow(id: string): void;
  closeTabsNow(ids: string[]): void;
  moveTab(id: string, index: number): void;
  /** Copia el proyecto como proyecto nuevo (sin archivo, sin guardar). Devuelve el id de la copia. */
  duplicateTab(id: string): string | null;
  setTabInfo(id: string, patch: Partial<Pick<ProjectTab, 'filePath' | 'source' | 'browserId'>>): void;
  /** Reemplaza todas las pestañas (restaurar sesión). El activo se carga en useDocStore. */
  restore(tabs: ProjectTab[], activeId: string): void;
}

export interface OpenOpts {
  filePath?: string;
  browserId?: string;
  source?: TabSource;
  /** Sesión ya armada (p. ej. con `dirty`); si no, una nueva sin historial. */
  session?: Partial<DocSession>;
  /** Por defecto true: si la única pestaña es un proyecto nuevo intacto, se reemplaza. */
  replacePristine?: boolean;
}

const makeTab = (session: DocSession, p: Partial<ProjectTab> = {}): ProjectTab => ({
  id: 't' + nanoid(8),
  title: session.doc.name,
  source: 'new',
  session,
  ...p,
});

/** Proyecto nuevo, vacío y sin cambios ni historial. */
export function isPristine(tab: ProjectTab, live: DocSession): boolean {
  return tab.source === 'new' && !tab.filePath && !tab.browserId && !live.dirty && live.past.length === 0 && live.doc.pages.every((p) => p.elements.length === 0);
}

const initial = makeTab(captureSession(false));

export const useWorkspace = create<WorkspaceState>((set, get) => {
  /** Guarda la sesión del activo en su pestaña. */
  const saveActive = () => {
    const session = withEmbeddedStyles(captureSession(true));
    set((w) => ({ tabs: w.tabs.map((t) => (t.id === w.activeId ? { ...t, session, title: session.doc.name } : t)) }));
  };
  const load = (tab: ProjectTab) => {
    applySession(tab.session);
    // El historial de cada proyecto es suyo; la vista (zoom) no se guarda por pestaña: se ajusta.
    useViewStore.getState().fit();
  };

  return {
    tabs: [initial],
    activeId: initial.id,

    switchTo: (id) => {
      const w = get();
      const target = w.tabs.find((t) => t.id === id);
      if (!target || id === w.activeId) return;
      saveActive();
      const fresh = get().tabs.find((t) => t.id === id) as ProjectTab;
      set({ activeId: id });
      load(fresh);
    },

    openDocument: (doc, opts = {}) => {
      const w = get();
      const dup = w.tabs.find((t) => (opts.filePath && t.filePath === opts.filePath) || (opts.browserId && t.browserId === opts.browserId));
      if (dup) {
        get().switchTo(dup.id);
        return { id: dup.id, existed: true };
      }
      saveActive();
      const cur = get();
      const live = cur.tabs.find((t) => t.id === cur.activeId) as ProjectTab;
      const tab = makeTab(createSession(doc, opts.session), { filePath: opts.filePath, browserId: opts.browserId, source: opts.source ?? (opts.filePath ? 'file' : 'new') });
      const replace = (opts.replacePristine ?? true) && cur.tabs.length === 1 && isPristine(live, live.session);
      set({ tabs: replace ? [tab] : [...cur.tabs, tab], activeId: tab.id });
      load(tab);
      return { id: tab.id, existed: false };
    },

    newTab: (lang) => get().openDocument(createEmptyDocument(lang ?? useDocStore.getState().doc.lang), { source: 'new', replacePristine: false }).id,

    closeTabNow: (id) => get().closeTabsNow([id]),

    closeTabsNow: (ids) => {
      const w = get();
      const gone = new Set(ids.filter((i) => w.tabs.some((t) => t.id === i)));
      if (gone.size === 0) return;
      const activeGone = gone.has(w.activeId);
      if (!activeGone) {
        set({ tabs: w.tabs.filter((t) => !gone.has(t.id)) });
        return;
      }
      // El activo se cierra: pasa a la vecina de la derecha (o de la izquierda). Nada que guardar del que se va.
      const idx = w.tabs.findIndex((t) => t.id === w.activeId);
      const rest = w.tabs.filter((t) => !gone.has(t.id));
      if (rest.length === 0) {
        const fresh = makeTab(createSession(createEmptyDocument(useDocStore.getState().doc.lang)));
        set({ tabs: [fresh], activeId: fresh.id });
        load(fresh);
        return;
      }
      const after = w.tabs.slice(idx + 1).find((t) => !gone.has(t.id));
      const next = after ?? [...w.tabs.slice(0, idx)].reverse().find((t) => !gone.has(t.id)) ?? rest[0];
      set({ tabs: rest, activeId: next.id });
      load(next);
    },

    moveTab: (id, index) =>
      set((w) => {
        const i = w.tabs.findIndex((t) => t.id === id);
        if (i < 0) return {};
        const tabs = [...w.tabs];
        const [t] = tabs.splice(i, 1);
        const j = Math.max(0, Math.min(index, tabs.length));
        if (j === i) return {};
        tabs.splice(j, 0, t);
        return { tabs };
      }),

    duplicateTab: (id) => {
      const w = get();
      const tab = w.tabs.find((t) => t.id === id);
      if (!tab) return null;
      const src = id === w.activeId ? withEmbeddedStyles(captureSession(true)) : tab.session;
      const now = new Date().toISOString();
      const copy: MMDDocument = {
        ...structuredClone(src.doc),
        name: src.doc.lang === 'es' ? `${src.doc.name} (copia)` : `${src.doc.name} (copy)`,
        createdAt: now,
        updatedAt: now,
      };
      const r = get().openDocument(copy, { source: 'new', replacePristine: false, session: { dirty: true } });
      return r.id;
    },

    setTabInfo: (id, patch) => set((w) => ({ tabs: w.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),

    restore: (tabs, activeId) => {
      const active = tabs.find((t) => t.id === activeId) ?? tabs[0];
      set({ tabs, activeId: active.id });
      load(active);
    },
  };
});

/** Sesión al día de una pestaña: la del activo sale de useDocStore. */
export function liveSession(tab: ProjectTab): DocSession {
  return tab.id === useWorkspace.getState().activeId ? captureSession(false) : tab.session;
}

/** ¿Hay cambios sin guardar en alguna pestaña (incluida la activa)? */
export function anyUnsaved(): boolean {
  const w = useWorkspace.getState();
  return w.tabs.some((t) => (t.id === w.activeId ? useDocStore.getState().dirty : t.session.dirty));
}

export const isDirty = (tab: ProjectTab, activeId: string, activeDirty: boolean) => (tab.id === activeId ? activeDirty : tab.session.dirty);

export const activeTab = (): ProjectTab => {
  const w = useWorkspace.getState();
  return w.tabs.find((t) => t.id === w.activeId) as ProjectTab;
};

/** Mantiene el título de la pestaña activa igual al nombre del documento. Devuelve la función para cancelar. */
export function startTitleSync(): () => void {
  return useDocStore.subscribe((s, prev) => {
    if (s.doc.name === prev.doc.name) return;
    useWorkspace.setState((w) => ({ tabs: w.tabs.map((t) => (t.id === w.activeId ? { ...t, title: s.doc.name } : t)) }));
  });
}

/** Una sola pestaña con el proyecto que hay ahora en useDocStore (para pruebas y para "empezar de cero"). */
export function resetWorkspace(): void {
  const tab = makeTab(captureSession(false));
  useWorkspace.setState({ tabs: [tab], activeId: tab.id });
}

/** Cambia el nombre del proyecto de una pestaña SIN contarlo como cambio (p. ej. se renombró en "Mis proyectos"). */
export function renameTabDoc(id: string, name: string): void {
  const w = useWorkspace.getState();
  if (id === w.activeId) {
    const was = useDocStore.getState().dirty;
    useDocStore.setState((s) => ({ doc: { ...s.doc, name }, dirty: was }));
  } else {
    useWorkspace.setState((x) => ({ tabs: x.tabs.map((t) => (t.id === id ? { ...t, title: name, session: { ...t.session, doc: { ...t.session.doc, name } } } : t)) }));
  }
  useWorkspace.setState((x) => ({ tabs: x.tabs.map((t) => (t.id === id ? { ...t, title: name } : t)) }));
}

/** El proyecto guardado se borró: la pestaña sigue abierta como proyecto nuevo con cambios sin guardar. */
export function detachTab(id: string): void {
  const w = useWorkspace.getState();
  useWorkspace.setState((x) => ({ tabs: x.tabs.map((t) => (t.id === id ? { ...t, browserId: undefined, filePath: undefined, source: 'new' as const, session: { ...t.session, dirty: true } } : t)) }));
  if (id === w.activeId) useDocStore.setState({ dirty: true });
}

/** La sesión con los estilos propios que usa el proyecto incrustados en `doc.embeddedStyles` (no cuenta como cambio:
 *  ni "sin guardar" ni paso de deshacer). Hay que llamarla MIENTRAS el proyecto es el activo: los estilos se buscan en
 *  Mis estilos y en la capa del documento activo. Así una pestaña que se queda atrás conserva su aspecto aunque después
 *  se borre ese estilo de Mis estilos, y la sesión guardada se ve igual al restaurarla. */
export function withEmbeddedStyles(s: DocSession): DocSession {
  const doc = docWithEmbeddedStyles(s.doc);
  return doc === s.doc ? s : { ...s, doc };
}
