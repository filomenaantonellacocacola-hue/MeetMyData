// Puente de archivos. En Electron usa diálogos nativos; en el navegador (npm run dev)
// (versión web / GitHub Pages) usa descargas y <input type="file">. Si hay archivos extra
// (imagen del plano, logos), todo se descarga en UN .zip con la misma estructura de carpetas,
// para que el .md encuentre sus imágenes con rutas relativas.
// DUEÑO: Lead. Los devs lo usan, no lo editan.
import { strToU8, zipSync } from 'fflate';

export interface FilePayload {
  text?: string;
  base64?: string;
}

export interface SaveRequest {
  /** Nombre sugerido, p. ej. "mi-dashboard.md" */
  defaultName: string;
  filters: { name: string; extensions: string[] }[];
  main: FilePayload;
  /** Archivos extra que se guardan junto al principal (p. ej. "mi-dashboard_assets/logo.jpg"). */
  extras?: (FilePayload & { relPath: string })[];
  /** Solo Electron: si viene, se escribe directo en esa ruta sin abrir el diálogo ("Guardar"). */
  targetPath?: string;
}

export interface SaveResult {
  canceled: boolean;
  filePath?: string;
  written?: string[];
}

export interface OpenRequest {
  filters: { name: string; extensions: string[] }[];
  as: 'text' | 'base64';
}

export interface OpenResult {
  canceled: boolean;
  name?: string;
  /** Ruta completa del archivo abierto (solo Electron). */
  filePath?: string;
  text?: string;
  base64?: string;
}

/** Archivo de la carpeta compartida con la skill: <MEETMYDATA_HOME o ~/Meet my data>/proyectos|estilos. */
export interface WorkspaceEntry {
  kind: 'project' | 'style';
  /** Nombre del archivo: "ventas.mmd". */
  name: string;
  /** Ruta relativa a la raíz, con "/": "proyectos/ventas.mmd". */
  relPath: string;
  /** Ruta absoluta (para "Guardar" directo y recientes). */
  filePath: string;
  mtimeMs: number;
  size: number;
}

interface NativeWorkspace {
  /** Ruta absoluta de la carpeta compartida (la crea si no existe). */
  root(): Promise<string>;
  /** Proyectos (.mmd en proyectos/) y estilos (.mmstyle en estilos/), del más reciente al más viejo. */
  list(): Promise<WorkspaceEntry[]>;
  read(relPath: string): Promise<string>;
  /** Escribe texto en proyectos/ o estilos/ (solo .mmd / .mmstyle). Devuelve la ruta absoluta. */
  write(relPath: string, text: string): Promise<string>;
  remove(relPath: string): Promise<void>;
  /** Avisa cuando algo cambia en la carpeta (p. ej. la skill dejó un proyecto o un estilo nuevo). */
  onChange(cb: (entries: WorkspaceEntry[]) => void): () => void;
}

interface NativeBridge {
  saveFiles(req: SaveRequest): Promise<SaveResult>;
  openFile(req: OpenRequest): Promise<OpenResult>;
  /** Lee un .mmd / .mmstyle por ruta absoluta (recientes, restaurar sesión). */
  readPath(filePath: string, as: 'text' | 'base64'): Promise<OpenResult>;
  workspace: NativeWorkspace;
}

declare global {
  interface Window {
    mmdNative?: NativeBridge;
  }
}

export const isElectron = (): boolean => typeof window !== 'undefined' && !!window.mmdNative;

function payloadToBlob(p: FilePayload): Blob {
  if (typeof p.text === 'string') return new Blob([p.text], { type: 'text/plain;charset=utf-8' });
  const bin = atob(p.base64 ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes]);
}

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function payloadToBytes(p: FilePayload): Uint8Array {
  if (typeof p.text === 'string') return strToU8(p.text);
  const bin = atob(p.base64 ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Arma el .zip de la versión web: principal + extras con sus rutas relativas (sin salir de la raíz). */
export function buildZip(req: SaveRequest): Uint8Array {
  const files: Record<string, Uint8Array> = { [req.defaultName]: payloadToBytes(req.main) };
  for (const e of req.extras ?? []) {
    const rel = e.relPath.replace(/\\/g, '/').split('/').filter((s) => s && s !== '..' && s !== '.').join('/');
    if (rel) files[rel] = payloadToBytes(e);
  }
  return zipSync(files, { level: 6 });
}

export async function saveFiles(req: SaveRequest): Promise<SaveResult> {
  if (window.mmdNative) return window.mmdNative.saveFiles(req);
  if (req.extras && req.extras.length > 0) {
    const zipName = req.defaultName.replace(/\.[^.]+$/, '') + '.zip';
    downloadBlob(zipName, new Blob([buildZip(req) as BlobPart], { type: 'application/zip' }));
    return { canceled: false, filePath: zipName };
  }
  downloadBlob(req.defaultName, payloadToBlob(req.main));
  return { canceled: false, filePath: req.defaultName };
}

export async function openFile(req: OpenRequest): Promise<OpenResult> {
  if (window.mmdNative) return window.mmdNative.openFile(req);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = req.filters.flatMap((f) => f.extensions.map((e) => '.' + e)).join(',');
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve({ canceled: true });
      const reader = new FileReader();
      reader.onload = () => {
        if (req.as === 'text') resolve({ canceled: false, name: file.name, text: String(reader.result) });
        else resolve({ canceled: false, name: file.name, base64: String(reader.result).split(',')[1] ?? '' });
      };
      if (req.as === 'text') reader.readAsText(file);
      else reader.readAsDataURL(file);
    };
    input.click();
  });
}

/** Carpeta compartida con la skill. Solo existe en la app de escritorio; en la web devuelve null
 *  (ahí los proyectos y estilos de la skill se abren / importan con Archivo > Abrir). */
export const workspace = (): NativeWorkspace | null => (typeof window !== 'undefined' && window.mmdNative?.workspace) || null;

/** Lee por ruta absoluta (solo escritorio). En la web devuelve { canceled: true }. */
export async function readPath(filePath: string, as: 'text' | 'base64' = 'text'): Promise<OpenResult> {
  if (window.mmdNative) return window.mmdNative.readPath(filePath, as);
  return { canceled: true };
}

/** Convierte un data URL ("data:image/png;base64,....") en payload base64. */
export function dataUrlToBase64(dataUrl: string): string {
  return dataUrl.split(',')[1] ?? '';
}
