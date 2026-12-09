// IndexedDB mínimo (sin dependencias) para la sesión y "Mis proyectos" del navegador. DUEÑA: Astra.
// Las imágenes van dentro del documento (data URL): IndexedDB aguanta decenas de MB, localStorage no.
export type StoreName = 'meta' | 'tabs' | 'projects';

export interface KV {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  del(store: StoreName, key: string): Promise<void>;
  all<T>(store: StoreName): Promise<T[]>;
  keys(store: StoreName): Promise<string[]>;
  /** Reemplaza todo el contenido de un almacén en UNA transacción (todo o nada). */
  replaceAll(store: StoreName, entries: [string, unknown][]): Promise<void>;
}

const DB_NAME = 'meet-my-data';
const DB_VERSION = 1;
const STORES: StoreName[] = ['meta', 'tabs', 'projects'];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB no disponible'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error ?? new Error('No se pudo abrir IndexedDB'));
      req.onblocked = () => reject(new Error('IndexedDB bloqueada'));
    }).catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    let result: T;
    if (req) req.onsuccess = () => (result = req.result);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? (req ? req.error : null));
    tx.onabort = () => reject(tx.error ?? new Error('Transacción cancelada (¿sin espacio?)'));
  });
}

export const idb: KV = {
  get: <T>(store: StoreName, key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key)),
  put: (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key)).then(() => undefined),
  del: (store, key) => run(store, 'readwrite', (s) => s.delete(key)).then(() => undefined),
  all: <T>(store: StoreName) => run<T[]>(store, 'readonly', (s) => s.getAll()),
  keys: (store) => run<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys()).then((k) => k.map(String)),
  replaceAll: (store, entries) =>
    run<undefined>(store, 'readwrite', (s) => {
      s.clear();
      for (const [k, v] of entries) s.put(v, k);
    }).then(() => undefined),
};

/** Misma interfaz en memoria (pruebas, o navegador sin IndexedDB). */
export function memoryKV(): KV {
  const data: Record<StoreName, Map<string, unknown>> = { meta: new Map(), tabs: new Map(), projects: new Map() };
  return {
    get: async <T>(store: StoreName, key: string) => (data[store].has(key) ? (structuredClone(data[store].get(key)) as T) : undefined),
    put: async (store, key, value) => void data[store].set(key, structuredClone(value)),
    del: async (store, key) => void data[store].delete(key),
    all: async <T>(store: StoreName) => [...data[store].values()].map((v) => structuredClone(v) as T),
    keys: async (store) => [...data[store].keys()],
    replaceAll: async (store, entries) => {
      data[store] = new Map(entries.map(([k, v]) => [k, structuredClone(v)]));
    },
  };
}
