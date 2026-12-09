import { describe, it, expect } from 'vitest';
import { COMPONENT_TYPES, type ComponentElement, type DashElement } from '../src/types/document';
import { defaultComponent } from '../src/render/defaults';
import { cardPaintFor, paintFor, shadowFor } from '../src/render/paint';
import { hashString, rngFor, walkSeries, barSeries, shares } from '../src/render/seed';
import { buildCtx } from '../src/render/theme';
import { buildShowcaseDoc } from '../src/render/showcase';
import { getStyle, listStyles } from '../src/styles/catalog';
import { translate } from '../src/i18n';

const base = { rotation: 0, note: '', style: {} };

describe('defaultComponent', () => {
  for (const lang of ['es', 'en'] as const) {
    it(`devuelve tamaño, label traducido y props para los 24 tipos (${lang})`, () => {
      expect(COMPONENT_TYPES).toHaveLength(24);
      for (const type of COMPONENT_TYPES) {
        const d = defaultComponent(type, lang);
        expect(d.width, type).toBeGreaterThanOrEqual(40);
        expect(d.height, type).toBeGreaterThanOrEqual(24);
        expect(d.width, type).toBeLessThanOrEqual(1440 - 48);
        expect(d.height, type).toBeLessThanOrEqual(900 - 48);
        expect(d.label).toBe(translate(lang, `component.${type}`));
        expect(d.label).not.toMatch(/^component\./);
        expect(typeof d.props).toBe('object');
        for (const v of Object.values(d.props)) expect(['string', 'number', 'boolean']).toContain(typeof v);
      }
    });
  }

  it('los valores de ejemplo son coherentes', () => {
    expect(defaultComponent('kpi', 'es').props).toMatchObject({ value: '$1.2M', delta: '+8.4%', deltaDirection: 'up' });
    expect(defaultComponent('chart-progress', 'es').props.progress).toBe(72);
    expect(defaultComponent('table', 'es').props).toMatchObject({ rows: 5, columns: 4 });
    expect(defaultComponent('chart-line', 'en').props.points).toBeGreaterThan(3);
  });

  it('los anchos usan columnas completas de la cuadrícula de 12 (3 = 336, 4 = 453, 6 = 688, 12 = 1392)', () => {
    expect(defaultComponent('kpi', 'es').width).toBe(336);
    expect(defaultComponent('chart-bar', 'es').width).toBe(453);
    expect(defaultComponent('chart-line', 'es').width).toBe(688);
    expect(defaultComponent('header', 'es').width).toBe(1392);
  });

  it('el idioma cambia el texto de ejemplo (listas)', () => {
    expect(defaultComponent('tabs', 'es').props.items).not.toBe(defaultComponent('tabs', 'en').props.items);
  });
});

describe('datos de muestra deterministas', () => {
  it('la misma semilla produce la misma secuencia y ids distintos producen distinta', () => {
    const a = walkSeries(rngFor('abc', 'x'), 12, 2);
    const b = walkSeries(rngFor('abc', 'x'), 12, 2);
    const c = walkSeries(rngFor('abd', 'x'), 12, 2);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(hashString('a')).not.toBe(hashString('b'));
  });
  it('los valores quedan dentro de 0..1', () => {
    const r = rngFor('z');
    for (const row of [...walkSeries(r, 40, 3), ...barSeries(r, 40, 3)]) for (const v of row) expect(v >= 0 && v <= 1).toBe(true);
    expect(shares(r, 5).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 10);
  });
  it('buildCtx entrega el mismo generador por elemento aunque cambie su posición', () => {
    const el = buildShowcaseDoc('es').pages[0].elements[12] as ComponentElement;
    const t = getStyle('saas-limpio');
    const a = buildCtx(el, t, 'es').rng('bars')();
    const b = buildCtx({ ...el, x: 999, y: 5, width: 200 }, getStyle('neon-ciano-electrico'), 'en').rng('bars')();
    expect(a).toBe(b);
  });
});

describe('paintFor', () => {
  const rect = (style = {}): DashElement => ({ ...base, id: 'r', kind: 'rect', x: 0, y: 0, width: 100, height: 60, label: '', style });

  it('el rect toma la tarjeta del estilo con su sombra', () => {
    const soft = paintFor(rect(), getStyle('saas-limpio'));
    expect(soft.fill).toBe('#ffffff');
    expect(soft.cornerRadius).toBe(12);
    expect(soft.shadow).not.toBeNull();
    const hard = paintFor(rect(), getStyle('brutalista-concreto'));
    expect(hard.shadow).toMatchObject({ blur: 0, opacity: 1 });
    expect(hard.shadow!.offsetX).toBeGreaterThan(0);
    expect(hard.strokeWidth).toBe(3);
    const flat = paintFor(rect(), getStyle('minimal-papel'));
    expect(flat.shadow).toBeNull();
  });

  it('mezcla el override del elemento (el.style)', () => {
    const p = paintFor(rect({ fill: '#ff0000', stroke: '#00ff00', strokeWidth: 5, cornerRadius: 3, textColor: '#0000ff', opacity: 0.5, fontSize: 20, fontWeight: 800 }), getStyle('saas-limpio'));
    expect(p).toMatchObject({ fill: '#ff0000', stroke: '#00ff00', strokeWidth: 5, cornerRadius: 3, textColor: '#0000ff', opacity: 0.5, fontSize: 20, fontWeight: 800 });
  });

  it('línea y flecha usan el color de texto; el texto no lleva fondo; la elipse no redondea', () => {
    const t = getStyle('terminal-mesa-operaciones');
    const line = paintFor({ ...base, id: 'l', kind: 'line', x: 0, y: 0, width: 50, height: 0, label: '', points: [0, 0, 50, 0] }, t);
    expect(line.stroke).toBe(t.palette.text);
    expect(line.fill).toBe('transparent');
    const arrow = paintFor({ ...base, id: 'a', kind: 'arrow', x: 0, y: 0, width: 50, height: 0, label: '', points: [0, 0, 50, 0] }, t);
    expect(arrow.stroke).toBe(t.palette.text);
    const text = paintFor({ ...base, id: 't', kind: 'text', x: 0, y: 0, width: 50, height: 20, label: 'hola', align: 'left' }, t);
    expect(text.fill).toBe('transparent');
    expect(text.strokeWidth).toBe(0);
    expect(text.textColor).toBe(t.palette.text);
    const ell = paintFor({ ...base, id: 'e', kind: 'ellipse', x: 0, y: 0, width: 50, height: 50, label: '' }, t);
    expect(ell.cornerRadius).toBe(0);
  });

  it('la fuente sale con respaldo y todos los estilos producen colores válidos', () => {
    for (const t of listStyles()) {
      const p = paintFor(rect(), t);
      expect(p.fontFamily).toContain(t.typography.headingFamily);
      expect(p.fontFamily).toMatch(/,/);
      expect(p.fill).toBeTruthy();
    }
  });

  it('cardPaintFor respeta cardStyle: glass translúcido, filled usa surfaceAlt, flat sin borde', () => {
    const t = getStyle('neon-pulso-azul');
    expect(t.shape.cardStyle).toBe('glass');
    expect(cardPaintFor({}, t).fill).toMatch(/^rgba\(/);
    const filled = getStyle('oscuro-negro-ejecutivo');
    expect(cardPaintFor({}, filled).fill).toBe(filled.palette.surfaceAlt);
    expect(cardPaintFor({}, { ...filled, shape: { ...filled.shape, cardStyle: 'flat', borderWidth: 2 } }).strokeWidth).toBe(0);
    expect(shadowFor({ ...filled, shape: { ...filled.shape, shadow: 'none' } })).toBeNull();
  });
});

describe('plano de muestra con los 24 moldes', () => {
  it('trae un elemento por cada tipo, ids únicos y dentro del lienzo', () => {
    const doc = buildShowcaseDoc('es');
    const types = doc.pages[0].elements.map((e) => (e.kind === 'component' ? e.componentType : ''));
    for (const t of COMPONENT_TYPES) expect(types).toContain(t);
    expect(new Set(doc.pages[0].elements.map((e) => e.id)).size).toBe(doc.pages[0].elements.length);
    for (const e of doc.pages[0].elements) {
      expect(e.x + e.width).toBeLessThanOrEqual(doc.canvas.width);
      expect(e.y + e.height).toBeLessThanOrEqual(doc.canvas.height);
    }
  });
});
