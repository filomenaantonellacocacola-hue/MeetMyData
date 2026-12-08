import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FAMILY_ORDER } from '../src/types/style';
import type { StyleSelection } from '../src/types/document';
import {
  cleanMix, getStyle, hasMix, isMixTokens, listFamilies, listStyles, mixParts, mixSummary, normalizeSelection,
  parseSelectionId, resolveTokens, selectionId, withMixPart, MIX_PARTS,
} from '../src/styles/catalog';
import { cardFillSolid, readabilityIssues } from '../src/styles/contrast';
import { contrast } from '../src/render/color';
import { parseProject, serializeProject } from '../src/export/project';
import { userCaseDoc } from '../src/export/sample';

const NEON = 'neon-ciano-electrico';
const EDIT = 'editorial-tinta-papel';
const BRUT = 'brutalista-concreto';
const BASE = 'saas-limpio';

describe('catálogo ampliado (Fase 2)', () => {
  const all = listStyles();
  it('tiene al menos 25 estilos con ids únicos', () => {
    expect(all.length).toBeGreaterThanOrEqual(25);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
  });
  it('los estilos nuevos cubren los huecos pedidos (cristal, pastel oscuro, marino, verde y oro, clínico, retro, alto contraste, periódico, plano azul, terracota)', () => {
    const ids = all.map((s) => s.id);
    for (const id of [
      'saas-cristal-hielo', 'oscuro-cristal-medianoche', 'oscuro-pastel-noche', 'corporativo-azul-marino', 'corporativo-verde-oro',
      'suave-clinica-serena', 'neon-retro-ochentas', 'minimal-alto-contraste', 'editorial-periodico', 'terminal-plano-azul', 'suave-terracota-tierra',
    ]) expect(ids, id).toContain(id);
  });
  it('sigue cubriendo todas las familias en orden y varios estilos por familia', () => {
    expect(listFamilies()).toEqual(FAMILY_ORDER);
    for (const f of FAMILY_ORDER) expect(all.filter((s) => s.family === f).length, f).toBeGreaterThanOrEqual(2);
  });
  it('hay estilos de cristal (claro y oscuro) y el cristal se lee: texto vs tarjeta mezclada con el fondo ≥ 4.5', () => {
    const glass = all.filter((s) => s.shape.cardStyle === 'glass');
    expect(glass.length).toBeGreaterThanOrEqual(2);
    expect(new Set(glass.map((s) => s.mode))).toEqual(new Set(['light', 'dark']));
    for (const s of glass) {
      expect(contrast(s.palette.text, cardFillSolid(s)), s.id).toBeGreaterThanOrEqual(4.5);
      expect(readabilityIssues(s), s.id).toEqual([]);
    }
  });
  it('el estilo de alto contraste llega a ≥ 7:1 (AAA) en texto principal', () => {
    const s = getStyle('minimal-alto-contraste');
    expect(contrast(s.palette.text, s.palette.surface)).toBeGreaterThanOrEqual(7);
    expect(contrast(s.palette.textMuted, s.palette.surface)).toBeGreaterThanOrEqual(7);
  });
  it('todo el catálogo se lee (sin avisos de legibilidad)', () => {
    for (const s of all) expect(readabilityIssues(s), s.id).toEqual([]);
  });
  it('los estilos nuevos usan fuentes ya empaquetadas y los nombres no usan marcas', () => {
    const src = readFileSync(new URL('../src/styles/fonts.ts', import.meta.url), 'utf8');
    expect(src).toContain('@fontsource/playfair-display/latin-700.css');
    expect(src).toContain('@fontsource/space-mono/latin-700.css');
    expect(getStyle('editorial-periodico').typography.headingFamily).toBe('Playfair Display');
  });
});

describe('resolveTokens con mix', () => {
  it('sin mix devuelve el mismo objeto del catálogo', () => {
    expect(resolveTokens({ baseStyleId: BASE })).toBe(getStyle(BASE));
    expect(resolveTokens({ baseStyleId: BASE, mix: {} })).toBe(getStyle(BASE));
  });
  it.each(MIX_PARTS.map((p) => [p] as const))('la parte %s se toma del estilo indicado y las demás de la base', (part) => {
    const base = getStyle(BASE);
    const other = getStyle(BRUT);
    const r = resolveTokens({ baseStyleId: BASE, mix: { [part]: BRUT } });
    for (const p of MIX_PARTS) expect(r[p], `${part}/${p}`).toEqual(p === part ? other[p] : base[p]);
    expect(r.family).toBe(base.family);
    expect(r.id).toBe(`${BASE}+${part}:${BRUT}`);
  });
  it('combina varias partes: colores neón + tipografía editorial + forma brutalista', () => {
    const r = resolveTokens({ baseStyleId: BASE, mix: { palette: NEON, typography: EDIT, shape: BRUT } });
    expect(r.palette).toEqual(getStyle(NEON).palette);
    expect(r.typography).toEqual(getStyle(EDIT).typography);
    expect(r.shape).toEqual(getStyle(BRUT).shape);
    expect(r.charts).toEqual(getStyle(BASE).charts);
    expect(r.layout).toEqual(getStyle(BASE).layout);
  });
  it('mode = el del estilo que aporta la paleta; family = la de la base', () => {
    const dark = resolveTokens({ baseStyleId: BASE, mix: { palette: NEON } });
    expect(dark.mode).toBe('dark');
    expect(dark.family).toBe('saas');
    const light = resolveTokens({ baseStyleId: NEON, mix: { palette: BASE } });
    expect(light.mode).toBe('light');
    expect(light.family).toBe('neon');
    // sin paleta de otro estilo, el modo no cambia aunque cambie otra parte
    expect(resolveTokens({ baseStyleId: NEON, mix: { shape: BASE } }).mode).toBe('dark');
  });
  it('id estable: no depende del orden de las claves y usa el orden fijo de partes', () => {
    const a = resolveTokens({ baseStyleId: BASE, mix: { shape: BRUT, palette: NEON, typography: EDIT } });
    const b = resolveTokens({ baseStyleId: BASE, mix: { typography: EDIT, palette: NEON, shape: BRUT } });
    expect(a.id).toBe(`${BASE}+palette:${NEON}+typography:${EDIT}+shape:${BRUT}`);
    expect(b.id).toBe(a.id);
    expect(b).toBe(a); // mismo objeto: el lienzo no se repinta de más
  });
  it('nombre en ES y EN: "<base> + paleta de X, tipografía de Y"', () => {
    const r = resolveTokens({ baseStyleId: BASE, mix: { palette: NEON, typography: EDIT } });
    expect(r.name.es).toBe(`${getStyle(BASE).name.es} + paleta de ${getStyle(NEON).name.es}, tipografía de ${getStyle(EDIT).name.es}`);
    expect(r.name.en).toBe(`${getStyle(BASE).name.en} + palette from ${getStyle(NEON).name.en}, typography from ${getStyle(EDIT).name.en}`);
    expect(r.description.es.length).toBeGreaterThan(10);
    expect(r.description.en.length).toBeGreaterThan(10);
  });
  it('es determinista: dos resoluciones dan exactamente el mismo contenido', () => {
    const sel: StyleSelection = { baseStyleId: EDIT, mix: { charts: NEON, layout: BRUT } };
    expect(JSON.stringify(resolveTokens(sel))).toBe(JSON.stringify(resolveTokens({ ...sel })));
  });
  it('ignora partes inválidas: id desconocido, igual a la base o clave rara', () => {
    expect(resolveTokens({ baseStyleId: BASE, mix: { palette: 'no-existe' } })).toBe(getStyle(BASE));
    expect(resolveTokens({ baseStyleId: BASE, mix: { palette: BASE } })).toBe(getStyle(BASE));
    const weird = { baseStyleId: BASE, mix: { palette: NEON, otra: BRUT } } as unknown as StyleSelection;
    expect(resolveTokens(weird).id).toBe(`${BASE}+palette:${NEON}`);
  });
  it('base desconocida: cae al estilo por defecto (como getStyle)', () => {
    expect(resolveTokens({ baseStyleId: 'no-existe' }).id).toBe(BASE);
    expect(resolveTokens({ baseStyleId: 'no-existe', mix: { palette: NEON } }).id).toBe(`${BASE}+palette:${NEON}`);
  });
  it('getStyle entiende el id de una combinación (sirve para la vista previa) y no cambia con ids normales', () => {
    const sel: StyleSelection = { baseStyleId: BASE, mix: { palette: NEON, shape: BRUT } };
    const r = resolveTokens(sel);
    expect(getStyle(r.id)).toBe(r);
    expect(getStyle(NEON).id).toBe(NEON);
    expect(getStyle('no-existe').id).toBe(BASE);
    expect(getStyle('saas-limpio+palette:no-existe').id).toBe(BASE);
    expect(getStyle('saas-limpio+cosa:x').id).toBe(BASE);
  });
  it('isMixTokens distingue combinaciones de estilos del catálogo', () => {
    expect(isMixTokens(getStyle(BASE))).toBe(false);
    expect(isMixTokens(resolveTokens({ baseStyleId: BASE, mix: { palette: NEON } }))).toBe(true);
  });
});

describe('ayudas de la selección (mix)', () => {
  it('selectionId y parseSelectionId son inversos', () => {
    const sel: StyleSelection = { baseStyleId: BASE, mix: { layout: BRUT, palette: NEON } };
    const id = selectionId(sel);
    expect(id).toBe(`${BASE}+palette:${NEON}+layout:${BRUT}`);
    expect(parseSelectionId(id)).toEqual({ baseStyleId: BASE, mix: { palette: NEON, layout: BRUT } });
    expect(parseSelectionId(BASE)).toBeNull();
  });
  it('withMixPart agrega, reemplaza y quita (si es la base) sin modificar la selección original', () => {
    const sel: StyleSelection = { baseStyleId: BASE };
    const a = withMixPart(sel, 'palette', NEON);
    expect(sel).toEqual({ baseStyleId: BASE });
    expect(a).toEqual({ baseStyleId: BASE, mix: { palette: NEON } });
    const b = withMixPart(a, 'palette', BRUT);
    expect(b.mix).toEqual({ palette: BRUT });
    const c = withMixPart(b, 'palette', BASE);
    expect(c).toEqual({ baseStyleId: BASE });
    expect('mix' in c).toBe(false);
    expect(hasMix(a)).toBe(true);
    expect(hasMix(c)).toBe(false);
  });
  it('mixParts y mixSummary describen qué viene de dónde, en ES y EN', () => {
    const sel: StyleSelection = { baseStyleId: BASE, mix: { palette: NEON, typography: EDIT } };
    expect(mixParts(sel).map((x) => [x.part, x.style.id])).toEqual([['palette', NEON], ['typography', EDIT]]);
    expect(mixSummary(sel, 'es')).toBe(`base ${getStyle(BASE).name.es}; colores de ${getStyle(NEON).name.es}; tipografía de ${getStyle(EDIT).name.es}`);
    expect(mixSummary(sel, 'en')).toBe(`base ${getStyle(BASE).name.en}; colors from ${getStyle(NEON).name.en}; typography from ${getStyle(EDIT).name.en}`);
    expect(mixSummary({ baseStyleId: BASE }, 'es')).toBe('');
  });
  it('normalizeSelection/cleanMix descartan lo inválido', () => {
    expect(cleanMix({ baseStyleId: BASE, mix: { palette: NEON, shape: 'x' } })).toEqual({ palette: NEON });
    expect(normalizeSelection({ baseStyleId: BASE, mix: { shape: 'x' } })).toEqual({ baseStyleId: BASE });
  });
});

describe('legibilidad de combinaciones', () => {
  it('detecta una combinación que se lee mal (texto claro sobre cristal claro)', () => {
    const t = getStyle('oscuro-cristal-medianoche');
    const bad = { ...t, palette: { ...t.palette, text: '#9aa5c9', textMuted: '#7d88ad', background: '#cfd8f0', surface: '#ffffff' }, mode: 'light' as const };
    const issues = readabilityIssues(bad);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.some((i) => i.pair === 'text-card')).toBe(true);
    for (const i of issues) expect(i.ratio).toBeLessThan(4.5);
  });
  it('las mezclas de paleta + forma de cristal del catálogo siguen leyéndose bien', () => {
    for (const pal of listStyles()) {
      const r = resolveTokens({ baseStyleId: BASE, mix: { palette: pal.id, shape: 'oscuro-cristal-medianoche' } });
      expect(readabilityIssues(r), pal.id).toEqual([]);
    }
  });
});

describe('proyecto (.mmd) con combinación', () => {
  it('guardar y abrir conserva el mix tal cual', () => {
    const doc = { ...userCaseDoc('es'), style: { baseStyleId: BASE, mix: { palette: NEON, typography: EDIT } } };
    const parsed = parseProject(serializeProject(doc));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.doc.style).toEqual(doc.style);
  });
  it('un proyecto sin mix queda idéntico (sin clave mix) y un mix dañado se ignora', () => {
    const doc = userCaseDoc('es');
    const raw = JSON.parse(serializeProject(doc));
    const ok = parseProject(JSON.stringify(raw));
    expect(ok.ok && 'mix' in ok.doc.style).toBe(false);
    raw.style.mix = { palette: 42, typography: null };
    const dmg = parseProject(JSON.stringify(raw));
    expect(dmg.ok && dmg.doc.style).toEqual({ baseStyleId: doc.style.baseStyleId });
  });
});
