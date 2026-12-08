import { describe, it, expect } from 'vitest';
import type { ComponentElement, DashElement, MMDDocument } from '../src/types/document';
import { planMarkdown } from '../src/export/markdown';
import { canvasOverflow, clipToCanvas } from '../src/export/layout';
import { userCaseDoc } from '../src/export/sample';
import { getStyle } from '../src/styles/catalog';
import { COMPONENT_TYPES } from '../src/types/document';
import { defaultComponent } from '../src/render/defaults';

const opts = { appVersion: '0.1.0', date: '2026-12-09', imageName: 'p.png', assetsDir: 'p_assets' };
const plan = (doc: MMDDocument) => planMarkdown(doc, getStyle(doc.style.baseStyleId), opts).markdown;
const base = { rotation: 0, note: '', style: {} };
const rect = (id: string, x: number, y: number, w: number, h: number): DashElement => ({ ...base, id, kind: 'rect', x, y, width: w, height: h, label: id });
const comp = (id: string, componentType: ComponentElement['componentType'], props: ComponentElement['props'], x = 24, y = 24): DashElement => ({
  ...base, id, kind: 'component', componentType, x, y, width: 400, height: 250, label: '', props,
});
const withEls = (els: DashElement[], lang: 'es' | 'en' = 'es', images = false): MMDDocument => {
  const d = userCaseDoc(lang);
  return { ...d, pages: [{ ...d.pages[0], elements: images ? [...els, d.pages[0].elements.find((e) => e.kind === 'image')!] : els }] };
};
const section = (md: string, title: string) => {
  const start = md.indexOf(`## ${title}`);
  const next = md.indexOf('\n## ', start + 3);
  return md.slice(start, next === -1 ? undefined : next);
};
const block = (md: string, ref: string) => {
  const start = md.indexOf(`### ${ref} ·`);
  const next = md.indexOf('\n### ', start + 5);
  const end = next === -1 ? md.indexOf('\n## 5.') : next;
  return md.slice(start, end === -1 ? undefined : end);
};

const blockByLabel = (md: string, label: string) => {
  const start = md.indexOf(`— "${label}"\n`);
  const next = md.indexOf('\n### ', start + 5);
  return md.slice(start, next === -1 ? md.indexOf('\n## 5.') : next);
};

describe('T6.1 elementos que se salen del lienzo', () => {
  const W = 1440;
  const H = 900;
  const dummy = userCaseDoc('es');

  it('canvasOverflow: cada lado por separado, varios a la vez y sin avisos dentro del lienzo', () => {
    expect(canvasOverflow(dummy, { x: 1176, y: 24, w: 320, h: 100 })).toEqual([{ side: 'right', px: 56 }]);
    expect(canvasOverflow(dummy, { x: -30, y: 24, w: 100, h: 100 })).toEqual([{ side: 'left', px: 30 }]);
    expect(canvasOverflow(dummy, { x: 24, y: -12, w: 100, h: 100 })).toEqual([{ side: 'top', px: 12 }]);
    expect(canvasOverflow(dummy, { x: 24, y: 850, w: 100, h: 100 })).toEqual([{ side: 'bottom', px: 50 }]);
    expect(canvasOverflow(dummy, { x: -5, y: 880, w: 100, h: 100 })).toEqual([{ side: 'left', px: 5 }, { side: 'bottom', px: 80 }]);
    expect(canvasOverflow(dummy, { x: 0, y: 0, w: W, h: H })).toEqual([]); // justo al borde no se sale
    expect(canvasOverflow(dummy, { x: 0.2, y: 0, w: W + 0.2, h: H })).toEqual([]); // < 0.5 px no cuenta
  });
  it('clipToCanvas recorta la caja; si queda fuera por completo, ancho/alto 0 pegado al borde', () => {
    expect(clipToCanvas(dummy, { x: 1176, y: 24, w: 320, h: 100 })).toEqual({ x: 1176, y: 24, w: 264, h: 100 });
    expect(clipToCanvas(dummy, { x: -30, y: -10, w: 100, h: 100 })).toEqual({ x: 0, y: 0, w: 70, h: 90 });
    expect(clipToCanvas(dummy, { x: 1500, y: 24, w: 100, h: 100 })).toEqual({ x: 1440, y: 24, w: 0, h: 100 });
  });

  const cases: { name: string; el: DashElement; es: string; en: string; clip: string }[] = [
    { name: 'derecha', el: rect('a', 1176, 96, 320, 120), es: 'por la derecha (56 px)', en: 'on the right (56 px)', clip: 'x 1176, y 96 · tamaño 264×120 px · columnas 10–12' },
    { name: 'izquierda', el: rect('a', -40, 96, 300, 120), es: 'por la izquierda (40 px)', en: 'on the left (40 px)', clip: 'x 0, y 96 · tamaño 260×120 px · columnas 1–3' },
    { name: 'arriba', el: rect('a', 24, -20, 300, 120), es: 'por arriba (20 px)', en: 'at the top (20 px)', clip: 'x 24, y 0 · tamaño 300×100 px' },
    { name: 'abajo', el: rect('a', 24, 800, 300, 160), es: 'por abajo (60 px)', en: 'at the bottom (60 px)', clip: 'x 24, y 800 · tamaño 300×100 px' },
  ];
  for (const c of cases) {
    it(`${c.name}: aviso en sección 4 (ES y EN), posición recortada y checklist`, () => {
      const es = plan(withEls([c.el, rect('b', 24, 400, 100, 100)]));
      const mine = blockByLabel(es, 'a');
      expect(mine).toContain(`- Aviso: se sale del lienzo ${c.es}; ajústalo al borde.`);
      expect(mine).toContain(c.clip);
      expect(blockByLabel(es, 'b')).not.toContain('Aviso');
      expect(section(es, '5. Checklist de construcción')).toMatch(/- \[ \] Ajustar al lienzo: E\d\n/);
      const en = plan(withEls([c.el, rect('b', 24, 400, 100, 100)], 'en'));
      expect(en).toContain(`- Warning: it extends beyond the canvas ${c.en}; adjust it to the edge.`);
      expect(section(en, '5. Build checklist')).toMatch(/- \[ \] Fit to the canvas: E\d\n/);
    });
  }
  it('el caso real: E2 x 1176 + 320 > 1440 → columnas y porcentaje con la caja recortada', () => {
    const md = plan(withEls([rect('k', 24, 96, 330, 120), rect('v', 1176, 96, 320, 120)]));
    const e2 = block(md, 'E2');
    expect(e2).toContain('- Posición: x 1176, y 96 · tamaño 264×120 px · columnas 10–12 · 18.3 % × 13.3 % del lienzo');
    expect(e2).toContain('- Aviso: se sale del lienzo por la derecha (56 px); ajústalo al borde.');
    expect(md).toContain('E2 Rectángulo "v" (col 10–12)');
    expect(section(md, '5. Checklist de construcción')).toContain('- [ ] Ajustar al lienzo: E2\n');
    // el que cabe no tiene aviso
    expect(block(md, 'E1')).not.toContain('Aviso');
  });
  it('varios lados a la vez se unen con "y"; varios elementos se listan en el checklist', () => {
    const md = plan(withEls([rect('a', -10, 880, 100, 100), rect('b', 1400, 24, 100, 100)]));
    expect(md).toContain('- Aviso: se sale del lienzo por la izquierda (10 px) y por abajo (80 px); ajústalo al borde.');
    expect(md).toContain('- [ ] Ajustar al lienzo: E1, E2\n');
    const en = plan(withEls([rect('a', -10, 880, 100, 100)], 'en'));
    expect(en).toContain('- Warning: it extends beyond the canvas on the left (10 px) and at the bottom (80 px); adjust it to the edge.');
  });
  it('un elemento que cabe, o al ras del borde, no genera aviso ni ítem; uno oculto tampoco', () => {
    const hidden = { ...rect('h', 1500, 0, 100, 100), hidden: true } as DashElement;
    const md = plan(withEls([rect('a', 0, 0, 1440, 900), hidden]));
    expect(md).not.toContain('Aviso');
    expect(md).not.toContain('Ajustar al lienzo');
  });
  it('líneas y trazos usan la caja de sus puntos', () => {
    const line = { ...base, id: 'l', kind: 'line', x: 1300, y: 50, width: 300, height: 0, points: [0, 0, 300, 0], label: '' } as DashElement;
    const md = plan(withEls([line]));
    expect(md).toContain('- Aviso: se sale del lienzo por la derecha (160 px); ajústalo al borde.');
  });
  it('es determinista y no cambia el resultado de planos que caben', () => {
    const d = userCaseDoc('es');
    expect(plan(d)).toBe(plan(d));
    expect(plan(d)).not.toContain('Aviso');
  });
});

describe('T6.2 imágenes locales vs "un solo archivo HTML"', () => {
  it('con imágenes: sección 0 y checklist nombran la carpeta de imágenes (ES)', () => {
    const md = plan(userCaseDoc('es'));
    const dep = 'las únicas dependencias locales son las imágenes de `p_assets/` (rutas relativas)';
    expect(section(md, '0. Instrucciones para la IA')).toContain(`- Construye este dashboard como UN solo archivo HTML (HTML + CSS + JS); ${dep}.`);
    expect(section(md, '5. Checklist de construcción')).toContain(`- [ ] Un solo archivo HTML; ${dep}\n`);
    expect(md).not.toContain('sin dependencias locales');
    expect(md).not.toContain('autocontenido');
  });
  it('with images: section 0 and checklist name the images folder (EN)', () => {
    const md = plan(userCaseDoc('en'));
    const dep = 'the only local dependencies are the images in `p_assets/` (relative paths)';
    expect(section(md, '0. Instructions for the AI')).toContain(`- Build this dashboard as ONE HTML file (HTML + CSS + JS); ${dep}.`);
    expect(section(md, '5. Build checklist')).toContain(`- [ ] A single HTML file; ${dep}\n`);
    expect(md).not.toContain('no local dependencies');
  });
  it('sin imágenes: el texto de siempre (ES y EN)', () => {
    const es = plan(withEls([rect('a', 24, 24, 100, 100)]));
    expect(es).toContain('- Construye este dashboard como UN solo archivo HTML autocontenido (HTML + CSS + JS).');
    expect(es).toContain('- [ ] Un solo archivo HTML, sin dependencias locales\n');
    expect(es).not.toContain('_assets/');
    const en = plan(withEls([rect('a', 24, 24, 100, 100)], 'en'));
    expect(en).toContain('- Build this dashboard as ONE self-contained HTML file (HTML + CSS + JS).');
    expect(en).toContain('- [ ] A single HTML file, no local dependencies\n');
  });
  it('una imagen con src inválido (no genera archivo) cuenta como sin imágenes', () => {
    const bad = { ...userCaseDoc('es').pages[0].elements.find((e) => e.kind === 'image')!, src: 'http://x/y.png' } as DashElement;
    const md = plan(withEls([bad]));
    expect(md).toContain('sin dependencias locales');
  });
});

describe('T6.3 contenido de ejemplo sin ambigüedad', () => {
  const content = (els: ComponentElement['props'], type: ComponentElement['componentType'], lang: 'es' | 'en' = 'es') => {
    const md = plan(withEls([comp('c', type, els)], lang));
    const line = md.split('\n').find((l) => /^- (Contenido de ejemplo|Sample content): /.test(l));
    return line!.replace(/^- [^:]+: /, '');
  };
  it('gráficas: "N series · M puntos por serie" (ES y EN)', () => {
    expect(content({ series: 2, points: 30, showLegend: true, showGrid: true }, 'chart-scatter')).toBe('2 series · 30 puntos por serie · leyenda: sí · líneas de rejilla: sí');
    expect(content({ series: 2, points: 30, showLegend: true, showGrid: true }, 'chart-scatter', 'en')).toBe('2 series · 30 points per series · legend: yes · gridlines: yes');
  });
  it('singulares: 1 serie, 1 punto por serie, 1 fila, 1 columna', () => {
    expect(content({ series: 1, points: 1 }, 'chart-bar')).toBe('1 serie · 1 punto por serie');
    expect(content({ series: 1, points: 1 }, 'chart-bar', 'en')).toBe('1 series · 1 point per series');
    expect(content({ rows: 1, columns: 1 }, 'table')).toBe('1 fila × 1 columna');
    expect(content({ rows: 1, columns: 1 }, 'table', 'en')).toBe('1 row × 1 column');
  });
  it('puntos sin series: "N puntos"', () => {
    expect(content({ points: 12 }, 'sparkline')).toBe('12 puntos');
    expect(content({ points: 12 }, 'sparkline', 'en')).toBe('12 points');
  });
  it('tablas y mapas de calor: "N filas × M columnas"; solo una de las dos, también claro', () => {
    expect(content({ rows: 5, columns: 4 }, 'table')).toBe('5 filas × 4 columnas');
    expect(content({ rows: 5, columns: 7 }, 'chart-heatmap', 'en')).toBe('5 rows × 7 columns');
    expect(content({ rows: 8 }, 'table')).toBe('8 filas');
    expect(content({ columns: 3 }, 'table', 'en')).toBe('3 columns');
  });
  it('items (texto separado por comas): dice cuántos son y cómo se separan', () => {
    expect(content({ items: 'Producto A,Producto B,Producto C,Producto D', showLegend: true }, 'chart-pie')).toBe('elementos "Producto A,Producto B,Producto C,Producto D" (4, separados por comas) · leyenda: sí');
    expect(content({ items: 'Tab 1, Tab 2' }, 'tabs', 'en')).toBe('items "Tab 1, Tab 2" (2, comma-separated)');
  });
  it('KPI: variación con su dirección una sola vez y minigráfica de tendencia', () => {
    const es = content({ value: '$1.2M', delta: '+8.4%', deltaDirection: 'up', sparkline: true }, 'kpi');
    expect(es).toBe('valor "$1.2M" · variación "+8.4%" (sube) · minigráfica de tendencia: sí');
    expect(es.match(/dirección/g)).toBeNull();
    expect(content({ value: '$1.2M', delta: '+8.4%', deltaDirection: 'down', sparkline: false }, 'kpi', 'en')).toBe('value "$1.2M" · change "+8.4%" (down) · trend sparkline: no');
  });
  it('medidor / progreso / leyenda con orientación', () => {
    expect(content({ value: '72%', progress: 72 }, 'chart-gauge')).toBe('valor "72%" · completitud 72 %');
    expect(content({ items: 'A,B', orientation: 'vertical' }, 'legend', 'en')).toBe('items "A,B" (2, comma-separated) · orientation vertical');
  });
  it('props desconocidas conservan su clave tal cual (orden alfabético)', () => {
    expect(content({ zeta: 1, alfa: 'x' }, 'card')).toBe('alfa "x" · zeta 1');
  });
  it('los 24 componentes con sus props por defecto: ninguna línea con claves sin traducir, en ES y EN', () => {
    for (const lang of ['es', 'en'] as const) {
      for (const type of COMPONENT_TYPES) {
        const d = defaultComponent(type, lang);
        const md = plan(withEls([comp('c', type, d.props)], lang));
        const line = md.split('\n').find((l) => /^- (Contenido de ejemplo|Sample content): /.test(l)) ?? '';
        expect(line, `${lang}:${type}`).not.toMatch(/export\.md\./);
        // nunca un conteo suelto sin su unidad: "puntos 30", "series 2", "filas 5", "columnas 4"
        expect(line, `${lang}:${type}`).not.toMatch(/(puntos|series|filas|columnas|points|rows|columns) \d/);
      }
    }
  });
});
