import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { DashElement, MMDDocument } from '../src/types/document';
import { planMarkdown, docSlug } from '../src/export/markdown';
import { parseProject, serializeProject } from '../src/export/project';
import { styleCss, styleGuideMarkdown, cssVars } from '../src/export/styleGuide';
import { asciiMap, asciiRows, ASCII_COLS } from '../src/export/ascii';
import { boxOf, containment, gridColumns, readingOrder } from '../src/export/layout';
import { safeFileName, slugify, uniqueName } from '../src/export/slug';
import { userCaseDoc, TINY_JPEG } from '../src/export/sample';
import { APP_VERSION } from '../src/export/version';
import { shortcutFor, isTypingTarget } from '../src/ui/shortcuts';
import { getStyle, listStyles } from '../src/styles/catalog';
import { buildShowcaseDoc } from '../src/render/showcase';

const opts = { appVersion: '0.1.0', date: '2026-12-07', imageName: 'ventas-del-mes.png', assetsDir: 'ventas-del-mes_assets' };
const plan = (doc: MMDDocument) => planMarkdown(doc, getStyle(doc.style.baseStyleId), opts);
const block = (md: string, ref: string) => {
  const start = md.indexOf(`### ${ref} ·`);
  const next = md.indexOf('\n### ', start + 5);
  const end = next === -1 ? md.indexOf('\n## 5.') : next;
  return md.slice(start, end);
};

describe('slug y nombres de archivo', () => {
  it('slugify: kebab-case sin acentos; vacío → dashboard', () => {
    expect(slugify('Ventas del Mes ñandú')).toBe('ventas-del-mes-nandu');
    expect(slugify('  ¡Hola, Mundo!  ')).toBe('hola-mundo');
    expect(slugify('')).toBe('dashboard');
    expect(slugify('///')).toBe('dashboard');
    expect(slugify('A'.repeat(100)).length).toBeLessThanOrEqual(60);
  });
  it('uniqueName agrega -2, -3 sin distinguir mayúsculas', () => {
    const used = new Set<string>();
    expect(uniqueName('logo.jpg', used)).toBe('logo.jpg');
    expect(uniqueName('logo.jpg', used)).toBe('logo-2.jpg');
    expect(uniqueName('LOGO.JPG', used)).toBe('LOGO-3.JPG');
    expect(uniqueName('otro.png', used)).toBe('otro.png');
  });
  it('safeFileName quita rutas y caracteres no válidos, y completa la extensión', () => {
    expect(safeFileName('C:\\fotos\\mi logo?.jpg', 'image/jpeg')).toBe('mi logo_.jpg');
    expect(safeFileName('', 'image/webp')).toBe('image.webp');
    expect(safeFileName('foto', 'image/png')).toBe('foto.png');
  });
});

describe('geometría: orden de lectura, columnas y contención', () => {
  const doc = userCaseDoc('es');
  it('columnas de la cuadrícula de 12 (margen 24, separación 16) en un lienzo de 1440', () => {
    expect(gridColumns(doc, 24, 336)).toEqual([1, 3]);
    expect(gridColumns(doc, 24, 1392)).toEqual([1, 12]);
    expect(gridColumns(doc, 24, 453)).toEqual([1, 4]);
    expect(gridColumns(doc, 1200, 200)).toEqual([11, 12]);
    expect(gridColumns(doc, -50, 5000)).toEqual([1, 12]);
  });
  it('orden de lectura: filas de arriba abajo, izquierda a derecha', () => {
    expect(readingOrder(doc.pages[0].elements).map((e) => e.id)).toEqual(['kpi1', 'logo1', 'scatter1', 'circle1']);
  });
  it('un menú lateral alto no fusiona las filas de tarjetas de su lado', () => {
    const mk = (id: string, x: number, y: number, w: number, h: number): DashElement => ({ id, kind: 'rect', x, y, width: w, height: h, rotation: 0, label: id, note: '', style: {} });
    const els = [mk('side', 0, 0, 200, 800), mk('a', 220, 0, 300, 100), mk('b', 540, 0, 300, 100), mk('c', 220, 120, 300, 100), mk('d', 540, 120, 300, 100)];
    expect(readingOrder(els).map((e) => e.id)).toEqual(['side', 'a', 'b', 'c', 'd']);
  });
  it('contención: un elemento 100 % dentro de un rect/tarjeta queda "dentro de" él', () => {
    const mk = (id: string, x: number, y: number, w: number, h: number): DashElement => ({ id, kind: 'rect', x, y, width: w, height: h, rotation: 0, label: id, note: '', style: {} });
    const els = [mk('big', 0, 0, 400, 400), mk('mid', 10, 10, 200, 200), mk('small', 20, 20, 50, 50), mk('out', 380, 380, 100, 100)];
    const c = containment(els);
    expect(c.get('small')).toBe('mid');
    expect(c.get('mid')).toBe('big');
    expect(c.has('out')).toBe(false);
    expect(c.has('big')).toBe(false);
  });
  it('boxOf usa los puntos de una línea', () => {
    const b = boxOf({ id: 'l', kind: 'line', x: 100, y: 50, width: 0, height: 0, rotation: 0, label: '', note: '', style: {}, points: [0, 0, 80, 20] });
    expect(b).toMatchObject({ x: 100, y: 50, w: 80, h: 20 });
  });
});

describe('planMarkdown: caso del usuario (ES)', () => {
  const doc = userCaseDoc('es');
  const r = plan(doc);
  const md = r.markdown;

  it('es determinista: dos corridas idénticas', () => {
    expect(plan(doc).markdown).toBe(md);
    expect(plan(structuredClone(doc)).markdown).toBe(md);
    expect(JSON.stringify(plan(doc).assets)).toBe(JSON.stringify(r.assets));
  });

  it('trae las secciones 0–5 en orden, en español', () => {
    const heads = ['# Ventas del mes — Plano de dashboard', '## 0. Instrucciones para la IA', '## 1. Resumen', '## 2. Estilo visual', '## 3. Mapa del layout', '## 4. Elementos', '## 5. Checklist de construcción'];
    let pos = -1;
    for (const h of heads) {
      const i = md.indexOf(h);
      expect(i, h).toBeGreaterThan(pos);
      pos = i;
    }
    expect(md).toContain('> Generado con Meet my data v0.1.0 · 2026-12-07');
    expect(md).toContain('usa CSS Grid de 12 columnas');
    expect(md).toContain('UN solo archivo HTML');
  });

  it('el resumen describe el lienzo, la cuadrícula, el estilo y el conteo', () => {
    expect(md).toContain('- Propósito: Tablero para que la dirección vea el avance de ventas.');
    expect(md).toContain('- Lienzo: 1440×900 px (Escritorio)');
    expect(md).toContain('- Cuadrícula: 12 columnas · separación 16 px · margen 24 px');
    expect(md).toContain('- Estilo: Blanco limpio (SaaS limpio, modo claro)');
    expect(md).toContain('- Elementos: 4 (1 Rectángulo, 1 Imagen, 1 Gráfica de dispersión, 1 Círculo)');
    expect(md).toContain('- Imagen del plano: `ventas-del-mes.png`');
  });

  it('elementos numerados en orden de lectura con columnas y porcentajes', () => {
    const order = [...md.matchAll(/^### (E\d+) · (.+)$/gm)].map((m) => `${m[1]} ${m[2]}`);
    expect(order).toEqual(['E1 Rectángulo — "KPI"', 'E2 Imagen — "Logo"', 'E3 Gráfica de dispersión', 'E4 Círculo — "Gráfico de completitud"']);
    expect(block(md, 'E1')).toContain('- Posición: x 24, y 24 · tamaño 336×132 px · columnas 1–3 · 23.3 % × 14.7 % del lienzo');
    expect(block(md, 'E3')).toContain('columnas 1–4');
    expect(block(md, 'E4')).toContain('columnas 5–7');
    expect(block(md, 'E2')).toContain('columnas 11–12');
    expect(block(md, 'E1')).toContain('(`shape:rect`)');
    expect(block(md, 'E4')).toContain('(`shape:ellipse`)');
    expect(block(md, 'E3')).toContain('(`component:chart-scatter`)');
  });

  it('las notas van tal cual en blockquote y entran al checklist', () => {
    expect(block(md, 'E1')).toContain('- Nota del usuario:\n  > Es el indicador principal.\n  > Muestra las ventas totales del mes.');
    expect(block(md, 'E4')).toContain('  > Debe mostrar el 72 % de avance del proyecto.');
    expect(block(md, 'E2')).not.toContain('Nota del usuario');
    const checklist = md.slice(md.indexOf('## 5.'));
    expect(checklist).toContain('- [ ] E1: Es el indicador principal. Muestra las ventas totales del mes.');
    expect(checklist).toContain('- [ ] E4: Debe mostrar el 72 % de avance del proyecto.');
    expect(checklist).toContain('- [ ] Cuadrícula de 12 columnas');
    expect(checklist).toContain('`DATA`');
  });

  it('la imagen se referencia como <nombre>_assets/<archivo> y sale en assets', () => {
    expect(block(md, 'E2')).toContain('- Imagen: `ventas-del-mes_assets/logo.jpg`');
    expect(r.assets).toHaveLength(1);
    expect(r.assets[0]).toMatchObject({ relPath: 'ventas-del-mes_assets/logo.jpg', fileName: 'logo.jpg', mime: 'image/jpeg' });
    expect(r.assets[0].base64).toBe(TINY_JPEG.split(',')[1]);
    expect(r.assets[0].base64).not.toMatch(/[,\s]/);
  });

  it('incluye paleta, tipografía, forma, gráficas y variables CSS (sección 2)', () => {
    const s2 = md.slice(md.indexOf('## 2.'), md.indexOf('## 3.'));
    const t = getStyle('saas-limpio');
    for (const c of Object.values(t.palette).flat()) expect(s2).toContain(c.toLowerCase());
    expect(s2).toContain('| series | #2563eb, #7c3aed');
    expect(s2).toContain('Títulos: Manrope 700 · Texto: Manrope · Cifras: Manrope 800');
    expect(s2).toContain('Tarjetas: elevadas, radio 12 px, borde 1 px, sombra suave');
    expect(s2).toContain('fonts.googleapis.com');
    expect(s2).toContain(':root {');
    expect(s2).toContain('--series-1: #2563eb;');
    expect(s2).toContain('--bg: #f1f3f6;');
  });

  it('el mapa ASCII mide 96 columnas, tiene ≥ 12 líneas y todas las ids', () => {
    const map = md.slice(md.indexOf('```text') + 8, md.indexOf('```', md.indexOf('```text') + 8)).replace(/\n$/, '');
    const lines = map.split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(12);
    expect(lines.length).toBe(asciiRows(doc));
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(ASCII_COLS);
    expect(Math.max(...lines.map((l) => l.length))).toBeGreaterThan(80);
    for (const id of ['E1', 'E2', 'E3', 'E4']) expect(map).toContain(id);
    expect(map).toContain('+');
  });

  it('lista por filas bajo el mapa', () => {
    expect(md).toContain('- **Fila 1:** E1 Rectángulo "KPI" (col 1–3) · E2 Imagen "Logo" (col 11–12)');
    expect(md).toContain('- **Fila 2:** E3 Gráfica de dispersión (col 1–4) · E4 Círculo "Gráfico de completitud" (col 5–7)');
  });
});

describe('planMarkdown: otros casos', () => {
  it('excluye los elementos ocultos y renumera', () => {
    const doc = userCaseDoc('es');
    doc.pages[0].elements.find((e) => e.id === 'scatter1')!.hidden = true;
    const r = plan(doc);
    expect(r.markdown).not.toContain('Gráfica de dispersión');
    expect(r.markdown).toContain('- Elementos: 3');
    expect([...r.markdown.matchAll(/^### (E\d+) ·/gm)].map((m) => m[1])).toEqual(['E1', 'E2', 'E3']);
    expect(r.ids.map((x) => x.id)).not.toContain('scatter1');
    doc.pages[0].elements.find((e) => e.id === 'logo1')!.hidden = true;
    expect(plan(doc).assets).toHaveLength(0);
  });

  it('las imágenes con el mismo nombre no chocan (logo.jpg, logo-2.jpg, logo-3.jpg)', () => {
    const doc = userCaseDoc('es');
    const logo = doc.pages[0].elements.find((e) => e.id === 'logo1')!;
    const copies = [2, 3].map((n) => ({ ...structuredClone(logo), id: `logo${n}`, y: 24 + n * 100 })) as DashElement[];
    doc.pages[0].elements.push(...copies);
    const r = plan(doc);
    expect(r.assets.map((a) => a.fileName).sort()).toEqual(['logo-2.jpg', 'logo-3.jpg', 'logo.jpg']);
    expect(new Set(r.assets.map((a) => a.relPath)).size).toBe(3);
    for (const a of r.assets) expect(r.markdown).toContain(`\`${a.relPath}\``);
  });

  it('muestra "dentro de E1" cuando un elemento cabe 100 % en un rect', () => {
    const doc = userCaseDoc('es');
    doc.pages[0].elements.push({ id: 'big', kind: 'rect', x: 0, y: 0, width: 1440, height: 520, rotation: 0, label: 'Fondo', note: '', style: {} });
    const r = plan(doc);
    expect(r.markdown).toContain('- Contiene / está dentro de: dentro de E1');
    expect(r.markdown).toMatch(/contiene E2, E3/);
  });

  it('documento vacío: no truena y el mapa tiene ≥ 12 líneas', () => {
    const doc = userCaseDoc('es');
    doc.pages[0].elements = [];
    doc.name = '';
    const r = planMarkdown(doc, getStyle('saas-limpio'), { ...opts, imageName: 'dashboard.png', assetsDir: 'dashboard_assets' });
    expect(r.markdown).toContain('(sin elementos)');
    expect(r.markdown).toContain('# Dashboard — Plano de dashboard');
    expect(docSlug(doc)).toBe('dashboard');
  });

  it('el .md sale en doc.lang (inglés) con todos los textos traducidos', () => {
    const doc = userCaseDoc('en');
    const md = plan(doc).markdown;
    expect(md).toContain('# Monthly sales — Dashboard blueprint');
    expect(md).toContain('## 0. Instructions for the AI');
    expect(md).toContain('use a CSS Grid with 12 columns');
    expect(md).toContain('### E1 · Rectangle — "KPI"');
    expect(md).toContain('columns 1–3');
    expect(md).toContain('> This is the main indicator.');
    expect(md).not.toMatch(/export\.md\.|file\.|styles\./);
    expect(md).not.toContain('Instrucciones');
  });

  it('ninguna clave sin traducir en un plano con los 24 moldes y todos los estilos (ES y EN)', () => {
    for (const lang of ['es', 'en'] as const) {
      for (const st of listStyles()) {
        const doc = buildShowcaseDoc(lang, st.id);
        doc.pages[0].elements[2].note = 'Nota\nmultilínea';
        const md = planMarkdown(doc, st, opts).markdown;
        expect(md, `${lang} ${st.id}`).not.toMatch(/\bexport\.md\.|\bcomponent\.|\bkind\.|\bfamily\.|\buse\.|undefined|\[object/);
        expect([...md.matchAll(/^### E\d+ ·/gm)]).toHaveLength(doc.pages[0].elements.length);
      }
    }
  });

  it('rotación, estilo propio, grupo, puntos de línea y texto se exportan', () => {
    const doc = userCaseDoc('es');
    doc.pages[0].elements.push(
      { id: 'ln', kind: 'arrow', x: 100, y: 600, width: 0, height: 0, rotation: 0, label: '', note: '', style: { stroke: '#FF0000' }, points: [0, 0, 120, 0] },
      { id: 'tx', kind: 'text', x: 24, y: 700, width: 200, height: 30, rotation: 15, label: 'Hola\nmundo', note: '', style: { textColor: '#112233', fontSize: 18 }, align: 'center', groupId: 'g1' },
      { id: 'tx2', kind: 'text', x: 24, y: 760, width: 200, height: 30, rotation: 0, label: 'Otro', note: '', style: {}, align: 'left', groupId: 'g1' },
    );
    const md = plan(doc).markdown;
    expect(md).toContain('- Puntos: (100, 600) → (220, 600)');
    expect(md).toContain('- Estilo propio: borde #ff0000');
    expect(md).toContain('- Rotación: 15°');
    expect(md).toContain('- Estilo propio: texto #112233, tamaño de letra 18 px');
    expect(md).toContain('- Grupo: G1 (con E');
    expect(md).toContain('- Texto: "Hola ⏎ mundo"');
  });

  it('los textos del KPI incluyen valor, variación y dirección', () => {
    const doc = userCaseDoc('es');
    doc.pages[0].elements.push({ id: 'k2', kind: 'component', componentType: 'kpi', x: 600, y: 500, width: 336, height: 132, rotation: 0, label: 'Ventas totales', note: '', style: {}, props: { value: '$1.2M', delta: '+8.4%', deltaDirection: 'up', sparkline: true } });
    const md = plan(doc).markdown;
    expect(md).toContain('valor "$1.2M" · variación "+8.4%" (sube)');
    expect(md).toContain('### E5 · KPI — "Ventas totales"');
  });
});

describe('mapa ASCII', () => {
  it('la capa superior gana cuando dos cajas se enciman', () => {
    const doc = userCaseDoc('es');
    doc.pages[0].elements = [
      { id: 'a', kind: 'rect', x: 0, y: 0, width: 720, height: 450, rotation: 0, label: 'Abajo', note: '', style: {} },
      { id: 'b', kind: 'rect', x: 360, y: 225, width: 720, height: 450, rotation: 0, label: 'Arriba', note: '', style: {} },
    ];
    const ids = new Map([['a', 'E1'], ['b', 'E2']]);
    const map = asciiMap(doc, doc.pages[0].elements, ids, (e) => e.label);
    const lines = map.split('\n');
    expect(lines[0].startsWith('+')).toBe(true);
    expect(map).toContain('E2 Arriba');
    // la esquina superior izquierda de la caja de arriba (columna 24, fila 7) existe y no queda tapada
    const row = lines[Math.floor((225 / 900) * asciiRows(doc))];
    expect(row[24]).toBe('+');
  });
  it('caracteres no ASCII se limpian (acentos)', () => {
    const doc = userCaseDoc('es');
    const ids = new Map(doc.pages[0].elements.map((e, i) => [e.id, `E${i + 1}`]));
    const map = asciiMap(doc, doc.pages[0].elements, ids, (e) => e.label);
    expect(map).not.toMatch(/[^\x20-\x7e\n]/);
  });
});

describe('proyecto .mmd', () => {
  it('ida y vuelta serialize → parse idéntica (incluida la imagen)', () => {
    const doc = userCaseDoc('es');
    const res = parseProject(serializeProject(doc));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.doc).toEqual(doc);
      const img = res.doc.pages[0].elements.find((e) => e.kind === 'image');
      expect(img && 'src' in img && img.src).toBe(TINY_JPEG);
    }
  });
  it('ida y vuelta con el plano de 24 moldes', () => {
    const doc = buildShowcaseDoc('en', 'terminal-fosforo-verde');
    const res = parseProject(serializeProject(doc));
    expect(res.ok && JSON.stringify(res.doc)).toBe(JSON.stringify(doc));
  });
  it('acepta BOM al inicio', () => {
    expect(parseProject('\uFEFF' + serializeProject(userCaseDoc('es'))).ok).toBe(true);
  });

  const bad = (text: string) => {
    const r = parseProject(text);
    expect(r.ok).toBe(false);
    return r.ok ? null : r.error;
  };
  it('rechaza archivos ajenos con un código claro', () => {
    expect(bad('esto no es json')?.code).toBe('notJson');
    expect(bad('')?.code).toBe('notJson');
    expect(bad('[1,2,3]')?.code).toBe('notObject');
    expect(bad('42')?.code).toBe('notObject');
    expect(bad('{"hola":"mundo"}')?.code).toBe('notMmd');
    expect(bad(JSON.stringify({ app: 'otra-app', version: 1 }))?.code).toBe('notMmd');
    expect(bad(JSON.stringify({ app: 'meet-my-data', version: 3 }))?.code).toBe('badVersion');
    expect(bad(JSON.stringify({ app: 'meet-my-data', version: '1' }))?.code).toBe('badVersion');
  });
  it('rechaza proyectos dañados: campos y elementos inválidos', () => {
    const good = JSON.parse(serializeProject(userCaseDoc('es')));
    const mut = (fn: (d: Record<string, unknown> & { pages: { elements: Record<string, unknown>[] }[] }) => void) => {
      const d = structuredClone(good);
      fn(d);
      return bad(JSON.stringify(d));
    };
    expect(mut((d) => delete d.name)?.code).toBe('badField');
    expect(mut((d) => (d.lang = 'fr'))?.code).toBe('badField');
    expect(mut((d) => (d.canvas = { width: 0, height: 10 }))?.code).toBe('badField');
    expect(mut((d) => (d.grid = {}))?.code).toBe('badField');
    expect(mut((d) => (d.style = {}))?.code).toBe('badField');
    expect(mut((d) => (d.pages[0].elements = 'x' as never))?.code).toBe('badField');
    expect(mut((d) => delete d.pages[0].elements[0].id)?.code).toBe('badElement');
    expect(mut((d) => (d.pages[0].elements[0].kind = 'cohete'))?.code).toBe('badElement');
    expect(mut((d) => (d.pages[0].elements[0].width = 'ancho'))?.code).toBe('badElement');
    expect(mut((d) => (d.pages[0].elements[1].componentType = 'nada'))?.code).toBe('badElement');
    expect(mut((d) => delete d.pages[0].elements[3].src)?.code).toBe('badElement');
    expect(mut((d) => (d.pages[0].elements[1].id = d.pages[0].elements[0].id))?.code).toBe('badElement');
    expect(mut((d) => (d.pages[0].elements[0] = null as never))?.code).toBe('badElement');
  });
  it('completa lo opcional que falte sin tocar lo demás', () => {
    const doc = JSON.parse(serializeProject(userCaseDoc('es')));
    delete doc.pages[0].elements[0].note;
    delete doc.pages[0].elements[0].style;
    delete doc.description;
    const r = parseProject(JSON.stringify(doc));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doc.pages[0].elements[0].note).toBe('');
      expect(r.doc.pages[0].elements[0].style).toEqual({});
      expect(r.doc.description).toBe('');
    }
  });
});

describe('guía de estilo', () => {
  it('styleCss trae solo el bloque :root con paleta, tipografía y series', () => {
    for (const t of listStyles()) {
      const css = styleCss(t);
      expect(css.startsWith(':root {')).toBe(true);
      expect(css.trimEnd().endsWith('}')).toBe(true);
      expect(css).not.toMatch(/\n\s*\.[a-z]/);
      t.palette.series.forEach((c, i) => expect(css).toContain(`--series-${i + 1}: ${c.toLowerCase()};`));
      expect(css).toContain(`--bg: ${t.palette.background.toLowerCase()};`);
      expect(css).toContain('--font-heading:');
      expect(css).toContain('--radius:');
      expect(cssVars(t).length).toBeGreaterThan(30);
    }
  });
  it('styleGuideMarkdown: nombre, familia, usos, sección 2 e instrucciones para la IA (ES y EN)', () => {
    const t = getStyle('terminal-mesa-operaciones');
    const es = styleGuideMarkdown(t, 'es', { cssName: 'terminal-mesa-operaciones.css' });
    expect(es).toContain('# Guía de estilo: Mesa de operaciones');
    expect(es).toContain('Aplica este estilo a mi dashboard HTML');
    expect(es).toContain('- Familia: Terminal (modo oscuro)');
    expect(es).toContain('- Usos recomendados: Trading, Finanzas');
    expect(es).toContain('## 2. Estilo visual');
    expect(es).toContain('terminal-mesa-operaciones.css');
    expect(es).toContain('IBM Plex Mono');
    const en = styleGuideMarkdown(t, 'en');
    expect(en).toContain('# Style guide: Trading Floor');
    expect(en).toContain('Apply this style to my HTML dashboard');
    expect(en).toContain('- Family: Terminal (dark mode)');
    expect(en).not.toMatch(/export\.md\./);
  });
});

describe('versión y atajos', () => {
  it('APP_VERSION coincide con package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(APP_VERSION).toBe(pkg.version);
  });
  it('shortcutFor mapea Ctrl+N/O/S/Shift+S/E y nada más', () => {
    const k = (key: string, extra = {}) => shortcutFor({ key, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...extra });
    expect(k('n')).toBe('new');
    expect(k('O')).toBe('open');
    expect(k('s')).toBe('save');
    expect(k('S', { shiftKey: true })).toBe('saveAs');
    expect(k('e')).toBe('exportPlan');
    expect(k('z')).toBeNull();
    expect(k('s', { ctrlKey: false })).toBeNull();
    expect(k('s', { altKey: true })).toBeNull();
    expect(k('n', { shiftKey: true })).toBeNull();
    expect(k('s', { ctrlKey: false, metaKey: true })).toBe('save');
  });
  it('no se disparan con el foco en un input, textarea, select o campo editable', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) expect(isTypingTarget({ tagName } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: false } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
