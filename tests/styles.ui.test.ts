import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { translate } from '../src/i18n';
import { listStyles, MIX_PARTS, getStyle } from '../src/styles/catalog';
import { PartSample } from '../src/styles/StyleMix';
import { paintFor } from '../src/render/paint';
import { paintForElement } from '../src/editor/shapes/paintElement';
import type { DashElement, FreehandElement } from '../src/types/document';

describe('textos de la combinación (ES y EN)', () => {
  const keys = [
    'styles.mix.title', 'styles.mix.hint', 'styles.mix.badge', 'styles.mix.sameAsBase', 'styles.mix.base', 'styles.mix.clear',
    'styles.mix.pick', 'styles.mix.warn', 'styles.mix.download', 'styles.useOnly', 'styles.useOnlyTip', 'styles.mixBase',
    'export.md.s1.styleMixed', 'export.guide.mix', 'export.md.kind.triangle', 'export.md.kind.freehandOpen', 'export.md.kind.freehandClosed',
    'export.md.mergedOf', 'export.md.f.ring',
    ...MIX_PARTS.flatMap((p) => [`styles.mix.part.${p}`, `styles.mix.short.${p}`, `styles.mixfrom.${p}`, `styles.mixname.${p}`]),
  ];
  it.each(['es', 'en'] as const)('todas las claves existen en %s y no están vacías', (lang) => {
    for (const k of keys) {
      const v = translate(lang, k, { name: 'X', part: 'Y', summary: 'Z', kinds: 'K', n: 2 });
      expect(v, `${lang}:${k}`).not.toBe(k);
      expect(v.trim(), `${lang}:${k}`).not.toBe('');
    }
  });
  it('el español y el inglés no son idénticos en los textos de la sección', () => {
    for (const k of ['styles.mix.title', 'styles.mix.clear', 'styles.useOnly', 'styles.mix.warn']) expect(translate('es', k)).not.toBe(translate('en', k));
  });
});

describe('mini-muestras de cada parte', () => {
  const html = (part: (typeof MIX_PARTS)[number], id: string) => renderToStaticMarkup(createElement(PartSample, { part, st: getStyle(id) }));
  it('se dibujan para las 5 partes de los 28+ estilos sin fallar', () => {
    for (const s of listStyles()) for (const p of MIX_PARTS) expect(html(p, s.id).length, `${p}/${s.id}`).toBeGreaterThan(20);
  });
  it('colores: usa la paleta del estilo; tipografía: sus fuentes; forma: su sombra dura', () => {
    expect(html('palette', 'neon-ciano-electrico').toLowerCase()).toContain(getStyle('neon-ciano-electrico').palette.primary.toLowerCase());
    expect(html('typography', 'editorial-periodico')).toContain('Playfair Display');
    expect(html('shape', 'brutalista-concreto')).toContain('3px 3px 0');
    expect(html('shape', 'minimal-papel')).not.toContain('3px 3px 0');
  });
});

describe('paintFor de trazos cerrados = el parche temporal del editor (para poder retirarlo)', () => {
  const f = (over: Partial<FreehandElement>): DashElement =>
    ({ id: 'f', kind: 'freehand', x: 0, y: 0, width: 50, height: 50, rotation: 0, label: '', note: '', style: {}, points: [0, 0, 50, 0, 50, 50], closed: true, ...over }) as DashElement;
  it.each(listStyles().map((s) => [s.id, s] as const))('%s: mismos colores, sombra y texto que el parche', (_id, s) => {
    for (const el of [f({}), f({ closed: false, rings: [[0, 0, 10, 0, 10, 10]], mergedFrom: ['rect', 'ellipse'] }), f({ style: { fill: '#112233', stroke: '#445566' } })]) {
      const mine = paintFor(el, s);
      const patch = paintForElement(el, s);
      const { cornerRadius: _a, strokeWidth: _b, ...a } = mine;
      const { cornerRadius: _c, strokeWidth: _d, ...b } = patch;
      expect(a).toEqual(b);
      // el borde solo difiere cuando el estilo no tiene (mínimo 1 px)
      expect(mine.strokeWidth).toBe(Math.max(1, patch.strokeWidth));
    }
  });
});
