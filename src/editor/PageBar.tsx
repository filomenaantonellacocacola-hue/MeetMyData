// Barra de páginas (subpestañas) debajo del lienzo, como las hojas de Excel. DUEÑA: Astra.
// Clic = cambiar · doble clic = renombrar en línea · "+" = página nueva · menú (clic derecho o ⋯):
// renombrar, duplicar, mover, nota, borrar · arrastrar una pestaña = reordenar.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, MoreHorizontal, Pencil, Plus, StickyNote, Trash2 } from 'lucide-react';
import { useDocStore } from '../store/doc';
import { useT } from '../i18n';
import { dropIndexForX, nextPageName } from './pages';
import './editor.css';

interface MenuState {
  pageId: string;
  x: number;
  y: number;
  stage: 'menu' | 'confirm' | 'note';
}

/** Lo que hay que hacer cuando alguien suelta una pestaña arrastrada. */
interface DragState {
  id: string;
  from: number;
  to: number;
}

const DRAG_START_PX = 5;

function PageMenu({ menu, onClose, onRename }: { menu: MenuState; onClose: () => void; onRename: (id: string) => void }) {
  const t = useT();
  const pages = useDocStore((s) => s.doc.pages);
  const store = useDocStore.getState();
  const ref = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState(menu.stage);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  const idx = pages.findIndex((p) => p.id === menu.pageId);
  const page = pages[idx];

  // Dentro de la ventana: la barra está abajo, así que casi siempre se abre hacia arriba.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8)),
    });
  }, [menu.x, menu.y, stage]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  useEffect(() => {
    if (stage === 'menu') ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [stage]);

  if (!page) return null;
  const only = pages.length <= 1;
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation(); // ni Enter ni Supr ni Espacio llegan a los atajos del lienzo
    if (stage !== 'menu' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus();
  };

  return (
    <div ref={ref} className="page-menu" role="menu" aria-label={t('editor.page.menu')} style={pos} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      {stage === 'menu' && (
        <>
          <button role="menuitem" className="page-menu-item" onClick={act(() => onRename(page.id))}>
            <Pencil size={14} /> {t('editor.page.rename')}
          </button>
          <button role="menuitem" className="page-menu-item" onClick={act(() => store.duplicatePage(page.id))}>
            <Copy size={14} /> {t('editor.page.duplicate')}
          </button>
          <button role="menuitem" className="page-menu-item" disabled={idx <= 0} onClick={act(() => store.movePage(page.id, idx - 1))}>
            <ArrowLeft size={14} /> {t('editor.page.moveLeft')}
          </button>
          <button role="menuitem" className="page-menu-item" disabled={idx >= pages.length - 1} onClick={act(() => store.movePage(page.id, idx + 1))}>
            <ArrowRight size={14} /> {t('editor.page.moveRight')}
          </button>
          <button role="menuitem" className="page-menu-item" onClick={() => setStage('note')}>
            <StickyNote size={14} /> {t('editor.page.note')}
          </button>
          <div className="page-menu-sep" />
          <button
            role="menuitem"
            className="page-menu-item danger"
            disabled={only}
            title={only ? t('editor.page.delete.only') : undefined}
            onClick={() => (page.elements.length === 0 ? act(() => store.removePage(page.id))() : setStage('confirm'))}
          >
            <Trash2 size={14} /> {t('editor.page.delete')}
          </button>
        </>
      )}
      {stage === 'confirm' && (
        <div className="page-confirm" role="alertdialog">
          <p>{t(page.elements.length === 1 ? 'editor.page.confirm.one' : 'editor.page.confirm.many', { name: page.name, n: page.elements.length })}</p>
          <div className="page-confirm-btns">
            <button className="f-btn danger" data-page-confirm="yes" autoFocus onClick={act(() => store.removePage(page.id))}>
              {t('editor.page.confirm.yes')}
            </button>
            <button className="f-btn" data-page-confirm="no" onClick={onClose}>
              {t('editor.page.confirm.no')}
            </button>
          </div>
        </div>
      )}
      {stage === 'note' && <PageNote pageId={page.id} name={page.name} note={page.note} onClose={onClose} />}
    </div>
  );
}

/** Nota de la página: se guarda al cerrar (Listo, Esc o clic fuera) si cambió. */
function PageNote({ pageId, name, note, onClose }: { pageId: string; name: string; note: string; onClose: () => void }) {
  const t = useT();
  const [text, setText] = useState(note);
  const latest = useRef({ text, note });
  useEffect(() => {
    latest.current = { text, note };
  });
  useEffect(
    () => () => {
      const { text: tx, note: orig } = latest.current;
      if (tx !== orig) useDocStore.getState().setPageNote(pageId, tx);
    },
    [pageId],
  );
  return (
    <div className="page-note">
      <div className="page-note-title">{t('editor.page.note.title', { name })}</div>
      <textarea
        className="f-input f-textarea"
        rows={5}
        autoFocus
        aria-label={t('editor.page.note')}
        value={text}
        placeholder={t('editor.page.note.placeholder')}
        onChange={(e) => setText(e.target.value)}
      />
      <button className="f-btn" onClick={onClose}>
        {t('editor.page.note.done')}
      </button>
    </div>
  );
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const t = useT();
  const [text, setText] = useState(initial);
  const finished = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (commit: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onDone(commit ? text : null);
  };
  return (
    <input
      ref={ref}
      className="page-tab-input"
      value={text}
      aria-label={t('editor.page.renameInput')}
      maxLength={60}
      size={Math.max(6, Math.min(30, text.length + 1))}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    />
  );
}

export function PageBar() {
  const t = useT();
  const pages = useDocStore((s) => s.doc.pages);
  const lang = useDocStore((s) => s.doc.lang);
  const activeId = useDocStore((s) => (s.doc.pages.some((p) => p.id === s.activePageId) ? s.activePageId : s.doc.pages[0].id));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  // La pestaña activa siempre a la vista (hay muchas páginas o la ventana es angosta).
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('.page-tab.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId, pages.length]);

  // La barra no muestra scrollbar: la rueda del ratón la desplaza en horizontal.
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
    if (e.button !== 0 || pages.length < 2) return;
    const x0 = e.clientX;
    let active = false;
    const rects = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('.page-tab') ?? []).map((n) => n.getBoundingClientRect());
    const move = (ev: MouseEvent) => {
      if (!active && Math.abs(ev.clientX - x0) < DRAG_START_PX) return;
      active = true;
      setDrag({ id, from, to: dropIndexForX(rects(), from, ev.clientX) });
    };
    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (!active) return;
      setDrag(null);
      const to = dropIndexForX(rects(), from, ev.clientX);
      if (to !== from) useDocStore.getState().movePage(id, to);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const keepFocus = (e: React.MouseEvent) => {
    // Un botón enfocado se come Espacio/Enter del lienzo: no se le da el foco. Un campo de renombrar abierto se cierra.
    const a = document.activeElement as HTMLElement | null;
    if (a && a.classList.contains('page-tab-input')) a.blur();
    e.preventDefault();
  };

  const others = drag ? pages.filter((p) => p.id !== drag.id) : pages;

  return (
    <nav className="page-bar" aria-label={t('editor.page.bar')} onContextMenu={(e) => e.preventDefault()}>
      <div className="page-tabs" role="tablist" ref={listRef}>
        {pages.map((p, i) => {
          const dropBefore = drag && drag.id !== p.id && others[drag.to]?.id === p.id;
          return (
            <div
              key={p.id}
              role="tab"
              aria-selected={p.id === activeId}
              data-page-id={p.id}
              title={t('editor.page.tab.tip')}
              className={'page-tab' + (p.id === activeId ? ' active' : '') + (dropBefore ? ' drop-before' : '') + (drag?.id === p.id ? ' dragging' : '')}
              onMouseDown={(e) => {
                if (renaming === p.id) return;
                keepFocus(e);
                startDrag(e, p.id, i);
              }}
              onClick={() => useDocStore.getState().setActivePage(p.id)}
              onDoubleClick={() => setRenaming(p.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ pageId: p.id, x: e.clientX, y: e.clientY, stage: 'menu' });
              }}
            >
              {renaming === p.id ? (
                <RenameInput
                  initial={p.name}
                  onDone={(name) => {
                    setRenaming(null);
                    const clean = name?.trim();
                    if (clean && clean !== p.name) useDocStore.getState().renamePage(p.id, clean);
                  }}
                />
              ) : (
                <span className="page-tab-name">{p.name}</span>
              )}
              {renaming !== p.id && (
                <button
                  className="page-tab-more"
                  aria-label={t('editor.page.menu')}
                  title={t('editor.page.menu')}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    const r = e.currentTarget.getBoundingClientRect();
                    setMenu({ pageId: p.id, x: r.left, y: r.top, stage: 'menu' });
                  }}
                >
                  <MoreHorizontal size={14} />
                </button>
              )}
            </div>
          );
        })}
        {drag && others.length === drag.to && <div className="page-drop-end" />}
      </div>
      <button
        className="page-add"
        title={t('editor.page.add')}
        aria-label={t('editor.page.add')}
        onMouseDown={keepFocus}
        onClick={() => useDocStore.getState().addPage(nextPageName(useDocStore.getState().doc.pages, lang))}
      >
        <Plus size={16} />
      </button>
      {menu && <PageMenu menu={menu} onClose={closeMenu} onRename={(id) => setRenaming(id)} />}
    </nav>
  );
}
