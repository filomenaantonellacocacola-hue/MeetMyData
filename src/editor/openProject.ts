// Abrir proyectos desde "Mis proyectos", recientes, la carpeta compartida o el aviso de "Nuevo dashboard".
// Un proyecto ya abierto no se duplica: se va a su pestaña. DUEÑA: Astra.
import { create } from 'zustand';
import { parseProject } from '../export/project';
import { readPath, workspace, type WorkspaceEntry } from '../lib/bridge';
import { translate } from '../i18n';
import { useUiStore } from '../store/ui';
import { useWorkspace, type OpenOpts } from '../store/workspace';
import type { TabSource } from '../store/workspace';
import type { MMDDocument } from '../types/document';
import type { StyleTokens } from '../types/style';
import { reconcileEmbeddedStyles } from '../export/embedStyles';
import { addEmbeddedToUserStyles, useUserStyles } from '../styles/userStyles';
import { getBrowserProject } from '../store/projects';
import { askConfirm, showErrorDialog } from '../ui/dialogs';

const t = (key: string, vars?: Record<string, string | number>) => translate(useUiStore.getState().lang, key, vars);
const samePath = (a?: string, b?: string) => !!a && !!b && a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

export const findTabByPath = (filePath: string) => useWorkspace.getState().tabs.find((x) => samePath(x.filePath, filePath));

async function fail(detail: string) {
  await showErrorDialog(t('file.error.title'), detail);
}

/** Abre un .mmd por ruta absoluta (escritorio) en una pestaña (o va a la que ya lo tiene). */
export async function openPathInTab(filePath: string, source: TabSource = 'file'): Promise<boolean> {
  const already = findTabByPath(filePath);
  if (already) {
    useWorkspace.getState().switchTo(already.id);
    return true;
  }
  let text: string | undefined;
  try {
    const res = await readPath(filePath, 'text');
    text = res.canceled ? undefined : res.text;
  } catch (e) {
    await fail(`${t('file.error.read')} ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
  if (typeof text !== 'string') {
    await fail(t('editor.proj.missing', { path: filePath }));
    return false;
  }
  const parsed = parseProject(text);
  if (!parsed.ok) {
    await fail(t(`file.error.${parsed.error.code}`, { detail: parsed.error.detail ?? '' }));
    return false;
  }
  openParsedDoc(parsed.doc, { filePath, source });
  return true;
}

/** Abre un proyecto de la carpeta compartida (proyectos/). */
export const openWorkspaceEntry = (e: WorkspaceEntry) => openPathInTab(e.filePath, 'workspace');

/** Abre un proyecto guardado en el navegador. */
export async function openBrowserProject(id: string): Promise<boolean> {
  const tab = useWorkspace.getState().tabs.find((x) => x.browserId === id);
  if (tab) {
    useWorkspace.getState().switchTo(tab.id);
    return true;
  }
  const rec = await getBrowserProject(id);
  if (!rec) {
    await fail(t('editor.proj.missing', { path: id }));
    return false;
  }
  const parsed = parseProject(JSON.stringify(rec.doc));
  if (!parsed.ok) {
    await fail(t(`file.error.${parsed.error.code}`, { detail: parsed.error.detail ?? '' }));
    return false;
  }
  openParsedDoc(parsed.doc, { browserId: id, source: 'browser' });
  return true;
}

// ------------------------------------------------------------------ aviso "Nuevo dashboard"
export const useNewProjectNotice = create<{ entry: WorkspaceEntry | null; show(e: WorkspaceEntry): void; hide(): void }>((set) => ({
  entry: null,
  show: (entry) => set({ entry }),
  hide: () => set({ entry: null }),
}));

/** Escritorio: avisa cuando aparece un .mmd NUEVO en proyectos/ (p. ej. la skill dejó un dashboard).
 *  Lo que ya estaba al arrancar, lo que esta misma app guarda y lo que ya está abierto no avisa. */
export function startWorkspaceWatch(): () => void {
  const ws = workspace();
  if (!ws) return () => undefined;
  const known = new Set<string>();
  let ready = false;
  const consider = (entries: WorkspaceEntry[], notify: boolean) => {
    for (const e of entries) {
      if (e.kind !== 'project' || known.has(e.filePath)) continue;
      known.add(e.filePath);
      if (notify && !findTabByPath(e.filePath)) useNewProjectNotice.getState().show(e);
    }
  };
  ws.list()
    .then((list) => consider(list, false))
    .catch(() => undefined)
    .finally(() => {
      ready = true;
    });
  const off = ws.onChange((entries) => {
    // Si el primer aviso llega antes de la lista inicial, se toma como base.
    consider(entries, ready);
    ready = true;
  });
  return () => {
    off();
    useNewProjectNotice.getState().hide();
  };
}

// ------------------------------------------------------------------ estilos propios incrustados
/** El proyecto trae estilos propios que no están en Mis estilos: ya se ven bien; se ofrece guardarlos. */
export async function offerEmbeddedStyles(list: StyleTokens[]): Promise<void> {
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

/** Abre un proyecto ya leído en una pestaña: valida sus estilos incrustados (un archivo ajeno no rompe el lienzo),
 *  los deja registrados para que se vea igual que cuando se guardó, y (con `offer`) ofrece agregarlos a Mis estilos. */
export function openParsedDoc(doc: MMDDocument, opts: OpenOpts, offer = true): { id: string; existed: boolean } {
  const rec = reconcileEmbeddedStyles(doc, useUserStyles.getState().items.map((i) => i.tokens));
  useUiStore.getState().setPreviewStyle(null);
  const r = useWorkspace.getState().openDocument(rec.doc, opts);
  if (offer && !r.existed) {
    const broken = rec.reports.filter((x) => x.dropped === 'invalid').map((x) => x.id || '?');
    if (broken.length) useUiStore.getState().showToast(t('styles.embedded.dropped', { names: broken.join(', ') }));
    if (rec.offer.length) void offerEmbeddedStyles(rec.offer);
  }
  return r;
}
