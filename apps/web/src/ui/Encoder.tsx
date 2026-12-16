// An encoder cell, styled after the Hapax screens: a label tab, a big value and a small
// sub-label. Turn it with the mouse wheel (Shift = ×10), drag it up and down, use the
// arrow keys when focused, click to pick from a list or type a number, double-click
// to reset.

import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface EncoderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  /** Big text and optional sub-label for a value. */
  format?: (v: number) => string | [string, string];
  /** Named values for the click-to-pick list. Defaults to the formatted range when it's short. */
  options?: readonly string[];
  defaultValue?: number;
  disabled?: boolean;
  title?: string;
  fine?: number; // wheel step, default 1
  coarse?: number; // Shift+wheel step, default 10
  /** Shown instead of the value (e.g. a CV output has no channel). */
  blank?: boolean;
  children?: ReactNode;
}

export const Encoder = ({
  label, value, min, max, onChange, format, options, defaultValue, disabled, title, fine = 1, coarse = 10, blank, children,
}: EncoderProps) => {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; v: number; moved: boolean } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  const set = (v: number) => {
    const c = Math.min(max, Math.max(min, Math.round(v)));
    if (c !== valueRef.current) onChange(c);
  };

  // wheel needs a non-passive listener to stop the page scrolling
  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = e.shiftKey ? coarse : fine;
      set(valueRef.current + (e.deltaY < 0 ? step : -step));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const shown = format ? format(value) : String(value);
  const [main, sub] = Array.isArray(shown) ? shown : [shown, ''];
  const list = options ?? (format && max - min < 80 ? Array.from({ length: max - min + 1 }, (_, i) => {
    const f = format(min + i);
    return Array.isArray(f) ? `${f[0]} ${f[1]}`.trim() : f;
  }) : null);

  return (
    <div
      ref={ref}
      className={`enc${disabled ? ' disabled' : ''}${open ? ' open' : ''}`}
      tabIndex={disabled ? -1 : 0}
      title={title ?? (disabled ? undefined : 'Wheel or drag to turn (Shift = faster) · click to pick · double-click to reset')}
      onKeyDown={(e) => {
        if (disabled || e.target !== e.currentTarget) return; // keys typed into the popup are the popup's
        const step = e.shiftKey ? coarse : fine;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') set(value + step);
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') set(value - step);
        else if (e.key === 'Enter') setOpen(true);
        else if (e.key === 'Escape') setOpen(false);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => {
        if (disabled || open || e.button !== 0) return;
        drag.current = { y: e.clientY, v: value, moved: false };
        (e.target as Element).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = d.y - e.clientY;
        if (Math.abs(dy) > 3) d.moved = true;
        if (d.moved) set(d.v + Math.trunc(dy / 6) * fine * (e.shiftKey ? coarse : 1));
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved && !disabled) setOpen((o) => !o);
      }}
      onDoubleClick={() => defaultValue !== undefined && !disabled && set(defaultValue)}
    >
      <div className="enc-label">{label}</div>
      <div className="enc-value">{blank ? '––' : main}</div>
      <div className="enc-sub">{blank ? '' : sub}</div>
      {children}
      {open && !disabled && (
        <div className="enc-pop" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          {list ? (
            <div className="enc-list">
              {list.map((o, i) => (
                <button
                  key={i}
                  className={min + i === value ? 'active' : ''}
                  onClick={() => {
                    set(min + i);
                    setOpen(false);
                  }}
                  ref={min + i === value ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                >
                  {o || '–'}
                </button>
              ))}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(typed);
                if (typed !== null && Number.isFinite(n)) set(n);
                setTyped(null);
                setOpen(false);
              }}
            >
              <input
                autoFocus
                type="number"
                min={min}
                max={max}
                value={typed ?? value}
                onChange={(e) => setTyped(e.target.value)}
                onBlur={() => setOpen(false)}
              />
              <div className="muted small">{min}–{max}</div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

/** The left screen: up to 8 cells in two rows of four, like E1–E8. */
export const Screen = ({ title, children, right }: { title?: ReactNode; children: ReactNode; right?: ReactNode }) => (
  <section className="screen">
    {(title || right) && (
      <header>
        <span>{title}</span>
        {right}
      </header>
    )}
    <div className="enc-grid">{children}</div>
  </section>
);

/** A text field in an encoder cell (track name, section name). */
export const TextCell = ({
  label, value, onChange, max = 16, placeholder, upper = true,
}: { label: string; value: string; onChange: (v: string) => void; max?: number; placeholder?: string; upper?: boolean }) => (
  <label className="enc text">
    <div className="enc-label">{label}</div>
    <input
      value={value}
      maxLength={max}
      placeholder={placeholder}
      onChange={(e) => onChange(upper ? e.target.value.toUpperCase() : e.target.value)}
    />
  </label>
);
