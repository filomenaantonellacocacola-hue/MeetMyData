// Barra superior: Archivo (nuevo/abrir/guardar), Exportar (.md para IA, imagen, guía de estilo),
// nombre del dashboard e idioma. DUEÑO: Mez.
// STUB del Lead.
import { useUiStore } from '../store/ui';
import { useDocStore } from '../store/doc';
import { useT } from '../i18n';

export function TopBar() {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const setLang = useUiStore((s) => s.setLang);
  const name = useDocStore((s) => s.doc.name);
  return (
    <header className="topbar">
      <strong>{t('app.name')}</strong>
      <span className="topbar-doc">{name}</span>
      <button onClick={() => setLang(lang === 'es' ? 'en' : 'es')}>{lang.toUpperCase()}</button>
    </header>
  );
}
