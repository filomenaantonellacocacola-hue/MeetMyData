// Carpetas y rutas seguras: salida (outDir), <cwd>/meet-my-data/ y carpeta compartida (solo si existe).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WORKSPACE_DIRNAME, WORKSPACE_PROJECTS, WORKSPACE_STYLES } from '../../src/types/document';
import { UserError } from './errors';
import { resolveUserPath } from './paths';

export interface Env {
  cwd: string;
  /** Carpeta compartida con la app de escritorio, solo si existe. */
  home: string | null;
}

/** Carpeta compartida: MEETMYDATA_HOME o ~/Meet my data. Null si no existe (nunca se crea). */
export function findHome(envVar: string | undefined = process.env.MEETMYDATA_HOME): string | null {
  const candidate = envVar && envVar.trim() ? path.resolve(envVar.trim()) : path.join(os.homedir(), WORKSPACE_DIRNAME);
  try {
    return fs.statSync(candidate).isDirectory() ? candidate : null;
  } catch {
    return null;
  }
}

export function makeEnv(opts: { cwd?: string; home?: string | null } = {}): Env {
  return { cwd: path.resolve(opts.cwd ?? process.cwd()), home: opts.home === undefined ? findHome() : opts.home };
}

const norm = (p: string) => path.resolve(p).replace(/[\\/]+$/, '');
const ci = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);

export function isInside(child: string, parent: string): boolean {
  const c = ci(norm(child));
  const p = ci(norm(parent));
  return c === p || c.startsWith(p + path.sep);
}

export const mmdRoot = (env: Env): string => path.join(env.cwd, 'meet-my-data');
export const userStylesDir = (env: Env): string => path.join(mmdRoot(env), WORKSPACE_STYLES);
export const homeStylesDir = (env: Env): string | null => (env.home ? path.join(env.home, WORKSPACE_STYLES) : null);
export const homeProjectsDir = (env: Env): string | null => (env.home ? path.join(env.home, WORKSPACE_PROJECTS) : null);

/** ¿Se puede escribir aquí? Solo dentro de la carpeta de trabajo (donde corre la IA) o de la carpeta compartida. */
export function assertWritable(env: Env, target: string): string {
  const abs = resolveUserPath(target, env.cwd);
  if (isInside(abs, env.cwd) || (env.home && isInside(abs, env.home))) return abs;
  throw new UserError(
    `Por seguridad no escribo en «${abs}»: solo puedo escribir dentro de la carpeta de trabajo (${env.cwd})${env.home ? ` o de la carpeta compartida (${env.home})` : ''}. Usa una ruta dentro de esas carpetas.`,
    `For safety I will not write to "${abs}": I can only write inside the working folder (${env.cwd})${env.home ? ` or the shared folder (${env.home})` : ''}. Use a path inside those folders.`,
    'unsafePath',
  );
}

/** Nombre de archivo seguro (sin rutas ni caracteres raros). */
export function safeBase(name: string, fallback = 'archivo'): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').trim();
  return s || fallback;
}

export function writeFileSafe(env: Env, target: string, data: string | Uint8Array): string {
  const abs = assertWritable(env, target);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  return abs;
}

export function readText(file: string, env: Env): { text: string; abs: string } {
  const abs = resolveUserPath(file, env.cwd);
  try {
    return { text: fs.readFileSync(abs, 'utf8'), abs };
  } catch {
    throw new UserError(`No encuentro o no puedo leer el archivo: ${abs}. Revisa la ruta (absoluta o relativa a la carpeta de trabajo) y que no esté abierto en otro programa.`, `Cannot find or read the file: ${abs}. Check the path (absolute or relative to the working folder) and that no other program has it open.`, 'notFound');
  }
}
