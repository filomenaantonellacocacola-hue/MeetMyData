import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { editor } from '../src/i18n/editor';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
  });
}

const sources = files('src/editor').map((f) => ({ f, text: readFileSync(f, 'utf8') }));

describe('textos: cobertura de claves editor.*', () => {
  it('toda clave escrita literalmente en el código existe en el diccionario ES y EN', () => {
    const missing: string[] = [];
    for (const { f, text } of sources) {
      for (const m of text.matchAll(/['"`](editor\.[A-Za-z0-9_.-]+)['"`]/g)) {
        const key = m[1];
        if (!(key in editor.es) || !(key in editor.en)) missing.push(`${f}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('las claves construidas dinámicamente tienen todas sus variantes', () => {
    const expectKeys = [
      ...['select', 'hand', 'rect', 'ellipse', 'line', 'arrow', 'text', 'pencil', 'image', 'undo', 'redo'].map((k) => `editor.tool.${k}`),
      ...['indicators', 'charts', 'tables', 'controls', 'structure'].map((k) => `editor.library.cat.${k}`),
      ...['columns', 'gutter', 'margin'].map((k) => `editor.grid.${k}`),
      ...['title', 'value', 'unit', 'delta', 'deltaDirection', 'series', 'points', 'rows', 'columns', 'items', 'progress', 'orientation', 'showLegend', 'showGrid'].map((k) => `editor.prop.${k}`),
      ...['up', 'down', 'flat', 'vertical', 'horizontal'].map((k) => `editor.enum.${k}`),
      ...['desktop-hd', 'desktop', 'laptop', 'tablet', 'mobile', 'custom'].map((k) => `editor.preset.${k}`),
      ...['left', 'hcenter', 'right', 'top', 'vmiddle', 'bottom'].map((k) => `editor.align.${k}`),
      ...['left', 'center', 'right'].map((k) => `editor.ap.align.${k}`),
    ];
    for (const k of expectKeys) {
      expect(editor.es[k], `es ${k}`).toBeTruthy();
      expect(editor.en[k], `en ${k}`).toBeTruthy();
    }
  });

  it('no queda texto visible fijo en el JSX (cadenas con letras entre etiquetas)', () => {
    // Busca >Texto< en archivos .tsx: contenido de elementos que no sea una expresión {…}.
    const offenders: string[] = [];
    for (const { f, text } of sources.filter((s) => s.f.endsWith('.tsx'))) {
      for (const m of text.matchAll(/>\s*([A-Za-zÁÉÍÓÚáéíóúñÑ][^<>{}\n]{2,})\s*</g)) {
        const s = m[1].trim();
        if (/^(=>|&&|\|\||\?|:)/.test(s) || /[?()=;&|]/.test(s)) continue; // código TypeScript, no texto
        offenders.push(`${f}: ${s}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
