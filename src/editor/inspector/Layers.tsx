// Lista de capas: la de arriba es la capa superior. Clic selecciona, ojo oculta, candado bloquea. DUEÑA: Astra.
import { Database, Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import { useDocStore, selectElements } from '../../store/doc';
import { useT } from '../../i18n';
import type { DashElement } from '../../types/document';
import { expandToGroups } from '../geometry';
import { iconFor } from '../icons';
import { bindingIssues, describeBinding } from '../dataModel';
import { Section } from './fields';

export function layerName(el: DashElement, t: (k: string) => string): string {
  const base = el.kind === 'component' ? t(`component.${el.componentType}`) : t(`kind.${el.kind}`);
  const label = el.label.trim().replace(/\s+/g, ' ');
  return label ? (label.length > 28 ? label.slice(0, 27) + '…' : label) : base;
}

export function Layers() {
  const t = useT();
  const elements = useDocStore(selectElements);
  const selectedIds = useDocStore((s) => s.selectedIds);
  const select = useDocStore((s) => s.select);
  const update = useDocStore((s) => s.updateElement);
  const rows = [...elements].reverse();
  const dataSources = useDocStore((s) => s.doc.dataSources);

  return (
    <Section title={t('editor.layers.title')}>
      {rows.length === 0 && <div className="f-empty">{t('editor.layers.empty')}</div>}
      <ul className="layers">
        {rows.map((el) => {
          const Icon = iconFor(el);
          const selected = selectedIds.includes(el.id);
          return (
            <li
              key={el.id}
              className={'layer' + (selected ? ' selected' : '') + (el.hidden ? ' is-hidden' : '')}
              onClick={(e) => {
                if (e.shiftKey || e.ctrlKey || e.metaKey) {
                  select(selected ? selectedIds.filter((i) => i !== el.id) : [...selectedIds, ...expandToGroups(elements, [el.id])]);
                } else select(expandToGroups(elements, [el.id]));
              }}
            >
              <Icon size={14} strokeWidth={1.8} className="layer-ico" />
              <span className="layer-name">{layerName(el, t)}</span>
              {el.groupId && <span className="layer-group" title={t('editor.layers.grouped')} />}
              {el.data && (
                <span
                  className={'layer-data' + (bindingIssues(el.data, { dataSources }).length ? ' bad' : '')}
                  title={t('editor.data.layerTip', { text: describeBinding(el.data, { dataSources }, t) })}
                  data-testid="layer-data"
                >
                  <Database size={12} />
                </span>
              )}
              <button
                className={'layer-btn' + (el.locked ? ' on' : '')}
                title={el.locked ? t('editor.act.unlock') : t('editor.act.lock')}
                aria-label={el.locked ? t('editor.act.unlock') : t('editor.act.lock')}
                onClick={(e) => {
                  e.stopPropagation();
                  update(el.id, { locked: !el.locked });
                }}
              >
                {el.locked ? <Lock size={13} /> : <LockOpen size={13} />}
              </button>
              <button
                className={'layer-btn' + (el.hidden ? ' on' : '')}
                title={el.hidden ? t('editor.act.show') : t('editor.act.hide')}
                aria-label={el.hidden ? t('editor.act.show') : t('editor.act.hide')}
                onClick={(e) => {
                  e.stopPropagation();
                  update(el.id, { hidden: !el.hidden });
                }}
              >
                {el.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
