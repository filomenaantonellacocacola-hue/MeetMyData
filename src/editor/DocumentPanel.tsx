// Panel derecho, pestaña "Dashboard": nombre, propósito, idioma del plano, tamaño del lienzo y cuadrícula.
// DUEÑA: Astra.
import { useRef } from 'react';
import { useDocStore } from '../store/doc';
import { useT } from '../i18n';
import { CANVAS_PRESETS, type CanvasPreset, type Lang } from '../types/document';
import { CheckField, NumberField, Row, Section, SelectField, TextField } from './inspector/fields';
import { DataSourcesSection } from './data/DataSourcesSection';
import './editor.css';

const PRESETS = Object.keys(CANVAS_PRESETS) as Exclude<CanvasPreset, 'custom'>[];

export function DocumentPanel() {
  const t = useT();
  const doc = useDocStore((s) => s.doc);
  const { setMeta, setCanvas, setGrid } = useDocStore.getState();
  const name = useRef(doc.name);
  const description = useRef(doc.description);
  const size = useRef({ w: doc.canvas.width, h: doc.canvas.height });
  const grid = useRef<Record<string, number>>({});

  const presetOptions = [
    ...PRESETS.map((p) => ({ value: p, label: `${t(`editor.preset.${p}`)} · ${CANVAS_PRESETS[p].width}×${CANVAS_PRESETS[p].height}` })),
    { value: 'custom', label: t('editor.preset.custom') },
  ];

  const gridField = (key: 'columns' | 'gutter' | 'margin', min: number, max: number) => (
    <Row label={t(`editor.grid.${key}`)}>
      <NumberField
        ariaLabel={t(`editor.grid.${key}`)}
        value={doc.grid[key]}
        min={min}
        max={max}
        decimals={0}
        suffix={key === 'columns' ? undefined : 'px'}
        onLive={(v) => (grid.current[key] = Math.round(v))}
        onDone={() => {
          const v = grid.current[key];
          if (v !== undefined && v !== doc.grid[key]) setGrid({ [key]: v });
        }}
      />
    </Row>
  );

  return (
    <div className="inspector">
      <Section title={t('editor.doc.general')}>
        <Row label={t('editor.doc.name')}>
          <TextField
            key={doc.createdAt}
            ariaLabel={t('editor.doc.name')}
            value={doc.name}
            onLive={(v) => (name.current = v)}
            onDone={() => {
              if (name.current !== doc.name) setMeta({ name: name.current });
            }}
          />
        </Row>
        <Row label={t('editor.doc.purpose')} hint={t('editor.doc.purpose.help')}>
          <TextField
            key={doc.createdAt}
            multiline
            rows={4}
            ariaLabel={t('editor.doc.purpose')}
            value={doc.description}
            placeholder={t('editor.doc.purpose.placeholder')}
            onLive={(v) => (description.current = v)}
            onDone={() => {
              if (description.current !== doc.description) setMeta({ description: description.current });
            }}
          />
        </Row>
        <Row label={t('editor.doc.lang')} hint={t('editor.doc.lang.help')}>
          <SelectField
            ariaLabel={t('editor.doc.lang')}
            value={doc.lang}
            options={[
              { value: 'es', label: t('editor.lang.es') },
              { value: 'en', label: t('editor.lang.en') },
            ]}
            onChange={(v) => setMeta({ lang: v as Lang })}
          />
        </Row>
      </Section>

      <Section title={t('editor.doc.canvas')}>
        <Row label={t('editor.doc.size')}>
          <SelectField
            ariaLabel={t('editor.doc.size')}
            value={doc.canvas.preset}
            options={presetOptions}
            onChange={(v) => (v === 'custom' ? setCanvas('custom', doc.canvas.width, doc.canvas.height) : setCanvas(v as CanvasPreset))}
          />
        </Row>
        {doc.canvas.preset === 'custom' && (
          <div className="f-grid2">
            {(['w', 'h'] as const).map((k) => {
              const cur = k === 'w' ? doc.canvas.width : doc.canvas.height;
              return (
                <Row key={k} label={t(k === 'w' ? 'editor.geo.w' : 'editor.geo.h')}>
                  <NumberField
                    ariaLabel={t(k === 'w' ? 'editor.geo.w' : 'editor.geo.h')}
                    value={cur}
                    min={100}
                    max={8000}
                    decimals={0}
                    suffix="px"
                    onLive={(v) => (size.current[k] = Math.round(v))}
                    onDone={() => {
                      const w = k === 'w' ? size.current.w : doc.canvas.width;
                      const h = k === 'h' ? size.current.h : doc.canvas.height;
                      if (w !== doc.canvas.width || h !== doc.canvas.height) setCanvas('custom', w, h);
                    }}
                  />
                </Row>
              );
            })}
          </div>
        )}
      </Section>

      <DataSourcesSection />

      <Section title={t('editor.doc.grid')}>
        <div className="f-grid2">
          {gridField('columns', 1, 24)}
          {gridField('gutter', 0, 100)}
          {gridField('margin', 0, 400)}
        </div>
        <CheckField checked={doc.grid.snap} label={t('editor.grid.snap')} onChange={(v) => setGrid({ snap: v })} />
        <CheckField checked={doc.grid.show} label={t('editor.grid.show')} onChange={(v) => setGrid({ show: v })} />
        <div className="f-hint">{t('editor.grid.help')}</div>
      </Section>
    </div>
  );
}
