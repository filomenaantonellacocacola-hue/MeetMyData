// Sección "Fuentes de datos" de la pestaña Dashboard (T12): lista de fuentes (nombre, tipo, columnas, de dónde
// viene, cuántos elementos la usan), agregar / editar / borrar. DUEÑA: Astra.
import { Database, Pencil, Plus, Trash2 } from 'lucide-react';
import { useDocStore } from '../../store/doc';
import { useUiStore } from '../../store/ui';
import { useT } from '../../i18n';
import { askConfirm } from '../../ui/dialogs';
import { sourceUsers } from '../dataModel';
import { Section } from '../inspector/fields';

export function DataSourcesSection() {
  const t = useT();
  const doc = useDocStore((s) => s.doc);
  const sources = doc.dataSources;

  const remove = async (id: string, name: string) => {
    const st = useDocStore.getState();
    const n = sourceUsers(st.doc, id).length;
    if (n > 0) {
      const ok = await askConfirm({
        title: t('editor.ds.delete.title', { name }),
        message: t(n === 1 ? 'editor.ds.delete.body.one' : 'editor.ds.delete.body', { n }),
        confirmLabel: t('editor.ds.delete.confirm'),
        cancelLabel: t('editor.ds.cancel'),
        danger: true,
      });
      if (!ok) return;
    }
    useDocStore.getState().removeDataSource(id);
    useUiStore.getState().showToast(t('editor.ds.deleted'));
  };

  return (
    <Section title={t('editor.ds.title')}>
      <div className="f-hint">{t('editor.ds.help')}</div>
      {sources.length === 0 && <div className="f-empty" data-testid="ds-empty">{t('editor.ds.empty')}</div>}
      <ul className="ds-list">
        {sources.map((s) => {
          const users = sourceUsers(doc, s.id).length;
          const from = s.location || s.connection;
          return (
            <li key={s.id} className="ds-item" data-source-id={s.id}>
              <span className="ds-ico"><Database size={15} strokeWidth={1.8} /></span>
              <div className="ds-main">
                <div className="ds-name" title={s.name}>{s.name}</div>
                <div className="ds-meta">
                  {t(`editor.dse.kind.${s.kind}`)} · {s.fields.length === 1 ? t('editor.ds.cols.one') : t('editor.ds.cols', { n: s.fields.length })}
                  {' · '}
                  {users === 0 ? t('editor.ds.unused') : users === 1 ? t('editor.ds.usedBy.one') : t('editor.ds.usedBy', { n: users })}
                </div>
                {from && <div className="ds-from" title={from}>{from}</div>}
              </div>
              <button className="f-icon-btn" title={t('editor.ds.edit')} aria-label={`${t('editor.ds.edit')}: ${s.name}`} onClick={() => useUiStore.getState().openSourceEditor(s.id)}>
                <Pencil size={14} />
              </button>
              <button className="f-icon-btn danger" title={t('editor.ds.delete')} aria-label={`${t('editor.ds.delete')}: ${s.name}`} onClick={() => void remove(s.id, s.name)}>
                <Trash2 size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="f-btnrow wide">
        <button className="f-btn" onClick={() => useUiStore.getState().openSourceEditor('new')}>
          <Plus size={14} /> {t('editor.ds.add')}
        </button>
      </div>
    </Section>
  );
}
