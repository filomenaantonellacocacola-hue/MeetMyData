// Sección "Datos" del inspector (T12): fuente, medidas, dimensiones, agrupar fechas, cálculo/filtros/orden en texto,
// Top N, nota, valores de ejemplo y "Quitar datos". Solo en moldes que muestran datos. Cada acción = un paso de
// historial; si el elemento tenía valores calculados (snapshot) y cambia lo que los define, quedan marcados como
// desactualizados (no se borran). DUEÑA: Astra.
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Database, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useDocStore } from '../../store/doc';
import { useUiStore } from '../../store/ui';
import { useT } from '../../i18n';
import type { Aggregation, DashElement, DataBinding, DataField, DataMeasure, TimeGrain } from '../../types/document';
import {
  AGG_LIST, GRAIN_LIST, bindingIssues, findField, findSource, fieldLabel, isDateField, maxDimensions, maxMeasures, needsOf, nextBinding, snapshotStale,
} from '../dataModel';
import { Row, Section, SelectField } from '../inspector/fields';

const NUMERIC = ['number', 'integer', 'currency', 'percent'];

/** Texto que se confirma al salir del campo o con Enter (un solo paso de historial). */
function CommitInput({ value, onCommit, ariaLabel, placeholder, type = 'text' }: { value: string; onCommit: (v: string) => void; ariaLabel: string; placeholder?: string; type?: 'text' | 'number' }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const finish = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <input
      className="f-input"
      type={type}
      min={type === 'number' ? 1 : undefined}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setDraft(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

const fmtCell = (v: string | number | null, lang: string): string => (v === null ? '' : typeof v === 'number' ? new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-MX', { maximumFractionDigits: 2 }).format(v) : v);

/** Valores calculados del elemento (máx. 10 filas). */
export function SnapshotTable({ b }: { b: DataBinding }) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const snap = b.snapshot;
  if (!snap) return null;
  const shown = snap.rows.slice(0, 10);
  const total = Math.max(snap.totalRows ?? 0, snap.rows.length);
  const more = total - shown.length;
  const stale = snapshotStale(b);
  return (
    <div className="dt-sample" data-testid="data-snapshot">
      <div className="dt-sample-title">{snap.synthetic ? t('editor.data.sample.fake') : t('editor.data.sample.real')}</div>
      <div className="dt-sample-scroll">
        <table className="dt-table">
          <thead>
            <tr>
              {snap.columns.map((c, i) => (
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j} className={typeof v === 'number' ? 'num' : undefined}>
                    {fmtCell(v, lang)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more > 0 && <div className="f-hint">{t('editor.data.more', { n: more })}</div>}
      {stale && (
        <div className="dt-stale" role="status" data-testid="data-stale">
          <TriangleAlert size={13} /> {t('editor.data.stale')}
        </div>
      )}
    </div>
  );
}

export function DataSection({ el }: { el: DashElement }) {
  const t = useT();
  const needs = needsOf(el);
  const doc = useDocStore((s) => s.doc);
  if (!needs) return null;

  const b = el.data;
  const src = b ? findSource(doc, b.sourceId) : undefined;
  const fields: DataField[] = src?.fields ?? [];
  const issues = bindingIssues(b, doc);
  const blank: DataBinding = { sourceId: '', measures: [], dimensions: [] };

  /** Aplica un cambio sobre el enlace ACTUAL del store (no sobre el de este render): un solo paso. */
  const apply = (patch: Partial<DataBinding>) => {
    const st = useDocStore.getState();
    const cur = st.doc.pages.flatMap((p) => p.elements).find((e) => e.id === el.id)?.data ?? blank;
    st.setElementData([el.id], nextBinding(cur, patch));
  };
  const cur = (): DataBinding => useDocStore.getState().doc.pages.flatMap((p) => p.elements).find((e) => e.id === el.id)?.data ?? blank;

  const measures = b?.measures ?? [];
  const dims = b?.dimensions ?? [];
  const setMeasure = (i: number, patch: Partial<DataMeasure>) => {
    const next = cur().measures.map((m, j) => {
      if (j !== i) return m;
      const out = { ...m, ...patch };
      if (!out.label) delete out.label;
      if (!out.format) delete out.format;
      return out;
    });
    apply({ measures: next });
  };
  const addMeasure = () => {
    const f = fields.find((x) => NUMERIC.includes(x.type)) ?? fields[0];
    const m: DataMeasure = { field: f?.name ?? '', agg: f && NUMERIC.includes(f.type) ? 'sum' : 'count' };
    apply({ measures: [...cur().measures, m] });
  };
  const setDim = (i: number, name: string) => apply({ dimensions: cur().dimensions.map((d, j) => (j === i ? name : d)) });
  const moveDim = (i: number, d: -1 | 1) => {
    const arr = [...cur().dimensions];
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    apply({ dimensions: arr });
  };
  const addDim = () => {
    const used = new Set(cur().dimensions);
    const f = fields.find((x) => !used.has(x.name) && !NUMERIC.includes(x.type)) ?? fields.find((x) => !used.has(x.name));
    if (f) apply({ dimensions: [...cur().dimensions, f.name] });
  };

  const fieldOptions = (current: string) => {
    const opts = fields.map((f) => ({ value: f.name, label: fieldLabel(f) === f.name ? f.name : `${f.name} (${fieldLabel(f)})` }));
    if (current && !fields.some((f) => f.name === current)) opts.unshift({ value: current, label: `⚠ ${current}` });
    return opts;
  };
  const hasDateDim = dims.some((d) => isDateField(findField(src, d)));
  const sourceOptions = [
    { value: '', label: t('editor.data.source.choose') },
    ...doc.dataSources.map((s) => ({ value: s.id, label: s.name })),
    ...(b && b.sourceId && !src ? [{ value: b.sourceId, label: t('editor.data.source.gone', { id: b.sourceId }) }] : []),
  ];
  const canAddMeasure = measures.length < maxMeasures(needs) && fields.length > 0;
  const canAddDim = dims.length < maxDimensions(needs) && fields.length > dims.length;

  return (
    <Section
      title={
        <span className="dt-title">
          <Database size={13} /> {t('editor.data.title')}
        </span>
      }
    >
      <div className="f-hint">{t('editor.data.help')}</div>

      {doc.dataSources.length === 0 && !b ? (
        <div className="dt-empty">
          <div>{t('editor.data.noSources')}</div>
          <button className="f-btn" onClick={() => useUiStore.getState().setRightTab('document')}>
            {t('editor.data.goDoc')}
          </button>
        </div>
      ) : (
        <Row label={t('editor.data.source')}>
          <SelectField ariaLabel={t('editor.data.source')} value={b?.sourceId ?? ''} options={sourceOptions} onChange={(v) => apply({ sourceId: v })} />
        </Row>
      )}

      {issues.map((is, i) => (
        <div key={i} className="dt-issue" role="alert" data-testid="data-issue">
          <TriangleAlert size={13} />{' '}
          {is.kind === 'source' ? t('editor.data.issue.source', { id: b?.sourceId ?? '' }) : t('editor.data.issue.field', { name: is.name })}
        </div>
      ))}

      {b && (
        <>
          {needs.measures !== '0' && (
            <div className="dt-group">
              <div className="f-label">{t('editor.data.measures')}</div>
              {needs.measures === '1' && <div className="f-hint">{t('editor.data.needs.m1')}</div>}
              {measures.map((m, i) => (
                <div className="dt-card" key={i} data-measure={i}>
                  <div className="dt-card-row">
                    <SelectField ariaLabel={t('editor.data.measure.field')} value={m.field} options={[{ value: '', label: t('editor.data.measure.pick') }, ...fieldOptions(m.field)]} onChange={(v) => setMeasure(i, { field: v })} />
                    <button className="f-icon-btn small danger" title={t('editor.data.measure.remove')} aria-label={t('editor.data.measure.remove')} onClick={() => apply({ measures: cur().measures.filter((_, j) => j !== i) })}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <SelectField
                    ariaLabel={t('editor.data.measure.agg')}
                    value={m.agg}
                    options={AGG_LIST.map((a) => ({ value: a, label: t(`editor.data.agg.${a}`) }))}
                    onChange={(v) => setMeasure(i, { agg: v as Aggregation })}
                  />
                  <div className="f-grid2">
                    <CommitInput ariaLabel={t('editor.data.measure.label')} placeholder={t('editor.data.measure.label')} value={m.label ?? ''} onCommit={(v) => setMeasure(i, { label: v.trim() })} />
                    <CommitInput ariaLabel={t('editor.data.measure.format')} placeholder={t('editor.data.measure.format')} value={m.format ?? ''} onCommit={(v) => setMeasure(i, { format: v.trim() })} />
                  </div>
                </div>
              ))}
              <button className="f-btn" disabled={!canAddMeasure} onClick={addMeasure}>
                <Plus size={14} /> {t('editor.data.measure.add')}
              </button>
            </div>
          )}

          {needs.dimensions !== '0' && (
            <div className="dt-group">
              <div className="f-label">{t('editor.data.dims')}</div>
              {needs.dimensions === '1' && <div className="f-hint">{t('editor.data.needs.d1')}</div>}
              {needs.dimensions === '1-2' && <div className="f-hint">{t('editor.data.needs.d12')}</div>}
              {dims.map((d, i) => (
                <div className="dt-card-row" key={i} data-dim={i}>
                  <SelectField ariaLabel={t('editor.data.dims')} value={d} options={[{ value: '', label: t('editor.data.dim.pick') }, ...fieldOptions(d)]} onChange={(v) => setDim(i, v)} />
                  <button className="f-icon-btn small" title={t('editor.data.dim.up')} aria-label={t('editor.data.dim.up')} disabled={i === 0} onClick={() => moveDim(i, -1)}>
                    <ArrowUp size={13} />
                  </button>
                  <button className="f-icon-btn small" title={t('editor.data.dim.down')} aria-label={t('editor.data.dim.down')} disabled={i === dims.length - 1} onClick={() => moveDim(i, 1)}>
                    <ArrowDown size={13} />
                  </button>
                  <button className="f-icon-btn small danger" title={t('editor.data.dim.remove')} aria-label={t('editor.data.dim.remove')} onClick={() => apply({ dimensions: cur().dimensions.filter((_, j) => j !== i) })}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <button className="f-btn" disabled={!canAddDim} onClick={addDim}>
                <Plus size={14} /> {t('editor.data.dim.add')}
              </button>
            </div>
          )}

          {needs.timeGrainOk && hasDateDim && (
            <Row label={t('editor.data.grain')}>
              <SelectField
                ariaLabel={t('editor.data.grain')}
                value={b.timeGrain ?? ''}
                options={[{ value: '', label: t('editor.data.grain.none') }, ...GRAIN_LIST.map((g) => ({ value: g, label: t(`editor.data.grain.${g}`) }))]}
                onChange={(v) => apply({ timeGrain: (v || undefined) as TimeGrain | undefined })}
              />
            </Row>
          )}

          <Row label={t('editor.data.calc')}>
            <CommitInput ariaLabel={t('editor.data.calc')} placeholder={t('editor.data.calc.placeholder')} value={b.calc ?? ''} onCommit={(v) => apply({ calc: v.trim() || undefined })} />
          </Row>
          <Row label={t('editor.data.filters')}>
            <CommitInput ariaLabel={t('editor.data.filters')} placeholder={t('editor.data.filters.placeholder')} value={b.filters ?? ''} onCommit={(v) => apply({ filters: v.trim() || undefined })} />
          </Row>
          <Row label={t('editor.data.sort')}>
            <CommitInput ariaLabel={t('editor.data.sort')} placeholder={t('editor.data.sort.placeholder')} value={b.sort ?? ''} onCommit={(v) => apply({ sort: v.trim() || undefined })} />
          </Row>
          <Row label={t('editor.data.limit')}>
            <CommitInput
              type="number"
              ariaLabel={t('editor.data.limit')}
              placeholder={t('editor.data.limit.placeholder')}
              value={b.limit !== undefined ? String(b.limit) : ''}
              onCommit={(v) => {
                const n = Math.floor(Number(v));
                apply({ limit: v.trim() && Number.isFinite(n) && n >= 1 ? n : undefined });
              }}
            />
          </Row>
          <Row label={t('editor.data.note')}>
            <CommitInput ariaLabel={t('editor.data.note')} value={b.note ?? ''} onCommit={(v) => apply({ note: v.trim() || undefined })} />
          </Row>

          <SnapshotTable b={b} />

          <div className="f-btnrow wide">
            <button className="f-btn danger" onClick={() => useDocStore.getState().setElementData([el.id], null)}>
              <Trash2 size={14} /> {t('editor.data.remove')}
            </button>
          </div>
        </>
      )}
    </Section>
  );
}
