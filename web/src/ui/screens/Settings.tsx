// Settings for this device: look, privacy, reminders, its name and role.

import { useState } from 'react';
import { downloadBackup } from '../../data/exports';
import { updateDevice } from '../../data/device';
import { useDevice } from '../../state/DeviceContext';
import { Icon, type IconName } from '../Icon';
import { Field, Screen, Seg, Sheet, Switch, useToast } from '../kit';
import { dayLong, errorText } from '../format';
import { setLockPin, setPrefs, usePrefs, type ThemeChoice } from '../prefs';
import { useSafety } from './Home';
import { PinPad } from './Lock';

export function Settings() {
  const prefs = usePrefs();
  const toast = useToast();
  const { device } = useDevice();
  const safety = useSafety();
  const [sheet, setSheet] = useState<null | 'name' | 'role' | 'pin' | 'help' | 'about'>(null);
  const role = device?.role === 'viewer' ? 'Only viewing' : 'Recording';
  const native = safety?.storage.native;
  const last = safety?.lastCopy;

  return (
    <Screen
      header={
        <header className="top" style={{ display: 'block' }}>
          <div className="eyebrow">
            {device?.device_name || 'This device'} · {device?.role === 'viewer' ? 'Viewer' : 'Recorder'}
          </div>
          <h1 className="h1" style={{ marginTop: 4 }}>
            Settings
          </h1>
        </header>
      }
      padStyle={{ paddingTop: 12, gap: 20 }}
    >
      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          Appearance
        </h2>
        <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="grp" style={{ gap: 10 }}>
            <span className="label">Theme</span>
            <Seg<ThemeChoice>
              label="Theme"
              value={prefs.theme}
              onChange={(theme) => setPrefs({ theme })}
              options={[
                { value: 'system', label: native ? 'Phone' : 'Device', icon: 'phone' },
                { value: 'light', label: 'Light', icon: 'sun' },
                { value: 'dark', label: 'Dark', icon: 'moon' },
              ]}
            />
            <span className="hint">
              {prefs.theme === 'system'
                ? `Follows your ${native ? "phone's" : "device's"} own setting.`
                : prefs.theme === 'light'
                  ? `Always light, whatever the ${native ? 'phone' : 'device'} is set to.`
                  : 'Always dark. Easier on the eyes at night.'}
            </span>
          </div>
          <div className="grp" style={{ gap: 10 }}>
            <span className="label">Text size</span>
            <Seg
              label="Text size"
              value={prefs.bigText ? 'big' : 'std'}
              onChange={(v) => setPrefs({ bigText: v === 'big' })}
              options={[
                { value: 'std', label: 'Standard' },
                { value: 'big', label: 'Large' },
              ]}
            />
          </div>
        </div>
      </section>

      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          Privacy
        </h2>
        <div className="card" style={{ overflow: 'hidden' }}>
          <SwRow
            icon="lock"
            title="App lock"
            sub="A PIN to open the app"
            on={!!prefs.lockHash}
            onChange={async (on) => {
              if (on) setSheet('pin');
              else {
                await setLockPin(null);
                toast('App lock is off');
              }
            }}
          />
          <SwRow icon="eyeoff" title="Hide amounts on open" sub="Tap the eye on Home to show them" on={prefs.hideOnOpen} onChange={(v) => setPrefs({ hideOnOpen: v })} />
        </div>
      </section>

      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          Reminders on Home
        </h2>
        <div className="card" style={{ overflow: 'hidden' }}>
          <SwRow icon="bell" title="Payday" sub="When a salary is due and not recorded" on={prefs.remindPayday} onChange={(v) => setPrefs({ remindPayday: v })} />
          <SwRow icon="shield" title="Backup reminder" sub="After 7 days without a copy" on={prefs.remindBackup} onChange={(v) => setPrefs({ remindBackup: v })} />
        </div>
      </section>

      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          This {native ? 'phone' : 'device'}
        </h2>
        <div className="card" style={{ overflow: 'hidden' }}>
          <NavRow icon="phone" title="Name" value={device?.device_name || 'Not set'} onClick={() => setSheet('name')} />
          <NavRow icon="pencil" title="Used for" value={role} onClick={() => setSheet('role')} />
        </div>
      </section>

      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          Records
        </h2>
        <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <span className="sq sq-a">
              <Icon name="shieldok" size="s" />
            </span>
            <span style={{ fontSize: 14, color: 'var(--text2)' }}>
              {native
                ? 'Stored on this phone. Uninstalling the app or clearing its storage erases them.'
                : 'Stored in this browser on this computer. Clearing browsing data erases them.'}{' '}
              {last ? `Last ${last.kind === 'backup' ? 'backup' : 'share file'}: ${dayLong(last.at.slice(0, 10))}.` : 'No copy made yet.'}
            </span>
          </div>
          <button
            className="btn btn-s btn-sm"
            type="button"
            style={{ alignSelf: 'flex-start', marginLeft: 54 }}
            onClick={async () => {
              try {
                await downloadBackup();
                toast('Backup saved');
              } catch (err) {
                if (!/cancel/i.test(String((err as Error)?.message))) toast(errorText(err), { error: true });
              }
            }}
          >
            Make a backup now
          </button>
        </div>
      </section>

      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          Help
        </h2>
        <div className="card" style={{ overflow: 'hidden' }}>
          <NavRow icon="help" title="How sharing works" value="" onClick={() => setSheet('help')} />
          <NavRow icon="info" title="About" value="Version 1.0" onClick={() => setSheet('about')} />
        </div>
      </section>

      <Sheet open={sheet === 'name'} onClose={() => setSheet(null)} label="Name">
        {(close) => <NameForm current={device?.device_name ?? ''} close={close} />}
      </Sheet>
      <Sheet open={sheet === 'role'} onClose={() => setSheet(null)} label="Used for">
        {(close) => <RoleForm current={device?.role ?? 'recorder'} close={close} />}
      </Sheet>
      <Sheet open={sheet === 'pin'} onClose={() => setSheet(null)} label="Choose a PIN">
        {(close) => (
          <NewPin
            done={async (pin) => {
              await setLockPin(pin);
              close();
              toast('App lock is on');
            }}
          />
        )}
      </Sheet>
      <Sheet open={sheet === 'help'} onClose={() => setSheet(null)} label="How sharing works">
        {(close) => (
          <>
            <h2 className="h2" style={{ fontSize: 19 }}>
              How sharing works
            </h2>
            <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10, color: 'var(--text2)' }}>
              <li>Records stay on each device. Nothing goes to the internet.</li>
              <li>
                On the recording phone, open <strong>Files</strong> and tap <strong>Send records</strong>. Send the file by WhatsApp, Bluetooth, email or cable.
              </li>
              <li>
                On the other device, open the file with Payment Ledger, or use <strong>Open a file</strong> in Files. You see what changes before anything is saved.
              </li>
              <li>Nothing is lost: when both devices changed the same record, the newer change is kept.</li>
              <li>Keep a backup somewhere else too, in case a phone is lost.</li>
            </ol>
            <button className="btn btn-s" type="button" onClick={() => close()}>
              Close
            </button>
          </>
        )}
      </Sheet>
      <Sheet open={sheet === 'about'} onClose={() => setSheet(null)} label="About">
        {(close) => (
          <>
            <h2 className="h2" style={{ fontSize: 19 }}>
              Payment Ledger
            </h2>
            <p style={{ margin: 0, color: 'var(--text2)' }}>Version 1.0. Records payments, debts and salaries for your workers. Works without internet.</p>
            <button className="btn btn-s" type="button" onClick={() => close()}>
              Close
            </button>
          </>
        )}
      </Sheet>
    </Screen>
  );
}

function SwRow({ icon, title, sub, on, onChange }: { icon: IconName; title: string; sub: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="set">
      <span className="sq sq-n">
        <Icon name={icon} size="s" />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 600 }}>{title}</span>
        <span className="muted" style={{ display: 'block', fontSize: 13 }}>
          {sub}
        </span>
      </span>
      <Switch on={on} onChange={onChange} label={title} />
    </div>
  );
}

function NavRow({ icon, title, value, onClick }: { icon: IconName; title: string; value: string; onClick: () => void }) {
  return (
    <button className="set" type="button" onClick={onClick}>
      <span className="sq sq-n">
        <Icon name={icon} size="s" />
      </span>
      <span style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>{title}</span>
      <span className="muted ellipsis" style={{ fontSize: 14, maxWidth: '45%' }}>
        {value}
      </span>
      <span className="muted">
        <Icon name="chevron" size="s" />
      </span>
    </button>
  );
}

function NameForm({ current, close }: { current: string; close: () => void }) {
  const [name, setName] = useState(current);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await updateDevice({ device_name: name });
          close();
        } catch (error) {
          setErr(errorText(error));
        }
      }}
    >
      <h2 className="h2" style={{ fontSize: 19 }}>
        Name this device
      </h2>
      <Field label="Name" value={name} onChange={setName} error={err} hint="Others see it when they open your share files." autoFocus placeholder="For example: Office phone" />
      <button className="btn btn-p" type="submit">
        Save
      </button>
    </form>
  );
}

function RoleForm({ current, close }: { current: 'recorder' | 'viewer'; close: () => void }) {
  const [role, setRole] = useState(current);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <h2 className="h2" style={{ fontSize: 19 }}>
        What is this device used for?
      </h2>
      <RolePicker role={role} setRole={setRole} />
      <button
        className="btn btn-p"
        type="button"
        onClick={async () => {
          await updateDevice({ role });
          close();
        }}
      >
        Save
      </button>
    </div>
  );
}

/** The two role cards, shared with the first-start screen. */
export function RolePicker({ role, setRole }: { role: 'recorder' | 'viewer'; setRole: (r: 'recorder' | 'viewer') => void }) {
  const card = (value: 'recorder' | 'viewer', title: string, sub: string, icon: IconName, sq: string) => (
    <label
      className="card"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
        padding: 16,
        cursor: 'pointer',
        transition: 'box-shadow .2s ease',
        boxShadow: role === value ? 'inset 0 0 0 2px var(--accent), var(--shadow)' : undefined,
      }}
    >
      <input
        type="radio"
        name="role"
        checked={role === value}
        onChange={() => setRole(value)}
        style={{ width: 20, height: 20, margin: '2px 0 0', accentColor: 'var(--accent)' }}
      />
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontWeight: 600 }}>{title}</span>
        <span className="muted" style={{ display: 'block', fontSize: 14 }}>
          {sub}
        </span>
      </span>
      <span className={`sq ${sq}`}>
        <Icon name={icon} size="s" />
      </span>
    </label>
  );
  return (
    <div role="radiogroup" aria-label="What it is used for" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {card('recorder', 'Recording payments', 'Usually only one phone does this.', 'pencil', 'sq-a')}
      {card('viewer', 'Only viewing', 'Gets updates from the recording phone.', 'eye', 'sq-n')}
    </div>
  );
}

function NewPin({ done }: { done: (pin: string) => Promise<void> }) {
  const [first, setFirst] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <PinPad
      key={first === null ? 'a' : 'b'}
      title={first === null ? 'Choose a 4-digit PIN' : 'Enter the PIN again'}
      error={err}
      onDone={async (pin) => {
        if (first === null) {
          setFirst(pin);
          setErr(null);
        } else if (pin === first) await done(pin);
        else {
          setFirst(null);
          setErr("The PINs didn't match. Try again.");
        }
      }}
    />
  );
}
