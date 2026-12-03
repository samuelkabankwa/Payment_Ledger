// Small building blocks shared by the screens, matching the approved design.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from './Icon';
import { HIDDEN, fmt, initials, splitMoney, tint } from './format';
import { usePrefs } from './prefs';
import { useBackClose, useNav } from './nav';

// ---------------------------------------------------------------- amounts

/** Formats money, or hides it when "Hide amounts" is on. */
export function useMoney() {
  const { hideAmounts } = usePrefs();
  return useCallback(
    (n: number, { ghs = true, dp = true }: { ghs?: boolean; dp?: boolean } = {}) =>
      hideAmounts ? HIDDEN : `${ghs ? 'GHS ' : ''}${dp ? fmt(n) : fmt(n).replace(/\.00$/, '')}`,
    [hideAmounts]
  );
}

/** The large figure: GHS 12,400.00 with the cedis label and pesewas dimmed. */
export function BigMoney({ value, size = 42, hero = false, suffix }: { value: number; size?: number; hero?: boolean; suffix?: string }) {
  const { hideAmounts } = usePrefs();
  const [main, dec] = splitMoney(value);
  const small: CSSProperties = { fontSize: Math.round(size * 0.41), fontWeight: 500, letterSpacing: 0 };
  return (
    <div className="num" style={{ fontSize: size, fontWeight: 600, lineHeight: 1, letterSpacing: '-0.03em' }}>
      <span className={hero ? 'hm' : 'muted'} style={{ ...small, marginRight: 6 }}>
        GHS
      </span>
      {hideAmounts ? '••••••' : main}
      {!hideAmounts && !suffix && <span style={{ opacity: 0.5 }}>{dec}</span>}
      {suffix && (
        <span className="muted" style={{ ...small, marginLeft: 6 }}>
          {suffix}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- people

export function Avatar({ id, name, size }: { id: string; name: string; size?: 'lg' | 'xl' | 'sm' }) {
  const style: CSSProperties | undefined =
    size === 'lg'
      ? { width: 56, height: 56, borderRadius: 18, fontSize: 19 }
      : size === 'xl'
        ? { width: 76, height: 76, borderRadius: 24, fontSize: 26 }
        : size === 'sm'
          ? { width: 28, height: 28, borderRadius: 9, fontSize: 11 }
          : undefined;
  return (
    <span className={`av ${tint(id)}`} style={style} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

// ---------------------------------------------------------------- page layout

/** A screen: fixed header, scrolling middle, optional fixed footer. */
export function Screen({
  header,
  footer,
  children,
  padStyle,
}: {
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  padStyle?: CSSProperties;
}) {
  return (
    <div className="screen">
      {header}
      <main className="scroll pad" style={padStyle}>
        {children}
      </main>
      {footer && <footer className="foot">{footer}</footer>}
    </div>
  );
}

/** Header of a full-screen form: close (or back) button and title. */
export function BarHeader({ title, icon = 'close', label = 'Close', right }: { title: string; icon?: 'close' | 'back'; label?: string; right?: ReactNode }) {
  const nav = useNav();
  return (
    <header className="bartop">
      <button className="ib" type="button" aria-label={label} onClick={nav.back}>
        <Icon name={icon} />
      </button>
      <h1 className="h2" style={{ fontSize: 19, flex: 1 }}>
        {title}
      </h1>
      {right}
    </header>
  );
}

export function SectionHead({ title, right }: { title: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '0 2px', minHeight: 32 }}>
      <h2 className="h2">{title}</h2>
      {right}
    </div>
  );
}

// ---------------------------------------------------------------- inputs

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'prefix'> & {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  num?: boolean;
  prefix?: string;
  suffix?: string;
  hint?: ReactNode;
  error?: string | null;
  big?: boolean;
};

export function Field({ label, value, onChange, num, prefix, suffix, hint, error, big, style, ...rest }: FieldProps) {
  const id = useId();
  return (
    <div className="grp" style={{ gap: 6 }}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <span className={`field${error ? ' bad' : ''}`} style={big ? { minHeight: 72 } : undefined}>
        {prefix && (
          <span className="num muted" style={{ fontSize: big ? 18 : 14 }}>
            {prefix}
          </span>
        )}
        <input
          id={id}
          className={num ? 'num' : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          style={big ? { fontSize: 30, fontWeight: 600, ...style } : style}
          {...(num && !rest.inputMode ? { inputMode: 'decimal' as const } : {})}
          {...rest}
        />
        {suffix && (
          <span className="num muted" style={{ fontSize: 14 }}>
            {suffix}
          </span>
        )}
      </span>
      {error ? <span className="err">{error}</span> : hint ? <span className="hint" style={{ padding: '0 2px' }}>{hint}</span> : null}
    </div>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = useId();
  return (
    <div className="grp" style={{ gap: 6 }}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <span className="field">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}

export function Seg<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: IconName }[];
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size="s" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T | null;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => (
        <button key={o.value} className="chipbtn" type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className="sw" type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

// ---------------------------------------------------------------- notices

export function Warn({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="msg msg-w" role="alert">
      <span style={{ color: 'var(--debt)', display: 'flex' }}>
        <Icon name="alert" size="s" />
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <strong style={{ fontWeight: 600 }}>{title}</strong>
        {children && <span style={{ color: 'var(--text2)' }}>{children}</span>}
      </div>
    </div>
  );
}

export function Note({ icon = 'info', children, warn }: { icon?: IconName; children: ReactNode; warn?: boolean }) {
  return (
    <div className={`msg ${warn ? 'msg-w' : 'msg-i'}`} style={{ alignItems: 'flex-start' }}>
      <span style={{ color: warn ? 'var(--debt)' : 'var(--accent-text)', display: 'flex' }}>
        <Icon name={icon} size="s" />
      </span>
      <span>{children}</span>
    </div>
  );
}

// ---------------------------------------------------------------- sheets

/** A sheet sliding up from the bottom (a dialog in the middle on PC). Back closes it. */
export function Sheet({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: (close: (after?: () => void) => void) => ReactNode;
}) {
  const close = useBackClose(open, onClose);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && close()}>
      <section
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <div className="grab" aria-hidden="true" />
        {children(close)}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- toast with undo

interface ToastItem {
  id: number;
  text: string;
  undo?: () => void | Promise<void>;
  error?: boolean;
}

const ToastContext = createContext<(text: string, opts?: { undo?: ToastItem['undo']; error?: boolean }) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const seq = useRef(0);
  const show = useCallback((text: string, opts: { undo?: ToastItem['undo']; error?: boolean } = {}) => {
    setToast({ id: ++seq.current, text, ...opts });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((x) => (x?.id === toast.id ? null : x)), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span style={{ display: 'flex', color: toast.error ? 'var(--danger)' : 'var(--inv-accent)' }}>
            <Icon name={toast.error ? 'alert' : 'check'} size="s" />
          </span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 500, padding: '10px 0' }}>{toast.text}</span>
          {toast.undo ? (
            <button
              className="undo"
              type="button"
              onClick={async () => {
                const undo = toast.undo!;
                setToast(null);
                try {
                  await undo();
                } catch (err) {
                  show(err instanceof Error ? err.message : 'Could not undo', { error: true });
                }
              }}
            >
              Undo
            </button>
          ) : (
            <button className="undo" type="button" onClick={() => setToast(null)} aria-label="Dismiss">
              OK
            </button>
          )}
          <span className="tbar" aria-hidden="true" />
        </div>
      )}
    </ToastContext.Provider>
  );
}
