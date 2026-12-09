// Abrir y guardar proyectos POR PESTAÑA (T11). Cada pestaña sabe dónde vive (filePath en escritorio, browserId en la web):
//  - Abrir: el .mmd del disco se abre en una pestaña nueva (si ya está abierto, se va a su pestaña).
//  - Guardar: escritorio = a su archivo (la primera vez, diálogo en proyectos/ de la carpeta compartida);
//    web = a "Mis proyectos" del navegador. "Guardar como" (web: "Descargar .mmd") baja/escribe una copia.
// DUEÑA: Astra.
import { parseProject, serializeProject } from '../export/project';
import { docSlug } from '../export/markdown';
import { isElectron, openFile, saveFiles, workspace, type OpenResult, type SaveRequest } from '../lib/bridge';
import { translate } from '../i18n';
import { PROJECT_EXT } from '../types/document';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { useWorkspace } from '../store/workspace';
import { showErrorDialog } from '../ui/dialogs';
import { docWithEmbeddedStyles } from '../styles/catalog';
import { findTabByPath, openParsedDoc } from './openProject';

const t = (key: string, vars?: Record<string, string | number>) => translate(useUiStore.getState().lang, key, vars);
const toast = (msg: string) => useUiStore.getState().showToast(msg);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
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

/** Nombre propuesto en el diálogo de "Guardar" de un proyecto nuevo: carpeta proyectos/ de la carpeta compartida. */
export async function defaultSavePath(fileName: string): Promise<string> {
  try {
    const root = await workspace()?.root();
    if (root) return `${root.replace(/[\\/]+$/, '')}/proyectos/${fileName}`;
  } catch {
    /* sin carpeta compartida: el diálogo propone su carpeta de siempre */
  }
  return fileName;
}

// ------------------------------------------------------------------ abrir
/** Archivo → Abrir: un .mmd del disco, en pestaña nueva. */
export async function openProjectFile(): Promise<void> {
  await once(async () => {
    let res: OpenResult;
    try {
      res = await openFile({ filters: MMD_FILTER, as: 'text' });
    } catch (e) {
      await showErrorDialog(t('file.error.title'), `${t('file.error.read')} ${errMsg(e)}`);
      return;
    }
    if (res.canceled) return;
    if (res.filePath) {
      const already = findTabByPath(res.filePath);
      if (already) {
        useWorkspace.getState().switchTo(already.id);
        return;
      }
    }
    if (typeof res.text !== 'string') {
      await showErrorDialog(t('file.error.title'), t('file.error.read'));
      return;
    }
    const parsed = parseProject(res.text);
    if (!parsed.ok) {
      await showErrorDialog(t('file.error.title'), t(`file.error.${parsed.error.code}`, { detail: parsed.error.detail ?? '' }));
      return;
    }
    openParsedDoc(parsed.doc, { filePath: res.filePath, source: res.filePath ? 'file' : 'new' });
    toast(t('file.opened', { name: res.name ?? parsed.doc.name }));
  });
}

// ------------------------------------------------------------------ guardar
/** Escritorio: guarda el proyecto activo en SU archivo (o pregunta dónde la primera vez / con "Guardar como"). */
export async function saveToFile(asNew = false): Promise<boolean> {
  return (await once(() => saveToFileInner(asNew))) ?? false;
}

async function saveToFileInner(asNew: boolean): Promise<boolean> {
  const ws = useWorkspace.getState();
  const tab = ws.tabs.find((x) => x.id === ws.activeId);
  if (!tab) return false;
  const doc = useDocStore.getState().doc;
  const fileName = `${docSlug(doc)}.${PROJECT_EXT}`;
  const req: SaveRequest = { defaultName: tab.filePath ?? (await defaultSavePath(fileName)), filters: MMD_FILTER, main: { text: serializeProject(docWithEmbeddedStyles(doc)) } };
  if (!asNew && tab.filePath && isElectron()) req.targetPath = tab.filePath;
  try {
    const res = await saveFiles(req);
    if (res.canceled) return false;
    if (res.filePath) useWorkspace.getState().setTabInfo(tab.id, { filePath: res.filePath, source: 'file', browserId: undefined });
    // Si hubo cambios mientras se guardaba, la pestaña sigue "sin guardar".
    if (useWorkspace.getState().activeId === tab.id && useDocStore.getState().doc === doc) useDocStore.getState().markSaved();
    toast(res.filePath && asNew ? t('file.savedAs', { path: baseName(res.filePath) }) : t('file.saved'));
    return true;
  } catch (e) {
    await showErrorDialog(t('file.error.title'), t('file.error.save', { msg: errMsg(e) }));
    return false;
  }
}

/** Web: "Descargar .mmd" baja una copia del proyecto activo (no cambia dónde vive ni lo marca como guardado). */
export async function downloadCopy(): Promise<boolean> {
  return (
    (await once(async () => {
      try {
        const doc = useDocStore.getState().doc;
        const res = await saveFiles({ defaultName: `${docSlug(doc)}.${PROJECT_EXT}`, filters: MMD_FILTER, main: { text: serializeProject(docWithEmbeddedStyles(doc)) } });
        if (res.canceled) return false;
        toast(t('file.savedAs', { path: res.filePath ? baseName(res.filePath) : `${docSlug(doc)}.${PROJECT_EXT}` }));
        return true;
      } catch (e) {
        await showErrorDialog(t('file.error.title'), t('file.error.save', { msg: errMsg(e) }));
        return false;
      }
    })) ?? false
  );
}

/** Archivo → Guardar como: escritorio, elegir otro archivo; web, descargar una copia. */
export const saveActiveAs = () => (isElectron() ? saveToFile(true) : downloadCopy());
