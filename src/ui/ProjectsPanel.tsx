// Panel "Mis proyectos" (Archivo → Mis proyectos) y aviso "Nuevo dashboard". DUEÑA: Astra.
// Web: proyectos guardados en el navegador (abrir, renombrar, duplicar, descargar .mmd, borrar).
// Escritorio: recientes + los .mmd de proyectos/ de la carpeta compartida.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Download, FileImage, FolderOpen, Pencil, Trash2, X } from 'lucide-react';
import { useT } from '../i18n';
import { useUiStore } from '../store/ui';
import { useWorkspace, detachTab, renameTabDoc } from '../store/workspace';
import { isElectron, readPath, saveFiles, workspace, type WorkspaceEntry } from '../lib/bridge';
import { parseProject, serializeProject } from '../export/project';
import { docSlug } from '../export/markdown';
import { PROJECT_EXT } from '../types/document';
import {
  deleteBrowserProject, duplicateBrowserProject, fileBaseName, getBrowserProject, listBrowserProjects, readRecents,
  removeRecent, renameBrowserProject, type BrowserProjectInfo, type RecentFile,
} from '../store/projects';
import { findTabByPath, openBrowserProject, openPathInTab, openWorkspaceEntry, useNewProjectNotice } from '../editor/openProject';
import './projects.css';

const fmtDate = (ms: number, lang: string) => {
  try {
    return new Date(ms).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return new Date(ms).toISOString();
  }
};

const Thumb = ({ src }: { src?: string }) => (
  <span className="pj-thumb" style={src ? { backgroundImage: `url(${src})` } : undefined} aria-hidden>
    {!src && <FileImage size={18} />}
  </span>
);

// ------------------------------------------------------------------ navegador
function BrowserList({ focus }: { focus: string | null }) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const tabs = useWorkspace((s) => s.tabs);
  const [items, setItems] = useState<BrowserProjectInfo[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setItems(await listBrowserProjects());
      setError(null);
    } catch (e) {
      setItems([]);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload, tabs]); // al guardar desde una pestaña, la lista se actualiza sola

  const download = async (id: string) => {
    const rec = await getBrowserProject(id);
    if (!rec) return;
    await saveFiles({ defaultName: `${docSlug(rec.doc)}.${PROJECT_EXT}`, filters: [{ name: 'Meet my data', extensions: [PROJECT_EXT] }], main: { text: serializeProject(rec.doc) } });
  };

  if (items === null) return <div className="pj-empty">…</div>;
  return (
    <>
      {error && <div className="pj-empty">{t('editor.proj.idbError', { msg: error })}</div>}
      {!error && items.length === 0 && <div className="pj-empty">{t('editor.proj.emptyWeb')}</div>}
      {items.map((p) => {
        const openTab = tabs.find((x) => x.browserId === p.id);
        return (
          <div key={p.id} className={'pj-row' + (focus === p.id ? ' focus' : '')} data-project-id={p.id}>
            <Thumb src={p.thumb} />
            {renaming === p.id ? (
              <RenameBox
                initial={p.name}
                onDone={async (name) => {
                  setRenaming(null);
                  if (name && name !== p.name && (await renameBrowserProject(p.id, name))) {
                    if (openTab) renameTabDoc(openTab.id, name.trim());
                    await reload();
                  }
                }}
              />
            ) : (
              <button className="pj-main" onClick={() => void openBrowserProject(p.id).then((ok) => ok && useUiStore.getState().closeProjects())}>
                <span className="pj-name">
                  {p.name}
                  {openTab && <span className="pj-open-badge">{t('editor.proj.openBadge')}</span>}
                </span>
                <span className="pj-meta">{t('editor.proj.meta', { pages: p.pages, date: fmtDate(p.updatedAt, lang) })}</span>
              </button>
            )}
            {confirm === p.id ? (
              <div className="pj-confirm" role="alertdialog">
                <span>{t('editor.proj.confirmDelete', { name: p.name })}</span>
                <button
                  className="mmd-btn danger"
                  data-confirm="yes"
                  onClick={async () => {
                    setConfirm(null);
                    await deleteBrowserProject(p.id);
                    if (openTab) detachTab(openTab.id);
                    await reload();
                  }}
                >
                  {t('editor.proj.delete')}
                </button>
                <button className="mmd-btn" data-confirm="no" onClick={() => setConfirm(null)}>
                  {t('editor.page.confirm.no')}
                </button>
              </div>
            ) : (
              <div className="pj-acts">
                <button className="pj-act" data-act="rename" title={t('editor.proj.rename')} aria-label={t('editor.proj.rename')} onClick={() => setRenaming(p.id)}>
                  <Pencil size={15} />
                </button>
                <button
                  className="pj-act"
                  data-act="duplicate"
                  title={t('editor.proj.duplicateSaved')}
                  aria-label={t('editor.proj.duplicateSaved')}
                  onClick={async () => {
                    await duplicateBrowserProject(p.id);
                    await reload();
                  }}
                >
                  <Copy size={15} />
                </button>
                <button className="pj-act" data-act="download" title={t('editor.proj.download')} aria-label={t('editor.proj.download')} onClick={() => void download(p.id)}>
                  <Download size={15} />
                </button>
                <button className="pj-act danger" data-act="delete" title={t('editor.proj.delete')} aria-label={t('editor.proj.delete')} onClick={() => setConfirm(p.id)}>
                  <Trash2 size={15} />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function RenameBox({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const t = useT();
  const [text, setText] = useState(initial);
  const done = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (ok: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(ok ? text.trim() : null);
  };
  return (
    <input
      ref={ref}
      className="pj-rename"
      value={text}
      maxLength={80}
      aria-label={t('editor.proj.rename')}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  );
}

// ------------------------------------------------------------------ escritorio
interface FileInfo {
  path: string;
  name: string;
  pages: number | null;
  at: number;
  dir: string;
}

function DesktopLists({ focus }: { focus: string | null }) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const tabs = useWorkspace((s) => s.tabs);
  const [recents, setRecents] = useState<FileInfo[] | null>(null);
  const [entries, setEntries] = useState<WorkspaceEntry[] | null>(null);
  const [pages, setPages] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      // Recientes: se lee cada archivo; los que ya no existen (o no son proyectos) se quitan de la lista.
      const out: FileInfo[] = [];
      for (const r of readRecents() as RecentFile[]) {
        try {
          const res = await readPath(r.path, 'text');
          const parsed = res.canceled || typeof res.text !== 'string' ? null : parseProject(res.text);
          if (!parsed || !parsed.ok) {
            if (!res.canceled && typeof res.text === 'string') continue; // existe pero no es válido: se oculta, no se borra
            removeRecent(r.path);
            continue;
          }
          out.push({ path: r.path, name: parsed.doc.name || fileBaseName(r.path), pages: parsed.doc.pages.length, at: r.at, dir: r.path.slice(0, r.path.length - fileBaseName(r.path).length).replace(/[\\/]$/, '') });
        } catch {
          removeRecent(r.path);
        }
      }
      if (alive) setRecents(out);
    })();
    (async () => {
      const ws = workspace();
      try {
        const list = ((await ws?.list()) ?? []).filter((e) => e.kind === 'project');
        if (!alive) return;
        setEntries(list);
        for (const e of list.slice(0, 40)) {
          try {
            const parsed = parseProject(await (ws as NonNullable<typeof ws>).read(e.relPath));
            if (alive && parsed.ok) setPages((p) => ({ ...p, [e.filePath]: parsed.doc.pages.length }));
          } catch {
            /* sin número de páginas */
          }
        }
      } catch {
        if (alive) setEntries([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const isOpen = (path: string) => tabs.some((x) => findTabByPath(path)?.id === x.id);
  const close = () => useUiStore.getState().closeProjects();
  const same = (a: string, b: string | null) => !!b && a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

  return (
    <>
      <div className="pj-sec">{t('editor.proj.recents')}</div>
      {recents === null && <div className="pj-empty">…</div>}
      {recents && recents.length === 0 && <div className="pj-empty">{t('editor.proj.emptyRecents')}</div>}
      {recents?.map((r) => (
        <div key={r.path} className={'pj-row' + (same(r.path, focus) ? ' focus' : '')} data-path={r.path}>
          <Thumb />
          <button className="pj-main" title={r.path} onClick={() => void openPathInTab(r.path, 'file').then((ok) => ok && close())}>
            <span className="pj-name">
              {r.name}
              {isOpen(r.path) && <span className="pj-open-badge">{t('editor.proj.openBadge')}</span>}
            </span>
            <span className="pj-meta">
              {t('editor.proj.metaPages', { pages: r.pages ?? 0 })} · {fmtDate(r.at, lang)} · {r.dir}
            </span>
          </button>
          <div className="pj-acts">
            <button
              className="pj-act"
              title={t('editor.proj.removeRecent')}
              aria-label={t('editor.proj.removeRecent')}
              onClick={() => {
                removeRecent(r.path);
                setRecents((l) => (l ? l.filter((x) => x.path !== r.path) : l));
              }}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      ))}
      <div className="pj-sec">{t('editor.proj.shared')}</div>
      {entries === null && <div className="pj-empty">…</div>}
      {entries && entries.length === 0 && <div className="pj-empty">{t('editor.proj.emptyShared')}</div>}
      {entries?.map((e) => (
        <div key={e.filePath} className={'pj-row' + (same(e.filePath, focus) ? ' focus' : '')} data-path={e.filePath}>
          <Thumb />
          <button className="pj-main" title={e.filePath} onClick={() => void openWorkspaceEntry(e).then((ok) => ok && close())}>
            <span className="pj-name">
              {e.name.replace(/\.mmd$/i, '')}
              {isOpen(e.filePath) && <span className="pj-open-badge">{t('editor.proj.openBadge')}</span>}
            </span>
            <span className="pj-meta">
              {pages[e.filePath] ? `${t('editor.proj.metaPages', { pages: pages[e.filePath] })} · ` : ''}
              {fmtDate(e.mtimeMs, lang)}
            </span>
          </button>
        </div>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ panel
export function ProjectsPanel() {
  const t = useT();
  const open = useUiStore((s) => s.projectsOpen);
  const focus = useUiStore((s) => s.projectsFocus);
  const close = useUiStore((s) => s.closeProjects);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);
  if (!open) return null;
  const desktop = isElectron();
  return (
    <div className="mmd-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="pj-modal" role="dialog" aria-modal="true" aria-labelledby="pj-title">
        <div className="pj-modal-head">
          <h2 id="pj-title">{t('editor.proj.title')}</h2>
          <button className="pj-close" aria-label={t('file.error.close')} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <p className="pj-modal-hint">{t(desktop ? 'editor.proj.hintDesktop' : 'editor.proj.hintWeb')}</p>
        <div className="pj-body">{desktop ? <DesktopLists focus={focus} /> : <BrowserList focus={focus} />}</div>
      </div>
    </div>
  );
}

/** Aviso "Nuevo dashboard: <nombre> — Abrir" cuando la skill deja un .mmd nuevo en proyectos/. */
export function NewProjectNotice() {
  const t = useT();
  const entry = useNewProjectNotice((s) => s.entry);
  const hide = useNewProjectNotice((s) => s.hide);
  useEffect(() => {
    if (!entry) return;
    const id = setTimeout(hide, 30000);
    return () => clearTimeout(id);
  }, [entry, hide]);
  if (!entry) return null;
  return (
    <div className="pj-banner" role="status" data-new-project={entry.filePath}>
      <FolderOpen size={16} />
      <span>{t('editor.proj.newDash', { name: entry.name.replace(/\.mmd$/i, '') })}</span>
      <button
        onClick={() => {
          hide();
          void openWorkspaceEntry(entry);
        }}
      >
        {t('editor.proj.openIt')}
      </button>
      <button className="ghost" onClick={hide} aria-label={t('file.error.close')}>
        <X size={14} />
      </button>
    </div>
  );
}
