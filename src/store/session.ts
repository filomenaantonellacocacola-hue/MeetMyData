// Restaurar la sesión (T11): las pestañas abiertas se guardan en IndexedDB y al reabrir la app vuelven
// (documento + página activa + ruta del archivo + "sin guardar"; el historial de deshacer NO se guarda).
// Autoguardado ~2 s después de cada cambio. DUEÑA: Astra.
import type { MMDDocument } from '../types/document';
import { parseProject } from '../export/project';
import { idb, type KV } from '../lib/idb';
import { createSession, useDocStore } from './doc';
import { isPristine, liveSession, useWorkspace, withEmbeddedStyles, type ProjectTab, type TabSource } from './workspace';

export interface SavedTab {
  id: string;
  title: string;
  source: TabSource;
  filePath?: string;
  browserId?: string;
  doc: MMDDocument;
  activePageId: string;
  dirty: boolean;
}

export interface SavedSession {
  v: 1;
  savedAt: string;
  activeId: string;
  tabs: SavedTab[];
}

const SESSION_KEY = 'session';

/** Foto serializable de todas las pestañas (la activa sale del store). */
export function snapshotSession(): SavedSession {
  const w = useWorkspace.getState();
  return {
    v: 1,
    savedAt: new Date().toISOString(),
    activeId: w.activeId,
    tabs: w.tabs.map((t) => {
      const s = liveSession(t);
      const doc = t.id === w.activeId ? withEmbeddedStyles(s).doc : s.doc;
      return { id: t.id, title: s.doc.name, source: t.source, filePath: t.filePath, browserId: t.browserId, doc, activePageId: s.activePageId, dirty: s.dirty };
    }),
  };
}

/** Valida lo leído del disco: un registro dañado nunca rompe el arranque. */
export function restoreTabs(raw: unknown): { tabs: ProjectTab[]; activeId: string } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const s = raw as Partial<SavedSession>;
  if (s.v !== 1 || !Array.isArray(s.tabs)) return null;
  const tabs: ProjectTab[] = [];
  const seen = new Set<string>();
  for (const t of s.tabs) {
    if (typeof t !== 'object' || t === null || typeof t.id !== 'string' || seen.has(t.id)) continue;
    // Se vuelve a validar como si fuera un archivo .mmd (migra v1 y rechaza lo raro).
    const parsed = parseProject(JSON.stringify(t.doc));
    if (!parsed.ok) continue;
    seen.add(t.id);
    const doc = parsed.doc;
    const activePageId = doc.pages.some((p) => p.id === t.activePageId) ? t.activePageId : doc.pages[0].id;
    const source: TabSource = t.source === 'file' || t.source === 'browser' || t.source === 'workspace' ? t.source : 'new';
    tabs.push({
      id: t.id,
      title: doc.name,
      source,
      filePath: typeof t.filePath === 'string' ? t.filePath : undefined,
      browserId: typeof t.browserId === 'string' ? t.browserId : undefined,
      session: createSession(doc, { activePageId, dirty: t.dirty === true }),
    });
  }
  if (tabs.length === 0) return null;
  return { tabs, activeId: tabs.some((t) => t.id === s.activeId) ? (s.activeId as string) : tabs[0].id };
}

export async function saveSession(kv: KV = idb): Promise<void> {
  await kv.put('meta', SESSION_KEY, snapshotSession());
}

export async function loadSession(kv: KV = idb): Promise<{ tabs: ProjectTab[]; activeId: string } | null> {
  return restoreTabs(await kv.get('meta', SESSION_KEY));
}

export interface PersistOptions {
  kv?: KV;
  /** Espera tras el último cambio (ms). */
  delay?: number;
  /** Máxima espera aunque sigan los cambios (ms). */
  maxWait?: number;
  onError?: (e: unknown) => void;
}

/** Restaura la sesión guardada (si el arranque sigue "limpio") y empieza a autoguardar. Devuelve cómo parar. */
export async function startSessionPersistence(opts: PersistOptions = {}): Promise<() => void> {
  const kv = opts.kv ?? idb;
  const delay = opts.delay ?? 2000;
  const maxWait = opts.maxWait ?? 10000;
  const onError = opts.onError ?? (() => undefined);

  try {
    const saved = await loadSession(kv);
    const w = useWorkspace.getState();
    const start = w.tabs[0];
    // Si la persona ya empezó a trabajar mientras se leía, no se le pisa nada.
    if (saved && w.tabs.length === 1 && isPristine(start, liveSession(start))) w.restore(saved.tabs, saved.activeId);
  } catch (e) {
    onError(e);
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstChange = 0;
  let chain: Promise<void> = Promise.resolve();
  let stopped = false;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    firstChange = 0;
    if (stopped) return chain;
    chain = chain.then(() => saveSession(kv)).catch(onError);
    return chain;
  };
  const schedule = () => {
    const now = Date.now();
    if (!firstChange) firstChange = now;
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, Math.max(0, Math.min(delay, firstChange + maxWait - now)));
  };

  const unsubDoc = useDocStore.subscribe((s, prev) => {
    if (s.doc !== prev.doc || s.activePageId !== prev.activePageId || s.dirty !== prev.dirty) schedule();
  });
  const unsubWs = useWorkspace.subscribe((s, prev) => {
    if (s.tabs !== prev.tabs || s.activeId !== prev.activeId) schedule();
  });
  const onHide = () => {
    if (document.visibilityState === 'hidden' && timer) void flush();
  };
  const onPageHide = () => {
    if (timer) void flush();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
  }
  schedule(); // la sesión restaurada (o la vacía) también queda anotada

  return () => {
    unsubDoc();
    unsubWs();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    }
    if (timer) clearTimeout(timer);
    stopped = true;
  };
}
