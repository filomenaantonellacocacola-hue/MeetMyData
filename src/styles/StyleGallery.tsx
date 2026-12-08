// Muestrario de estilos ("tarjetas de pintura"). DUEÑO: Mez.
// Al pasar el mouse: useUiStore.setPreviewStyle(id) (el lienzo se pinta con ese estilo).
// Al hacer clic: useDocStore.setStyle({ baseStyleId: id }).
// STUB del Lead.
import { listStyles } from './catalog';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';

export function StyleGallery() {
  const setStyle = useDocStore((s) => s.setStyle);
  const setPreview = useUiStore((s) => s.setPreviewStyle);
  const lang = useUiStore((s) => s.lang);
  return (
    <div className="panel-section">
      {listStyles().map((st) => (
        <button key={st.id} onMouseEnter={() => setPreview(st.id)} onMouseLeave={() => setPreview(null)} onClick={() => setStyle({ baseStyleId: st.id })}>
          {st.name[lang]}
        </button>
      ))}
    </div>
  );
}
