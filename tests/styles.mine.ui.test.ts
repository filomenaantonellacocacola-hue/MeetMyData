// Textos (ES/EN) y marcado del muestrario "Mis estilos" (sin navegador: renderToStaticMarkup).
import { describe, it, expect, beforeAll } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { translate } from '../src/i18n';
import { styles as dict } from '../src/i18n/styles';
import type { IssueCode } from '../src/export/styleFile';
import type { StyleTokens } from '../src/types/style';

(globalThis as unknown as { window: unknown }).window = {}; // web: sin carpeta compartida
let G: typeof import('../src/styles/StyleGallery');
let US: typeof import('../src/styles/userStyles');
let CAT: typeof import('../src/styles/catalog');
let UI: typeof import('../src/store/ui');
let SF: typeof import('../src/export/styleFile');

beforeAll(async () => {
  G = await import('../src/styles/StyleGallery');
  US = await import('../src/styles/userStyles');
  CAT = await import('../src/styles/catalog');
  UI = await import('../src/store/ui');
  SF = await import('../src/export/styleFile');
});

const own = (id: string): StyleTokens => SF.validateStyleTokens({ ...JSON.parse(JSON.stringify(CAT.listStyles()[0])), id, name: { es: `Mi ${id}`, en: `My ${id}` } }).tokens!;

describe('textos de Mis estilos (ES y EN)', () => {
  const issueCodes: IssueCode[] = [
    'notJson', 'notObject', 'noStyle', 'missingEssential', 'invalidEssential', 'codeFence', 'notWrapped', 'wrongApp', 'newerVersion', 'colorsConverted', 'colorInvalid',
    'seriesFilled', 'seriesTrimmed', 'seriesFixed', 'fontMapped', 'clamped', 'badValue', 'enumFixed', 'nameFilled', 'nameDerived', 'descriptionFilled', 'descriptionDerived',
    'truncated', 'idNormalized', 'idGenerated', 'idCollision', 'contrastFixed', 'contrastUnreachable', 'mutedFixed', 'modeFixed', 'usesFixed', 'sectionMissing', 'fieldsDefaulted',
  ];
  it('ES y EN tienen exactamente las mismas claves nuevas, y ninguna vacía', () => {
    const keysOf = (lang: 'es' | 'en') => Object.keys(dict[lang]).filter((k) => /^(styles\.(mine|offer|embedded|issue)\.|export\.catalog)/.test(k)).sort();
    expect(keysOf('es')).toEqual(keysOf('en'));
    expect(keysOf('es').length).toBeGreaterThanOrEqual(80);
    for (const lang of ['es', 'en'] as const) for (const k of keysOf(lang)) expect(dict[lang][k].trim(), `${lang}:${k}`).not.toBe('');
  });
  it('hay un texto para cada código de aviso', () => {
    for (const c of issueCodes) for (const lang of ['es', 'en'] as const) expect(dict[lang][`styles.issue.${c}`], `${lang}:${c}`).toBeTruthy();
  });
  it('el español y el inglés no son idénticos en los textos de la sección', () => {
    for (const k of ['styles.mine.title', 'styles.mine.import', 'styles.mine.delete', 'styles.offer.title', 'export.catalog']) expect(translate('es', k)).not.toBe(translate('en', k));
  });
  it('el botón y el título dicen lo pedido', () => {
    expect(translate('es', 'styles.mine.title')).toBe('Mis estilos');
    expect(translate('es', 'styles.mine.import')).toBe('Importar estilo (.mmstyle)');
    expect(translate('es', 'styles.mine.badge')).toBe('Mío');
    expect(translate('es', 'styles.mine.export')).toBe('Exportar (.mmstyle)');
    expect(translate('es', 'styles.mine.arrived', { name: 'X' })).toBe('Nuevo estilo: X');
  });
});

describe('muestrario: sección Mis estilos', () => {
  const html = () => renderToStaticMarkup(createElement(G.StyleGallery));

  it('vacía: explica cómo conseguir estilos y muestra el botón Importar', () => {
    UI.useUiStore.setState({ lang: 'es' });
    US.resetUserStylesForTests();
    const h = html();
    expect(h).toContain('data-section="mine"');
    expect(h).toContain('Mis estilos');
    expect(h).toContain('Importar estilo (.mmstyle)');
    expect(h).toContain('data-action="import-style"');
    expect(h).toContain('Aún no tienes estilos propios');
    expect(h).not.toContain('data-own="mine"');
  });

  it('estilos incrustados del proyecto que no están en Mis estilos: tarjeta "Del proyecto" con Agregar', () => {
    US.resetUserStylesForTests();
    CAT.setExtraStyles('doc', [own('del-proyecto')]);
    const h = html();
    expect(h).toContain('data-section="project"');
    expect(h).toContain('data-own="project"');
    expect(h).toContain('Del proyecto');
    expect(h).toContain('Agregar a Mis estilos');
    expect(h).not.toContain('data-action="delete-style"');
    CAT.setExtraStyles('doc', []);
  });

  // Tarjetas propias, idioma e informes dependen del estado de zustand, que renderToStaticMarkup no ve
  // (usa el estado inicial): se validan con clics reales en las corridas CDP (notas/pruebas/T13).
});

describe('textos de los avisos de validación', () => {
  it('describeIssue rellena las variables en ES y EN', () => {
    expect(SF.describeIssue({ code: 'seriesFilled', detail: { from: 3, to: 6 } }, 'es')).toContain('tenía 3 colores');
    expect(SF.describeIssue({ code: 'seriesFilled', detail: { from: 3, to: 6 } }, 'en')).toContain('had 3 colors');
    expect(SF.describeIssue({ code: 'missingEssential', path: 'palette.primary' }, 'es')).toBe('Falta un color esencial: palette.primary.');
    expect(SF.describeIssue({ code: 'missingEssential', path: 'palette.primary' }, 'en')).toBe('An essential color is missing: palette.primary.');
  });
});
