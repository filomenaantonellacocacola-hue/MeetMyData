// Archivo de estilo propio (.mmstyle): validación TOLERANTE, normalización, lectura y escritura.
//
// Los estilos los crea una skill de IA a partir de capturas, así que esto no solo rechaza: corrige
// (colores rgb()/nombres → hex, series que faltan, fuentes desconocidas → la empaquetada más parecida,
// números fuera de rango, id repetido con el catálogo, texto sin contraste, falta un idioma…) y cuenta
// qué cambió en `warnings`. Solo es error (`errors`) cuando falta lo esencial: palette.background,
// surface, text y primary.
//
// PURO: sin DOM, React, zustand ni localStorage. Lo reutiliza el servidor MCP (T15).
import type { Lang, MMDStyleFile } from '../types/document';
import { FAMILY_ORDER, type StyleFamily, type StyleTokens, type StyleUse } from '../types/style';
import { contrast, isDark, mix as mixColor } from '../render/color';
import { MIN_CONTRAST, MIN_CONTRAST_MUTED, cardFillSolid } from '../styles/contrast';
import { CATALOG_IDS, CATALOG_STYLES, FALLBACK_STYLE_ID } from '../styles/catalogData';
import { hexToHsl, hslToHex, hueDistance, parseColor } from '../styles/colorParse';
import { ALLOWED_FONTS, ALLOWED_FONT_NAMES, mapFont, snapWeight } from '../styles/fontList';
import { styles as i18nStyles } from '../i18n/styles';

// ---------------------------------------------------------------------------------------------
// Lo que la skill necesita saber (exportado)
// ---------------------------------------------------------------------------------------------
export const STYLE_FAMILIES: StyleFamily[] = [...FAMILY_ORDER];
export const STYLE_USES: StyleUse[] = ['ejecutivo', 'finanzas', 'ventas', 'marketing', 'rh', 'operaciones', 'proyectos', 'producto', 'trading'];
export const STYLE_MODES = ['light', 'dark'] as const;
export const STYLE_SHADOWS = ['none', 'soft', 'medium', 'hard'] as const;
export const STYLE_CARD_STYLES = ['flat', 'outlined', 'elevated', 'glass', 'filled'] as const;
export const STYLE_DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
export const STYLE_CURVES = ['linear', 'smooth', 'step'] as const;
export const STYLE_GRID_LINES = ['none', 'horizontal', 'both'] as const;

export const SERIES_MIN = 6;
export const SERIES_MAX = 8;
/** Colores sin los que no se puede cargar el estilo. */
export const ESSENTIAL_COLORS = ['background', 'surface', 'text', 'primary'] as const;

/** [mínimo, máximo] de cada número. Fuera de rango se ajusta (con aviso). */
export const STYLE_LIMITS = {
  'typography.headingWeight': [400, 900],
  'typography.numberWeight': [400, 900],
  'typography.baseSize': [11, 18],
  'typography.kpiSize': [22, 72],
  'typography.letterSpacing': [0, 3],
  'shape.radius': [0, 32],
  'shape.borderWidth': [0, 6],
  'layout.gap': [4, 32],
  'layout.padding': [4, 36],
  'charts.lineWidth': [1, 6],
  'charts.barRadius': [0, 16],
  'charts.areaOpacity': [0.05, 0.8],
  'charts.donutThickness': [0.15, 0.7],
} as const satisfies Record<string, readonly [number, number]>;

export const STYLE_NAME_MAX = 60;
export const STYLE_DESCRIPTION_MAX = 300;
export const STYLE_ID_MAX = 60;
export { MIN_CONTRAST, MIN_CONTRAST_MUTED };

/** Resumen de las reglas, listo para dárselo a la skill (list_styles / create_style). */
export const STYLE_SPEC = {
  essentialColors: ESSENTIAL_COLORS,
  colorFormats: 'hex (#rgb, #rrggbb), rgb(), hsl() o nombres CSS comunes; se guardan como #rrggbb',
  series: { min: SERIES_MIN, max: SERIES_MAX },
  fonts: ALLOWED_FONTS,
  fontNames: ALLOWED_FONT_NAMES,
  limits: STYLE_LIMITS,
  enums: {
    family: STYLE_FAMILIES,
    uses: STYLE_USES,
    mode: STYLE_MODES,
    shadow: STYLE_SHADOWS,
    cardStyle: STYLE_CARD_STYLES,
    density: STYLE_DENSITIES,
    curve: STYLE_CURVES,
    gridLines: STYLE_GRID_LINES,
  },
  contrast: { text: MIN_CONTRAST, textMuted: MIN_CONTRAST_MUTED },
  idRule: 'kebab-case (a-z, 0-9 y guiones); si choca con un estilo de fábrica se renombra a <id>-propio',
  nameRule: { es: 'texto corto', en: 'short text', max: STYLE_NAME_MAX },
} as const;

// ---------------------------------------------------------------------------------------------
// Avisos y errores (estructurados: el texto sale de i18n con describeIssue)
// ---------------------------------------------------------------------------------------------
export type IssueCode =
  // errores
  | 'notJson' | 'notObject' | 'noStyle' | 'missingEssential' | 'invalidEssential'
  // avisos
  | 'codeFence' | 'notWrapped' | 'wrongApp' | 'newerVersion'
  | 'colorsConverted' | 'colorInvalid'
  | 'seriesFilled' | 'seriesTrimmed' | 'seriesFixed'
  | 'fontMapped' | 'clamped' | 'badValue' | 'enumFixed'
  | 'nameFilled' | 'nameDerived' | 'descriptionFilled' | 'descriptionDerived' | 'truncated'
  | 'idNormalized' | 'idGenerated' | 'idCollision'
  | 'contrastFixed' | 'contrastUnreachable' | 'mutedFixed'
  | 'modeFixed' | 'usesFixed'
  | 'sectionMissing' | 'fieldsDefaulted';

export interface StyleIssue {
  code: IssueCode;
  /** Campo afectado, p. ej. "palette.text". */
  path?: string;
  detail?: Record<string, string | number>;
}

export interface ValidateOptions {
  /** Ids que un estilo propio no puede usar además de los de fábrica (p. ej. otros estilos propios). */
  reservedIds?: Iterable<string>;
  /** Si es true, el id repetido con el catálogo NO se renombra (solo para validar estilos de fábrica). */
  allowCatalogId?: boolean;
}

export interface ValidationResult {
  ok: boolean;
  /** Tokens normalizados (null si hay errores). */
  tokens: StyleTokens | null;
  warnings: StyleIssue[];
  errors: StyleIssue[];
}

/** Texto de un aviso/error en el idioma pedido. */
export function describeIssue(issue: StyleIssue, lang: Lang): string {
  let text = i18nStyles[lang][`styles.issue.${issue.code}`] ?? i18nStyles.es[`styles.issue.${issue.code}`] ?? issue.code;
  const vars: Record<string, string | number> = { path: issue.path ?? '', ...(issue.detail ?? {}) };
  for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

// ---------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const squash = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Id en kebab-case: minúsculas, sin acentos, solo a-z, 0-9 y guiones. */
export function toKebabId(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, STYLE_ID_MAX)
    .replace(/-+$/g, '');
}

function enumPick<T extends string>(raw: unknown, allowed: readonly T[], synonyms: Record<string, T> = {}): T | null {
  if (typeof raw !== 'string') return null;
  const k = raw.trim().toLowerCase();
  if ((allowed as readonly string[]).includes(k)) return k as T;
  const sq = squash(raw);
  const hit = allowed.find((a) => squash(a) === sq);
  if (hit) return hit;
  return synonyms[sq] ?? synonyms[k] ?? null;
}

const FAMILY_SYN: Record<string, StyleFamily> = {
  soft: 'suave', pastel: 'suave', corporate: 'corporativo', business: 'corporativo', professional: 'corporativo', clean: 'saas', modern: 'saas',
  minimalist: 'minimal', magazine: 'editorial', dark: 'oscuro', night: 'oscuro', neonlight: 'neon', cyberpunk: 'neon', bloomberg: 'terminal', mono: 'terminal',
  brutalist: 'brutalista', brutalism: 'brutalista', raw: 'brutalista',
};
const MODE_SYN: Record<string, 'light' | 'dark'> = { claro: 'light', oscuro: 'dark', day: 'light', night: 'dark' };
const USE_SYN: Record<string, StyleUse> = {
  executive: 'ejecutivo', finance: 'finanzas', financial: 'finanzas', sales: 'ventas', hr: 'rh', humanresources: 'rh', recursoshumanos: 'rh',
  operations: 'operaciones', ops: 'operaciones', projects: 'proyectos', project: 'proyectos', product: 'producto', trading: 'trading', bolsa: 'trading',
};
const SHADOW_SYN: Record<string, (typeof STYLE_SHADOWS)[number]> = { small: 'soft', subtle: 'soft', light: 'soft', sm: 'soft', md: 'medium', large: 'medium', lg: 'medium', strong: 'hard', solid: 'hard', offset: 'hard', ninguna: 'none', suave: 'soft', media: 'medium', dura: 'hard' };
const CARD_SYN: Record<string, (typeof STYLE_CARD_STYLES)[number]> = { border: 'outlined', bordered: 'outlined', stroke: 'outlined', shadow: 'elevated', raised: 'elevated', frosted: 'glass', translucent: 'glass', solid: 'filled', plana: 'flat', plano: 'flat' };
const DENSITY_SYN: Record<string, (typeof STYLE_DENSITIES)[number]> = { dense: 'compact', tight: 'compact', normal: 'comfortable', medium: 'comfortable', default: 'comfortable', roomy: 'spacious', airy: 'spacious', loose: 'spacious', compacta: 'compact', comoda: 'comfortable', amplia: 'spacious' };
const CURVE_SYN: Record<string, (typeof STYLE_CURVES)[number]> = { straight: 'linear', curved: 'smooth', spline: 'smooth', monotone: 'smooth', stepped: 'step', stepafter: 'step' };
const GRID_SYN: Record<string, (typeof STYLE_GRID_LINES)[number]> = { grid: 'both', vertical: 'both', full: 'both', all: 'both', x: 'horizontal', y: 'horizontal', off: 'none', no: 'none', false: 'none' };

/** Estilo de fábrica más parecido en familia y modo: de ahí salen los valores que falten. */
function templateFor(family: StyleFamily | null, mode: 'light' | 'dark'): StyleTokens {
  return (
    (family && CATALOG_STYLES.find((s) => s.family === family && s.mode === mode)) ||
    CATALOG_STYLES.find((s) => s.mode === mode && s.id === FALLBACK_STYLE_ID) ||
    CATALOG_STYLES.find((s) => s.mode === mode) ||
    CATALOG_STYLES.find((s) => s.id === FALLBACK_STYLE_ID) ||
    CATALOG_STYLES[0]
  );
}

const minContrastOf = (c: string, targets: string[]) => Math.min(...targets.map((t) => contrast(c, t)));

/** Acerca `color` (mismo tono) a negro o blanco hasta que contraste `min` contra todos los fondos. */
function ensureContrast(color: string, targets: string[], min: number): { color: string; changed: boolean; reached: boolean } {
  if (minContrastOf(color, targets) >= min) return { color, changed: false, reached: true };
  const toBlack = minContrastOf('#000000', targets);
  const toWhite = minContrastOf('#ffffff', targets);
  const dark = toBlack >= toWhite;
  const extreme = dark ? 0 : 1;
  const [h, s, l] = hexToHsl(color);
  for (let i = 1; i <= 50; i++) {
    const c = hslToHex(h, s, l + (extreme - l) * (i / 50));
    if (minContrastOf(c, targets) >= min) return { color: c, changed: true, reached: true };
  }
  const best = dark ? '#000000' : '#ffffff';
  return { color: best, changed: best !== color, reached: minContrastOf(best, targets) >= min };
}

/** Completa la lista de series hasta `target` colores con tonos repartidos de forma armónica. */
function completeSeries(existing: string[], primary: string, accent: string, surface: string, mode: 'light' | 'dark', target: number): string[] {
  const out = [...existing];
  if (out.length === 0) {
    out.push(primary);
    if (accent !== primary) out.push(accent);
  }
  const hsl = out.map(hexToHsl);
  const chroma = hsl.filter((x) => x[1] > 0.15);
  const avg = (xs: number[], d: number) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : d);
  const sat = clamp(avg(chroma.map((x) => x[1]), 0.6), 0.4, 0.85);
  const lig = mode === 'dark' ? clamp(avg(chroma.map((x) => x[2]), 0.6), 0.5, 0.72) : clamp(avg(chroma.map((x) => x[2]), 0.5), 0.38, 0.6);
  const baseHue = (chroma[0] ?? hsl[0])[0];
  while (out.length < target) {
    const refs = (hsl.filter((x) => x[1] > 0.15).length ? hsl.filter((x) => x[1] > 0.15) : hsl).map((x) => x[0]);
    let bestH = baseHue;
    let bestD = -1;
    for (let k = 1; k <= 24; k++) {
      const h = (baseHue + k * 15) % 360;
      const d = Math.min(...refs.map((r) => hueDistance(h, r)));
      if (d > bestD + 0.001) {
        bestD = d;
        bestH = h;
      }
    }
    let c = hslToHex(bestH, sat, lig);
    // que se vea sobre la tarjeta (≥ 2:1) sin salirse del tono
    for (let i = 0; i < 12 && contrast(c, surface) < 2; i++) c = hslToHex(bestH, sat, lig + (mode === 'dark' ? 1 : -1) * 0.03 * (i + 1));
    out.push(c);
    hsl.push(hexToHsl(c));
  }
  return out;
}

const hashHex = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(6, '0').slice(0, 6);
};

const cleanText = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

// ---------------------------------------------------------------------------------------------
// validateStyleTokens
// ---------------------------------------------------------------------------------------------
export function validateStyleTokens(raw: unknown, opts: ValidateOptions = {}): ValidationResult {
  const warnings: StyleIssue[] = [];
  const errors: StyleIssue[] = [];
  const warn = (code: IssueCode, path?: string, detail?: Record<string, string | number>) => warnings.push({ code, path, detail });
  const fail = (): ValidationResult => ({ ok: false, tokens: null, warnings, errors });

  if (!isObj(raw)) {
    errors.push({ code: 'notObject' });
    return fail();
  }
  const rawPalette = isObj(raw.palette) ? raw.palette : {};
  const converted: string[] = [];

  // ---- colores esenciales (sin ellos no hay estilo)
  const essential: Record<string, string> = {};
  for (const k of ESSENTIAL_COLORS) {
    const v = rawPalette[k];
    if (v === undefined || v === null || v === '') {
      errors.push({ code: 'missingEssential', path: `palette.${k}` });
      continue;
    }
    const pc = parseColor(v);
    if (!pc) {
      errors.push({ code: 'invalidEssential', path: `palette.${k}`, detail: { from: String(v).slice(0, 40) } });
      continue;
    }
    if (pc.converted || pc.alpha < 1) converted.push(`palette.${k}: ${String(v).trim()} → ${pc.hex}`);
    essential[k] = pc.hex;
  }
  if (errors.length) return fail();

  // ---- modo y familia
  const bg = essential.background;
  const lum = isDark(bg) ? 'dark' : 'light';
  const declaredMode = enumPick(raw.mode, STYLE_MODES, MODE_SYN);
  let mode: 'light' | 'dark' = declaredMode ?? lum;
  const bgL = hexToHsl(bg)[2];
  if (declaredMode && ((declaredMode === 'dark' && bgL > 0.62) || (declaredMode === 'light' && bgL < 0.3))) {
    mode = lum;
    warn('modeFixed', 'mode', { from: declaredMode, to: mode });
  }
  const topMissing: string[] = [];
  if (raw.mode === undefined || raw.mode === null) topMissing.push('mode');
  else if (!declaredMode) warn('enumFixed', 'mode', { from: String(raw.mode).slice(0, 30), to: mode });

  let family = enumPick(raw.family, STYLE_FAMILIES, FAMILY_SYN);
  if (!family) {
    family = mode === 'dark' ? 'oscuro' : 'corporativo';
    if (raw.family === undefined || raw.family === null) topMissing.push('family');
    else warn('enumFixed', 'family', { from: String(raw.family).slice(0, 30), to: family });
  }
  const tpl = templateFor(family, mode);

  // ---- paleta (opcionales)
  const optColor = (key: string, fallback: () => string): string => {
    const v = rawPalette[key];
    if (v === undefined || v === null || v === '') {
      palMissing.push(key);
      return fallback();
    }
    const pc = parseColor(v);
    if (!pc) {
      const to = fallback();
      warn('colorInvalid', `palette.${key}`, { from: String(v).slice(0, 40), to });
      return to;
    }
    if (pc.converted || pc.alpha < 1) converted.push(`palette.${key}: ${String(v).trim()} → ${pc.hex}`);
    return pc.hex;
  };
  const palMissing: string[] = [];
  const { surface, text, primary } = essential;
  const surfaceAlt = optColor('surfaceAlt', () => mixColor(surface, text, mode === 'dark' ? 0.1 : 0.05));
  const border = optColor('border', () => mixColor(surface, text, mode === 'dark' ? 0.2 : 0.14));
  let textMuted = optColor('textMuted', () => mixColor(text, surface, 0.4));
  // series primero: el acento puede salir de ahí
  const rawSeries: unknown[] = Array.isArray(rawPalette.series)
    ? rawPalette.series
    : typeof rawPalette.series === 'string'
      ? rawPalette.series.split(/;|,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean)
      : [];
  const seriesIn: string[] = [];
  let seriesBad = 0;
  let seriesDup = 0;
  rawSeries.forEach((v, i) => {
    const pc = parseColor(v);
    if (!pc) {
      seriesBad++;
      return;
    }
    if (seriesIn.includes(pc.hex)) {
      seriesDup++;
      return;
    }
    if (pc.converted || pc.alpha < 1) converted.push(`palette.series[${i}]: ${String(v).trim()} → ${pc.hex}`);
    seriesIn.push(pc.hex);
  });
  const accent = optColor('accent', () => seriesIn.find((c) => c !== primary) ?? hslToHex(hexToHsl(primary)[0] + 40, Math.max(0.45, hexToHsl(primary)[1]), hexToHsl(primary)[2]));
  const positive = optColor('positive', () => (mode === 'dark' ? '#4ade80' : '#15803d'));
  const negative = optColor('negative', () => (mode === 'dark' ? '#f87171' : '#b91c1c'));
  const warning = optColor('warning', () => (mode === 'dark' ? '#fbbf24' : '#b45309'));

  let series = seriesIn;
  if (seriesBad || seriesDup) warn('seriesFixed', 'palette.series', { invalid: seriesBad, duplicates: seriesDup });
  if (series.length > SERIES_MAX) {
    warn('seriesTrimmed', 'palette.series', { from: series.length, to: SERIES_MAX });
    series = series.slice(0, SERIES_MAX);
  } else if (series.length < SERIES_MIN) {
    warn('seriesFilled', 'palette.series', { from: series.length, to: SERIES_MIN });
    series = completeSeries(series, primary, accent, surface, mode, SERIES_MIN);
  }
  if (converted.length) warn('colorsConverted', undefined, { count: converted.length, list: converted.slice(0, 6).join('; ') + (converted.length > 6 ? '…' : '') });
  if (palMissing.length) warn('fieldsDefaulted', 'palette', { fields: palMissing.join(', ') });

  // ---- tipografía
  const rt = isObj(raw.typography) ? raw.typography : null;
  if (!rt) warn('sectionMissing', 'typography', { section: 'typography' });
  const tMissing: string[] = [];
  const font = (key: 'headingFamily' | 'bodyFamily' | 'numberFamily', fallback: string): string => {
    const v = rt?.[key];
    if (typeof v !== 'string' || !v.trim()) {
      tMissing.push(key);
      return fallback;
    }
    const m = mapFont(v);
    if (squash(m.name) !== squash(v.trim())) warn('fontMapped', `typography.${key}`, { from: v.trim().slice(0, 50), to: m.name });
    return m.name;
  };
  const rawBodyOk = typeof rt?.bodyFamily === 'string' && !!String(rt.bodyFamily).trim();
  const bodyFamily = font('bodyFamily', tpl.typography.bodyFamily);
  const headingFamily = font('headingFamily', rawBodyOk ? bodyFamily : tpl.typography.headingFamily);
  const numberFamily = font('numberFamily', rawBodyOk ? bodyFamily : tpl.typography.numberFamily);
  const num = (src: Record<string, unknown> | null, section: string, key: string, def: number, missing: string[], integer = false): number => {
    const path = `${section}.${key}`;
    const range = (STYLE_LIMITS as Record<string, readonly [number, number]>)[path];
    const v = src?.[key];
    if (v === undefined || v === null || v === '') {
      missing.push(key);
      return def;
    }
    const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
    if (!Number.isFinite(n)) {
      warn('badValue', path, { from: String(v).slice(0, 30), to: def });
      return def;
    }
    const c = clamp(n, range[0], range[1]);
    if (c !== n) warn('clamped', path, { from: round2(n), to: c });
    return integer ? Math.round(c) : round2(c);
  };
  const headingWeight = snapWeight(headingFamily, num(rt, 'typography', 'headingWeight', tpl.typography.headingWeight, tMissing, true));
  const numberWeight = snapWeight(numberFamily, num(rt, 'typography', 'numberWeight', tpl.typography.numberWeight, tMissing, true));
  const baseSize = num(rt, 'typography', 'baseSize', tpl.typography.baseSize, tMissing);
  const kpiSize = num(rt, 'typography', 'kpiSize', tpl.typography.kpiSize, tMissing);
  const letterSpacing = num(rt, 'typography', 'letterSpacing', tpl.typography.letterSpacing, tMissing);
  let uppercaseLabels = tpl.typography.uppercaseLabels;
  const up = rt?.uppercaseLabels;
  if (typeof up === 'boolean') uppercaseLabels = up;
  else if (typeof up === 'string' && /^(true|yes|si|sí|1)$/i.test(up.trim())) uppercaseLabels = true;
  else if (typeof up === 'string' && /^(false|no|0)$/i.test(up.trim())) uppercaseLabels = false;
  else if (up === 1) uppercaseLabels = true;
  else if (up === 0) uppercaseLabels = false;
  else tMissing.push('uppercaseLabels');
  if (rt && tMissing.length) warn('fieldsDefaulted', 'typography', { fields: tMissing.join(', ') });

  // ---- forma, espaciado, gráficas
  const enumField = <T extends string>(src: Record<string, unknown> | null, section: string, key: string, allowed: readonly T[], syn: Record<string, T>, def: T, missing: string[]): T => {
    const v = src?.[key];
    if (v === undefined || v === null || v === '') {
      missing.push(key);
      return def;
    }
    const pick = enumPick(v, allowed, syn);
    if (!pick) {
      warn('enumFixed', `${section}.${key}`, { from: String(v).slice(0, 30), to: def });
      return def;
    }
    return pick;
  };
  const rs = isObj(raw.shape) ? raw.shape : null;
  if (!rs) warn('sectionMissing', 'shape', { section: 'shape' });
  const sMissing: string[] = [];
  const shape = {
    radius: num(rs, 'shape', 'radius', tpl.shape.radius, sMissing),
    borderWidth: num(rs, 'shape', 'borderWidth', tpl.shape.borderWidth, sMissing),
    shadow: enumField(rs, 'shape', 'shadow', STYLE_SHADOWS, SHADOW_SYN, tpl.shape.shadow, sMissing),
    cardStyle: enumField(rs, 'shape', 'cardStyle', STYLE_CARD_STYLES, CARD_SYN, tpl.shape.cardStyle, sMissing),
  };
  if (rs && sMissing.length) warn('fieldsDefaulted', 'shape', { fields: sMissing.join(', ') });

  const rl = isObj(raw.layout) ? raw.layout : null;
  if (!rl) warn('sectionMissing', 'layout', { section: 'layout' });
  const lMissing: string[] = [];
  const layout = {
    density: enumField(rl, 'layout', 'density', STYLE_DENSITIES, DENSITY_SYN, tpl.layout.density, lMissing),
    gap: num(rl, 'layout', 'gap', tpl.layout.gap, lMissing),
    padding: num(rl, 'layout', 'padding', tpl.layout.padding, lMissing),
  };
  if (rl && lMissing.length) warn('fieldsDefaulted', 'layout', { fields: lMissing.join(', ') });

  const rc = isObj(raw.charts) ? raw.charts : null;
  if (!rc) warn('sectionMissing', 'charts', { section: 'charts' });
  const cMissing: string[] = [];
  const charts = {
    lineWidth: num(rc, 'charts', 'lineWidth', tpl.charts.lineWidth, cMissing),
    curve: enumField(rc, 'charts', 'curve', STYLE_CURVES, CURVE_SYN, tpl.charts.curve, cMissing),
    gridLines: enumField(rc, 'charts', 'gridLines', STYLE_GRID_LINES, GRID_SYN, tpl.charts.gridLines, cMissing),
    barRadius: num(rc, 'charts', 'barRadius', tpl.charts.barRadius, cMissing),
    areaOpacity: num(rc, 'charts', 'areaOpacity', tpl.charts.areaOpacity, cMissing),
    donutThickness: num(rc, 'charts', 'donutThickness', tpl.charts.donutThickness, cMissing),
  };
  if (rc && cMissing.length) warn('fieldsDefaulted', 'charts', { fields: cMissing.join(', ') });

  // ---- contraste (texto sobre fondo, superficie y tarjeta; texto secundario ≥ 3:1)
  const draft: StyleTokens = {
    id: 'x', name: { es: 'x', en: 'x' }, family, description: { es: '', en: '' }, uses: ['ejecutivo'], mode,
    palette: { background: bg, surface, surfaceAlt, border, text, textMuted, primary, accent, positive, negative, warning, series },
    typography: { headingFamily, bodyFamily, numberFamily, headingWeight, numberWeight, baseSize, kpiSize, uppercaseLabels, letterSpacing },
    shape, layout, charts,
  };
  const card = cardFillSolid(draft);
  const bgs = [...new Set([bg, surface, card, surfaceAlt])];
  let finalText = text;
  const fixed = ensureContrast(text, bgs, MIN_CONTRAST);
  if (fixed.changed) {
    warn('contrastFixed', 'palette.text', { from: text, to: fixed.color, ratio: round2(minContrastOf(text, bgs)) });
    finalText = fixed.color;
  }
  if (!fixed.reached) warn('contrastUnreachable', 'palette.text', { ratio: round2(minContrastOf(finalText, bgs)) });
  const mutedTargets = [...new Set([surface, card, bg])];
  const fm = ensureContrast(textMuted, mutedTargets, MIN_CONTRAST_MUTED);
  if (fm.changed) {
    warn('mutedFixed', 'palette.textMuted', { from: textMuted, to: fm.color });
    textMuted = fm.color;
  }
  draft.palette.text = finalText;
  draft.palette.textMuted = textMuted;

  // ---- nombre, descripción, usos, id
  const loc = (v: unknown, path: string, max: number): { es: string; en: string } | null => {
    let es = '';
    let en = '';
    if (typeof v === 'string') {
      es = en = cleanText(v);
      if (es) warn(path === 'name' ? 'nameFilled' : 'descriptionFilled', path, { from: 'es/en' });
    } else if (isObj(v)) {
      es = cleanText(v.es);
      en = cleanText(v.en);
      if (es && !en) {
        en = es;
        warn(path === 'name' ? 'nameFilled' : 'descriptionFilled', `${path}.en`, { from: 'es' });
      } else if (en && !es) {
        es = en;
        warn(path === 'name' ? 'nameFilled' : 'descriptionFilled', `${path}.es`, { from: 'en' });
      }
    }
    if (!es && !en) return null;
    if (es.length > max || en.length > max) {
      warn('truncated', path, { max });
      es = es.slice(0, max).trim();
      en = en.slice(0, max).trim();
    }
    return { es, en };
  };
  const idRaw = typeof raw.id === 'string' ? raw.id : '';
  const name0 = loc(raw.name, 'name', STYLE_NAME_MAX);
  let id = toKebabId(idRaw);
  if (id && id !== idRaw) warn('idNormalized', 'id', { from: idRaw.slice(0, 60), to: id });
  const titleOf = (s: string) => s.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  if (!id) {
    id = toKebabId(name0?.en || name0?.es || '') || `estilo-${hashHex(`${bg}${surface}${primary}`)}`;
    warn('idGenerated', 'id', { to: id });
  }
  const name = name0 ?? { es: titleOf(id).slice(0, STYLE_NAME_MAX), en: titleOf(id).slice(0, STYLE_NAME_MAX) };
  if (!name0) warn('nameDerived', 'name', { to: name.en });
  const desc0 = loc(raw.description, 'description', STYLE_DESCRIPTION_MAX);
  const description =
    desc0 ?? {
      es: `Estilo propio ${mode === 'dark' ? 'oscuro' : 'claro'} (${family}).`,
      en: `Custom ${mode === 'dark' ? 'dark' : 'light'} style (${family}).`,
    };
  if (!desc0) warn('descriptionDerived', 'description');

  const reserved = new Set<string>(opts.allowCatalogId ? [] : CATALOG_IDS);
  for (const r of opts.reservedIds ?? []) reserved.add(r);
  if (reserved.has(id)) {
    const from = id;
    let cand = `${id}-propio`.slice(0, STYLE_ID_MAX + 7);
    for (let n = 2; reserved.has(cand); n++) cand = `${id}-propio-${n}`;
    id = cand;
    warn('idCollision', 'id', { from, to: id });
  }

  let uses: StyleUse[] = [];
  const usesIn = Array.isArray(raw.uses) ? raw.uses : typeof raw.uses === 'string' ? raw.uses.split(/[,;]+/) : null;
  if (usesIn) {
    const bad: string[] = [];
    for (const u of usesIn) {
      const p = enumPick(typeof u === 'string' ? u.trim() : u, STYLE_USES, USE_SYN);
      if (p) {
        if (!uses.includes(p)) uses.push(p);
      } else bad.push(String(u).slice(0, 20));
    }
    if (bad.length) warn('usesFixed', 'uses', { from: bad.join(', ') });
  } else topMissing.push('uses');
  if (!uses.length) uses = ['ejecutivo'];
  if (topMissing.length) warn('fieldsDefaulted', 'style', { fields: topMissing.join(', ') });

  const tokens: StyleTokens = {
    id,
    name,
    family,
    description,
    uses,
    mode,
    ...(typeof raw.inspiredBy === 'string' && raw.inspiredBy.trim() ? { inspiredBy: raw.inspiredBy.trim().slice(0, 200) } : {}),
    palette: draft.palette,
    typography: draft.typography,
    shape,
    layout,
    charts,
  };
  return { ok: true, tokens, warnings, errors };
}

// ---------------------------------------------------------------------------------------------
// Archivo .mmstyle
// ---------------------------------------------------------------------------------------------
export interface ParsedStyleFile extends ValidationResult {
  /** El archivo normalizado, listo para guardar (null si hay errores). */
  file: MMDStyleFile | null;
  source?: string;
  createdAt?: string;
}

export interface ParseOptions extends ValidateOptions {
  /** Fecha por defecto (ISO) si el archivo no trae `createdAt`. */
  now?: string;
}

/** Texto de un .mmstyle. `createdAt` y `source` son opcionales. */
export function serializeStyleFile(tokens: StyleTokens, source?: string, createdAt?: string): string {
  const file: MMDStyleFile = {
    app: 'meet-my-data-style',
    version: 1,
    style: tokens,
    ...(source && source.trim() ? { source: source.trim().slice(0, 200) } : {}),
    createdAt: createdAt ?? new Date().toISOString(),
  };
  return JSON.stringify(file, null, 2) + '\n';
}

/** Nombre de archivo de un estilo propio: "<id>.mmstyle". */
export const styleFileName = (tokens: Pick<StyleTokens, 'id'>): string => `${tokens.id}.mmstyle`;

/** Lee un .mmstyle (o, con aviso, los tokens sueltos / dentro de un bloque ```json) y lo valida. */
export function parseStyleFile(text: string, opts: ParseOptions = {}): ParsedStyleFile {
  const warnings: StyleIssue[] = [];
  const out = (errors: StyleIssue[]): ParsedStyleFile => ({ ok: false, tokens: null, warnings, errors, file: null });
  let src = String(text ?? '').replace(/^\uFEFF/, '').trim();
  const fence = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n```\s*$/.exec(src);
  if (fence) {
    src = fence[1].trim();
    warnings.push({ code: 'codeFence' });
  }
  let data: unknown;
  try {
    data = JSON.parse(src);
  } catch (e) {
    return out([{ code: 'notJson', detail: { msg: e instanceof Error ? e.message.slice(0, 80) : '' } }]);
  }
  if (!isObj(data)) return out([{ code: 'notObject' }]);
  let rawStyle: unknown;
  let source: string | undefined;
  let createdAt: string | undefined;
  if (data.app === 'meet-my-data-style' || isObj(data.style)) {
    if (data.app !== 'meet-my-data-style') warnings.push({ code: 'wrongApp', detail: { app: String(data.app ?? '').slice(0, 30) } });
    if (typeof data.version === 'number' && data.version > 1) warnings.push({ code: 'newerVersion', detail: { version: data.version } });
    rawStyle = data.style;
    if (typeof data.source === 'string' && data.source.trim()) source = data.source.trim().slice(0, 200);
    if (typeof data.createdAt === 'string' && !Number.isNaN(Date.parse(data.createdAt))) createdAt = data.createdAt;
  } else if (isObj(data.palette)) {
    warnings.push({ code: 'notWrapped' });
    rawStyle = data;
  } else {
    return out([{ code: 'noStyle' }]);
  }
  const v = validateStyleTokens(rawStyle, opts);
  const allWarnings = [...warnings, ...v.warnings];
  if (!v.ok || !v.tokens) return { ok: false, tokens: null, warnings: allWarnings, errors: v.errors, file: null };
  const stamp = createdAt ?? opts.now ?? new Date().toISOString();
  const file: MMDStyleFile = { app: 'meet-my-data-style', version: 1, style: v.tokens, ...(source ? { source } : {}), createdAt: stamp };
  return { ok: true, tokens: v.tokens, warnings: allWarnings, errors: [], file, source, createdAt: stamp };
}
