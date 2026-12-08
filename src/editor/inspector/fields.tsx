// Campos reutilizables del inspector y del panel del dashboard. DUEÑA: Astra.
// Los campos de texto y número se aplican "en vivo" (se ve al instante en el lienzo) pero el historial
// recibe UN solo paso, al salir del campo (blur) o con Enter.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DashElement } from '../../types/document';
import { useDocStore } from '../../store/doc';
import { roundTo } from '../geometry';

/** Edición en vivo de un elemento: cambia sin crear historial hasta que se llama a done(). */
export function liveEdit(id: string, patch: Partial<DashElement>) {
  useDocStore.getState().transientUpdate([{ id, patch }], { hold: true });
}
export const doneEdit = () => useDocStore.getState().commitTransient();

export function Row({ label, children, hint, wide }: { label?: ReactNode; children: ReactNode; hint?: ReactNode; wide?: boolean }) {
  return (
    <div className={'f-row' + (wide ? ' wide' : '')}>
      {label !== undefined && <label className="f-label">{label}</label>}
      {children}
      {hint && <div className="f-hint">{hint}</div>}
    </div>
  );
}

export function Section({ title, children, aside }: { title: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="f-section">
      <header className="f-section-head">
        <h3>{title}</h3>
        {aside}
      </header>
      <div className="f-section-body">{children}</div>
    </section>
  );
}

interface TextProps {
  value: string;
  onLive: (v: string) => void;
  onDone: () => void;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  ariaLabel?: string;
}

/** Texto con borrador local: aplica en vivo y confirma al salir del campo. */
export function TextField({ value, onLive, onDone, placeholder, multiline, rows = 3, ariaLabel }: TextProps) {
  const [draft, setDraft] = useState(value);
  const dirty = useRef(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  useEffect(
    () => () => {
      if (dirty.current) onDone();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const change = (v: string) => {
    setDraft(v);
    dirty.current = true;
    onLive(v);
  };
  const finish = () => {
    focused.current = false;
    if (dirty.current) {
      dirty.current = false;
      onDone();
    }
  };
  const common = {
    value: draft,
    placeholder,
    'aria-label': ariaLabel,
    onFocus: () => (focused.current = true),
    onBlur: finish,
  };
  return multiline ? (
    <textarea className="f-input f-textarea" rows={rows} {...common} onChange={(e) => change(e.target.value)} />
  ) : (
    <input
      className="f-input"
      type="text"
      {...common}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

interface NumProps {
  value: number;
  onLive: (v: number) => void;
  onDone: () => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  decimals?: number;
  disabled?: boolean;
  ariaLabel?: string;
}

export function NumberField({ value, onLive, onDone, min, max, step = 1, suffix, decimals = 1, ariaLabel, disabled }: NumProps) {
  const fmt = (v: number) => String(roundTo(v, decimals));
  const [draft, setDraft] = useState(fmt(value));
  const dirty = useRef(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  useEffect(
    () => () => {
      if (dirty.current) onDone();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const finish = () => {
    focused.current = false;
    const n = parseFloat(draft.replace(',', '.'));
    if (Number.isFinite(n) && dirty.current) onLive(clamp(n));
    setDraft(fmt(Number.isFinite(n) ? clamp(n) : value));
    if (dirty.current) {
      dirty.current = false;
      onDone();
    }
  };
  return (
    <span className="f-num">
      <input
        className="f-input"
        type="number"
        inputMode="decimal"
        aria-label={ariaLabel}
        disabled={disabled}
        value={draft}
        step={step}
        min={min}
        max={max}
        onFocus={() => (focused.current = true)}
        onChange={(e) => {
          setDraft(e.target.value);
          dirty.current = true;
          const n = parseFloat(e.target.value.replace(',', '.'));
          if (Number.isFinite(n)) onLive(clamp(n));
        }}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            dirty.current = false;
            useDocStore.getState().cancelTransient();
            setDraft(fmt(value));
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {suffix && <span className="f-suffix">{suffix}</span>}
    </span>
  );
}

const HEX = /^#([0-9a-f]{6})$/i;

/** Convierte un color CSS simple a #rrggbb (el selector de color solo entiende ese formato). */
export function toHex(color: string | undefined, fallback = '#ffffff'): string {
  if (!color) return fallback;
  const c = color.trim();
  if (HEX.test(c)) return c.toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (short) return ('#' + short[1] + short[1] + short[2] + short[2] + short[3] + short[3]).toLowerCase();
  const rgb = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(c);
  if (rgb) return '#' + [rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
  return fallback;
}

interface ColorProps {
  label: string;
  /** Color propio (undefined = usa el del estilo). */
  value: string | undefined;
  /** Color que muestra cuando no hay propio (el del estilo). */
  styleColor: string;
  onLive: (hex: string) => void;
  onDone: () => void;
  onReset: () => void;
  resetLabel: string;
  styleBadge: string;
}

export function ColorField({ label, value, styleColor, onLive, onDone, onReset, resetLabel, styleBadge }: ColorProps) {
  const shown = toHex(value ?? styleColor);
  const dirty = useRef(false);
  useEffect(
    () => () => {
      if (dirty.current) onDone();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return (
    <div className="f-color">
      <span className="f-color-label">{label}</span>
      <label className="f-swatch" style={{ background: shown }}>
        <input
          type="color"
          value={shown}
          aria-label={label}
          onChange={(e) => {
            dirty.current = true;
            onLive(e.target.value);
          }}
          onBlur={() => {
            if (dirty.current) {
              dirty.current = false;
              onDone();
            }
          }}
        />
      </label>
      <code className="f-hex">{shown}</code>
      {value === undefined ? (
        <span className="f-badge">{styleBadge}</span>
      ) : (
        <button className="f-link" onClick={onReset}>
          {resetLabel}
        </button>
      )}
    </div>
  );
}

export function CheckField({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="f-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function SelectField({ value, options, onChange, ariaLabel }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; ariaLabel?: string }) {
  return (
    <select className="f-input" value={value} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function IconButton({ title, onClick, disabled, active, children }: { title: string; onClick: () => void; disabled?: boolean; active?: boolean; children: ReactNode }) {
  return (
    <button
      className={'f-icon-btn' + (active ? ' active' : '')}
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
