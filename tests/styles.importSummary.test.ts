import { describe, it, expect } from 'vitest';
import { countAdjustments, plainSummary } from '../src/styles/importSummary';
import { parseStyleFile } from '../src/export/styleFile';
import type { StyleIssue } from '../src/export/styleFile';

const w = (code: StyleIssue['code'], detail?: StyleIssue['detail']): StyleIssue => ({ code, detail });

describe('resumen en lenguaje llano del informe de importación', () => {
  it('sin ajustes visibles: se importó tal cual (la limpieza del archivo no cuenta)', () => {
    expect(plainSummary([], 'es')).toBe('El estilo se importó tal cual: no hizo falta ajustar nada.');
    expect(plainSummary([w('codeFence'), w('nameFilled'), w('idNormalized')], 'es')).toContain('tal cual');
  });
  it('cuenta colores, letras y medidas', () => {
    const ws = [w('contrastFixed'), w('mutedFixed'), w('colorsConverted', { count: 1 }), w('fontMapped'), w('clamped'), w('badValue')];
    expect(countAdjustments(ws)).toEqual({ colors: 3, fonts: 1, numbers: 2, other: 0 });
    expect(plainSummary(ws, 'es')).toBe('Se ajustó para que se lea bien: 3 colores, 1 tipo de letra y 2 medidas.');
  });
  it('un aviso que agrupa varios colores cuenta todos', () => {
    expect(countAdjustments([w('colorsConverted', { count: 4 }), w('seriesFixed', { invalid: 1, duplicates: 2 })]).colors).toBe(7);
  });
  it('singular y plural, y en inglés', () => {
    expect(plainSummary([w('fontMapped')], 'es')).toBe('Se ajustó para que se lea bien: 1 tipo de letra.');
    expect(plainSummary([w('contrastFixed'), w('contrastFixed')], 'en')).toBe('It was adjusted so it reads well: 2 colors.');
    expect(plainSummary([w('sectionMissing')], 'en')).toBe('It was adjusted so it reads well: 1 more detail.');
  });
  it('con un archivo real con problemas', () => {
    const style = { app: 'meet-my-data-style', version: 1, style: { id: 'x', name: { es: 'X', en: 'X' }, palette: { background: '#ffffff', surface: '#ffffff', text: '#f5f5f5', primary: 'blue', series: ['#111111'] }, typography: { fontFamily: 'Comic Neue' } } };
    const r = parseStyleFile(JSON.stringify(style), 'x.mmstyle');
    expect(r.ok).toBe(true);
    const s = plainSummary(r.warnings, 'es');
    expect(s).toMatch(/color/);
  });
});
