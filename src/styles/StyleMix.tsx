// Combinar estilos (Fase 2): sección plegable "Combinar" con una fila por parte (Colores, Tipografía, Forma de
// tarjetas, Gráficas, Espaciado) y la franja de estado "Combinado". DUEÑO: Mez.
// La vista previa al pasar el mouse por una opción usa useUiStore.previewStyleId con el id de la combinación
// (getStyle entiende ids como "base+palette:otro"), así no hace falta un campo nuevo en el estado.
import { memo, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { ChevronDown, ChevronRight, Download, Blend, TriangleAlert, RotateCcw, Check } from 'lucide-react';
import { useDocStore } from '../store/doc';
import { useUiStore } from '../store/ui';
import { useT } from '../i18n';
import { hasMix, isCatalogStyle, listAllStyles, MIX_PARTS, mixParts, registryVersion, resolveTokens, getStyle, selectionId, subscribeRegistry, withMixPart } from './catalog';
import { readabilityIssues } from './contrast';
import { fontStack } from './fontStack';
import { exportStyleGuide } from '../ui/fileActions';
import type { StylePart, StyleTokens } from '../types/style';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Mini-muestra de UNA parte de un estilo (tira de colores, "Aa", tarjeta, gráfica o espaciado). */
export const PartSample = memo(function PartSample({ part, st }: { part: StylePart; st: StyleTokens }) {
  if (part === 'palette') {
    const p = st.palette;
    const colors = [p.background, p.surface, p.primary, p.accent, p.series[2], p.series[3]];
    return (
      <span className="ps ps-palette" aria-hidden="true">
        {colors.map((c, i) => (
          <i key={i} style={{ background: c }} />
        ))}
      </span>
    );
  }
  if (part === 'typography') {
    const ty = st.typography;
    return (
      <span className="ps ps-type" aria-hidden="true">
        <b style={{ fontFamily: fontStack(ty.headingFamily), fontWeight: ty.headingWeight }}>Aa</b>
        <i style={{ fontFamily: fontStack(ty.numberFamily), fontWeight: ty.numberWeight }}>123</i>
      </span>
    );
  }
  if (part === 'shape') {
    const sh = st.shape;
    const flat = sh.cardStyle === 'flat';
    const bw = flat ? 0 : clamp(sh.borderWidth, sh.cardStyle === 'outlined' || sh.cardStyle === 'glass' ? 1 : 0, 3);
    const shadow = sh.shadow === 'hard' ? '3px 3px 0 #333' : sh.shadow === 'medium' ? '0 3px 8px rgba(0,0,0,.35)' : sh.shadow === 'soft' ? '0 1px 4px rgba(0,0,0,.28)' : 'none';
    const style: CSSProperties = {
      borderRadius: clamp(Math.round(sh.radius * 0.55), 0, 10),
      border: bw ? `${bw}px solid #333` : 'none',
      boxShadow: shadow,
      background: sh.cardStyle === 'glass' ? 'rgba(255,255,255,.45)' : sh.cardStyle === 'filled' || flat ? '#dcdce6' : '#fff',
    };
    return (
      <span className="ps ps-shape" aria-hidden="true">
        <i style={style} />
      </span>
    );
  }
  if (part === 'charts') {
    const c = st.charts;
    const w = clamp(c.lineWidth * 0.6, 0.9, 2.2);
    const r = clamp(c.barRadius * 0.5, 0, 2.5);
    const pts: [number, number][] = [[2, 16], [12, 9], [22, 13], [32, 5], [42, 8]];
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x, y] = pts[i];
      const [px, py] = pts[i - 1];
      d += c.curve === 'step' ? ` H${x} V${y}` : c.curve === 'smooth' ? ` Q${(px + x) / 2} ${py} ${(px + x) / 2} ${(py + y) / 2} T${x} ${y}` : ` L${x} ${y}`;
    }
    return (
      <span className="ps ps-charts" aria-hidden="true">
        <svg viewBox="0 0 44 22" width="44" height="22">
          {c.gridLines !== 'none' && [6, 12, 18].map((y) => <line key={y} x1="0" x2="44" y1={y} y2={y} stroke="#cfd2dc" strokeWidth=".6" />)}
          {c.gridLines === 'both' && [11, 22, 33].map((x) => <line key={x} y1="0" y2="22" x1={x} x2={x} stroke="#cfd2dc" strokeWidth=".6" />)}
          {[5, 15, 25, 35].map((x, i) => (
            <rect key={x} x={x} y={20 - (6 + ((i * 5) % 9))} width="6" height={6 + ((i * 5) % 9)} rx={r} fill="#aab0c4" />
          ))}
          <path d={d} fill="none" stroke="#2b2f45" strokeWidth={w} strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  // layout: cajitas con el espacio entre ellas y el relleno del estilo
  const l = st.layout;
  const gap = clamp(Math.round(l.gap / 5), 1, 5);
  const pad = clamp(Math.round(l.padding / 5), 1, 5);
  return (
    <span className="ps ps-layout" style={{ gap, padding: pad }} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
});

interface RowProps {
  part: StylePart;
  open: boolean;
  onToggle: () => void;
}

function MixRow({ part, open, onToggle }: RowProps) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const setPreview = useUiStore((s) => s.setPreviewStyle);
  const sel = useDocStore((s) => s.doc.style);
  const setStyle = useDocStore((s) => s.setStyle);
  const ver = useSyncExternalStore(subscribeRegistry, registryVersion, registryVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => listAllStyles(), [ver]);
  const base = all.find((s) => s.id === sel.baseStyleId) ?? all[0];
  const current = mixParts(sel).find((x) => x.part === part)?.style ?? null;
  const shown = current ?? base;
  const partName = t(`styles.mix.part.${part}`);

  const choose = (id: string) => {
    setStyle(withMixPart(sel, part, id));
    setPreview(null);
    onToggle();
  };
  const preview = (id: string) => setPreview(selectionId(withMixPart(sel, part, id)));

  return (
    <div className={open ? 'mix-row open' : 'mix-row'}>
      <div className="mix-row-main">
        <span className="mix-part">{partName}</span>
        <button
          type="button"
          className={current ? 'mix-pick changed' : 'mix-pick'}
          aria-expanded={open}
          aria-label={t('styles.mix.pick', { part: partName })}
          onClick={onToggle}
        >
          <PartSample part={part} st={shown} />
          <span className="mix-pick-name">{current ? current.name[lang] : t('styles.mix.sameAsBase')}</span>
          <ChevronDown size={14} className="mix-chev" />
        </button>
      </div>
      {open && (
        <div
          className="mix-options"
          role="listbox"
          aria-label={partName}
          onMouseLeave={() => setPreview(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setPreview(null);
              onToggle();
            }
          }}
        >
          {[base, ...all.filter((s) => s.id !== base.id)].map((s) => {
            const isBase = s.id === base.id;
            const selected = isBase ? !current : current?.id === s.id;
            return (
              <button
                type="button"
                key={s.id}
                role="option"
                aria-selected={selected}
                className={selected ? 'mix-opt on' : 'mix-opt'}
                onMouseEnter={() => preview(s.id)}
                onFocus={() => preview(s.id)}
                onClick={() => choose(s.id)}
              >
                <PartSample part={part} st={s} />
                <span className="mix-opt-name">{isBase ? `${t('styles.mix.sameAsBase')} · ${s.name[lang]}` : s.name[lang]}</span>
                {!isCatalogStyle(s.id) && <span className="mix-own">{t('styles.mine.badge')}</span>}
                {selected && <Check size={14} className="mix-opt-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Franja visible cuando hay combinación: chip "Combinado", de dónde viene cada parte, aviso de lectura y botones. */
export function MixStatus() {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const sel = useDocStore((s) => s.doc.style);
  const setStyle = useDocStore((s) => s.setStyle);
  if (!hasMix(sel)) return null;
  const tokens = resolveTokens(sel);
  const parts = mixParts(sel);
  const issues = readabilityIssues(tokens);
  return (
    <div className="mix-status" role="status">
      <div className="mix-status-head">
        <span className="mix-chip">
          <Blend size={12} />
          {t('styles.mix.badge')}
        </span>
        <span className="mix-status-base">{t('styles.mixBase', { name: getStyle(sel.baseStyleId).name[lang] })}</span>
      </div>
      <ul className="mix-status-list">
        {parts.map((x) => (
          <li key={x.part}>
            <span>{t(`styles.mix.part.${x.part}`)}</span>
            <b>{x.style.name[lang]}</b>
          </li>
        ))}
      </ul>
      {issues.length > 0 && (
        <p className="mix-warn">
          <TriangleAlert size={14} />
          {t('styles.mix.warn')}
        </p>
      )}
      <div className="mix-status-actions">
        <button type="button" className="sg-dl" onClick={() => setStyle({ baseStyleId: sel.baseStyleId })}>
          <RotateCcw size={13} />
          {t('styles.mix.clear')}
        </button>
        <button type="button" className="sg-dl" title={t('styles.mix.download')} onClick={() => void exportStyleGuide()}>
          <Download size={13} />
          {t('styles.download')}
        </button>
      </div>
    </div>
  );
}

/** Sección plegable "Combinar estilos" (cerrada por defecto). */
export function MixPanel() {
  const t = useT();
  const setPreview = useUiStore((s) => s.setPreviewStyle);
  const sel = useDocStore((s) => s.doc.style);
  const setStyle = useDocStore((s) => s.setStyle);
  const [open, setOpen] = useState(false);
  const [openPart, setOpenPart] = useState<StylePart | null>(null);
  const mixed = hasMix(sel);

  // al plegar (o salir) la vista previa vuelve al estilo real
  useEffect(() => {
    if (!open) setPreview(null);
    return () => setPreview(null);
  }, [open, setPreview]);

  return (
    <section className="mix">
      <button type="button" className="mix-head" aria-expanded={open} onClick={() => { setOpen(!open); setOpenPart(null); }}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <span>{t('styles.mix.title')}</span>
        {mixed && <span className="mix-dot" aria-hidden="true" />}
      </button>
      {open && (
        <div className="mix-body">
          <p className="sg-hint">{t('styles.mix.hint')}</p>
          {MIX_PARTS.map((part) => (
            <MixRow key={part} part={part} open={openPart === part} onToggle={() => setOpenPart(openPart === part ? null : part)} />
          ))}
          {mixed && (
            <button type="button" className="mmd-btn mix-clear" onClick={() => { setStyle({ baseStyleId: sel.baseStyleId }); setPreview(null); }}>
              {t('styles.mix.clear')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
