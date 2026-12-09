// Barra superior: logo, menús Archivo y Exportar, nombre editable, indicador de cambios e idioma.
import { isElectron } from '../lib/bridge';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, FileDown, FilePlus2, FolderOpen, FolderKanban, Image as ImageIcon, LayoutGrid, Palette, Save, SaveAll } from 'lucide-react';
import { useUiStore } from '../store/ui';
import { useDocStore } from '../store/doc';
import { useT } from '../i18n';
import { DialogHost } from './dialogs';
import { exportPlan, exportPng, exportStyleCatalog, exportStyleGuide } from './fileActions';
import { openProjectFile, saveActiveAs } from '../editor/projectFiles';
import { useFileShortcuts } from './shortcuts';
import { useWorkspace } from '../store/workspace';
import { saveActiveTab } from '../editor/tabActions';

interface Item {
  label: string;
  hint?: string;
  shortcut?: string;
  icon: ReactNode;
  run: () => void;
}

function Menu({ label, items }: { label: string; items: (Item | 'sep')[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="mmd-menu" ref={ref}>
      <button className={open ? 'mmd-menu-btn open' : 'mmd-menu-btn'} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="mmd-menu-list" role="menu">
          {items.map((it, i) =>
            it === 'sep' ? (
              <div key={i} className="mmd-menu-sep" role="separator" />
            ) : (
              <button
                key={i}
                role="menuitem"
                className="mmd-menu-item"
                onClick={() => {
                  setOpen(false);
                  it.run();
                }}
              >
                <span className="mmd-menu-icon">{it.icon}</span>
                <span className="mmd-menu-text">
                  <span>{it.label}</span>
                  {it.hint && <small>{it.hint}</small>}
                </span>
                {it.shortcut && <kbd>{it.shortcut}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** Nombre del dashboard editable en línea: se guarda al salir del campo o con Enter. */
function DocName() {
  const t = useT();
  const name = useDocStore((s) => s.doc.name);
  const setMeta = useDocStore((s) => s.setMeta);
  const [draft, setDraft] = useState(name);
  const editing = useRef(false);

  useEffect(() => {
    if (!editing.current) setDraft(name);
  }, [name]);

  const commit = () => {
    editing.current = false;
    const v = draft.trim();
    if (v !== name) setMeta({ name: v });
    if (!v) setDraft(name);
  };

  return (
    <input
      className="mmd-docname"
      value={draft}
      size={Math.max(10, Math.min(40, draft.length + 2))}
      placeholder={t('topbar.docNamePlaceholder')}
      aria-label={t('topbar.docName')}
      title={t('topbar.docName')}
      spellCheck={false}
      maxLength={80}
      onFocus={(e) => {
        editing.current = true;
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(name);
          editing.current = false;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function TopBar() {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const setLang = useUiStore((s) => s.setLang);
  const dirty = useDocStore((s) => s.dirty);
  useFileShortcuts();

  const fileItems: (Item | 'sep')[] = [
    { label: t('file.new'), shortcut: isElectron() ? 'Ctrl+N' : 'Alt+N', icon: <FilePlus2 size={16} />, run: () => void useWorkspace.getState().newTab(lang) },
    { label: t('file.open'), shortcut: 'Ctrl+O', icon: <FolderOpen size={16} />, run: () => void openProjectFile() },
    { label: t('editor.proj.menu'), icon: <FolderKanban size={16} />, run: () => useUiStore.getState().openProjects() },
    'sep',
    { label: t('file.save'), shortcut: 'Ctrl+S', icon: <Save size={16} />, run: () => void saveActiveTab() },
    { label: isElectron() ? t('file.saveAs') : t('editor.proj.download'), shortcut: 'Ctrl+Shift+S', icon: <SaveAll size={16} />, run: () => void saveActiveAs() },
  ];
  const exportItems: (Item | 'sep')[] = [
    { label: t('export.plan'), hint: t('export.planHint'), shortcut: 'Ctrl+E', icon: <FileDown size={16} />, run: () => void exportPlan() },
    'sep',
    { label: t('export.png'), icon: <ImageIcon size={16} />, run: () => void exportPng(1) },
    { label: t('export.png2'), icon: <ImageIcon size={16} />, run: () => void exportPng(2) },
    'sep',
    { label: t('export.guide'), icon: <Palette size={16} />, run: () => void exportStyleGuide() },
    { label: t('export.catalog'), hint: t('export.catalogHint'), icon: <LayoutGrid size={16} />, run: () => void exportStyleCatalog() },
  ];

  return (
    <header className="topbar">
      <div className="mmd-brand">
        <img src={`${import.meta.env.BASE_URL}favicon.png`} alt="" width={26} height={26} draggable={false} />
        <span className="mmd-brand-text">
          <strong>{t('app.name')}</strong>
          <small>by Anchor Devs</small>
        </span>
      </div>
      <Menu label={t('topbar.file')} items={fileItems} />
      <Menu label={t('topbar.export')} items={exportItems} />
      <div className="mmd-docwrap">
        <DocName />
        <span className={dirty ? 'mmd-dirty on' : 'mmd-dirty'} title={dirty ? t('topbar.unsaved') : t('topbar.saved')} aria-label={dirty ? t('topbar.unsaved') : t('topbar.saved')} role="status">
          {dirty ? `● ${t('topbar.unsaved')}` : ''}
        </span>
      </div>
      <div className="mmd-spacer" />
      <button className="mmd-lang" onClick={() => setLang(lang === 'es' ? 'en' : 'es')} title={t('topbar.lang')} aria-label={t('topbar.lang')}>
        <span className={lang === 'es' ? 'on' : ''}>ES</span>
        <span className={lang === 'en' ? 'on' : ''}>EN</span>
      </button>
      <DialogHost />
    </header>
  );
}
