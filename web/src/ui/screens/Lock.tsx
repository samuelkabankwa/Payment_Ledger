// The app lock: a 4-digit PIN asked when the app opens.

import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { Logo } from '../Logo';
import { checkLockPin } from '../prefs';
import { isNativeApp } from '../../native/sharedFiles';

const LEN = 4;

export function Lock({ onUnlock }: { onUnlock: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  return (
    <div className="shell">
      <main className="scroll" style={{ alignItems: 'center', justifyContent: 'center', gap: 14, padding: 20, textAlign: 'center' }}>
        <Logo size={60} />
        <h1 className="h1" style={{ fontSize: 24, marginTop: 10 }}>
          Payment Ledger is locked
        </h1>
        <div style={{ width: '100%', maxWidth: 320, marginTop: 18 }}>
          <PinPad
            key={tries}
            title="Enter your PIN"
            error={err}
            onDone={async (pin) => {
              if (await checkLockPin(pin)) onUnlock();
              else {
                setErr('Wrong PIN. Try again.');
                setTries((t) => t + 1);
              }
            }}
          />
        </div>
        <p className="hint" style={{ maxWidth: 280, marginTop: 12 }}>
          {isNativeApp
            ? 'Forgot the PIN? Reinstalling the app removes the lock and the records on this phone, so keep a backup.'
            : "Forgot the PIN? Clearing this site's data in the browser removes the lock and the records here, so keep a backup."}
        </p>
      </main>
    </div>
  );
}

/** Four dots and a number pad. Also used to choose a PIN in Settings. */
export function PinPad({ title, error, onDone }: { title: string; error?: string | null; onDone: (pin: string) => void | Promise<void> }) {
  const [pin, setPin] = useState('');
  const press = (d: string) => setPin((p) => (p.length < LEN ? p + d : p));
  useEffect(() => {
    if (pin.length === LEN) void onDone(pin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const key = { height: 60, borderRadius: 20, border: 0, background: 'var(--raised)', color: 'var(--text)', font: '600 22px/1 "Space Grotesk Variable", sans-serif', cursor: 'pointer' } as const;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
      <div className="label" aria-live="polite">
        {title}
      </div>
      <div style={{ display: 'flex', gap: 14 }} aria-label={`${pin.length} of ${LEN} digits entered`}>
        {Array.from({ length: LEN }, (_, i) => (
          <span key={i} style={{ width: 14, height: 14, borderRadius: 7, background: i < pin.length ? 'var(--accent)' : 'transparent', boxShadow: 'inset 0 0 0 2px var(--line2)' }} />
        ))}
      </div>
      {error && <span className="err">{error}</span>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, width: '100%', maxWidth: 300 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" style={key} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <span />
        <button type="button" style={key} onClick={() => press('0')}>
          0
        </button>
        <button type="button" style={{ ...key, background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }} aria-label="Delete a digit" onClick={() => setPin((p) => p.slice(0, -1))}>
          <Icon name="back" />
        </button>
      </div>
    </div>
  );
}
