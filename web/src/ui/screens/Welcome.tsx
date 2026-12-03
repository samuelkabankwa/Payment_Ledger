// First start: name this device and say what it is for.

import { useRef, useState } from 'react';
import { markDeviceSetUp, updateDevice } from '../../data/device';
import { isNativeApp } from '../../native/sharedFiles';
import { Field } from '../kit';
import { Logo } from '../Logo';
import { errorText } from '../format';
import { openImportOnStart, setIncoming } from '../incoming';
import { RolePicker } from './Settings';

export function Welcome({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<'recorder' | 'viewer'>('recorder');
  const [err, setErr] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const finish = async () => {
    try {
      await updateDevice({ device_name: name, role });
      await markDeviceSetUp();
      return true;
    } catch (error) {
      setErr(errorText(error));
      return false;
    }
  };

  return (
    <div className="shell">
      <div className="screen">
        <main className="scroll pad" style={{ paddingTop: 52, gap: 26, maxWidth: 560, width: '100%', margin: '0 auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Logo size={52} />
            <h1 className="h1" style={{ fontSize: 31, marginTop: 6 }}>
              Welcome to
              <br />
              Payment Ledger
            </h1>
            <p style={{ margin: 0, color: 'var(--text2)' }}>Two quick questions about this {isNativeApp ? 'phone' : 'device'}. You can change them later in Settings.</p>
          </div>
          <Field
            label={`Name this ${isNativeApp ? 'phone' : 'device'}`}
            value={name}
            onChange={setName}
            placeholder={isNativeApp ? 'For example: Office phone' : 'For example: Office PC'}
            hint="Others see it when they open your share files."
            error={err}
          />
          <div className="grp" style={{ gap: 10 }}>
            <span className="label">What will it be used for?</span>
            <RolePicker role={role} setRole={setRole} />
          </div>
        </main>
        <footer className="foot" style={{ background: 'transparent', boxShadow: 'none', maxWidth: 560, width: '100%', margin: '0 auto' }}>
          <button className="btn btn-p" type="button" onClick={async () => (await finish()) && onDone()}>
            Start with no records
          </button>
          <button className="btn btn-s" type="button" onClick={() => picker.current?.click()}>
            I have a share file or backup
          </button>
          <input
            ref={picker}
            type="file"
            hidden
            accept={isNativeApp ? undefined : '.pledger,.json'}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file || !(await finish())) return;
              setIncoming({ file });
              openImportOnStart();
              onDone();
            }}
          />
        </footer>
      </div>
    </div>
  );
}
