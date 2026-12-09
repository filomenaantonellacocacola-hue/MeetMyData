// Tooltip del icono de datos del lienzo (T12). El icono es de Konva (no sale en la imagen exportada); el texto se pinta
// aquí, en el DOM, pegado al puntero. DUEÑA: Astra.
import { useUiStore } from '../../store/ui';

export function DataTip() {
  const tip = useUiStore((s) => s.dataTip);
  if (!tip) return null;
  const maxLeft = typeof window !== 'undefined' ? window.innerWidth - 16 : tip.x + 320;
  return (
    <div className="data-tip" role="tooltip" style={{ left: Math.min(tip.x + 14, maxLeft - 280), top: tip.y + 16 }}>
      {tip.text}
    </div>
  );
}
