// Sharing records between devices, backups and the Excel report.

import { useRef, useState } from 'react';
import { downloadShareFile } from '../../data/share';
import { downloadBackup, downloadLedgerReport } from '../../data/exports';
import { dismissStorageWarning, retryPersistentStorage } from '../../data/safety';
import { isNativeApp } from '../../native/sharedFiles';
import { Icon, type IconName } from '../Icon';
import { Screen, useToast } from '../kit';
import { dayLong, errorText } from '../format';
import { useNav } from '../nav';
import { setIncoming } from '../incoming';
import { useSafety } from './Home';

export function Files() {
  const nav = useNav();
  const toast = useToast();
  const safety = useSafety();
  const [busy, setBusy] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const run = async (key: string, job: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await job();
      toast(done);
    } catch (err) {
      // Closing the share sheet without choosing an app is not a problem.
      if (!/cancel/i.test(String((err as Error)?.message))) toast(`Sorry, the file could not be made. ${errorText(err)}`, { error: true });
    } finally {
      setBusy(null);
    }
  };

  const last = safety?.lastCopy;
  const r = safety?.reminder;
  const copyTitle = !last ? 'No copy made yet' : r && r.days === 0 ? 'Copy made today' : `Last copy ${r?.days ?? 0} ${r?.days === 1 ? 'day' : 'days'} ago`;
  const copySub = last
    ? `${last.kind === 'backup' ? 'Backup made' : 'Share file sent'} on ${dayLong(last.at.slice(0, 10))}.`
    : 'Send your records to another device or make a backup.';

  return (
    <Screen
      header={
        <header className="top" style={{ display: 'block' }}>
          <div className="eyebrow">Share and keep</div>
          <h1 className="h1" style={{ marginTop: 4 }}>
            Files
          </h1>
        </header>
      }
      padStyle={{ paddingTop: 12, gap: 20 }}
    >
      {safety && (
        <section className="card" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16 }}>
          <span className={`sq ${r?.due ? 'sq-d' : 'sq-a'}`}>
            <Icon name={r?.due ? 'clock' : 'shieldok'} size="s" />
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 600 }}>{copyTitle}</span>
            <span className="muted" style={{ display: 'block', fontSize: 13 }}>
              {copySub}
            </span>
          </span>
        </section>
      )}

      {safety?.storageWarning && (
        <div className="msg msg-w" role="alert" style={{ flexDirection: 'column', gap: 10 }}>
          <span style={{ display: 'flex', gap: 10 }}>
            <span style={{ color: 'var(--debt)', display: 'flex' }}>
              <Icon name="alert" size="s" />
            </span>
            <span>
              <strong style={{ fontWeight: 600 }}>This browser may clear your records</strong>
              <span style={{ display: 'block', color: 'var(--text2)' }}>If space runs low, the browser can remove them. Keep a backup, or install the phone app.</span>
            </span>
          </span>
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-s btn-sm" type="button" onClick={() => void retryPersistentStorage()}>
              Ask to keep them
            </button>
            <button className="btn btn-g btn-sm" type="button" onClick={() => void dismissStorageWarning()}>
              Don&#39;t show again
            </button>
          </span>
        </div>
      )}

      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          Between devices
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
          <Tile
            icon="send"
            sq="sq-p"
            title="Send records"
            sub={isNativeApp ? 'By WhatsApp, Bluetooth or cable' : 'Saves a file to send or copy'}
            busy={busy === 'share'}
            onClick={() => run('share', downloadShareFile, isNativeApp ? 'Share file ready' : 'Share file saved')}
          />
          <Tile icon="download" sq="sq-a" title="Open a file" sub="See what changes before it does" onClick={() => picker.current?.click()} />
        </div>
        <input
          ref={picker}
          type="file"
          hidden
          // Phones do not know .pledger, so any file can be picked there; it is checked when opened.
          accept={isNativeApp ? undefined : '.pledger,.json'}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setIncoming({ file });
            nav.go({ name: 'import' });
          }}
        />
      </section>

      <section className="grp">
        <h2 className="eyebrow" style={{ margin: 0 }}>
          Keep and print
        </h2>
        <div className="card" style={{ overflow: 'hidden' }}>
          <SetRow icon="shield" title="Backup" sub="A full copy to keep somewhere else" onClick={() => run('backup', downloadBackup, 'Backup saved')} busy={busy === 'backup'} />
          <SetRow icon="table" title="Excel report" sub="Read-only spreadsheet to view or print" onClick={() => run('excel', downloadLedgerReport, 'Excel report saved')} busy={busy === 'excel'} />
        </div>
      </section>

      <p className="hint" style={{ margin: 0, padding: '0 6px', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <Icon name="lock" size="s" />
        <span>File names show the date only, never this device&#39;s name.</span>
      </p>
    </Screen>
  );
}

function Tile({ icon, sq, title, sub, onClick, busy }: { icon: IconName; sq: string; title: string; sub: string; onClick: () => void; busy?: boolean }) {
  return (
    <button className="tile card" type="button" onClick={onClick} disabled={busy} aria-busy={busy}>
      <span className={`sq ${sq}`} style={{ width: 44, height: 44, borderRadius: 14 }}>
        <Icon name={icon} />
      </span>
      <span>
        <span style={{ display: 'block', fontWeight: 600 }}>{busy ? 'Making…' : title}</span>
        <span className="muted" style={{ display: 'block', fontSize: 13, marginTop: 2 }}>
          {sub}
        </span>
      </span>
    </button>
  );
}

function SetRow({ icon, title, sub, onClick, busy }: { icon: IconName; title: string; sub: string; onClick: () => void; busy?: boolean }) {
  return (
    <button className="set" type="button" onClick={onClick} disabled={busy}>
      <span className="sq sq-n">
        <Icon name={icon} size="s" />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 600 }}>{busy ? 'Making…' : title}</span>
        <span className="muted" style={{ display: 'block', fontSize: 13 }}>
          {sub}
        </span>
      </span>
      <span className="muted">
        <Icon name="chevron" size="s" />
      </span>
    </button>
  );
}
