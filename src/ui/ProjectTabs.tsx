// Barra de pestañas de proyectos (como VS Code), bajo la barra superior. DUEÑA: Astra.
// Clic = cambiar · clic medio o × = cerrar (pregunta si hay cambios) · "+" = nuevo · arrastrar = reordenar ·
// clic derecho = menú (cerrar, cerrar las demás, duplicar, mostrar en Mis proyectos).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Copy, FolderSearch, Plus, X, XCircle } from 'lucide-react';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { useWorkspace } from '../store/workspace';
import { useT } from '../i18n';
import { dropIndexForX } from '../editor/pages';
import { closeOtherTabs, closeTab } from '../editor/tabActions';
import './projects.css';

interface MenuState {
  id: string;
  x: number;
  y: number;
}

function TabMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  const tabs = useWorkspace((s) => s.tabs);
  const tab = tabs.find((x) => x.id === menu.id);

  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8)) });
  }, [menu.x, menu.y]);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const b = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
        const i = b.indexOf(document.activeElement as HTMLButtonElement);
        b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus();
      }
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  if (!tab) return null;
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <div ref={ref} className="pj-menu" role="menu" style={pos} onContextMenu={(e) => e.preventDefault()}>
      <button role="menuitem" className="pj-menu-item" onClick={act(() => void closeTab(tab.id))}>
        <X size={14} /> {t('editor.proj.close')}
      </button>
      <button role="menuitem" className="pj-menu-item" disabled={tabs.length < 2} onClick={act(() => void closeOtherTabs(tab.id))}>
        <XCircle size={14} /> {t('editor.proj.closeOthers')}
      </button>
      <div className="pj-menu-sep" />
      <button role="menuitem" className="pj-menu-item" onClick={act(() => useWorkspace.getState().duplicateTab(tab.id))}>
        <Copy size={14} /> {t('editor.proj.duplicate')}
      </button>
      <button role="menuitem" className="pj-menu-item" onClick={act(() => useUiStore.getState().openProjects(tab.filePath ?? tab.browserId ?? null))}>
        <FolderSearch size={14} /> {t('editor.proj.reveal')}
      </button>
    </div>
  );
}

export function ProjectTabs() {
  const t = useT();
  const tabs = useWorkspace((s) => s.tabs);
  const activeId = useWorkspace((s) => s.activeId);
  const liveName = useDocStore((s) => s.doc.name);
  const liveDirty = useDocStore((s) => s.dirty);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<{ id: string; from: number; to: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('.pj-tab.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId, tabs.length]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaX || e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const startDrag = (e: React.MouseEvent, id: string, from: number) => {
    if (e.button !== 0 || tabs.length < 2) return;
    const x0 = e.clientX;
    let active = false;
    const rects = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('.pj-tab') ?? []).map((n) => n.getBoundingClientRect());
    const move = (ev: MouseEvent) => {
      if (!active && Math.abs(ev.clientX - x0) < 5) return;
      active = true;
      setDrag({ id, from, to: dropIndexForX(rects(), from, ev.clientX) });
    };
    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (!active) return;
      dragged.current = true; // el clic que sigue al soltar no cuenta
      setTimeout(() => (dragged.current = false), 0);
      setDrag(null);
      const to = dropIndexForX(rects(), from, ev.clientX);
      if (to !== from) useWorkspace.getState().moveTab(id, to);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const others = drag ? tabs.filter((x) => x.id !== drag.id) : tabs;

  return (
    <nav className="pj-bar" aria-label={t('editor.proj.bar')} onContextMenu={(e) => e.preventDefault()}>
      <div className="pj-tabs" role="tablist" ref={listRef}>
        {tabs.map((tab, i) => {
          const active = tab.id === activeId;
          const name = (active ? liveName : tab.session.doc.name).trim() || t('topbar.docNamePlaceholder');
          const dirty = active ? liveDirty : tab.session.dirty;
          const dropBefore = drag && drag.id !== tab.id && others[drag.to]?.id === tab.id;
          const where = tab.filePath ?? '';
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              data-tab-id={tab.id}
              title={where ? `${name}\n${where}` : name}
              className={'pj-tab' + (active ? ' active' : '') + (dropBefore ? ' drop-before' : '') + (drag?.id === tab.id ? ' dragging' : '')}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault(); // sin el auto-desplazamiento del clic medio
                  return;
                }
                e.preventDefault(); // no robar el foco al lienzo
                startDrag(e, tab.id, i);
              }}
              onMouseUp={(e) => {
                if (e.button === 1) void closeTab(tab.id);
              }}
              onClick={() => {
                if (!dragged.current) useWorkspace.getState().switchTo(tab.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id: tab.id, x: e.clientX, y: e.clientY });
              }}
            >
              <span className="pj-tab-name">{name}</span>
              {dirty && <span className="pj-dot" role="img" aria-label={t('topbar.unsaved')} title={t('topbar.unsaved')} />}
              <button
                className="pj-tab-x"
                aria-label={t('editor.proj.closeTab', { name })}
                title={t('editor.proj.close')}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.id);
                }}
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
        {drag && others.length === drag.to && <div className="pj-drop-end" />}
      </div>
      <button
        className="pj-add"
        title={t('editor.proj.new')}
        aria-label={t('editor.proj.new')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => useWorkspace.getState().newTab(useUiStore.getState().lang)}
      >
        <Plus size={16} />
      </button>
      {menu && <TabMenu menu={menu} onClose={() => setMenu(null)} />}
    </nav>
  );
}
