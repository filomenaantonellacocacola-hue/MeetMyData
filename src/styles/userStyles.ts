// "Mis estilos": estado reactivo, persistencia (escritorio: carpeta compartida `estilos/`; web: localStorage)
// y sincronización con el registro del catálogo. DUEÑO: Mez.
// El catálogo (catalog.ts) sigue puro: aquí solo se le inyectan las capas con setExtraStyles().
import { create } from 'zustand';
import { parseStyleFile, serializeStyleFile, styleFileName, validateStyleTokens, type StyleIssue } from '../export/styleFile';
import { workspace, type WorkspaceEntry } from '../lib/bridge';
import { translate } from '../i18n';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { STYLE_EXT, WORKSPACE_STYLES } from '../types/document';
import type { StyleTokens } from '../types/style';
import { embeddedStylesFor, setExtraStyles } from './catalog';

export interface UserStyle {
  tokens: StyleTokens;
  /** De dónde salió (captura, guía…), si el archivo lo dice. */
  source?: string;
  createdAt: string;
  /** Escritorio: archivo dentro de la carpeta compartida ("estilos/x.mmstyle"). */
  relPath?: string;
  /** Para ordenar: lo último que llegó, primero. */
  addedAt: number;
}

/** Lo que se le cuenta a la persona después de importar (o de que la skill deje un estilo). */
export interface ImportReport {
  key: number;
  /** Nombre del archivo. */
  fileName: string;
  ok: boolean;
  /** Estilo resultante (si ok). */
  id?: string;
  styleName?: { es: string; en: string };
  warnings: StyleIssue[];
  errors: StyleIssue[];
  /** Ya existía un estilo con ese id y se reemplazó. */
  replaced?: boolean;
  /** Mensaje de fallo no estructurado (p. ej. no se pudo escribir en la carpeta). */
  failure?: string;
}

interface UserStylesState {
  items: UserStyle[];
  ready: boolean;
  /** Escritorio: ruta absoluta de la carpeta compartida. */
  root: string | null;
  reports: ImportReport[];
  dismissReport(key: number): void;
  clearReports(): void;
}

export const useUserStyles = create<UserStylesState>((set) => ({
  items: [],
  ready: false,
  root: null,
  reports: [],
  dismissReport: (key) => set((s) => ({ reports: s.reports.filter((r) => r.key !== key) })),
  clearReports: () => set({ reports: [] }),
}));

const tr = (key: string, vars?: Record<string, string | number>) => translate(useUiStore.getState().lang, key, vars);
const toast = (msg: string) => useUiStore.getState().showToast(msg);
const nameOf = (t: StyleTokens) => t.name[useUiStore.getState().lang];
let reportKey = 1;

const setItems = (items: UserStyle[]) => useUserStyles.setState({ items: [...items].sort((a, b) => b.addedAt - a.addedAt) });
const addReport = (r: Omit<ImportReport, 'key'>): ImportReport => {
  const full = { ...r, key: reportKey++ };
  useUserStyles.setState((s) => ({ reports: [...s.reports, full].slice(-6) }));
  return full;
};

// ---------------------------------------------------------------------------- web: localStorage
const LS_KEY = 'mmd.userStyles.v1';
const ls = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

function loadLocal(): UserStyle[] {
  const store = ls();
  if (!store) return [];
  try {
    const arr = JSON.parse(store.getItem(LS_KEY) ?? '[]');
    if (!Array.isArray(arr)) return [];
    const out: UserStyle[] = [];
    arr.forEach((x: { style?: unknown; source?: string; createdAt?: string; addedAt?: number }, i) => {
      const v = validateStyleTokens(x?.style);
      if (!v.ok || !v.tokens || out.some((o) => o.tokens.id === v.tokens!.id)) return;
      out.push({ tokens: v.tokens, source: x.source, createdAt: x.createdAt ?? new Date(0).toISOString(), addedAt: typeof x.addedAt === 'number' ? x.addedAt : arr.length - i });
    });
    return out;
  } catch {
    return [];
  }
}

function saveLocal(items: UserStyle[]): boolean {
  const store = ls();
  if (!store) return true;
  try {
    store.setItem(LS_KEY, JSON.stringify(items.map((i) => ({ style: i.tokens, source: i.source, createdAt: i.createdAt, addedAt: i.addedAt }))));
    return true;
  } catch (e) {
    toast(tr('styles.mine.saveFailed', { msg: e instanceof Error ? e.message : String(e) }));
    return false;
  }
}

// ---------------------------------------------------------------------------- escritorio: carpeta compartida
/** relPath → mtime ya leído. */
const known = new Map<string, number>();
/** relPath → hasta cuándo ignorar el aviso de cambio (lo escribimos nosotros). */
const ownUntil = new Map<string, number>();
const markOwn = (relPath: string) => ownUntil.set(relPath, Date.now() + 4000);
let firstSync = true;
let queue: Promise<unknown> = Promise.resolve();

/** Lee la carpeta compartida y deja Mis estilos igual que ella. Avisa de lo que llegó nuevo (salvo la primera vez). */
async function syncWorkspace(): Promise<void> {
  const ws = workspace();
  if (!ws) return;
  const announce = !firstSync;
  firstSync = false;
  let entries: WorkspaceEntry[];
  try {
    entries = (await ws.list()).filter((e) => e.kind === 'style');
  } catch {
    return;
  }
  const present = new Set(entries.map((e) => e.relPath));
  let items = useUserStyles.getState().items.filter((i) => !i.relPath || present.has(i.relPath));
  for (const rel of [...known.keys()]) if (!present.has(rel)) known.delete(rel);

  // los más viejos primero, para que el orden de llegada quede igual al del disco
  for (const e of [...entries].sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (known.get(e.relPath) === e.mtimeMs) continue;
    const mine = (ownUntil.get(e.relPath) ?? 0) > Date.now();
    known.set(e.relPath, e.mtimeMs);
    if (mine && items.some((i) => i.relPath === e.relPath)) continue;
    let text: string;
    try {
      text = await ws.read(e.relPath);
    } catch (err) {
      addReport({ fileName: e.name, ok: false, warnings: [], errors: [], failure: err instanceof Error ? err.message : String(err) });
      continue;
    }
    const parsed = parseStyleFile(text);
    if (!parsed.ok || !parsed.tokens) {
      items = items.filter((i) => i.relPath !== e.relPath);
      addReport({ fileName: e.name, ok: false, warnings: parsed.warnings, errors: parsed.errors });
      if (announce) toast(tr('styles.mine.unreadable', { file: e.name }));
      continue;
    }
    let tokens = parsed.tokens;
    const warnings = [...parsed.warnings];
    const taken = new Set(items.filter((i) => i.relPath !== e.relPath).map((i) => i.tokens.id));
    if (taken.has(tokens.id)) {
      const from = tokens.id;
      let cand = `${from}-2`;
      for (let n = 3; taken.has(cand); n++) cand = `${from}-${n}`;
      tokens = { ...tokens, id: cand };
      warnings.push({ code: 'idCollision', path: 'id', detail: { from, to: cand } });
    }
    const had = items.find((i) => i.relPath === e.relPath);
    const item: UserStyle = { tokens, source: parsed.source, createdAt: parsed.createdAt ?? new Date(e.mtimeMs).toISOString(), relPath: e.relPath, addedAt: had ? had.addedAt : e.mtimeMs };
    items = [...items.filter((i) => i.relPath !== e.relPath), item];
    // el mismo contenido de antes (p. ej. el eco de nuestra propia escritura): nada que contar
    if (had && JSON.stringify(had.tokens) === JSON.stringify(tokens)) continue;
    if (had) item.addedAt = e.mtimeMs;
    if (announce && !mine) {
      if (!had || warnings.length) addReport({ fileName: e.name, ok: true, id: tokens.id, styleName: tokens.name, warnings, errors: [], replaced: !!had });
      toast(had ? tr('styles.mine.updated', { name: nameOf(tokens) }) : tr('styles.mine.arrived', { name: nameOf(tokens) }));
    }
  }
  // Un estilo que el dashboard abierto usa y que desapareció de la carpeta (borrado por fuera) se queda "clavado":
  // el dashboard no cambia de aspecto ni pierde el estilo al guardarse.
  const docStyle = useDocStore.getState().doc.style;
  const inUse = new Set(embeddedStylesFor(docStyle).map((s) => s.id));
  for (const prev of useUserStyles.getState().items) {
    if (inUse.has(prev.tokens.id) && !items.some((i) => i.tokens.id === prev.tokens.id)) pinForDocument(prev.tokens);
  }
  setItems(items);
}

const enqueue = (fn: () => Promise<void>) => (queue = queue.then(fn, fn));

// ---------------------------------------------------------------------------- acciones
/** Importa el texto de un .mmstyle: valida (corrige lo corregible), lo guarda y deja un informe. */
export async function importStyleText(text: string, fileName: string): Promise<ImportReport> {
  const parsed = parseStyleFile(text);
  const base = { fileName, warnings: parsed.warnings, errors: parsed.errors };
  if (!parsed.ok || !parsed.tokens) {
    toast(tr('styles.mine.importFailed', { file: fileName }));
    return addReport({ ...base, ok: false });
  }
  const tokens = parsed.tokens;
  const items = useUserStyles.getState().items;
  const existing = items.find((i) => i.tokens.id === tokens.id);
  const createdAt = parsed.createdAt ?? new Date().toISOString();
  const item: UserStyle = { tokens, source: parsed.source, createdAt, relPath: existing?.relPath, addedAt: Date.now() };
  const ws = workspace();
  if (ws) {
    const relPath = existing?.relPath ?? `${WORKSPACE_STYLES}/${styleFileName(tokens)}`;
    try {
      markOwn(relPath);
      await ws.write(relPath, serializeStyleFile(tokens, parsed.source, createdAt));
    } catch (e) {
      toast(tr('styles.mine.importFailed', { file: fileName }));
      return addReport({ ...base, ok: false, failure: e instanceof Error ? e.message : String(e) });
    }
    item.relPath = relPath;
  }
  setItems([...useUserStyles.getState().items.filter((i) => i.tokens.id !== tokens.id), item]);
  const stored = ws ? true : saveLocal(useUserStyles.getState().items);
  if (stored) toast(existing ? tr('styles.mine.updated', { name: nameOf(tokens) }) : tr('styles.mine.imported', { name: nameOf(tokens) }));
  return addReport({ ...base, ok: true, id: tokens.id, styleName: tokens.name, replaced: !!existing });
}

/** Quita un estilo de Mis estilos (en escritorio, borra su archivo de `estilos/`). */
export async function removeUserStyle(id: string): Promise<boolean> {
  const items = useUserStyles.getState().items;
  const item = items.find((i) => i.tokens.id === id);
  if (!item) return false;
  const ws = workspace();
  if (ws && item.relPath) {
    try {
      markOwn(item.relPath);
      await ws.remove(item.relPath);
      known.delete(item.relPath);
    } catch (e) {
      toast(tr('styles.mine.deleteFailed', { msg: e instanceof Error ? e.message : String(e) }));
      return false;
    }
  }
  // Si el dashboard abierto lo usa, se queda "clavado": no cambia de aspecto ni pierde el estilo al guardar.
  if (embeddedStylesFor(useDocStore.getState().doc.style).some((s) => s.id === id)) pinForDocument(item.tokens);
  setItems(useUserStyles.getState().items.filter((i) => i.tokens.id !== id));
  const stored = ws ? true : saveLocal(useUserStyles.getState().items);
  if (stored) toast(tr('styles.mine.deleted', { name: nameOf(item.tokens) }));
  return true;
}

/** ¿Hay un estilo propio con ese id en Mis estilos? */
export const isUserStyle = (id: string): boolean => useUserStyles.getState().items.some((i) => i.tokens.id === id);

/** Agrega a Mis estilos un estilo que venía incrustado en un proyecto. */
export function addEmbeddedToUserStyles(tokens: StyleTokens): Promise<ImportReport> {
  return importStyleText(serializeStyleFile(tokens, tr('styles.mine.fromProject')), `${tokens.id}.${STYLE_EXT}`);
}

// ---------------------------------------------------------------------------- capa del documento
let pinned: StyleTokens[] = [];
let pinnedKey = '';
const docKey = () => useDocStore.getState().doc.createdAt;
const normCache = new WeakMap<object, StyleTokens | null>();

/** Los estilos incrustados de un proyecto pueden venir de un archivo ajeno: solo se registran los que se pueden leer. */
function normalizeEmbedded(list: readonly StyleTokens[] | undefined): StyleTokens[] {
  const out: StyleTokens[] = [];
  for (const raw of list ?? []) {
    if (!raw || typeof raw !== 'object') continue;
    let n = normCache.get(raw);
    if (n === undefined) {
      const v = validateStyleTokens(raw, { allowCatalogId: true });
      n = v.ok ? v.tokens : null;
      normCache.set(raw, n);
    }
    if (n) out.push(n);
  }
  return out;
}

function pinForDocument(tokens: StyleTokens) {
  pinnedKey = docKey();
  pinned = [...pinned.filter((p) => p.id !== tokens.id), tokens];
  syncDocLayer();
}

function syncDocLayer() {
  if (pinnedKey !== docKey()) {
    pinned = [];
    pinnedKey = docKey();
  }
  const doc = useDocStore.getState().doc;
  setExtraStyles('doc', [...normalizeEmbedded(doc.embeddedStyles), ...pinned]);
}

// ---------------------------------------------------------------------------- arranque
let started = false;

/** Conecta Mis estilos con el catálogo y con el documento, y carga lo guardado. Se puede llamar muchas veces. */
export function startUserStyles(): void {
  if (started) return;
  started = true;
  useUserStyles.subscribe((s, prev) => {
    if (s.items !== prev.items) setExtraStyles('user', s.items.map((i) => i.tokens));
  });
  // Se suscribe al arrancar la app (antes de que React repinte): así el estilo incrustado ya está registrado
  // cuando el lienzo se pinta con el documento recién abierto.
  useDocStore.subscribe((s, prev) => {
    if (s.doc.embeddedStyles !== prev.doc.embeddedStyles || s.doc.createdAt !== prev.doc.createdAt) syncDocLayer();
  });
  syncDocLayer();

  const ws = workspace();
  if (ws) ws.onChange(() => void enqueue(syncWorkspace));
  void reloadUserStyles();
}

/** Lee otra vez lo guardado (carpeta compartida en escritorio, localStorage en web). */
export function reloadUserStyles(): Promise<void> {
  const ws = workspace();
  if (ws) {
    void ws.root().then((root) => useUserStyles.setState({ root }), () => undefined);
    return enqueue(syncWorkspace).then(() => useUserStyles.setState({ ready: true }));
  }
  setItems(loadLocal());
  useUserStyles.setState({ ready: true });
  return Promise.resolve();
}

/** Solo para pruebas: vuelve al estado inicial (las suscripciones de zustand se conservan). */
export function resetUserStylesForTests(): void {
  firstSync = true;
  known.clear();
  ownUntil.clear();
  pinned = [];
  pinnedKey = '';
  queue = Promise.resolve();
  useUserStyles.setState({ items: [], ready: false, root: null, reports: [] });
  setExtraStyles('user', []);
  setExtraStyles('doc', []);
}

/** Espera a que terminen las lecturas pendientes de la carpeta (para pruebas). */
export const whenUserStylesIdle = (): Promise<unknown> => queue;

if (typeof window !== 'undefined') startUserStyles();
