// Biblioteca de moldes (KPI, gráficas, tablas, filtros...) para insertar en el lienzo
// con clic o arrastrando. DUEÑA: Astra. STUB del Lead.
import { COMPONENT_TYPES } from '../types/document';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { defaultComponent } from '../render/defaults';
import { useT } from '../i18n';

export function ComponentLibrary() {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const add = useDocStore((s) => s.addElement);
  return (
    <aside className="library">
      {COMPONENT_TYPES.map((type) => (
        <button
          key={type}
          onClick={() => {
            const d = defaultComponent(type, lang);
            add({ kind: 'component', componentType: type, x: 40, y: 40, rotation: 0, note: '', style: {}, ...d });
          }}
        >
          {t(`component.${type}`)}
        </button>
      ))}
    </aside>
  );
}
