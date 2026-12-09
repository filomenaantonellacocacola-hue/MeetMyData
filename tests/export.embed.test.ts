// Estilos incrustados al abrir un .mmd (reconcileEmbeddedStyles) — todo puro.
import { describe, it, expect } from 'vitest';
import { listStyles } from '../src/styles/catalog';
import { validateStyleTokens } from '../src/export/styleFile';
import { reconcileEmbeddedStyles, renameInSelection, selectionStyleIds } from '../src/export/embedStyles';
import { createEmptyDocument } from '../src/store/doc';
import type { MMDDocument, StyleSelection } from '../src/types/document';
import type { StyleTokens } from '../src/types/style';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const mk = (id: string, over: Record<string, unknown> = {}): StyleTokens =>
  validateStyleTokens({ ...clone(listStyles()[0]), id, name: { es: id, en: id }, ...over }).tokens!;
const docWith = (style: StyleSelection, embedded: unknown[]): MMDDocument => ({ ...createEmptyDocument('es'), style, embeddedStyles: embedded as StyleTokens[] });

describe('selectionStyleIds / renameInSelection', () => {
  it('ids de la base y de la combinación, sin repetir', () => {
    expect(selectionStyleIds({ baseStyleId: 'a', mix: { palette: 'b', shape: 'b', charts: 'a' } })).toEqual(['a', 'b']);
  });
  it('renombra base y partes; si no cambia nada devuelve la misma selección', () => {
    const sel: StyleSelection = { baseStyleId: 'a', mix: { palette: 'b', shape: 'c' } };
    expect(renameInSelection(sel, new Map([['a', 'a2'], ['c', 'c2']]))).toEqual({ baseStyleId: 'a2', mix: { palette: 'b', shape: 'c2' } });
    expect(renameInSelection(sel, new Map([['z', 'z2']]))).toBe(sel);
  });
});

describe('reconcileEmbeddedStyles', () => {
  it('estilo incrustado nuevo: se normaliza y se ofrece', () => {
    const own = mk('nuevo');
    const rec = reconcileEmbeddedStyles(docWith({ baseStyleId: 'nuevo' }, [own]), []);
    expect(rec.doc.embeddedStyles).toEqual([own]);
    expect(rec.offer.map((s) => s.id)).toEqual(['nuevo']);
    expect(rec.reports.filter((r) => r.dropped)).toEqual([]);
  });

  it('si ya está en Mis estilos (igual) no se ofrece; si solo se incrusta pero no se usa, tampoco', () => {
    const own = mk('ya-lo-tengo');
    const rec = reconcileEmbeddedStyles(docWith({ baseStyleId: 'ya-lo-tengo' }, [own]), [own]);
    expect(rec.offer).toEqual([]);
    expect(rec.doc.style).toEqual({ baseStyleId: 'ya-lo-tengo' });
    const unused = reconcileEmbeddedStyles(docWith({ baseStyleId: 'saas-limpio' }, [mk('sobra')]), []);
    expect(unused.offer).toEqual([]);
  });

  it('un estilo de un .mmd sucio se corrige (colores rgb, series) y las referencias siguen funcionando', () => {
    const dirty = { ...clone(mk('x')), id: 'Raro Nombre', palette: { ...clone(mk('x').palette), primary: 'rgb(0,120,255)', series: ['red'] } };
    const rec = reconcileEmbeddedStyles(docWith({ baseStyleId: 'Raro Nombre', mix: { palette: 'Raro Nombre' } }, [dirty]), []);
    expect(rec.doc.embeddedStyles[0].id).toBe('raro-nombre');
    expect(rec.doc.embeddedStyles[0].palette.primary).toBe('#0078ff');
    expect(rec.doc.embeddedStyles[0].palette.series).toHaveLength(6);
    expect(rec.doc.style.baseStyleId).toBe('raro-nombre');
    expect(rec.doc.style.mix).toEqual({ palette: 'raro-nombre' });
    expect(rec.reports[0]).toMatchObject({ id: 'Raro Nombre', renamedTo: 'raro-nombre' });
  });

  it('un estilo dañado se descarta y el documento cae al estilo de respaldo sin romperse', () => {
    const rec = reconcileEmbeddedStyles(docWith({ baseStyleId: 'dañado' }, [{ id: 'dañado', palette: {} }, 'basura', null]), []);
    expect(rec.doc.embeddedStyles).toEqual([]);
    expect(rec.reports[0]).toMatchObject({ id: 'dañado', dropped: 'invalid' });
    expect(rec.offer).toEqual([]);
  });

  it('un incrustado con el id de un estilo de fábrica se ignora (manda el catálogo)', () => {
    const fake = { ...clone(mk('x')), id: 'saas-limpio' };
    const rec = reconcileEmbeddedStyles(docWith({ baseStyleId: 'saas-limpio' }, [fake]), []);
    expect(rec.doc.embeddedStyles).toEqual([]);
    expect(rec.reports[0]).toMatchObject({ id: 'saas-limpio', dropped: 'catalog' });
  });

  it('mismo id que uno de Mis estilos pero distinto: el proyecto conserva el suyo con otro id', () => {
    const mine = mk('marca', { palette: { ...clone(mk('x').palette), primary: '#112233' } });
    const embedded = mk('marca', { palette: { ...clone(mk('x').palette), primary: '#aa0000' } });
    const rec = reconcileEmbeddedStyles(docWith({ baseStyleId: 'marca', mix: { charts: 'marca', palette: 'marca' } }, [embedded]), [mine]);
    expect(rec.doc.embeddedStyles[0].id).toBe('marca-proyecto');
    expect(rec.doc.embeddedStyles[0].palette.primary).toBe('#aa0000');
    expect(rec.doc.style).toEqual({ baseStyleId: 'marca-proyecto', mix: { charts: 'marca-proyecto', palette: 'marca-proyecto' } });
    expect(rec.offer.map((s) => s.id)).toEqual(['marca-proyecto']);
  });

  it('un .mmd v1 / sin estilos incrustados pasa sin cambios', () => {
    const doc = docWith({ baseStyleId: 'saas-limpio' }, []);
    const rec = reconcileEmbeddedStyles(doc, []);
    expect(rec.doc).toBe(doc);
    expect(rec.offer).toEqual([]);
  });

  it('duplicados dentro del mismo archivo: queda el primero', () => {
    const rec = reconcileEmbeddedStyles(docWith({ baseStyleId: 'dup' }, [mk('dup'), mk('dup', { name: { es: 'otro', en: 'other' } })]), []);
    expect(rec.doc.embeddedStyles).toHaveLength(1);
    expect(rec.doc.embeddedStyles[0].name.es).toBe('dup');
  });
});
