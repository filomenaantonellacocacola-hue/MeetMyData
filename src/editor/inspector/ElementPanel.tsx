// Panel de UN elemento: texto, nota, propiedades del molde, colores propios, apariencia,
// posición y tamaño, orden de capas y acciones. DUEÑA: Astra.
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Eye, EyeOff,
  Lock, LockOpen, Trash2,
} from 'lucide-react';
import { useDocStore, selectElements } from '../../store/doc';
import { useT } from '../../i18n';
import { useActiveTokens } from '../../lib/useActiveTokens';
import { paintForElement, isFilledFreehand } from '../shapes/paintElement';
import type { ComponentElement, DashElement, ElementStyleOverride, FreehandElement, TextElement } from '../../types/document';
import { fitTextHeight, toast } from '../actions';
import { iconFor } from '../icons';
import { reshapeFreehand, scaleFreehand, type ReshapeMode } from '../pencil';
import { CheckField, ColorField, IconButton, NumberField, Row, Section, SelectField, TextField, doneEdit, liveEdit } from './fields';
import { isPageMenu, linksAllPages } from '../pageLinks';
import { PagesLinkToggle, PagesSection } from './PageFields';
import { DataSection } from '../data/DataSection';

const KNOWN_PROPS = new Set([
  'title', 'value', 'unit', 'delta', 'deltaDirection', 'series', 'points', 'rows', 'columns', 'items',
  'progress', 'orientation', 'showLegend', 'showGrid',
]);
const ENUM_PROPS: Record<string, string[]> = {
  deltaDirection: ['up', 'down', 'flat'],
  orientation: ['vertical', 'horizontal'],
};

const isLine = (e: DashElement) => e.kind === 'line' || e.kind === 'arrow';

/** Cambia un ajuste de estilo propio. value undefined = volver al del estilo. */
function liveStyle(id: string, key: keyof ElementStyleOverride, value: number | string | undefined, hold = true) {
  const cur = selectElements(useDocStore.getState()).find((e) => e.id === id);
  if (!cur) return;
  const style = { ...cur.style };
  if (value === undefined) delete style[key];
  else (style as Record<string, unknown>)[key] = value;
  if (hold) liveEdit(id, { style });
  else useDocStore.getState().transientUpdate([{ id, patch: { style } }]);
}

export function ElementPanel({ el }: { el: DashElement }) {
  const t = useT();
  const tokens = useActiveTokens();
  const store = useDocStore.getState();
  const pages = useDocStore((s) => s.doc.pages);
  const linkedItems = linksAllPages(el, pages); // Pestañas / Menú lateral con las páginas del dashboard
  const paint = paintForElement(el, tokens);
  const Icon = iconFor(el);
  const merged = el.kind === 'freehand' && !!el.rings?.length;
  const typeName = el.kind === 'component' ? t(`component.${el.componentType}`) : merged || (el.kind === 'freehand' && el.mergedFrom?.length) ? t('kind.merged') : t(`kind.${el.kind}`);
  const line = isLine(el);
  const set = (patch: Partial<DashElement>) => liveEdit(el.id, patch);
  const reshape = (mode: ReshapeMode) => {
    const out = el.kind === 'freehand' ? reshapeFreehand(el, mode) : null;
    if (out) useDocStore.getState().replaceElements([el.id], [out]);
    else toast('editor.pencil.notRecognized');
  };

  const setProp = (key: string, v: string | number | boolean) => {
    const cur = selectElements(useDocStore.getState()).find((e) => e.id === el.id) as ComponentElement | undefined;
    if (cur) liveEdit(el.id, { props: { ...cur.props, [key]: v } } as Partial<ComponentElement>);
  };
  const commitProp = (key: string, v: string | number | boolean) => {
    const cur = selectElements(useDocStore.getState()).find((e) => e.id === el.id) as ComponentElement | undefined;
    if (cur) useDocStore.getState().updateElement(el.id, { props: { ...cur.props, [key]: v } } as Partial<ComponentElement>);
  };

  const hasFill = el.kind === 'rect' || el.kind === 'ellipse' || el.kind === 'component' || isFilledFreehand(el);
  const hasStroke = el.kind !== 'image' && el.kind !== 'text';
  const hasTextColor = !line && el.kind !== 'image';
  const hasAccent = el.kind === 'component';
  const hasRadius = el.kind === 'rect' || el.kind === 'component';
  const hasFont = el.kind === 'rect' || el.kind === 'ellipse' || el.kind === 'text' || el.kind === 'component' || el.kind === 'freehand';

  const color = (key: 'fill' | 'stroke' | 'textColor' | 'accent', labelKey: string, styleColor: string) => (
    <ColorField
      key={key}
      label={t(labelKey)}
      value={el.style[key]}
      styleColor={styleColor}
      onLive={(hex) => liveStyle(el.id, key, hex, false)}
      onDone={doneEdit}
      onReset={() => {
        const style = { ...el.style };
        delete style[key];
        useDocStore.getState().updateElement(el.id, { style });
      }}
      resetLabel={t('editor.color.useStyle')}
      styleBadge={t('editor.color.fromStyle')}
    />
  );

  // Las imágenes conservan su proporción al escribir el ancho o el alto; un trazo escala sus puntos.
  const widthChange = (w: number) =>
    set(
      el.kind === 'image'
        ? { width: w, height: Math.max(8, Math.round((w * el.height) / el.width)) }
        : el.kind === 'freehand' && el.width > 0 ? scaleFreehand(el, Math.max(8, w) / el.width, 1) : { width: w },
    );
  const heightChange = (h: number) =>
    set(
      el.kind === 'image'
        ? { height: h, width: Math.max(8, Math.round((h * el.width) / el.height)) }
        : el.kind === 'freehand' && el.height > 0 ? scaleFreehand(el, 1, Math.max(8, h) / el.height) : { height: h },
    );

  return (
    <>
      <div className="insp-type">
        <span className="insp-type-ico"><Icon size={16} strokeWidth={1.8} /></span>
        <div>
          <div className="insp-type-name">{typeName}</div>
          <div className="insp-type-sub">{t('editor.insp.type')}</div>
        </div>
      </div>
      {el.locked && <div className="insp-lock">{t('editor.insp.lockedNotice')}</div>}

      <Section title={t('editor.insp.text')}>
        <TextField
          multiline
          rows={2}
          ariaLabel={t('editor.insp.text')}
          value={el.label}
          placeholder={t('editor.insp.text.placeholder')}
          onLive={(v) => set(el.kind === 'text' ? { label: v, height: fitTextHeight(el as TextElement, v) } : { label: v })}
          onDone={doneEdit}
        />
      </Section>

      <Section title={t('editor.insp.note')}>
        <div className="note-box">
          <TextField
            multiline
            rows={6}
            ariaLabel={t('editor.insp.note')}
            value={el.note}
            placeholder={t('editor.insp.note.placeholder')}
            onLive={(v) => set({ note: v })}
            onDone={doneEdit}
          />
        </div>
        <div className="f-hint">{t('editor.insp.note.help')}</div>
      </Section>

      {el.kind === 'component' && Object.keys(el.props).length > 0 && (
        <Section title={t('editor.insp.props')}>
          {isPageMenu(el) && <PagesLinkToggle el={el} />}
          {Object.entries(el.props).map(([key, val]) => {
            if (key === 'active' && linkedItems) return null; // lo mantiene la app (índice de la página donde está el molde)
            const label = KNOWN_PROPS.has(key) ? t(`editor.prop.${key}`) : key;
            if (key === 'items' && linkedItems)
              return (
                <Row key={key} label={label} hint={t('editor.page.items.linked')}>
                  <input className="f-input" disabled aria-label={label} value={String(val)} readOnly />
                </Row>
              );
            if (typeof val === 'boolean') return <CheckField key={key} checked={val} label={label} onChange={(v) => commitProp(key, v)} />;
            if (ENUM_PROPS[key])
              return (
                <Row key={key} label={label}>
                  <SelectField
                    ariaLabel={label}
                    value={String(val)}
                    options={ENUM_PROPS[key].map((o) => ({ value: o, label: t(`editor.enum.${o}`) }))}
                    onChange={(v) => commitProp(key, v)}
                  />
                </Row>
              );
            if (typeof val === 'number')
              return (
                <Row key={key} label={label}>
                  <NumberField ariaLabel={label} value={val} decimals={2} onLive={(v) => setProp(key, v)} onDone={doneEdit} />
                </Row>
              );
            return (
              <Row key={key} label={label} hint={key === 'items' ? t('editor.prop.items.hint') : undefined}>
                <TextField ariaLabel={label} value={String(val)} onLive={(v) => setProp(key, v)} onDone={doneEdit} />
              </Row>
            );
          })}
        </Section>
      )}

      <DataSection el={el} />

      {el.kind === 'freehand' && !merged && (
        <Section title={t('editor.pencil.section')}>
          <CheckField
            checked={el.closed}
            label={t('editor.pencil.closed')}
            onChange={(v) => useDocStore.getState().updateElement(el.id, { closed: v } as Partial<FreehandElement>)}
          />
          <div className="f-btnrow wide">
            <button className="f-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => reshape('shape')}>
              {t('editor.pencil.perfect')}
            </button>
            <button className="f-btn" disabled={el.closed} onMouseDown={(e) => e.preventDefault()} onClick={() => reshape('straighten')}>
              {t('editor.pencil.straighten')}
            </button>
          </div>
          <div className="f-hint">{t('editor.pencil.help')}</div>
        </Section>
      )}

      <PagesSection els={[el]} />

      {(hasFill || hasStroke || hasTextColor || hasAccent) && (
        <Section title={t('editor.insp.colors')}>
          {hasFill && color('fill', 'editor.color.fill', paint.fill)}
          {hasStroke && color('stroke', 'editor.color.stroke', paint.stroke)}
          {hasTextColor && color('textColor', 'editor.color.text', paint.textColor)}
          {hasAccent && color('accent', 'editor.color.accent', tokens.palette.accent)}
        </Section>
      )}

      <Section title={t('editor.insp.appearance')}>
        <div className="f-grid2">
          {hasRadius && (
            <Row label={t('editor.ap.radius')}>
              <NumberField ariaLabel={t('editor.ap.radius')} value={el.style.cornerRadius ?? paint.cornerRadius} min={0} max={500} suffix="px" onLive={(v) => liveStyle(el.id, 'cornerRadius', v)} onDone={doneEdit} />
            </Row>
          )}
          {hasStroke && (
            <Row label={t('editor.ap.strokeWidth')}>
              <NumberField ariaLabel={t('editor.ap.strokeWidth')} value={el.style.strokeWidth ?? paint.strokeWidth} min={0} max={40} suffix="px" onLive={(v) => liveStyle(el.id, 'strokeWidth', v)} onDone={doneEdit} />
            </Row>
          )}
          {hasFont && (
            <Row label={t('editor.ap.fontSize')}>
              <NumberField ariaLabel={t('editor.ap.fontSize')} value={el.style.fontSize ?? paint.fontSize} min={6} max={400} suffix="px" onLive={(v) => liveStyle(el.id, 'fontSize', v)} onDone={doneEdit} />
            </Row>
          )}
        </div>
        <Row label={t('editor.ap.opacity')}>
          <div className="f-slider">
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round((el.style.opacity ?? 1) * 100)}
              aria-label={t('editor.ap.opacity')}
              onChange={(e) => liveStyle(el.id, 'opacity', Number(e.target.value) / 100, false)}
              onBlur={doneEdit}
            />
            <span>{Math.round((el.style.opacity ?? 1) * 100)}%</span>
          </div>
        </Row>
        {el.kind === 'text' && (
          <Row label={t('editor.ap.align')}>
            <div className="f-btnrow">
              {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, I]) => (
                <IconButton key={a} title={t(`editor.ap.align.${a}`)} active={el.align === a} onClick={() => store.updateElement(el.id, { align: a } as Partial<DashElement>)}>
                  <I size={15} />
                </IconButton>
              ))}
            </div>
          </Row>
        )}
      </Section>

      <Section title={t('editor.insp.geometry')}>
        <div className="f-grid2">
          <Row label={t('editor.geo.x')}><NumberField disabled={el.locked} ariaLabel={t('editor.geo.x')} value={el.x} onLive={(v) => set({ x: v })} onDone={doneEdit} /></Row>
          <Row label={t('editor.geo.y')}><NumberField disabled={el.locked} ariaLabel={t('editor.geo.y')} value={el.y} onLive={(v) => set({ y: v })} onDone={doneEdit} /></Row>
          {!line && (
            <>
              <Row label={t('editor.geo.w')}><NumberField disabled={el.locked} ariaLabel={t('editor.geo.w')} value={el.width} min={8} onLive={widthChange} onDone={doneEdit} /></Row>
              <Row label={t('editor.geo.h')}><NumberField disabled={el.locked} ariaLabel={t('editor.geo.h')} value={el.height} min={8} onLive={heightChange} onDone={doneEdit} /></Row>
              <Row label={t('editor.geo.rot')}><NumberField disabled={el.locked} ariaLabel={t('editor.geo.rot')} value={el.rotation} min={-360} max={360} suffix="°" onLive={(v) => set({ rotation: v })} onDone={doneEdit} /></Row>
            </>
          )}
        </div>
      </Section>

      <Section title={t('editor.insp.order')}>
        <div className="f-btnrow">
          <IconButton title={t('editor.order.top')} onClick={() => store.reorder(el.id, 'top')}><ArrowUpToLine size={15} /></IconButton>
          <IconButton title={t('editor.order.up')} onClick={() => store.reorder(el.id, 'up')}><ChevronUp size={15} /></IconButton>
          <IconButton title={t('editor.order.down')} onClick={() => store.reorder(el.id, 'down')}><ChevronDown size={15} /></IconButton>
          <IconButton title={t('editor.order.bottom')} onClick={() => store.reorder(el.id, 'bottom')}><ArrowDownToLine size={15} /></IconButton>
        </div>
        <div className="f-btnrow wide">
          <button className="f-btn" onClick={() => store.updateElement(el.id, { locked: !el.locked })}>
            {el.locked ? <LockOpen size={14} /> : <Lock size={14} />}
            {el.locked ? t('editor.act.unlock') : t('editor.act.lock')}
          </button>
          <button className="f-btn" onClick={() => store.updateElement(el.id, { hidden: !el.hidden })}>
            {el.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
            {el.hidden ? t('editor.act.show') : t('editor.act.hide')}
          </button>
        </div>
        <div className="f-btnrow wide">
          <button className="f-btn" onClick={() => store.duplicateElements([el.id])}>
            <Copy size={14} /> {t('editor.act.duplicate')}
          </button>
          <button className="f-btn danger" onClick={() => store.removeElements([el.id])}>
            <Trash2 size={14} /> {t('editor.act.delete')}
          </button>
        </div>
      </Section>
    </>
  );
}
