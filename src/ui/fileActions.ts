// Acciones de archivo y exportación. La lógica "pura" vive en src/export; aquí solo se junta
// el estado de la app y se llama a saveFiles/openFile.
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { translate } from '../i18n';
import { dataUrlToBase64, openFile, saveFiles, type SaveResult } from '../lib/bridge';
import { exportCanvasImage } from '../lib/canvasExport';
import { STYLE_EXT } from '../types/document';
import { resolveTokens, getStyle, listStyles, listUserStyles, lookupStyle } from '../styles/catalog';
import { importStyleText, useUserStyles } from '../styles/userStyles';
import { planMarkdown, docSlug, pageImageNames } from '../export/markdown';
import { serializeStyleFile, styleFileName } from '../export/styleFile';
import { styleCatalogFileName, styleCatalogMarkdown } from '../export/styleCatalogMd';
import { guideSlug, styleCss, styleGuideMarkdown } from '../export/styleGuide';
import { APP_VERSION } from '../export/version';

const t = (key: string, vars?: Record<string, string | number>) => translate(useUiStore.getState().lang, key, vars);
const toast = (msg: string) => useUiStore.getState().showToast(msg);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const shownPath = (r: SaveResult) => r.filePath ?? '';

let busy = false;
async function once<T>(fn: () => Promise<T>): Promise<T | undefined> {
  if (busy) return undefined;
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

const localDate = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ------------------------------------------------------------------ exportaciones
const settle = () =>
  new Promise<void>((resolve) => {
    // dos cuadros de animación para que Konva pinte la página; con la ventana oculta los cuadros no corren: tope de tiempo
    const done = () => setTimeout(resolve, 40);
    const t = setTimeout(done, 250);
    requestAnimationFrame(() => requestAnimationFrame(() => (clearTimeout(t), done())));
  });

/** Una imagen PNG por página (en el orden de doc.pages). Cambia de página para pintarla y deja todo como estaba
 *  (página activa y selección); no toca el historial ni marca el documento como modificado. */
export async function exportPagePngs(pixelRatio = 1): Promise<string[]> {
  const first = useDocStore.getState();
  const { doc } = first;
  if (doc.pages.length <= 1) return [await exportCanvasImage({ pixelRatio })];
  const originalPage = first.activePageId;
  const originalSel = first.selectedIds;
  const out: string[] = [];
  try {
    for (const p of doc.pages) {
      useDocStore.getState().setActivePage(p.id);
      await settle();
      out.push(await exportCanvasImage({ pixelRatio }));
    }
  } finally {
    useDocStore.getState().setActivePage(originalPage);
    useDocStore.getState().select(originalSel.filter((id) => useDocStore.getState().doc.pages.find((q) => q.id === originalPage)?.elements.some((e) => e.id === id)));
  }
  return out;
}

/** Plano para IA: <slug>.md + una imagen por página (<slug>.png, o <slug>-p1.png, <slug>-p2.png…) + <slug>_assets/<imágenes>. */
export async function exportPlan(): Promise<void> {
  await once(async () => {
    try {
      useUiStore.getState().setPreviewStyle(null);
      const { doc } = useDocStore.getState();
      const slug = docSlug(doc);
      const tokens = resolveTokens(doc.style);
      const imageNames = pageImageNames(doc, slug);
      const plan = planMarkdown(doc, tokens, { appVersion: APP_VERSION, date: localDate(), imageName: imageNames[0], imageNames, assetsDir: `${slug}_assets` });
      const pngs = await exportPagePngs(1);
      const res = await saveFiles({
        defaultName: `${slug}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        main: { text: plan.markdown },
        extras: [...plan.pageImages.map((p, i) => ({ relPath: p.fileName, base64: dataUrlToBase64(pngs[i]) })), ...plan.assets.map((a) => ({ relPath: a.relPath, base64: a.base64 }))],
      });
      if (!res.canceled) toast(t('export.done', { path: shownPath(res) || `${slug}.md` }));
    } catch (e) {
      toast(t('export.failed', { msg: errMsg(e) }));
    }
  });
}

/** Imagen PNG del lienzo (ratio 1 = tamaño real, 2 = alta resolución). */
export async function exportPng(pixelRatio: 1 | 2): Promise<void> {
  await once(async () => {
    try {
      useUiStore.getState().setPreviewStyle(null);
      const slug = docSlug(useDocStore.getState().doc);
      const png = await exportCanvasImage({ pixelRatio });
      const name = pixelRatio === 2 ? `${slug}@2x.png` : `${slug}.png`;
      const res = await saveFiles({ defaultName: name, filters: [{ name: 'PNG', extensions: ['png'] }], main: { base64: dataUrlToBase64(png) } });
      if (!res.canceled) toast(t('export.png.done', { path: shownPath(res) || name }));
    } catch (e) {
      toast(t('export.failed', { msg: errMsg(e) }));
    }
  });
}

/** Guía de un estilo (por defecto el del documento): <id>.md + <id>.css. */
export async function exportStyleGuide(styleId?: string): Promise<void> {
  await once(async () => {
    try {
      const { doc } = useDocStore.getState();
      const tokens = styleId ? getStyle(styleId) : resolveTokens(doc.style);
      const slug = guideSlug(tokens, doc.lang);
      const css = `${slug}.css`;
      const res = await saveFiles({
        defaultName: `${slug}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        main: { text: styleGuideMarkdown(tokens, doc.lang, { cssName: css }) },
        extras: [{ relPath: css, text: styleCss(tokens) }],
      });
      if (!res.canceled) toast(t('export.guide.done', { path: shownPath(res) || `${slug}.md` }));
    } catch (e) {
      toast(t('export.failed', { msg: errMsg(e) }));
    }
  });
}

// ------------------------------------------------------------------ Mis estilos (.mmstyle)
const MMSTYLE_FILTER = [{ name: 'Meet my data style', extensions: [STYLE_EXT] }];

/** "Importar estilo (.mmstyle)": elige un archivo. Escritorio: se copia a `estilos/`; web: se guarda en el navegador. */
export async function importStyleFromDialog(): Promise<void> {
  try {
    const res = await openFile({ filters: MMSTYLE_FILTER, as: 'text' });
    if (res.canceled) return;
    if (typeof res.text !== 'string') {
      toast(t('file.error.read'));
      return;
    }
    await importStyleText(res.text, res.name ?? (res.filePath ? baseName(res.filePath) : `estilo.${STYLE_EXT}`));
  } catch (e) {
    toast(t('styles.mine.importFailed', { file: errMsg(e) }));
  }
}

/** Archivos soltados sobre el muestrario. */
export async function importStyleFiles(files: File[]): Promise<void> {
  for (const f of files) {
    try {
      await importStyleText(await f.text(), f.name);
    } catch (e) {
      toast(t('styles.mine.importFailed', { file: `${f.name}: ${errMsg(e)}` }));
    }
  }
}

/** Exporta un estilo propio como `<id>.mmstyle`. */
export async function exportStyleFile(styleId: string): Promise<void> {
  await once(async () => {
    try {
      const item = useUserStyles.getState().items.find((i) => i.tokens.id === styleId);
      const tokens = item?.tokens ?? lookupStyle(styleId);
      if (!tokens) return;
      const res = await saveFiles({
        defaultName: styleFileName(tokens),
        filters: MMSTYLE_FILTER,
        main: { text: serializeStyleFile(tokens, item?.source, item?.createdAt) },
      });
      if (!res.canceled) toast(t('styles.mine.exported', { path: shownPath(res) || styleFileName(tokens) }));
    } catch (e) {
      toast(t('export.failed', { msg: errMsg(e) }));
    }
  });
}

/** Un .md con todos los estilos (de fábrica + Mis estilos) para escoger uno y decirle su id a la skill. */
export async function exportStyleCatalog(): Promise<void> {
  await once(async () => {
    try {
      const lang = useUiStore.getState().lang;
      const name = styleCatalogFileName(lang);
      const md = styleCatalogMarkdown(listStyles(), listUserStyles(), lang, { appVersion: APP_VERSION, date: localDate() });
      const res = await saveFiles({ defaultName: name, filters: [{ name: 'Markdown', extensions: ['md'] }], main: { text: md } });
      if (!res.canceled) toast(t('export.catalog.done', { path: shownPath(res) || name }));
    } catch (e) {
      toast(t('export.failed', { msg: errMsg(e) }));
    }
  });
}
