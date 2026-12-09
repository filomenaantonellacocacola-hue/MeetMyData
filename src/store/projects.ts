// "Mis proyectos" (T11). Web: proyectos guardados en el navegador (IndexedDB). Escritorio: archivos recientes
// (localStorage, máx. 15) + los .mmd de proyectos/ en la carpeta compartida. DUEÑA: Astra.
import { nanoid } from 'nanoid';
import type { MMDDocument } from '../types/document';
import { idb, type KV } from '../lib/idb';
import { useWorkspace } from './workspace';

// ------------------------------------------------------------------ navegador (IndexedDB)
export interface BrowserProject {
  id: string;
  name: string;
  /** ms desde 1970 de la última modificación. */
  updatedAt: number;
  pages: number;
  doc: MMDDocument;
  /** Miniatura (data URL pequeña) si salió barata. */
  thumb?: string;
}

/** Lista sin documentos pesados para pintar el panel (el doc se pide al abrir). */
export type BrowserProjectInfo = Omit<BrowserProject, 'doc'>;

export const projectInfo = (p: BrowserProject): BrowserProjectInfo => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, pages: p.pages, thumb: p.thumb });

export async function listBrowserProjects(kv: KV = idb): Promise<BrowserProjectInfo[]> {
  const all = await kv.all<BrowserProject>('projects');
  return all.map(projectInfo).sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getBrowserProject = (id: string, kv: KV = idb) => kv.get<BrowserProject>('projects', id);

/** Guarda (crea o reemplaza) un proyecto. Devuelve su id. */
export async function putBrowserProject(doc: MMDDocument, opts: { id?: string; thumb?: string; kv?: KV } = {}): Promise<string> {
  const kv = opts.kv ?? idb;
  const id = opts.id ?? 'p' + nanoid(10);
  const prev = opts.id ? await kv.get<BrowserProject>('projects', id) : undefined;
  const rec: BrowserProject = { id, name: doc.name, updatedAt: Date.now(), pages: doc.pages.length, doc, thumb: opts.thumb ?? prev?.thumb };
  await kv.put('projects', id, rec);
  return id;
}

export async function renameBrowserProject(id: string, name: string, kv: KV = idb): Promise<boolean> {
  const rec = await kv.get<BrowserProject>('projects', id);
  const clean = name.trim();
  if (!rec || !clean) return false;
  await kv.put('projects', id, { ...rec, name: clean, doc: { ...rec.doc, name: clean }, updatedAt: Date.now() });
  return true;
}

export async function duplicateBrowserProject(id: string, kv: KV = idb): Promise<string | null> {
  const rec = await kv.get<BrowserProject>('projects', id);
  if (!rec) return null;
  const name = rec.doc.lang === 'es' ? `${rec.name} (copia)` : `${rec.name} (copy)`;
  const now = new Date().toISOString();
  return putBrowserProject({ ...rec.doc, name, createdAt: now, updatedAt: now }, { thumb: rec.thumb, kv });
}

export const deleteBrowserProject = (id: string, kv: KV = idb) => kv.del('projects', id);

// ------------------------------------------------------------------ recientes (escritorio)
export const RECENTS_KEY = 'mmd.recents';
export const MAX_RECENTS = 15;

export interface RecentFile {
  path: string;
  /** ms desde 1970 de la última vez que se abrió o guardó. */
  at: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

const samePath = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

export function readRecents(store: Pick<Storage, 'getItem'> | null = local()): RecentFile[] {
  try {
    const raw = JSON.parse(store?.getItem(RECENTS_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((r): r is RecentFile => r && typeof r.path === 'string' && typeof r.at === 'number').slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

/** Anota un archivo como el más reciente (sin repetidos, máx. 15). */
export function addRecent(path: string, store: Store | null = local(), now = Date.now()): RecentFile[] {
  const list = [{ path, at: now }, ...readRecents(store).filter((r) => !samePath(r.path, path))].slice(0, MAX_RECENTS);
  try {
    store?.setItem(RECENTS_KEY, JSON.stringify(list));
  } catch {
    /* sin almacenamiento: no se recuerda */
  }
  return list;
}

export function removeRecent(path: string, store: Store | null = local()): RecentFile[] {
  const list = readRecents(store).filter((r) => !samePath(r.path, path));
  try {
    store?.setItem(RECENTS_KEY, JSON.stringify(list));
  } catch {
    /* igual */
  }
  return list;
}

/** Cada pestaña con archivo (abierta o guardada con "Guardar como") queda en recientes. */
export function startRecentsTracking(store: Store | null = local()): () => void {
  const seen = new Set<string>();
  const check = () => {
    for (const t of useWorkspace.getState().tabs) {
      if (t.filePath && !seen.has(t.filePath)) {
        seen.add(t.filePath);
        addRecent(t.filePath, store);
      }
    }
  };
  check();
  return useWorkspace.subscribe((s, prev) => {
    if (s.tabs !== prev.tabs) check();
  });
}

export const fileBaseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
