// Biblioteca de moldes: buscador y categorías plegables. Clic = insertar en el centro de la vista;
// arrastrar al lienzo = soltar donde está el puntero (con imán). DUEÑA: Astra.
import { useState } from 'react';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import type { ComponentType } from '../types/document';
import { useT } from '../i18n';
import { COMPONENT_MIME, insertComponent } from './actions';
import { COMPONENT_ICONS, LIBRARY_CATEGORIES } from './icons';
import { PanelHideButton } from './PanelToggle';
import './editor.css';

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function ComponentLibrary() {
  const t = useT();
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const q = norm(query.trim());

  const groups = LIBRARY_CATEGORIES.map((c) => ({
    ...c,
    items: c.types.filter((type) => !q || norm(t(`component.${type}`)).includes(q) || type.includes(q)),
  })).filter((c) => c.items.length > 0);

  const onDragStart = (e: React.DragEvent, type: ComponentType) => {
    e.dataTransfer.setData(COMPONENT_MIME, type);
    e.dataTransfer.setData('text/plain', t(`component.${type}`));
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <aside className="library">
      <div className="lib-head">
        <div className="lib-title-row">
          <div className="lib-title">{t('editor.library.title')}</div>
          <PanelHideButton side="left" />
        </div>
        <label className="lib-search">
          <Search size={14} />
          <input
            type="text"
            value={query}
            placeholder={t('editor.library.search')}
            aria-label={t('editor.library.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="lib-clear" aria-label={t('editor.library.clear')} onClick={() => setQuery('')}>
              <X size={13} />
            </button>
          )}
        </label>
      </div>

      <div className="lib-body">
        {groups.length === 0 && <div className="lib-empty">{t('editor.library.empty')}</div>}
        {groups.map((c) => {
          const open = q ? true : !collapsed[c.id];
          return (
            <section key={c.id} className="lib-cat">
              <button className="lib-cat-head" aria-expanded={open} onClick={() => setCollapsed((s) => ({ ...s, [c.id]: open }))}>
                {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>{t(`editor.library.cat.${c.id}`)}</span>
                <span className="lib-count">{c.items.length}</span>
              </button>
              {open && (
                <div className="lib-items">
                  {c.items.map((type) => {
                    const Icon = COMPONENT_ICONS[type];
                    return (
                      <button
                        key={type}
                        className="lib-item"
                        draggable
                        title={t('editor.library.hint')}
                        onDragStart={(e) => onDragStart(e, type)}
                        onClick={(e) => {
                          insertComponent(type);
                          e.currentTarget.blur(); // así Espacio, Supr y las flechas siguen funcionando en el lienzo
                        }}
                      >
                        <span className="lib-ico"><Icon size={16} strokeWidth={1.8} /></span>
                        <span className="lib-name">{t(`component.${type}`)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
