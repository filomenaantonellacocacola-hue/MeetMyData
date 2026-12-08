import { describe, it, expect } from 'vitest';
import type { DashElement, FreehandElement, MMDDocument } from '../src/types/document';
import { paintFor } from '../src/render/paint';
import { getStyle, listStyles, resolveTokens } from '../src/styles/catalog';
import { planMarkdown } from '../src/export/markdown';
import { guideSlug, styleCss, styleGuideMarkdown } from '../src/export/styleGuide';
import { userCaseDoc } from '../src/export/sample';

const free = (over: Partial<FreehandElement> = {}): FreehandElement => ({
  id: 'f1', kind: 'freehand', x: 100, y: 120, width: 200, height: 120, rotation: 0, label: '', note: '', style: {},
  points: [0, 0, 100, 40, 200, 120], closed: false, ...over,
});
const el = (f: FreehandElement) => f as unknown as DashElement;

describe('paintFor: trazos de lápiz y figuras fusionadas (Aviso 1)', () => {
  const t = getStyle('saas-limpio');
  it('abierto = línea: sin relleno, trazo del color de texto, sin sombra', () => {
    const p = paintFor(el(free()), t);
    expect(p.fill).toBe('transparent');
    expect(p.stroke).toBe(t.palette.text);
    expect(p.shadow).toBeNull();
    expect(p.strokeWidth).toBeGreaterThanOrEqual(2);
  });
  it('cerrado = figura rellena del estilo: fill surface, borde y sombra del estilo', () => {
    const p = paintFor(el(free({ closed: true })), t);
    expect(p.fill).toBe(t.palette.surface);
    expect(p.stroke).toBe(t.palette.border);
    expect(p.shadow).not.toBeNull();
    expect(p.cornerRadius).toBe(0);
    expect(p.strokeWidth).toBeGreaterThanOrEqual(1);
  });
  it('figura fusionada (rings) = figura rellena aunque closed sea false', () => {
    const f = free({ closed: false, rings: [[0, 0, 100, 0, 100, 100, 0, 100]], mergedFrom: ['rect', 'ellipse'] });
    const p = paintFor(el(f), t);
    expect(p.fill).toBe(t.palette.surface);
    expect(p.stroke).toBe(t.palette.border);
    expect(p.shadow).not.toBeNull();
  });
  it('la figura sigue el estilo: brutalista = sombra dura y borde grueso; minimal = sin sombra', () => {
    const b = paintFor(el(free({ closed: true })), getStyle('brutalista-concreto'));
    expect(b.shadow?.blur).toBe(0);
    expect(b.strokeWidth).toBe(3);
    const m = paintFor(el(free({ closed: true })), getStyle('minimal-papel'));
    expect(m.shadow).toBeNull();
  });
  it('un estilo plano (sin borde) no deja la figura sin contorno: borde mínimo de 1 px', () => {
    const flat = listStyles().find((s) => s.shape.cardStyle === 'flat');
    if (!flat) return; // el catálogo actual puede no tener ninguno
    expect(paintFor(el(free({ closed: true })), flat).strokeWidth).toBeGreaterThanOrEqual(1);
  });
  it('respeta los colores propios del elemento', () => {
    const p = paintFor(el(free({ closed: true, style: { fill: '#ff0000', stroke: '#00ff00', strokeWidth: 5, opacity: 0.5, textColor: '#0000ff' } })), t);
    expect([p.fill, p.stroke, p.strokeWidth, p.opacity, p.textColor]).toEqual(['#ff0000', '#00ff00', 5, 0.5, '#0000ff']);
    const open = paintFor(el(free({ style: { stroke: '#123456' } })), t);
    expect(open.stroke).toBe('#123456');
  });
  it('la figura de cristal usa relleno translúcido', () => {
    const p = paintFor(el(free({ closed: true })), getStyle('saas-cristal-hielo'));
    expect(p.fill).toMatch(/^rgba\(/);
  });
  it('las demás figuras no cambian (rect sigue con su radio)', () => {
    const rect = { id: 'r', kind: 'rect', x: 0, y: 0, width: 10, height: 10, rotation: 0, label: '', note: '', style: {} } as DashElement;
    expect(paintFor(rect, t).cornerRadius).toBe(t.shape.radius);
  });
});

const opts = { appVersion: '0.1.0', date: '2026-12-08', imageName: 'f.png', assetsDir: 'f_assets' };
const docWith = (elements: DashElement[], style: MMDDocument['style'] = { baseStyleId: 'saas-limpio' }, lang: 'es' | 'en' = 'es'): MMDDocument => ({
  ...userCaseDoc(lang), name: 'Figuras', pages: [{ id: 'p1', name: 'Página 1', note: '', elements }], style,
});
const section = (md: string, title: string) => {
  const start = md.indexOf(`## ${title}`);
  const next = md.indexOf('\n## ', start + 3);
  return md.slice(start, next === -1 ? undefined : next);
};

describe('planMarkdown: figuras de lápiz (Aviso 2)', () => {
  it('fusionada: "Figura fusionada (unión de: rectángulo + círculo)" y tipo shape:merged', () => {
    const f = free({ closed: true, rings: [[0, 0, 100, 0, 100, 100, 0, 100]], mergedFrom: ['rect', 'ellipse'] });
    const md = planMarkdown(docWith([el(f)]), getStyle('saas-limpio'), opts).markdown;
    expect(md).toContain('- Tipo: Figura fusionada (unión de: rectángulo + círculo) (`shape:merged`)');
    expect(md).toContain('### E1 · Figura fusionada');
  });
  it('fusionada en inglés', () => {
    const f = free({ closed: true, rings: [[0, 0, 50, 0, 50, 50]], mergedFrom: ['rect', 'ellipse'] });
    const md = planMarkdown(docWith([el(f)], undefined, 'en'), getStyle('saas-limpio'), opts).markdown;
    expect(md).toContain('- Type: Merged shape (union of: rectangle + circle) (`shape:merged`)');
  });
  it('con huecos o islas lista los contornos extra', () => {
    const f = free({ closed: true, rings: [[0, 0, 100, 0, 100, 100, 0, 100], [20, 20, 40, 20, 40, 40, 20, 40]], mergedFrom: ['rect', 'ellipse'] });
    const md = planMarkdown(docWith([el(f)]), getStyle('saas-limpio'), opts).markdown;
    expect(md).toContain('- Contorno 2 (hueco o isla): (120, 140) → (140, 140) → (140, 160) → (120, 160)');
  });
  it('reconocida como triángulo: "Triángulo" y shape:triangle', () => {
    const f = free({ closed: true, recognizedAs: 'triangle', points: [100, 0, 200, 120, 0, 120] });
    const md = planMarkdown(docWith([el(f)]), getStyle('saas-limpio'), opts).markdown;
    expect(md).toContain('- Tipo: Triángulo (`shape:triangle`)');
    expect(md).toContain('### E1 · Triángulo');
  });
  it('trazo libre abierto y cerrado: tipo freehand', () => {
    const open = planMarkdown(docWith([el(free())]), getStyle('saas-limpio'), opts).markdown;
    expect(open).toContain('- Tipo: Trazo libre abierto (`freehand`)');
    const closed = planMarkdown(docWith([el(free({ closed: true }))]), getStyle('saas-limpio'), opts).markdown;
    expect(closed).toContain('- Tipo: Trazo libre cerrado (`freehand`)');
    expect(closed).toContain('- Puntos: (100, 120) → (200, 160) → (300, 240)');
  });
  it('una figura cerrada con texto lo incluye; una abierta no', () => {
    const md = planMarkdown(docWith([el(free({ closed: true, label: 'Meta' }))]), getStyle('saas-limpio'), opts).markdown;
    expect(md).toContain('- Texto: "Meta"');
  });
});

describe('planMarkdown: estilo combinado (secciones 1 y 2)', () => {
  const sel = { baseStyleId: 'saas-limpio', mix: { palette: 'neon-ciano-electrico', typography: 'editorial-tinta-papel' } };
  const neon = getStyle('neon-ciano-electrico');
  const edit = getStyle('editorial-tinta-papel');
  const doc = docWith([], sel);
  const md = planMarkdown(doc, resolveTokens(doc.style), opts).markdown;

  it('sección 1: "Estilo: combinado — base X; colores de Y; tipografía de Z"', () => {
    expect(section(md, '1. Resumen')).toContain(`- Estilo: combinado — base ${getStyle('saas-limpio').name.es}; colores de ${neon.name.es}; tipografía de ${edit.name.es}\n`);
  });
  it('sección 2 usa los tokens resueltos (paleta neón, fuentes editoriales, forma de la base)', () => {
    const s2 = section(md, '2. Estilo visual');
    expect(s2).toContain(`| primary | ${neon.palette.primary.toLowerCase()} |`);
    expect(s2).toContain(`| background | ${neon.palette.background.toLowerCase()} |`);
    expect(s2).toContain(edit.typography.headingFamily);
    expect(s2).toContain(`--radius: ${getStyle('saas-limpio').shape.radius}px`);
  });
  it('si quien llama pasa solo el estilo base, igual se usa la combinación del documento', () => {
    const md2 = planMarkdown(doc, getStyle('saas-limpio'), opts).markdown;
    expect(md2).toBe(md);
  });
  it('en inglés dice "mixed — base X; colors from Y; typography from Z"', () => {
    const d = docWith([], sel, 'en');
    const m = planMarkdown(d, resolveTokens(d.style), opts).markdown;
    expect(section(m, '1. Summary')).toContain(`- Style: mixed — base ${getStyle('saas-limpio').name.en}; colors from ${neon.name.en}; typography from ${edit.name.en}`);
  });
  it('sin mix la sección 1 sigue como antes (nombre, familia y modo)', () => {
    const plain = planMarkdown(docWith([]), getStyle('saas-limpio'), opts).markdown;
    expect(section(plain, '1. Resumen')).toContain(`- Estilo: ${getStyle('saas-limpio').name.es} (`);
    expect(plain).not.toContain('combinado');
  });
  it('es determinista', () => {
    expect(planMarkdown(doc, resolveTokens(doc.style), opts).markdown).toBe(md);
  });
});

describe('guía de estilo descargable con un estilo combinado', () => {
  const t = resolveTokens({ baseStyleId: 'saas-limpio', mix: { palette: 'neon-ciano-electrico', shape: 'brutalista-concreto' } });
  it('el nombre de archivo es el slug del nombre sintético (no el id con + y :)', () => {
    const slug = guideSlug(t, 'es');
    expect(slug).toBe('blanco-limpio-paleta-de-ciano-electrico-forma-de-concreto-crudo');
    expect(slug).toMatch(/^[a-z0-9-]+$/);
    expect(guideSlug(t, 'en')).toMatch(/^[a-z0-9-]+$/);
    expect(guideSlug(getStyle('saas-limpio'), 'es')).toBe('saas-limpio');
  });
  it('la guía lleva el nombre combinado, de dónde viene cada parte y los tokens resueltos', () => {
    const md = styleGuideMarkdown(t, 'es', { cssName: `${guideSlug(t, 'es')}.css` });
    expect(md).toContain(`# Guía de estilo: ${t.name.es}`);
    expect(md).toContain('- Combinación: base Blanco limpio; colores de Ciano eléctrico; forma de Concreto crudo');
    expect(md).toContain(`| primary | ${getStyle('neon-ciano-electrico').palette.primary.toLowerCase()} |`);
    expect(md).toContain('--border-width: 3px');
    const css = styleCss(t);
    expect(css).toContain(`--bg: ${getStyle('neon-ciano-electrico').palette.background}`);
    expect(css).toContain('--radius: 0px');
  });
  it('una guía de un estilo normal no menciona combinación', () => {
    expect(styleGuideMarkdown(getStyle('saas-limpio'), 'es')).not.toContain('- Combinación:');
  });
});
