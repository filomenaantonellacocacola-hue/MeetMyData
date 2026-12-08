// Controles de zoom flotantes sobre el lienzo: − , porcentaje, +, ajustar y 100 %. DUEÑA: Astra.
import { Maximize, Minus, Plus } from 'lucide-react';
import { useT } from '../i18n';
import { useViewStore } from './view';

export function ZoomControls() {
  const t = useT();
  const scale = useViewStore((s) => s.scale);
  const zoomStep = useViewStore((s) => s.zoomStep);
  const zoomTo = useViewStore((s) => s.zoomTo);
  const fit = useViewStore((s) => s.fit);
  const keep = (e: React.MouseEvent) => e.preventDefault(); // no robar el foco al lienzo
  return (
    <div className="zoom-controls" onMouseDown={keep}>
      <button className="zc-btn" title={t('editor.zoom.out')} aria-label={t('editor.zoom.out')} onClick={() => zoomStep(-1)}>
        <Minus size={15} />
      </button>
      <span className="zc-pct" title={t('editor.zoom.level')}>{Math.round(scale * 100)}%</span>
      <button className="zc-btn" title={t('editor.zoom.in')} aria-label={t('editor.zoom.in')} onClick={() => zoomStep(1)}>
        <Plus size={15} />
      </button>
      <span className="zc-sep" />
      <button className="zc-btn zc-text" title={t('editor.zoom.fit.tip')} onClick={fit}>
        <Maximize size={14} />
        <span>{t('editor.zoom.fit')}</span>
      </button>
      <button className="zc-btn zc-text" title={t('editor.zoom.100.tip')} onClick={() => zoomTo(1)}>
        <span>100%</span>
      </button>
    </div>
  );
}
