// Armazón de la app. DUEÑO: Lead. Los devs no lo editan: si necesitan otro hueco, lo piden.
import { CanvasStage } from './editor/CanvasStage';
import { Toolbar } from './editor/Toolbar';
import { ComponentLibrary } from './editor/ComponentLibrary';
import { Inspector } from './editor/Inspector';
import { DocumentPanel } from './editor/DocumentPanel';
import { PageBar } from './editor/PageBar';
import { PanelEdge, PanelHideButton } from './editor/PanelToggle';
import { StyleGallery } from './styles/StyleGallery';
import { TopBar } from './ui/TopBar';
import { useUiStore, type RightTab } from './store/ui';
import { useDocStore } from './store/doc';
import { isElectron } from './lib/bridge';
import { useEffect } from 'react';
import { useT } from './i18n';

const TABS: RightTab[] = ['element', 'styles', 'document'];

/** Versión web: avisa antes de cerrar la pestaña si hay cambios sin guardar.
 *  (En Electron no: ahí beforeunload bloquearía el cierre de la ventana sin preguntar.) */
function useUnsavedGuard() {
  useEffect(() => {
    if (isElectron()) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      if (!useDocStore.getState().dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, []);
}

export default function App() {
  useUnsavedGuard();
  const t = useT();
  const tab = useUiStore((s) => s.rightTab);
  const setTab = useUiStore((s) => s.setRightTab);
  const toast = useUiStore((s) => s.toast);
  const leftHidden = useUiStore((s) => s.leftHidden);
  const rightHidden = useUiStore((s) => s.rightHidden);
  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <Toolbar />
        {!leftHidden && <ComponentLibrary />}
        <div className="canvas-column">
          <main className="canvas-area">
            <CanvasStage />
            {leftHidden && <PanelEdge side="left" />}
            {rightHidden && <PanelEdge side="right" />}
          </main>
          <PageBar />
        </div>
        {!rightHidden && (
          <aside className="right-panel">
            <div className="tabs">
              {TABS.map((k) => (
                <button key={k} className={k === tab ? 'tab active' : 'tab'} onClick={() => setTab(k)}>
                  {t(`tab.${k}`)}
                </button>
              ))}
              <PanelHideButton side="right" />
            </div>
            <div className="right-panel-body">
              {tab === 'element' && <Inspector />}
              {tab === 'styles' && <StyleGallery />}
              {tab === 'document' && <DocumentPanel />}
            </div>
          </aside>
        )}
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
