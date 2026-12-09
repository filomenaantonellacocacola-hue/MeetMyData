// Acciones de las pestañas de proyectos: cerrar (preguntando si hay cambios), abrir desde "Mis proyectos",
// guardar en el navegador. La lógica con diálogos vive aquí para probarla y para usarla desde la barra,
// el menú contextual y los atajos. DUEÑA: Astra.
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { useWorkspace, type ProjectTab } from '../store/workspace';
import { translate } from '../i18n';
import { isElectron } from '../lib/bridge';
import { exportCanvasImage } from '../lib/canvasExport';
import { askDiscard, useDialogStore } from '../ui/dialogs';
import { saveToFile } from './projectFiles';
import { putBrowserProject } from '../store/projects';
import { docWithEmbeddedStyles } from '../styles/catalog';

const t = (key: string, vars?: Record<string, string | number>) => translate(useUiStore.getState().lang, key, vars);

/** ¿La pestaña tiene cambios sin guardar? (la activa se mira en el store en vivo). */
export function tabDirty(tab: ProjectTab): boolean {
  const w = useWorkspace.getState();
  return tab.id === w.activeId ? useDocStore.getState().dirty : tab.session.dirty;
}

export function tabTitle(tab: ProjectTab): string {
  const w = useWorkspace.getState();
  const name = tab.id === w.activeId ? useDocStore.getState().doc.name : tab.session.doc.name;
  return name.trim() || t('topbar.docNamePlaceholder');
}

/** Cierra una pestaña. Si tiene cambios, pregunta (guardar / descartar / cancelar). false = no se cerró. */
export async function closeTab(id: string): Promise<boolean> {
  const w = useWorkspace.getState();
  const tab = w.tabs.find((x) => x.id === id);
  if (!tab) return true;
  if (tabDirty(tab)) {
    // Para ver de qué proyecto se habla (y para que "Guardar" actúe sobre él) se pasa a esa pestaña.
    useWorkspace.getState().switchTo(id);
    const choice = await askDiscard(tabTitle(tab));
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      const ok = await saveActiveTab();
      if (!ok || useDocStore.getState().dirty) return false;
    }
  }
  useWorkspace.getState().closeTabNow(id);
  return true;
}

/** Cierra todas menos `keepId`, de una en una; se detiene si la persona cancela. */
export async function closeOtherTabs(keepId: string): Promise<boolean> {
  const others = useWorkspace.getState().tabs.filter((x) => x.id !== keepId).map((x) => x.id);
  for (const id of others) if (!(await closeTab(id))) return false;
  useWorkspace.getState().switchTo(keepId);
  return true;
}

export function goRelativeTab(dir: -1 | 1): void {
  const { tabs, activeId, switchTo } = useWorkspace.getState();
  if (tabs.length < 2) return;
  const i = tabs.findIndex((x) => x.id === activeId);
  switchTo(tabs[(i + dir + tabs.length) % tabs.length].id);
}

/** "Guardar" del proyecto activo, según dónde vive. */
export async function saveActiveTab(): Promise<boolean> {
  // Escritorio: a archivo (como siempre). Web: a "Mis proyectos" del navegador.
  return isElectron() ? saveToFile(false) : saveToBrowser();
}

/** Miniatura barata: PNG chico de la página activa (si algo falla, sin miniatura). */
export async function captureThumb(width = 240): Promise<string | undefined> {
  try {
    const w = useDocStore.getState().doc.canvas.width;
    const url = await exportCanvasImage({ pixelRatio: Math.min(1, Math.max(0.05, width / w)) });
    return url.length < 60_000 ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Web: "Guardar" = guardar en "Mis proyectos" del navegador (IndexedDB) y marcar como guardado. */
export async function saveToBrowser(): Promise<boolean> {
  const ws = useWorkspace.getState();
  const tab = ws.tabs.find((x) => x.id === ws.activeId);
  if (!tab) return false;
  try {
    const doc = useDocStore.getState().doc;
    const thumb = await captureThumb();
    const id = await putBrowserProject(docWithEmbeddedStyles(doc), { id: tab.browserId, thumb });
    useWorkspace.getState().setTabInfo(tab.id, { browserId: id, source: 'browser' });
    // Si hubo cambios mientras se guardaba, la pestaña sigue "sin guardar".
    if (useDocStore.getState().doc === doc) useDocStore.getState().markSaved();
    useUiStore.getState().showToast(t('editor.proj.savedBrowser', { name: doc.name }));
    return true;
  } catch (e) {
    useUiStore.getState().showToast(t('editor.proj.saveFailed', { msg: e instanceof Error ? e.message : String(e) }));
    return false;
  }
}

/** ¿Hay un diálogo abierto? Los atajos de pestañas esperan. */
export const dialogOpen = () => useDialogStore.getState().dialog !== null;
