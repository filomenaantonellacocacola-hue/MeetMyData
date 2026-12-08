// Armazón de la app. DUEÑO: Lead. Los devs no lo editan: si necesitan otro hueco, lo piden.
import { CanvasStage } from './editor/CanvasStage';
import { Toolbar } from './editor/Toolbar';
import { ComponentLibrary } from './editor/ComponentLibrary';
import { Inspector } from './editor/Inspector';
import { DocumentPanel } from './editor/DocumentPanel';
import { StyleGallery } from './styles/StyleGallery';
import { TopBar } from './ui/TopBar';
import { useUiStore, type RightTab } from './store/ui';
import { useT } from './i18n';

const TABS: RightTab[] = ['element', 'styles', 'document'];

export default function App() {
  const t = useT();
  const tab = useUiStore((s) => s.rightTab);
  const setTab = useUiStore((s) => s.setRightTab);
  const toast = useUiStore((s) => s.toast);
  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <Toolbar />
        <ComponentLibrary />
        <main className="canvas-area">
          <CanvasStage />
        </main>
        <aside className="right-panel">
          <div className="tabs">
            {TABS.map((k) => (
              <button key={k} className={k === tab ? 'tab active' : 'tab'} onClick={() => setTab(k)}>
                {t(`tab.${k}`)}
              </button>
            ))}
          </div>
          <div className="right-panel-body">
            {tab === 'element' && <Inspector />}
            {tab === 'styles' && <StyleGallery />}
            {tab === 'document' && <DocumentPanel />}
          </div>
        </aside>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
