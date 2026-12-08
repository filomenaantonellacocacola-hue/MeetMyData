// Mini-menú flotante del lápiz: interruptor "Redondear figuras automáticamente" (se recuerda). DUEÑA: Astra (T4).
import { Pencil } from 'lucide-react';
import { useT } from '../i18n';
import { usePencilPrefs } from './pencilPrefs';
import './editor.css';

export function PencilOptions() {
  const t = useT();
  const autoRound = usePencilPrefs((s) => s.autoRound);
  const setAutoRound = usePencilPrefs((s) => s.setAutoRound);
  return (
    <div className="pencil-opts" role="group" aria-label={t('editor.pencil.options')} onMouseDown={(e) => e.stopPropagation()}>
      <div className="pencil-opts-head">
        <Pencil size={14} strokeWidth={1.9} />
        <span>{t('editor.pencil.options')}</span>
      </div>
      <label className="f-check">
        <input type="checkbox" checked={autoRound} onChange={(e) => setAutoRound(e.target.checked)} />
        <span>{t('editor.pencil.autoRound')}</span>
      </label>
      <div className="f-hint">{t('editor.pencil.hint')}</div>
    </div>
  );
}
