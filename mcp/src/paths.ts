// Rutas que llegan de una persona o de una IA: con espacios, acentos, comillas, "\" o "/", file:// o estilo Git Bash (/c/Users/…).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Limpia una ruta escrita por una persona o IA (no toca el disco). */
export function cleanUserPath(p: string): string {
  let s = String(p ?? '').trim();
  // comillas alrededor (las pone el Explorador al "Copiar como ruta de acceso")
  while (s.length > 1 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) s = s.slice(1, -1).trim();
  if (/^file:\/\//i.test(s)) {
    try {
      s = fileURLToPath(s);
    } catch {
      /* se deja como vino */
    }
  }
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) s = path.join(os.homedir(), s.slice(1));
  if (process.platform === 'win32') {
    // /c/Users/x  ·  /cygdrive/c/Users/x  ·  /mnt/c/Users/x  →  C:/Users/x
    const m = /^\/(?:cygdrive\/|mnt\/)?([a-zA-Z])(?:\/(.*))?$/.exec(s);
    if (m) s = `${m[1].toUpperCase()}:/${m[2] ?? ''}`;
  }
  return s;
}

/** Ruta absoluta de `p` (relativa a `cwd`). Si no existe tal cual, prueba otras formas de escribir los acentos (NFC/NFD). */
export function resolveUserPath(p: string, cwd: string = process.cwd()): string {
  const s = cleanUserPath(p);
  const abs = path.isAbsolute(s) ? path.normalize(s) : path.resolve(cwd, s);
  if (fs.existsSync(abs)) return abs;
  for (const form of ['NFC', 'NFD'] as const) {
    const alt = abs.normalize(form);
    if (alt !== abs && fs.existsSync(alt)) return alt;
  }
  return abs;
}
