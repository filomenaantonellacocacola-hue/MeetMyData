import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createEmptyDocument } from '../src/store/doc';
import { planMarkdown, pageImageNames } from '../src/export/markdown';
import { dataLine, sampleLines } from '../src/export/planData';
import { parseProject } from '../src/export/project';
import { getStyle } from '../src/styles/catalog';
import { translate } from '../src/i18n';
import { dataTexts } from '../src/i18n/data';
import type { ComponentElement, DashElement, DataBinding, DataSource, MMDDocument } from '../src/types/document';

const base = { rotation: 0, label: '', note: '', style: {} } as const;
const comp = (id: string, componentType: ComponentElement['componentType'], x: number, y: number, over: Partial<ComponentElement> = {}): ComponentElement =>
  ({ id, kind: 'component', componentType, x, y, width: 300, height: 120, ...base, props: {}, ...over }) as ComponentElement;
const rect = (id: string, x = 0, y = 0): DashElement => ({ id, kind: 'rect', x, y, width: 50, height: 50, ...base }) as DashElement;
const opts = { appVersion: '1.0', date: '2026-12-09', imageName: 'tablero.png', assetsDir: 'tablero_assets' };
const tokens = getStyle('saas-limpio')!;

const ventas: DataSource = {
  id: 'v', name: 'Ventas 2026', kind: 'excel', connection: 'Archivo local', location: 'datos/v.xlsx', grain: 'Una fila por venta', refresh: 'Diario', rows: 2140, note: 'Ojo | con las barras',
  fields: [
    { name: 'fecha', type: 'date', format: 'dd/mm/yyyy', example: '05/03/2026' },
    { name: 'region', type: 'category', label: 'Región' },
    { name: 'importe', type: 'currency', format: '$#,##0.00', unit: 'MXN', example: '$12,480.50', description: 'Importe | neto' },
  ],
};
const bind = (over: Partial<DataBinding> = {}): DataBinding => ({ sourceId: 'v', measures: [{ field: 'importe', agg: 'sum' }], dimensions: [], ...over });

function twoPages(): MMDDocument {
  const d = createEmptyDocument('es');
  d.name = 'Tablero de ventas';
  d.pages = [
    { id: 'p1', name: 'Resumen', note: 'Vista general\nPara dirección', elements: [comp('t1', 'tabs', 24, 24, { props: { items: 'Resumen, Detalle', active: 0 }, itemPageIds: ['p1', 'p2'] }), comp('k1', 'kpi', 24, 160)] },
    { id: 'p2', name: 'Detalle', note: '', elements: [comp('t2', 'tabs', 24, 24, { props: { items: 'Resumen, Detalle', active: 1 }, itemPageIds: ['p1', 'p2'] }), rect('r1', 24, 160)] },
  ];
  return d;
}
const md = (d: MMDDocument, o: Parameters<typeof planMarkdown>[2] = opts) => planMarkdown(d, tokens, o);

describe('una sola página: el plano no cambia (v1)', () => {
  const d = createEmptyDocument('es');
  d.pages[0].elements = [comp('k1', 'kpi', 24, 24), rect('r1', 24, 200)];
  const r = md(d);
  it('mismas secciones y encabezados de siempre, sin líneas de páginas ni de datos', () => {
    expect(r.markdown).toContain('## 3. Mapa del layout');
    expect(r.markdown).toContain('## 4. Elementos');
    expect(r.markdown).toContain('- Imagen del plano: `tablero.png`');
    expect(r.markdown).not.toMatch(/Página \d|Páginas|Fuentes de datos|Datos:|navegación/i);
    expect(r.markdown).not.toContain('FALSOS');
  });
  it('una imagen: el nombre que se pidió', () => {
    expect(r.pageImages).toEqual([{ pageId: d.pages[0].id, fileName: 'tablero.png' }]);
    expect(pageImageNames(d, 'tablero')).toEqual(['tablero.png']);
  });
});

describe('varias páginas', () => {
  const r = md(twoPages());
  const text = r.markdown;
  it('ids únicos que siguen entre páginas, en el orden de lectura de cada una', () => {
    expect(r.ids.map((x) => x.ref)).toEqual(['E1', 'E2', 'E3', 'E4']);
    expect([...text.matchAll(/^### (E\d+) ·/gm)].map((m) => m[1])).toEqual(['E1', 'E2', 'E3', 'E4']);
    expect(text).toContain('«E7» es un único elemento');
  });
  it('una sección por página con su nota, su imagen, su mapa y sus elementos', () => {
    expect(text).toContain('## Página 1 — Resumen');
    expect(text).toContain('## Página 2 — Detalle');
    expect(text).toContain('> Vista general\n> Para dirección');
    expect(text.indexOf('## Página 1')).toBeLessThan(text.indexOf('### E1'));
    expect(text.indexOf('### E2')).toBeLessThan(text.indexOf('## Página 2'));
    expect(text.indexOf('## Página 2')).toBeLessThan(text.indexOf('### E3'));
    expect((text.match(/```text/g) ?? []).length).toBe(2);
    expect(text).toContain('- **Página 1 — Resumen** — E1–E2 · `tablero-p1.png`');
    expect(text).toContain('- **Página 2 — Detalle** — E3–E4 · `tablero-p2.png`');
  });
  it('sección 1: cuántas páginas, cómo se navega y una imagen por página', () => {
    expect(text).toContain('- Páginas: 2 — 1. Resumen · 2. Detalle');
    expect(text).toContain('- Navegación entre páginas: pestañas: E1 (Página 1), E3 (Página 2)');
    expect(text).toContain('- Imágenes del plano (una por página): `tablero-p1.png` (Página 1) · `tablero-p2.png` (Página 2)');
    expect(r.pageImages.map((p) => p.fileName)).toEqual(['tablero-p1.png', 'tablero-p2.png']);
  });
  it('molde enlazado: opciones = páginas y activa = la de la página donde vive', () => {
    expect(text).toContain('- Navegación: opciones = páginas (Resumen → Página 1 · Detalle → Página 2); activa = Resumen');
    expect(text).toContain('activa = Detalle');
    expect(text).toContain('opción activa: la 1 (la primera es la 1)');
    expect(text).not.toContain('active 0');
  });
  it('enlace de un elemento: «Al hacer clic → Página X — nombre»', () => {
    const d = twoPages();
    (d.pages[0].elements[1] as ComponentElement).linkPageId = 'p2';
    const t = md(d).markdown;
    expect(t).toContain('- Al hacer clic →: Página 2 — Detalle');
    expect(t).toContain('enlaces al hacer clic: E2 → Página 2');
  });
  it('enlace a una página que ya no existe se ignora; sin controles de navegación se dice', () => {
    const d = twoPages();
    d.pages[0].elements = [comp('k1', 'kpi', 24, 24, { linkPageId: 'zzz' })];
    d.pages[1].elements = [];
    const t = md(d).markdown;
    expect(t).not.toContain('Al hacer clic');
    expect(t).toContain('sin controles de navegación dibujados');
    expect(t).toContain('(sin elementos)');
  });
  it('elementos ocultos no se exportan; el checklist y la instrucción hablan de las páginas', () => {
    const d = twoPages();
    d.pages[0].elements[1].hidden = true;
    const t = md(d).markdown;
    expect(t).not.toMatch(/### Ed+ · KPI/);
    expect(t).toContain('Este plano tiene 2 páginas');
    expect(t).toContain('- [ ] Todo en un solo HTML con 2 páginas');
  });
  it('sin imageNames se derivan del nombre dado; con imageNames se respetan', () => {
    expect(md(twoPages(), { ...opts, imageName: 'x.png' }).pageImages.map((p) => p.fileName)).toEqual(['x-p1.png', 'x-p2.png']);
    expect(md(twoPages(), { ...opts, imageNames: ['a.png', 'b.png'] }).pageImages.map((p) => p.fileName)).toEqual(['a.png', 'b.png']);
    expect(pageImageNames(twoPages(), 'z')).toEqual(['z-p1.png', 'z-p2.png']);
  });
  it('en inglés', () => {
    const d = twoPages();
    d.lang = 'en';
    const t = md(d).markdown;
    expect(t).toContain('## Page 1 — Resumen');
    expect(t).toContain('- Pages: 2');
    expect(t).toContain('options = pages (');
    expect(t).not.toMatch(/Página|Navegación|opción activa/);
  });
  it('determinista', () => {
    expect(md(twoPages()).markdown).toBe(md(structuredClone(twoPages())).markdown);
  });
  it('las imágenes de varias páginas no chocan de nombre', () => {
    const d = twoPages();
    const img = (id: string): DashElement => ({ id, kind: 'image', x: 0, y: 300, width: 50, height: 50, ...base, src: 'data:image/png;base64,AAAA', fileName: 'logo.png' }) as DashElement;
    d.pages[0].elements.push(img('i1'));
    d.pages[1].elements.push(img('i2'));
    expect(md(d).assets.map((a) => a.fileName)).toEqual(['logo.png', 'logo-2.png']);
  });
});

describe('datos en el plano', () => {
  function withData(): MMDDocument {
    const d = createEmptyDocument('es');
    d.name = 'Ventas';
    d.dataSources = [ventas];
    const rows = Array.from({ length: 20 }, (_, i) => [`2026-${String((i % 12) + 1).padStart(2, '0')}`, 1000 + i * 10.5]);
    d.pages[0].elements = [
      comp('k1', 'kpi', 24, 24, { data: bind({ snapshot: { columns: ['importe'], rows: [[18402117.4]], computedAt: 'x', synthetic: true } }) }),
      comp('l1', 'chart-line', 24, 200, { data: bind({ dimensions: ['fecha'], timeGrain: 'month', sort: 'fecha asc', limit: 5, filters: 'año = 2026', calc: 'vs. año anterior', note: 'ojo', snapshot: { columns: ['fecha', 'importe'], rows, totalRows: 20, computedAt: 'x', synthetic: true } }) }),
      comp('b1', 'chart-bar', 400, 200, { data: bind({ sourceId: 'zzz', measures: [{ field: 'importe', agg: 'avg', label: 'Promedio' }], dimensions: ['region'] }) }),
      comp('t1', 'table', 24, 500, { data: bind({ dimensions: ['region'], snapshot: { columns: ['region', 'importe'], rows: [['A | B', 1]], computedAt: 'x', synthetic: false, stale: true } }) }),
    ];
    return d;
  }
  const text = md(withData()).markdown;
  it('sección «Fuentes de datos» con todo: tipo, conexión, ruta, qué es cada fila, actualización, filas, nota, quién la usa y columnas', () => {
    const s = text.slice(text.indexOf('## Fuentes de datos'), text.indexOf('## 3. Mapa'));
    for (const frag of ['### Ventas 2026 (`v`)', '- Tipo: Excel', '- Conexión: Archivo local', '- Archivo o ruta: `datos/v.xlsx`', '- Qué es cada fila: Una fila por venta', '- Actualización: Diario', '- Filas (aprox.): 2140', '- La usan: E1, E2, E4', '| Columna (nombre exacto) | Nombre visible | Tipo | Formato | Unidad | Ejemplo (inventado) | Descripción |'])
      expect(s, frag).toContain(frag);
    expect(s).toContain('| `importe` |  | Moneda | `$#,##0.00` | MXN | $12,480.50 | Importe \\| neto |');
    expect(s).toContain('| `region` | Región | Categoría |');
    expect(s).toContain('- Nota: Ojo | con las barras');
  });
  it('línea «Datos:» de cada elemento', () => {
    expect(text).toContain('- Datos: suma de importe (MXN, $#,##0.00) · fuente: Ventas 2026');
    expect(text).toContain('- Datos: suma de importe (MXN, $#,##0.00) por fecha (mes) · fuente: Ventas 2026 · cálculo: vs. año anterior · filtros: año = 2026 · orden: fecha asc · top 5 · nota: ojo');
  });
  it('promedio con nombre visible; fuente borrada se avisa sin tronar', () => {
    expect(text).toContain('- Datos: promedio de importe como «Promedio» por region · fuente: zzz (¡esa fuente ya no existe en el plano!)');
  });
  it('valores de ejemplo FALSOS con el formato de la columna (moneda, periodos en el idioma del documento)', () => {
    expect(text).toContain('- Valores de ejemplo (FALSOS, mismo formato que los reales: reemplázalos por la conexión a tus datos):');
    expect(text).toContain('  | $18,402,117.40 |');
    expect(text).toContain('  | ene 2026 | $1,000.00 |');
  });
  it('máximo 12 filas y «y N más»', () => {
    const s = text.slice(text.indexOf('### E2'), text.indexOf('### E3'));
    expect(s.split('\n').filter((l) => /^  \| (ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic) /.test(l))).toHaveLength(12);
    expect(s).toContain('… y 8 filas más.');
  });
  it('valores reales (no sintéticos) dicen «Valores»; los desactualizados lo avisan; las barras se escapan', () => {
    expect(text).toContain('- Valores: — OJO: la configuración cambió después de calcularlos; están desactualizados.');
    expect(text).toContain('| A \\| B | $1.00 |');
  });
  it('instrucción y checklist', () => {
    expect(text).toContain('Los DATOS REALES no están en este plano');
    expect(text).toContain('- [ ] Conectar cada elemento a su fuente; los valores del plano son de ejemplo (FALSOS)');
  });
  it('sin snapshot no hay tabla; sin datos no hay línea', () => {
    const d = withData();
    const bar = d.pages[0].elements[2] as ComponentElement;
    expect(sampleLines(bar, d, 'es', (k, v) => translate('es', k, v))).toBeNull();
    expect(dataLine(comp('x', 'kpi', 0, 0), d, (k, v) => translate('es', k, v))).toBeNull();
  });
  it('inglés: «Example values (FAKE…)» y formatos en inglés', () => {
    const d = withData();
    d.lang = 'en';
    const t = md(d).markdown;
    expect(t).toContain('## Data sources');
    expect(t).toContain('- Example values (FAKE, same format as the real ones: replace them with the connection to your data):');
    expect(t).toContain('- Data: sum of importe (MXN, $#,##0.00) by fecha (month) · source: Ventas 2026');
    expect(t).toContain('| Jan 2026 | $1,000.00 |');
    expect(t).toContain('- [ ] Connect each element to its source');
  });
  it('una fuente sin usar y sin columnas no truena', () => {
    const d = createEmptyDocument('es');
    d.dataSources = [{ id: 's', name: 'Vacía', kind: 'api', connection: '', note: '', fields: [] }];
    const t = md(d).markdown;
    expect(t).toContain('- La usan: ningún elemento');
    expect(t).toContain('(sin columnas descritas)');
  });
});

describe('con los archivos reales de la skill', () => {
  const file = path.resolve(__dirname, '../../notas/pruebas/T15/lead-gastos.mmd');
  it.skipIf(!fs.existsSync(file))('lead-gastos.mmd → 2 páginas, fuentes, datos y valores falsos', () => {
    const r = parseProject(fs.readFileSync(file, 'utf8'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = md(r.doc, { ...opts, imageName: 'gastos.png' });
    expect(out.markdown).toContain('## Página 1 — Resumen');
    expect(out.markdown).toContain('## Página 2 — Proveedores');
    expect(out.markdown).toContain('## Fuentes de datos');
    expect(out.markdown).toContain('| `Monto` |');
    // el valor falso cambia cada vez que se regenera el archivo (lead-review.mjs lo reescribe): se comprueba el formato, no la cifra
    expect(out.markdown).toMatch(/\$\d{1,3}(?:\.\d{3})+,\d{2}/);
    expect(out.markdown).toContain('FALSOS');
    expect(out.pageImages).toHaveLength(2);
  });
});

describe('textos nuevos', () => {
  it('ES y EN con las mismas claves y los mismos {parámetros}', () => {
    expect(Object.keys(dataTexts.en).sort()).toEqual(Object.keys(dataTexts.es).sort());
    const vars = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
    for (const k of Object.keys(dataTexts.es)) expect(vars(dataTexts.en[k]), k).toBe(vars(dataTexts.es[k]));
  });
});
