import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FAMILY_ORDER } from '../src/types/style';
import { getStyle, listFamilies, listStyles, listUses, resolveTokens } from '../src/styles/catalog';
import { contrast, isDark, isHex } from '../src/render/color';
import { fontStack } from '../src/styles/fontStack';
import { translate } from '../src/i18n';
import { styles as stylesDict } from '../src/i18n/styles';

const all = listStyles();

describe('catálogo de estilos', () => {
  it('tiene al menos 12 estilos, ids únicos en kebab-case y existe saas-limpio', () => {
    expect(all.length).toBeGreaterThanOrEqual(12);
    const ids = all.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(ids).toContain('saas-limpio');
    expect(getStyle('saas-limpio').id).toBe('saas-limpio');
  });

  it('cubre todas las familias y las lista de suave a crudo', () => {
    for (const f of FAMILY_ORDER) expect(all.some((s) => s.family === f), `falta la familia ${f}`).toBe(true);
    const idx = all.map((s) => FAMILY_ORDER.indexOf(s.family));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(listFamilies()).toEqual(FAMILY_ORDER);
  });

  it('mezcla estilos claros y oscuros y el modo coincide con el fondo', () => {
    expect(all.filter((s) => s.mode === 'light').length).toBeGreaterThanOrEqual(4);
    expect(all.filter((s) => s.mode === 'dark').length).toBeGreaterThanOrEqual(4);
    for (const s of all) expect(isDark(s.palette.background), s.id).toBe(s.mode === 'dark');
  });

  it.each(all.map((s) => [s.id, s] as const))('%s: colores hex válidos y 6+ series', (_id, s) => {
    const { series, ...rest } = s.palette;
    for (const [k, v] of Object.entries(rest)) expect(isHex(v), `${s.id}.${k}=${v}`).toBe(true);
    expect(series.length).toBeGreaterThanOrEqual(6);
    for (const c of series) expect(isHex(c), `${s.id} serie ${c}`).toBe(true);
    expect(new Set(series.map((c) => c.toLowerCase())).size).toBe(series.length);
  });

  it.each(all.map((s) => [s.id, s] as const))('%s: contraste del texto ≥ 4.5:1', (_id, s) => {
    const p = s.palette;
    expect(contrast(p.text, p.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.text, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.text, p.surfaceAlt)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.textMuted, p.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.textMuted, p.surfaceAlt)).toBeGreaterThanOrEqual(3);
    expect(contrast(p.positive, p.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(p.negative, p.surface)).toBeGreaterThanOrEqual(3);
  });

  it.each(all.map((s) => [s.id, s] as const))('%s: tokens completos y razonables', (_id, s) => {
    expect(s.name.es && s.name.en && s.description.es && s.description.en).toBeTruthy();
    expect(s.uses.length).toBeGreaterThan(0);
    expect(s.typography.kpiSize).toBeGreaterThanOrEqual(24);
    expect(s.typography.baseSize).toBeGreaterThanOrEqual(11);
    expect(s.shape.radius).toBeGreaterThanOrEqual(0);
    expect(s.charts.areaOpacity).toBeGreaterThan(0);
    expect(s.charts.areaOpacity).toBeLessThanOrEqual(1);
    expect(s.charts.donutThickness).toBeGreaterThan(0);
    expect(s.charts.donutThickness).toBeLessThan(1);
    expect(s.layout.gap).toBeGreaterThan(0);
  });

  it('los nombres no usan marcas registradas', () => {
    const banned = /power\s*bi|bloomberg|databox|tableau|mentor/i;
    for (const s of all) {
      expect(`${s.name.es} ${s.name.en} ${s.description.es} ${s.description.en}`).not.toMatch(banned);
    }
    const names = all.flatMap((s) => [s.name.es, s.name.en]);
    expect(new Set(names).size).toBe(names.length);
  });

  it('el estilo brutalista usa sombra dura y el terminal usa tipografía monoespaciada', () => {
    expect(all.filter((s) => s.family === 'brutalista').every((s) => s.shape.shadow === 'hard')).toBe(true);
    for (const s of all.filter((x) => x.family === 'terminal')) expect(s.typography.bodyFamily).toMatch(/Mono/);
  });

  it('getStyle devuelve el de por defecto si el id no existe y resolveTokens usa baseStyleId', () => {
    expect(getStyle('no-existe').id).toBe('saas-limpio');
    expect(resolveTokens({ baseStyleId: 'neon-ciano-electrico' }).id).toBe('neon-ciano-electrico');
  });

  it('todos los usos del filtro existen en el diccionario (ES y EN)', () => {
    for (const u of listUses()) {
      expect(translate('es', `use.${u}`)).not.toBe(`use.${u}`);
      expect(translate('en', `use.${u}`)).not.toBe(`use.${u}`);
    }
    for (const f of FAMILY_ORDER) expect(translate('en', `family.${f}`)).not.toBe(`family.${f}`);
  });
});

describe('fuentes empaquetadas', () => {
  const src = readFileSync(new URL('../src/styles/fonts.ts', import.meta.url), 'utf8');
  const pkgs = new Set([...src.matchAll(/@fontsource\/([a-z0-9-]+)\//g)].map((m) => m[1]));
  const slug = (family: string) => family.toLowerCase().replace(/\s+/g, '-');

  it('cada familia que usa un estilo está importada desde @fontsource', () => {
    const fams = new Set(all.flatMap((s) => [s.typography.headingFamily, s.typography.bodyFamily, s.typography.numberFamily]));
    for (const f of fams) expect(pkgs.has(slug(f)), `falta @fontsource/${slug(f)} para ${f}`).toBe(true);
  });

  it('los pesos que usa cada estilo están importados', () => {
    const imported = (family: string, w: number) => new RegExp(`@fontsource/${slug(family)}/latin-${w}\\.css`).test(src);
    for (const s of all) {
      const t = s.typography;
      expect(imported(t.headingFamily, t.headingWeight), `${s.id} títulos ${t.headingFamily} ${t.headingWeight}`).toBe(true);
      expect(imported(t.numberFamily, t.numberWeight), `${s.id} cifras ${t.numberFamily} ${t.numberWeight}`).toBe(true);
      expect(imported(t.bodyFamily, 400), `${s.id} texto ${t.bodyFamily} 400`).toBe(true);
    }
  });

  it('las dependencias @fontsource son OFL y están en package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    for (const p of pkgs) {
      expect(pkg.dependencies[`@fontsource/${p}`], p).toBeTruthy();
      const lic = JSON.parse(readFileSync(new URL(`../node_modules/@fontsource/${p}/package.json`, import.meta.url), 'utf8')).license;
      expect(lic).toBe('OFL-1.1');
    }
  });

  it('fontStack agrega respaldo y entrecomilla nombres con espacios', () => {
    expect(fontStack('IBM Plex Sans')).toMatch(/^"IBM Plex Sans", /);
    expect(fontStack('JetBrains Mono')).toMatch(/monospace$/);
    expect(fontStack('Nunito')).toMatch(/^Nunito, /);
  });
});

describe('diccionario de estilos', () => {
  it('ES y EN tienen exactamente las mismas claves', () => {
    const es = Object.keys(stylesDict.es).sort();
    const en = Object.keys(stylesDict.en).sort();
    expect(en).toEqual(es);
  });
  it('ningún texto está vacío', () => {
    for (const lang of ['es', 'en'] as const) for (const [k, v] of Object.entries(stylesDict[lang])) expect(v.trim(), `${lang}:${k}`).not.toBe('');
  });
  it('las listas de muestra tienen igual número de elementos en ES y EN', () => {
    for (const k of Object.keys(stylesDict.es).filter((x) => /^styles\.sample\.(months|cats|series|cols|names|menu|tabs|funnel|days|pie)$/.test(x))) {
      expect(stylesDict.en[k].split(',').length, k).toBe(stylesDict.es[k].split(',').length);
    }
  });
});
