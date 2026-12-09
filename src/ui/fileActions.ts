// Acciones de archivo y exportación. La lógica "pura" vive en src/export; aquí solo se junta
// el estado de la app y se llama a saveFiles/openFile.
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { translate } from '../i18n';
import { dataUrlToBase64, isElectron, openFile, saveFiles, type OpenResult, type SaveRequest, type SaveResult } from '../lib/bridge';
import { exportCanvasImage } from '../lib/canvasExport';
import { PROJECT_EXT, STYLE_EXT } from '../types/document';
import { resolveTokens, getStyle, listStyles, listUserStyles, lookupStyle, docWithEmbeddedStyles } from '../styles/catalog';
import { addEmbeddedToUserStyles, importStyleText, useUserStyles } from '../styles/userStyles';
import { planMarkdown, docSlug } from '../export/markdown';
import { parseProject, serializeProject } from '../export/project';
import { reconcileEmbeddedStyles } from '../export/embedStyles';
import { serializeStyleFile, styleFileName } from '../export/styleFile';
import { styleCatalogFileName, styleCatalogMarkdown } from '../export/styleCatalogMd';
import { guideSlug, styleCss, styleGuideMarkdown } from '../export/styleGuide';
import { APP_VERSION } from '../export/version';
import type { StyleTokens } from '../types/style';
import { askConfirm, askDiscard, showErrorDialog } from './dialogs';

const t = (key: string, vars?: Record<string, string | number>) => translate(useUiStore.getState().lang, key, vars);
const toast = (msg: string) => useUiStore.getState().showToast(msg);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Ruta del último archivo .mmd guardado o abierto (solo en memoria). */
let currentPath: string | null = null;
export const getCurrentPath = () => currentPath;
export const resetCurrentPath = () => {
  currentPath = null;
};

/** El puente puede aceptar una ruta destino para guardar sin preguntar (si no, abre el diálogo). */

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const shownPath = (r: SaveResult) => r.filePath ?? '';

const MMD_FILTER = [{ name: 'Meet my data', extensions: [PROJECT_EXT] }];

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

// ------------------------------------------------------------------ proyecto (.mmd)
async function saveProjectInner(asNew: boolean): Promise<boolean> {
  const { doc } = useDocStore.getState();
  const req: SaveRequest = {
    defaultName: `${docSlug(doc)}.${PROJECT_EXT}`,
    filters: MMD_FILTER,
    main: { text: serializeProject(docWithEmbeddedStyles(doc)) },
  };
  if (!asNew && currentPath && isElectron()) req.targetPath = currentPath;
  try {
    const res = await saveFiles(req);
    if (res.canceled) return false;
    if (res.filePath) currentPath = res.filePath;
    useDocStore.getState().markSaved();
    toast(res.filePath && asNew ? t('file.savedAs', { path: baseName(res.filePath) }) : t('file.saved'));
    return true;
  } catch (e) {
    await showErrorDialog(t('file.error.title'), t('file.error.save', { msg: errMsg(e) }));
    return false;
  }
}

export const saveProject = (asNew = false) => once(() => saveProjectInner(asNew)).then((r) => r ?? false);

/** Si hay cambios sin guardar, pregunta. Devuelve false si la persona canceló. */
async function confirmLeave(): Promise<boolean> {
  const s = useDocStore.getState();
  if (!s.dirty) return true;
  const choice = await askDiscard(s.doc.name || t('topbar.docNamePlaceholder'));
  if (choice === 'cancel') return false;
  if (choice === 'save') return saveProjectInner(false);
  return true;
}

export async function newProject(): Promise<void> {
  await once(async () => {
    if (!(await confirmLeave())) return;
    useDocStore.getState().newDocument(useUiStore.getState().lang);
    useUiStore.getState().setPreviewStyle(null);
    currentPath = null;
    toast(t('file.created'));
  });
}

export async function openProject(): Promise<void> {
  await once(async () => {
    if (!(await confirmLeave())) return;
    let res: OpenResult;
    try {
      res = await openFile({ filters: MMD_FILTER, as: 'text' });
    } catch (e) {
      await showErrorDialog(t('file.error.title'), `${t('file.error.read')} ${errMsg(e)}`);
      return;
    }
    if (res.canceled) return;
    if (typeof res.text !== 'string') {
      await showErrorDialog(t('file.error.title'), t('file.error.read'));
      return;
    }
    const parsed = parseProject(res.text);
    if (!parsed.ok) {
      await showErrorDialog(t('file.error.title'), t(`file.error.${parsed.error.code}`, { detail: parsed.error.detail ?? '' }));
      return;
    }
    // Estilos incrustados: se validan y se registran para este documento; si no están en Mis estilos, se ofrece agregarlos.
    const rec = reconcileEmbeddedStyles(parsed.doc, useUserStyles.getState().items.map((i) => i.tokens));
    useDocStore.getState().loadDocument(rec.doc);
    useUiStore.getState().setPreviewStyle(null);
    currentPath = res.filePath ?? null;
    toast(t('file.opened', { name: res.name ?? parsed.doc.name }));
    const broken = rec.reports.filter((r) => r.dropped === 'invalid').map((r) => r.id || '?');
    if (broken.length) toast(t('styles.embedded.dropped', { names: broken.join(', ') }));
    if (rec.offer.length) void offerEmbeddedStyles(rec.offer);
  });
}

/** El proyecto abierto trae estilos propios que no están en Mis estilos: ya se ven bien; se ofrece guardarlos. */
async function offerEmbeddedStyles(list: StyleTokens[]): Promise<void> {
  const lang = useUiStore.getState().lang;
  const names = list.map((s) => `«${s.name[lang]}»`).join(', ');
  const ok = await askConfirm({
    title: t('styles.offer.title'),
    message: t(list.length === 1 ? 'styles.offer.bodyOne' : 'styles.offer.body', { names }),
    confirmLabel: t('styles.offer.add'),
    cancelLabel: t('styles.offer.skip'),
  });
  if (!ok) return;
  for (const s of list) await addEmbeddedToUserStyles(s);
}

// ------------------------------------------------------------------ exportaciones
/** Plano para IA: <slug>.md + <slug>.png + <slug>_assets/<imágenes>. */
export async function exportPlan(): Promise<void> {
  await once(async () => {
    try {
      useUiStore.getState().setPreviewStyle(null);
      const { doc } = useDocStore.getState();
      const slug = docSlug(doc);
      const tokens = resolveTokens(doc.style);
      const plan = planMarkdown(doc, tokens, { appVersion: APP_VERSION, date: localDate(), imageName: `${slug}.png`, assetsDir: `${slug}_assets` });
      const png = await exportCanvasImage({ pixelRatio: 1 });
      const res = await saveFiles({
        defaultName: `${slug}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        main: { text: plan.markdown },
        extras: [{ relPath: `${slug}.png`, base64: dataUrlToBase64(png) }, ...plan.assets.map((a) => ({ relPath: a.relPath, base64: a.base64 }))],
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
