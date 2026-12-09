import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { listStyles } from '../src/styles/catalog';
import { CATALOG_IDS } from '../src/styles/catalogData';
import { readabilityIssues, MIN_CONTRAST } from '../src/styles/contrast';
import { contrast, isHex, luminance } from '../src/render/color';
import { parseColor } from '../src/styles/colorParse';
import { ALLOWED_FONT_NAMES, mapFont, snapWeight } from '../src/styles/fontList';
import {
  ESSENTIAL_COLORS, STYLE_LIMITS, STYLE_SPEC, describeIssue, parseStyleFile, serializeStyleFile, styleFileName, validateStyleTokens,
  type StyleIssue,
} from '../src/export/styleFile';
import type { StyleTokens } from '../src/types/style';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const base = (): Record<string, any> => clone(listStyles().find((s) => s.id === 'saas-limpio')!);
const codes = (w: StyleIssue[]) => w.map((x) => x.code);
const find = (w: StyleIssue[], code: string, path?: string) => w.find((x) => x.code === code && (path === undefined || x.path === path));

describe('validateStyleTokens: estilos limpios', () => {
  it.each(listStyles().map((s) => [s.id, s] as const))('%s: pasa sin avisos y queda idéntico', (_id, s) => {
    const r = validateStyleTokens(clone(s), { allowCatalogId: true });
    expect(r.errors).toEqual([]);
    expect(r.warnings, JSON.stringify(r.warnings)).toEqual([]);
    expect(r.tokens).toEqual(s);
  });

  it('es idempotente: validar el resultado no cambia nada ni avisa', () => {
    const dirty = base();
    dirty.palette.text = 'rgb(200,200,200)';
    dirty.palette.series = ['red', 'blue'];
    dirty.typography.headingFamily = 'Helvetica Neue';
    dirty.id = 'Mi Estilo Raro!';
    const a = validateStyleTokens(dirty);
    expect(a.ok).toBe(true);
    const b = validateStyleTokens(clone(a.tokens));
    expect(b.warnings).toEqual([]);
    expect(b.tokens).toEqual(a.tokens);
  });
});

describe('validateStyleTokens: casos sucios', () => {
  it('colores rgb(), hsl(), nombres CSS y #abc se convierten a #rrggbb con un aviso', () => {
    const raw = base();
    raw.id = 'sucio-colores';
    raw.palette.background = 'rgb(255, 255, 255)';
    raw.palette.surface = 'white';
    raw.palette.text = '#111';
    raw.palette.primary = 'hsl(220, 80%, 50%)';
    raw.palette.border = 'rgba(0,0,0,0.1)';
    raw.palette.accent = 'Coral';
    const r = validateStyleTokens(raw);
    expect(r.ok).toBe(true);
    const p = r.tokens!.palette;
    expect(p.background).toBe('#ffffff');
    expect(p.surface).toBe('#ffffff');
    expect(p.text).toBe('#111111');
    expect(p.primary).toBe('#195de6');
    expect(p.border).toBe('#000000');
    expect(p.accent).toBe('#ff7f50');
    for (const [k, v] of Object.entries(p)) if (k !== 'series') expect(isHex(v as string), k).toBe(true);
    const w = find(r.warnings, 'colorsConverted')!;
    expect(w.detail!.count).toBe(6);
    expect(String(w.detail!.list)).toContain('rgb(255, 255, 255) → #ffffff');
  });

  it('solo 3 series → se completan hasta 6, distintas y legibles sobre la tarjeta', () => {
    const raw = base();
    raw.id = 'tres-series';
    raw.palette.series = ['#e63946', '#457b9d', '#2a9d8f'];
    const r = validateStyleTokens(raw);
    const s = r.tokens!.palette.series;
    expect(s.length).toBe(6);
    expect(s.slice(0, 3)).toEqual(['#e63946', '#457b9d', '#2a9d8f']);
    expect(new Set(s).size).toBe(6);
    for (const c of s) {
      expect(isHex(c)).toBe(true);
      expect(contrast(c, r.tokens!.palette.surface)).toBeGreaterThanOrEqual(2);
    }
    expect(find(r.warnings, 'seriesFilled')!.detail).toEqual({ from: 3, to: 6 });
  });

  it('series vacías o con basura: se generan a partir de primary y accent', () => {
    const raw = base();
    raw.id = 'sin-series';
    delete raw.palette.series;
    const r = validateStyleTokens(raw);
    expect(r.tokens!.palette.series.length).toBe(6);
    expect(r.tokens!.palette.series[0]).toBe(raw.palette.primary.toLowerCase());
    const raw2 = base();
    raw2.id = 'series-basura';
    raw2.palette.series = ['#ff0000', 'no-es-color', '#FF0000', '#00ff00', 42, '#0000ff', '#ffaa00', '#aa00ff'];
    const r2 = validateStyleTokens(raw2);
    expect(r2.tokens!.palette.series).toEqual(['#ff0000', '#00ff00', '#0000ff', '#ffaa00', '#aa00ff', expect.stringMatching(/^#[0-9a-f]{6}$/)]);
    expect(find(r2.warnings, 'seriesFixed')!.detail).toEqual({ invalid: 2, duplicates: 1 });
  });

  it('más de 8 series se recortan a 8', () => {
    const raw = base();
    raw.id = 'muchas';
    raw.palette.series = ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777', '#888888', '#999999', '#aaaaaa'];
    const r = validateStyleTokens(raw);
    expect(r.tokens!.palette.series).toHaveLength(8);
    expect(codes(r.warnings)).toContain('seriesTrimmed');
  });

  it('fuente "Helvetica Neue" y otras desconocidas se mapean a una empaquetada, con aviso', () => {
    const raw = base();
    raw.id = 'fuentes';
    raw.typography.headingFamily = 'Helvetica Neue';
    raw.typography.bodyFamily = "'Segoe UI', Tahoma, sans-serif";
    raw.typography.numberFamily = 'Consolas';
    const r = validateStyleTokens(raw);
    const ty = r.tokens!.typography;
    expect(ty.headingFamily).toBe('Inter');
    expect(ty.bodyFamily).toBe('Source Sans 3');
    expect(ty.numberFamily).toBe('JetBrains Mono');
    for (const f of [ty.headingFamily, ty.bodyFamily, ty.numberFamily]) expect(ALLOWED_FONT_NAMES).toContain(f);
    const w = r.warnings.filter((x) => x.code === 'fontMapped').sort((a, b) => a.path!.localeCompare(b.path!));
    expect(w.map((x) => x.path)).toEqual(['typography.bodyFamily', 'typography.headingFamily', 'typography.numberFamily']);
    expect(w[1].detail).toEqual({ from: 'Helvetica Neue', to: 'Inter' });
  });

  it('mapFont: serif, mono, display y alias; una empaquetada no avisa', () => {
    expect(mapFont('Georgia, "Times New Roman", serif')).toMatchObject({ name: 'Fraunces', cls: 'serif' });
    expect(mapFont('Didot')).toMatchObject({ name: 'Playfair Display' });
    expect(mapFont('Courier New')).toMatchObject({ name: 'Space Mono', cls: 'mono' });
    expect(mapFont('Menlo, monospace').name).toBe('JetBrains Mono');
    expect(mapFont('Bebas Neue, sans-serif')).toMatchObject({ name: 'Space Grotesk', cls: 'display' });
    expect(mapFont('Montserrat').name).toBe('Poppins');
    expect(mapFont('Roboto').name).toBe('IBM Plex Sans');
    expect(mapFont('dm sans')).toMatchObject({ name: 'DM Sans' });
    expect(mapFont('Source Sans Pro').name).toBe('Source Sans 3');
    expect(mapFont('Nunito')).toEqual({ name: 'Nunito', exact: true, cls: 'sans' });
    expect(mapFont('totalmente-desconocida').name).toBe('Inter');
    const raw = base();
    raw.id = 'solo-mayusculas';
    raw.typography.bodyFamily = 'dm sans';
    expect(codes(validateStyleTokens(raw).warnings)).not.toContain('fontMapped');
  });

  it('los pesos se ajustan al peso empaquetado más cercano', () => {
    expect(snapWeight('JetBrains Mono', 600)).toBe(700);
    expect(snapWeight('Fraunces', 700)).toBe(600);
    expect(snapWeight('Nunito', 800)).toBe(800);
    const raw = base();
    raw.id = 'pesos';
    raw.typography.headingFamily = 'JetBrains Mono';
    raw.typography.headingWeight = 600;
    expect(validateStyleTokens(raw).tokens!.typography.headingWeight).toBe(700);
  });

  it('id repetido con el catálogo se renombra a <id>-propio con aviso (y si ese también existe, -propio-2)', () => {
    const raw = base(); // id = saas-limpio
    const r = validateStyleTokens(raw);
    expect(r.tokens!.id).toBe('saas-limpio-propio');
    expect(find(r.warnings, 'idCollision', 'id')!.detail).toEqual({ from: 'saas-limpio', to: 'saas-limpio-propio' });
    const r2 = validateStyleTokens(raw, { reservedIds: ['saas-limpio-propio'] });
    expect(r2.tokens!.id).toBe('saas-limpio-propio-2');
    // un id no repetido se respeta tal cual
    expect(validateStyleTokens({ ...raw, id: 'mi-estilo' }).tokens!.id).toBe('mi-estilo');
    expect(CATALOG_IDS.has('mi-estilo')).toBe(false);
  });

  it('id con mayúsculas, acentos o espacios → kebab-case; sin id → sale del nombre', () => {
    const raw = base();
    raw.id = '  Mi Estilo ÁÉ_Raro! ';
    const r = validateStyleTokens(raw);
    expect(r.tokens!.id).toBe('mi-estilo-ae-raro');
    expect(find(r.warnings, 'idNormalized')).toBeTruthy();
    const raw2 = base();
    delete raw2.id;
    raw2.name = { es: 'Océano Profundo', en: 'Deep Ocean' };
    const r2 = validateStyleTokens(raw2);
    expect(r2.tokens!.id).toBe('deep-ocean');
    expect(find(r2.warnings, 'idGenerated')).toBeTruthy();
    const raw3 = base();
    delete raw3.id;
    delete raw3.name;
    const r3 = validateStyleTokens(raw3);
    expect(r3.tokens!.id).toMatch(/^estilo-[0-9a-f]{6}$/);
    expect(r3.tokens!.name.es).toBeTruthy();
  });

  it('texto sin contraste: se corrige y avisa; nada queda ilegible', () => {
    const raw = base();
    raw.id = 'sin-contraste';
    raw.palette.text = '#dddddd'; // gris clarito sobre fondo claro
    raw.palette.textMuted = '#eeeeee';
    const r = validateStyleTokens(raw);
    const p = r.tokens!.palette;
    expect(contrast(p.text, p.background)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrast(p.text, p.surface)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(readabilityIssues(r.tokens!)).toEqual([]);
    const w = find(r.warnings, 'contrastFixed', 'palette.text')!;
    expect(w.detail!.from).toBe('#dddddd');
    expect(w.detail!.to).toBe(p.text);
    expect(Number(w.detail!.ratio)).toBeLessThan(MIN_CONTRAST);
    expect(find(r.warnings, 'mutedFixed', 'palette.textMuted')).toBeTruthy();
  });

  it('texto sin contraste en un estilo oscuro: se aclara (no se pone negro)', () => {
    const raw = base();
    raw.id = 'oscuro-malo';
    raw.mode = 'dark';
    raw.palette.background = '#10131a';
    raw.palette.surface = '#1a1f2b';
    raw.palette.surfaceAlt = '#222838';
    raw.palette.text = '#444a5a';
    const r = validateStyleTokens(raw);
    expect(r.tokens!.mode).toBe('dark');
    expect(r.tokens!.palette.text).not.toBe('#444a5a');
    expect(luminance(r.tokens!.palette.text)).toBeGreaterThan(luminance('#444a5a')); // más claro, no negro
    expect(contrast(r.tokens!.palette.text, '#10131a')).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(readabilityIssues(r.tokens!)).toEqual([]);
  });

  it('falta el inglés (o el español): se copia el otro idioma con aviso', () => {
    const raw = base();
    raw.id = 'solo-es';
    raw.name = { es: 'Mi estilo' };
    raw.description = { en: 'Only English' };
    const r = validateStyleTokens(raw);
    expect(r.tokens!.name).toEqual({ es: 'Mi estilo', en: 'Mi estilo' });
    expect(r.tokens!.description).toEqual({ es: 'Only English', en: 'Only English' });
    expect(find(r.warnings, 'nameFilled', 'name.en')).toBeTruthy();
    expect(find(r.warnings, 'descriptionFilled', 'description.es')).toBeTruthy();
    // un nombre en texto plano sirve para los dos idiomas
    const r2 = validateStyleTokens({ ...raw, name: 'Plano' });
    expect(r2.tokens!.name).toEqual({ es: 'Plano', en: 'Plano' });
  });

  it('falta lo esencial → error (no se carga), con la ruta de cada color', () => {
    const raw = base();
    delete raw.palette.primary;
    raw.palette.text = 'no-es-un-color';
    delete raw.palette.background;
    const r = validateStyleTokens(raw);
    expect(r.ok).toBe(false);
    expect(r.tokens).toBeNull();
    expect(r.errors.map((e) => `${e.code}:${e.path}`).sort()).toEqual([
      'invalidEssential:palette.text', 'missingEssential:palette.background', 'missingEssential:palette.primary',
    ]);
    expect(validateStyleTokens(null).errors[0].code).toBe('notObject');
    expect(validateStyleTokens('hola').ok).toBe(false);
    expect(validateStyleTokens({}).errors.map((e) => e.path)).toEqual(ESSENTIAL_COLORS.map((c) => `palette.${c}`));
  });

  it('mínimo viable: con solo los 4 colores esenciales se completa todo lo demás', () => {
    const r = validateStyleTokens({ palette: { background: '#fafafa', surface: '#ffffff', text: '#202124', primary: '#1a73e8' } });
    expect(r.ok).toBe(true);
    const t = r.tokens!;
    expect(t.id).toMatch(/^estilo-/);
    expect(t.palette.series).toHaveLength(6);
    expect(t.family).toBe('corporativo');
    expect(t.mode).toBe('light');
    expect(t.uses).toEqual(['ejecutivo']);
    expect(ALLOWED_FONT_NAMES).toContain(t.typography.headingFamily);
    expect(readabilityIssues(t)).toEqual([]);
    expect(codes(r.warnings)).toEqual(expect.arrayContaining(['sectionMissing', 'idGenerated', 'nameDerived', 'descriptionDerived', 'fieldsDefaulted']));
    for (const c of Object.values(t.palette).flat()) expect(isHex(c)).toBe(true);
  });

  it('fondo oscuro sin modo → dark; modo contradictorio → se corrige con aviso', () => {
    const dark = validateStyleTokens({ palette: { background: '#0b0f19', surface: '#141a28', text: '#e6e9f0', primary: '#4cc9f0' } });
    expect(dark.tokens!.mode).toBe('dark');
    expect(dark.tokens!.family).toBe('oscuro');
    const raw = base();
    raw.id = 'modo-malo';
    raw.mode = 'dark';
    const r = validateStyleTokens(raw);
    expect(r.tokens!.mode).toBe('light');
    expect(find(r.warnings, 'modeFixed')!.detail).toEqual({ from: 'dark', to: 'light' });
  });

  it('números fuera de rango se ajustan; texto en vez de número usa el valor por defecto', () => {
    const raw = base();
    raw.id = 'rangos';
    raw.shape.radius = 100;
    raw.shape.borderWidth = -3;
    raw.layout.gap = '12px';
    raw.layout.padding = 'mucho';
    raw.typography.baseSize = 40;
    raw.typography.kpiSize = 5;
    raw.charts.areaOpacity = 2;
    raw.charts.donutThickness = 0;
    const r = validateStyleTokens(raw);
    const t = r.tokens!;
    expect(t.shape.radius).toBe(STYLE_LIMITS['shape.radius'][1]);
    expect(t.shape.borderWidth).toBe(STYLE_LIMITS['shape.borderWidth'][0]);
    expect(t.layout.gap).toBe(12);
    expect(t.layout.padding).toBe(listStyles().find((s) => s.id === 'saas-limpio')!.layout.padding);
    expect(t.typography.baseSize).toBe(18);
    expect(t.typography.kpiSize).toBe(22);
    expect(t.charts.areaOpacity).toBe(0.8);
    expect(t.charts.donutThickness).toBe(0.15);
    expect(find(r.warnings, 'clamped', 'shape.radius')!.detail).toEqual({ from: 100, to: 32 });
    expect(find(r.warnings, 'badValue', 'layout.padding')).toBeTruthy();
  });

  it('enums inválidos o con sinónimos: se corrigen y se avisa solo de lo que no se entendió', () => {
    const raw = base();
    raw.id = 'enums';
    raw.family = 'Corporate';
    raw.uses = ['Finance', 'sales', 'nada', 'finanzas'];
    raw.shape.shadow = 'enorme';
    raw.shape.cardStyle = 'bordered';
    raw.layout.density = 'dense';
    raw.charts.curve = 'spline';
    raw.charts.gridLines = 'raro';
    const r = validateStyleTokens(raw);
    const t = r.tokens!;
    expect(t.family).toBe('corporativo');
    expect(t.uses).toEqual(['finanzas', 'ventas']);
    expect(t.shape.cardStyle).toBe('outlined');
    expect(t.layout.density).toBe('compact');
    expect(t.charts.curve).toBe('smooth');
    expect(find(r.warnings, 'enumFixed', 'shape.shadow')).toBeTruthy();
    expect(find(r.warnings, 'enumFixed', 'charts.gridLines')).toBeTruthy();
    expect(find(r.warnings, 'usesFixed')!.detail).toEqual({ from: 'nada' });
    expect(find(r.warnings, 'enumFixed', 'shape.cardStyle')).toBeUndefined();
  });

  it('descripción y nombre larguísimos se acortan', () => {
    const raw = base();
    raw.id = 'largo';
    raw.name = { es: 'N'.repeat(200), en: 'M'.repeat(10) };
    const r = validateStyleTokens(raw);
    expect(r.tokens!.name.es.length).toBe(60);
    expect(r.tokens!.name.en.length).toBe(10);
    expect(find(r.warnings, 'truncated', 'name')).toBeTruthy();
  });

  it('descarta claves desconocidas y conserva inspiredBy', () => {
    const raw = base();
    raw.id = 'extra';
    raw.cosa = { rara: true };
    raw.inspiredBy = 'captura-ventas.png';
    const r = validateStyleTokens(raw);
    expect(Object.keys(r.tokens!)).toEqual(['id', 'name', 'family', 'description', 'uses', 'mode', 'inspiredBy', 'palette', 'typography', 'shape', 'layout', 'charts']);
  });

  it('un fondo imposible (gris medio con tarjetas dispares) avisa si no logra 4.5:1', () => {
    const raw = base();
    raw.id = 'imposible';
    raw.palette.background = '#000000';
    raw.palette.surface = '#ffffff';
    raw.palette.surfaceAlt = '#777777';
    raw.palette.text = '#777777';
    const r = validateStyleTokens(raw);
    expect(r.ok).toBe(true);
    expect(find(r.warnings, 'contrastUnreachable')).toBeTruthy();
  });
});

describe('colores: parseColor', () => {
  it.each([
    ['#ABC', '#aabbcc'], ['#aabbcc', '#aabbcc'], ['AABBCC', '#aabbcc'], ['rgb(10 20 30)', '#0a141e'], ['rgb(10,20,30)', '#0a141e'],
    ['rgba(255,0,0,.5)', '#ff0000'], ['rgb(100%, 0%, 0%)', '#ff0000'], ['hsl(0, 100%, 50%)', '#ff0000'], ['hsl(120deg 100% 25%)', '#008000'],
    ['  Navy  ', '#000080'], ['#aabbccdd', '#aabbcc'], ['dark-blue', '#00008b'],
  ])('%s → %s', (input, hex) => {
    expect(parseColor(input)?.hex).toBe(hex);
  });
  it.each(['', 'nada', '#12', '#ggg', 'rgb(1,2)', 'transparent', 12, null, undefined])('%s no es un color', (input) => {
    expect(parseColor(input as string)).toBeNull();
  });
  it('un hex en minúsculas no cuenta como convertido (no avisa)', () => {
    expect(parseColor('#aabbcc')!.converted).toBe(false);
    expect(parseColor('#AABBCC')!.converted).toBe(false);
    expect(parseColor('#abc')!.converted).toBe(true);
  });
});

describe('archivo .mmstyle: serializar y leer', () => {
  const good = (): StyleTokens => validateStyleTokens({ ...base(), id: 'mi-estilo', name: { es: 'Mío', en: 'Mine' } }).tokens!;

  it('ida y vuelta: parse(serialize(x)) devuelve lo mismo, sin avisos', () => {
    const t = good();
    const text = serializeStyleFile(t, 'captura de un dashboard de ventas', '2026-12-08T10:00:00.000Z');
    const raw = JSON.parse(text);
    expect(raw).toMatchObject({ app: 'meet-my-data-style', version: 1, source: 'captura de un dashboard de ventas', createdAt: '2026-12-08T10:00:00.000Z' });
    expect(raw.style).toEqual(t);
    const p = parseStyleFile(text);
    expect(p.ok).toBe(true);
    expect(p.warnings).toEqual([]);
    expect(p.tokens).toEqual(t);
    expect(p.source).toBe('captura de un dashboard de ventas');
    expect(p.createdAt).toBe('2026-12-08T10:00:00.000Z');
    expect(p.file).toEqual(raw);
    expect(styleFileName(t)).toBe('mi-estilo.mmstyle');
  });

  it('tolera BOM, bloque ```json y estilo suelto (sin envoltura), avisando', () => {
    const t = good();
    const text = serializeStyleFile(t, undefined, '2026-12-08T10:00:00.000Z');
    expect(parseStyleFile('\uFEFF' + text).warnings).toEqual([]);
    const fenced = parseStyleFile('```json\n' + text.trim() + '\n```');
    expect(fenced.ok).toBe(true);
    expect(codes(fenced.warnings)).toEqual(['codeFence']);
    const bare = parseStyleFile(JSON.stringify(t), { now: '2026-01-01T00:00:00.000Z' });
    expect(bare.ok).toBe(true);
    expect(codes(bare.warnings)).toEqual(['notWrapped']);
    expect(bare.createdAt).toBe('2026-01-01T00:00:00.000Z');
    const newer = parseStyleFile(JSON.stringify({ app: 'meet-my-data-style', version: 7, style: t }));
    expect(codes(newer.warnings)).toEqual(['newerVersion']);
  });

  it('errores claros: no es JSON, no es un objeto, no trae estilo, falta lo esencial', () => {
    expect(parseStyleFile('{no json').errors[0].code).toBe('notJson');
    expect(parseStyleFile('[1,2]').errors[0].code).toBe('notObject');
    expect(parseStyleFile('{"app":"otra-cosa","x":1}').errors[0].code).toBe('noStyle');
    const noPrimary = JSON.stringify({ app: 'meet-my-data-style', version: 1, style: { palette: { background: '#fff', surface: '#fff', text: '#000' } } });
    const r = parseStyleFile(noPrimary);
    expect(r.ok).toBe(false);
    expect(r.file).toBeNull();
    expect(r.errors[0]).toMatchObject({ code: 'missingEssential', path: 'palette.primary' });
  });

  it('un archivo sucio de la skill se corrige entero y se puede volver a guardar', () => {
    const dirty = {
      app: 'meet-my-data-style', version: 1, source: 'captura.png',
      style: {
        id: 'Dashboard Ventas', name: { es: 'Ventas' }, family: 'saas', mode: 'light',
        palette: { background: 'rgb(244,246,250)', surface: 'white', text: '#c0c0c0', primary: '#1d4ed8', series: ['#1d4ed8', '#f59e0b', '#10b981'] },
        typography: { headingFamily: 'Helvetica Neue', bodyFamily: 'Arial', numberFamily: 'Arial', headingWeight: 650, baseSize: 14, kpiSize: 90 },
        shape: { radius: 12, borderWidth: 1, shadow: 'soft', cardStyle: 'elevated' },
      },
    };
    const p = parseStyleFile(JSON.stringify(dirty), { now: '2026-12-08T00:00:00.000Z' });
    expect(p.ok).toBe(true);
    const t = p.tokens!;
    expect(t.id).toBe('dashboard-ventas');
    expect(t.palette.series).toHaveLength(6);
    expect(t.typography.headingFamily).toBe('Inter');
    expect(t.typography.kpiSize).toBe(72);
    expect(readabilityIssues(t)).toEqual([]);
    expect(p.warnings.length).toBeGreaterThanOrEqual(6);
    const again = parseStyleFile(serializeStyleFile(t, p.source, p.createdAt));
    expect(again.warnings).toEqual([]);
    expect(again.tokens).toEqual(t);
  });
});

describe('textos de los avisos y reglas exportadas para la skill', () => {
  const sample: StyleIssue[] = [
    { code: 'notJson', detail: { msg: 'x' } }, { code: 'notObject' }, { code: 'noStyle' }, { code: 'missingEssential', path: 'palette.text' },
    { code: 'invalidEssential', path: 'palette.text', detail: { from: 'x' } }, { code: 'codeFence' }, { code: 'notWrapped' },
    { code: 'wrongApp', detail: { app: 'x' } }, { code: 'newerVersion', detail: { version: 2 } },
    { code: 'colorsConverted', detail: { count: 2, list: 'a' } }, { code: 'colorInvalid', path: 'palette.accent', detail: { from: 'x', to: '#fff' } },
    { code: 'seriesFilled', detail: { from: 3, to: 6 } }, { code: 'seriesTrimmed', detail: { from: 9, to: 8 } },
    { code: 'seriesFixed', detail: { invalid: 1, duplicates: 1 } }, { code: 'fontMapped', path: 'typography.headingFamily', detail: { from: 'X', to: 'Inter' } },
    { code: 'clamped', path: 'shape.radius', detail: { from: 1, to: 2 } }, { code: 'badValue', path: 'layout.gap', detail: { from: 'x', to: 8 } },
    { code: 'enumFixed', path: 'shape.shadow', detail: { from: 'x', to: 'soft' } }, { code: 'nameFilled', path: 'name.en' },
    { code: 'nameDerived', detail: { to: 'X' } }, { code: 'descriptionFilled', path: 'description.en' }, { code: 'descriptionDerived' },
    { code: 'truncated', path: 'name', detail: { max: 60 } }, { code: 'idNormalized', detail: { from: 'A', to: 'a' } }, { code: 'idGenerated', detail: { to: 'a' } },
    { code: 'idCollision', detail: { from: 'a', to: 'a-propio' } }, { code: 'contrastFixed', detail: { from: '#aaa', to: '#000', ratio: 2 } },
    { code: 'contrastUnreachable', detail: { ratio: 3 } }, { code: 'mutedFixed', detail: { from: '#aaa', to: '#777' } },
    { code: 'modeFixed', detail: { from: 'dark', to: 'light' } }, { code: 'usesFixed', detail: { from: 'x' } },
    { code: 'sectionMissing', detail: { section: 'shape' } }, { code: 'fieldsDefaulted', path: 'layout', detail: { fields: 'gap' } },
  ];
  it.each(['es', 'en'] as const)('todos los códigos tienen texto en %s, sin llaves sin llenar', (lang) => {
    for (const issue of sample) {
      const txt = describeIssue(issue, lang);
      expect(txt, issue.code).not.toBe(issue.code);
      expect(txt, issue.code).not.toMatch(/\{[a-z]+\}/i);
    }
    expect(describeIssue({ code: 'idCollision', detail: { from: 'a', to: 'a-propio' } }, 'es')).toContain('a-propio');
  });
  it('todos los códigos que puede emitir el validador están en la muestra', () => {
    const src = readFileSync(new URL('../src/export/styleFile.ts', import.meta.url), 'utf8');
    const union = /export type IssueCode =([\s\S]*?);/.exec(src)![1];
    const all = [...union.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(all.sort()).toEqual([...new Set(sample.map((s) => s.code))].sort());
  });
  it('STYLE_SPEC: fuentes permitidas y rangos para la skill', () => {
    expect(STYLE_SPEC.fontNames).toEqual(ALLOWED_FONT_NAMES);
    expect(STYLE_SPEC.series).toEqual({ min: 6, max: 8 });
    expect(STYLE_SPEC.limits['shape.radius']).toEqual([0, 32]);
    expect(STYLE_SPEC.enums.family).toContain('brutalista');
    expect(STYLE_SPEC.essentialColors).toEqual(['background', 'surface', 'text', 'primary']);
  });
});

describe('fuentes permitidas = las empaquetadas', () => {
  it('cada fuente permitida tiene su @fontsource importado (fonts.ts o main.tsx)', () => {
    const src = readFileSync(new URL('../src/styles/fonts.ts', import.meta.url), 'utf8') + readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
    for (const name of ALLOWED_FONT_NAMES) {
      const slug = name.toLowerCase().replace(/\s+/g, '-');
      expect(src.includes(`@fontsource/${slug}/`), name).toBe(true);
    }
  });
  it('los pesos que declara la lista existen como archivos importados', () => {
    const src = readFileSync(new URL('../src/styles/fonts.ts', import.meta.url), 'utf8') + readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
    for (const name of ALLOWED_FONT_NAMES) {
      const slug = name.toLowerCase().replace(/\s+/g, '-');
      const fonts = mapFont(name);
      expect(fonts.exact).toBe(true);
      for (const w of snapWeightList(name)) expect(new RegExp(`@fontsource/${slug}/(latin-)?${w}\\.css`).test(src), `${name} ${w}`).toBe(true);
    }
  });
});

function snapWeightList(name: string): number[] {
  const out = new Set<number>();
  for (let w = 100; w <= 900; w += 100) out.add(snapWeight(name, w));
  return [...out];
}
