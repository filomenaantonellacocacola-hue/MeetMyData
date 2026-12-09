// Panel derecho, pestaña "Elemento". Sin selección: ayuda + capas. Un elemento: todo su detalle.
// Varios: alinear, distribuir, agrupar, duplicar, borrar. Al pie siempre la lista de capas. DUEÑA: Astra.
import {
  AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, AlignCenterHorizontal, AlignCenterVertical,
  Combine, Copy, Group, MousePointer2, Trash2, Ungroup,
} from 'lucide-react';
import { useDocStore, selectElements } from '../store/doc';
import { useT } from '../i18n';
import { mergeSelection } from './actions';
import { expandToGroups, groupsIn, type AlignMode } from './geometry';
import { mergeBlockReason } from './merge';
import { ElementPanel } from './inspector/ElementPanel';
import { IconButton, Section } from './inspector/fields';
import { Layers } from './inspector/Layers';
import { PagesSection } from './inspector/PageFields';
import './editor.css';

const ALIGN: { mode: AlignMode; icon: typeof AlignEndHorizontal }[] = [
  { mode: 'left', icon: AlignStartVertical },
  { mode: 'hcenter', icon: AlignCenterVertical },
  { mode: 'right', icon: AlignEndVertical },
  { mode: 'top', icon: AlignStartHorizontal },
  { mode: 'vmiddle', icon: AlignCenterHorizontal },
  { mode: 'bottom', icon: AlignEndHorizontal },
];

function MultiPanel({ ids }: { ids: string[] }) {
  const t = useT();
  const store = useDocStore.getState();
  const elements = useDocStore(selectElements);
  const grouped = groupsIn(elements, ids).length > 0;
  const block = mergeBlockReason(elements.filter((e) => ids.includes(e.id)));
  const mergeTip = block === 'locked' ? t('editor.merge.locked') : block === 'kind' ? t('editor.merge.disabled') : t('editor.merge.help');
  return (
    <>
      <div className="insp-type">
        <span className="insp-type-ico"><MousePointer2 size={16} strokeWidth={1.8} /></span>
        <div>
          <div className="insp-type-name">{t('editor.multi.count', { n: ids.length })}</div>
        </div>
      </div>
      <Section title={t('editor.align.title')}>
        <div className="f-btnrow">
          {ALIGN.map(({ mode, icon: I }) => (
            <IconButton key={mode} title={t(`editor.align.${mode}`)} onClick={() => store.alignElements(ids, mode)}>
              <I size={15} />
            </IconButton>
          ))}
          <span className="f-vsep" />
          <IconButton title={t('editor.dist.h')} disabled={ids.length < 3} onClick={() => store.distributeElements(ids, 'h')}>
            <AlignHorizontalDistributeCenter size={15} />
          </IconButton>
          <IconButton title={t('editor.dist.v')} disabled={ids.length < 3} onClick={() => store.distributeElements(ids, 'v')}>
            <AlignVerticalDistributeCenter size={15} />
          </IconButton>
        </div>
        {ids.length < 3 && <div className="f-hint">{t('editor.dist.need3')}</div>}
      </Section>
      <PagesSection els={elements.filter((e) => ids.includes(e.id))} />
      <Section title={t('editor.multi.actions')}>
        <div className="f-btnrow wide">
          <button className="f-btn" onClick={() => store.groupElements(ids)}>
            <Group size={14} /> {t('editor.group')}
          </button>
          <button className="f-btn" disabled={!grouped} onClick={() => store.ungroupElements(ids)}>
            <Ungroup size={14} /> {t('editor.ungroup')}
          </button>
        </div>
        <div className="f-btnrow wide">
          <span className="f-tip-wrap" title={mergeTip}>
            <button className="f-btn" disabled={block !== null} aria-label={t('editor.merge')} title={mergeTip} onClick={() => mergeSelection(ids)}>
              <Combine size={14} /> {t('editor.merge')}
            </button>
          </span>
        </div>
        {block !== null && <div className="f-hint">{mergeTip}</div>}
        <div className="f-btnrow wide">
          <button className="f-btn" onClick={() => store.duplicateElements(ids)}>
            <Copy size={14} /> {t('editor.act.duplicate')}
          </button>
          <button className="f-btn danger" onClick={() => store.removeElements(ids)}>
            <Trash2 size={14} /> {t('editor.act.delete')}
          </button>
        </div>
      </Section>
    </>
  );
}

export function Inspector() {
  const t = useT();
  const elements = useDocStore(selectElements);
  const selectedIds = useDocStore((s) => s.selectedIds);
  const sel = elements.filter((e) => selectedIds.includes(e.id));
  const ids = expandToGroups(elements, sel.map((e) => e.id));

  return (
    <div className="inspector">
      {sel.length === 0 && (
        <div className="insp-help">
          <MousePointer2 size={20} strokeWidth={1.6} />
          <p>{t('editor.insp.empty')}</p>
        </div>
      )}
      {sel.length === 1 && <ElementPanel key={sel[0].id} el={sel[0]} />}
      {sel.length > 1 && <MultiPanel ids={ids} />}
      <Layers />
    </div>
  );
}
