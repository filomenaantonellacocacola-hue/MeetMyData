// Barra de herramientas vertical: seleccionar, mano, figuras, texto, imagen y deshacer/rehacer. DUEÑA: Astra.
import { Circle, Hand, Image as ImageIcon, Minus, MousePointer2, MoveUpRight, Pencil, Redo2, Square, Type, Undo2, type LucideIcon } from 'lucide-react';
import { useDocStore, type Tool } from '../store/doc';
import { useT } from '../i18n';
import { pickAndInsertImage } from './actions';
import './editor.css';

interface ToolDef {
  id: Tool | 'image';
  icon: LucideIcon;
  key: string;
}

const TOOLS: ToolDef[] = [
  { id: 'select', icon: MousePointer2, key: 'V' },
  { id: 'hand', icon: Hand, key: 'H' },
  { id: 'rect', icon: Square, key: 'R' },
  { id: 'ellipse', icon: Circle, key: 'O' },
  { id: 'line', icon: Minus, key: 'L' },
  { id: 'arrow', icon: MoveUpRight, key: 'A' },
  { id: 'text', icon: Type, key: 'T' },
  { id: 'pencil', icon: Pencil, key: 'P' },
  { id: 'image', icon: ImageIcon, key: 'I' },
];

function Tip({ name, keys }: { name: string; keys: string }) {
  return (
    <span className="tip" role="tooltip">
      <span>{name}</span>
      <kbd>{keys}</kbd>
    </span>
  );
}

export function Toolbar() {
  const t = useT();
  const tool = useDocStore((s) => s.tool);
  const setTool = useDocStore((s) => s.setTool);
  const undo = useDocStore((s) => s.undo);
  const redo = useDocStore((s) => s.redo);
  const canUndo = useDocStore((s) => s.past.length > 0 || s.transientBase !== null);
  const canRedo = useDocStore((s) => s.future.length > 0);
  const keep = (e: React.MouseEvent) => e.preventDefault(); // los botones no se quedan con el foco (así Espacio y Supr siguen funcionando)

  return (
    <nav className="toolbar" aria-label={t('editor.toolbar')}>
      {TOOLS.map(({ id, icon: Icon, key }) => {
        const name = t(`editor.tool.${id}`);
        return (
          <button
            key={id}
            className={'tool-btn' + (tool === id ? ' active' : '')}
            aria-label={name}
            aria-pressed={tool === id}
            onMouseDown={keep}
            onClick={() => (id === 'image' ? void pickAndInsertImage() : setTool(id))}
          >
            <Icon size={18} strokeWidth={1.9} />
            <Tip name={name} keys={key} />
          </button>
        );
      })}
      <div className="tool-sep" />
      <button className="tool-btn" aria-label={t('editor.tool.undo')} disabled={!canUndo} onMouseDown={keep} onClick={undo}>
        <Undo2 size={18} strokeWidth={1.9} />
        <Tip name={t('editor.tool.undo')} keys="Ctrl+Z" />
      </button>
      <button className="tool-btn" aria-label={t('editor.tool.redo')} disabled={!canRedo} onMouseDown={keep} onClick={redo}>
        <Redo2 size={18} strokeWidth={1.9} />
        <Tip name={t('editor.tool.redo')} keys="Ctrl+Shift+Z" />
      </button>
    </nav>
  );
}
