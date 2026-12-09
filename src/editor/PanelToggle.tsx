// Botones para ocultar / mostrar los paneles laterales (T10). El del encabezado de cada panel lo oculta;
// con el panel oculto, una pestaña delgada en el borde del lienzo lo vuelve a mostrar. DUEÑA: Astra.
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useUiStore } from '../store/ui';
import { useT } from '../i18n';
import './editor.css';

type Side = 'left' | 'right';

/** Botón del encabezado del panel: lo oculta. */
export function PanelHideButton({ side }: { side: Side }) {
  const t = useT();
  const toggle = useUiStore((s) => (side === 'left' ? s.toggleLeft : s.toggleRight));
  const label = t(side === 'left' ? 'editor.panel.hideLeft' : 'editor.panel.hideRight');
  const Icon = side === 'left' ? PanelLeftClose : PanelRightClose;
  return (
    <button className="panel-hide-btn" data-panel-hide={side} title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={toggle}>
      <Icon size={16} strokeWidth={1.8} />
    </button>
  );
}

/** Pestaña delgada en el borde del lienzo que muestra el panel oculto. */
export function PanelEdge({ side }: { side: Side }) {
  const t = useT();
  const toggle = useUiStore((s) => (side === 'left' ? s.toggleLeft : s.toggleRight));
  const label = t(side === 'left' ? 'editor.panel.showLeft' : 'editor.panel.showRight');
  const Icon = side === 'left' ? PanelLeftOpen : PanelRightOpen;
  return (
    <button className={`panel-edge ${side}`} data-panel-show={side} title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={toggle}>
      <Icon size={14} strokeWidth={1.8} />
    </button>
  );
}
