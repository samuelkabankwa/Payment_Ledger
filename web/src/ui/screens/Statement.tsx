// A worker's statement for a period, as a PDF to send or Excel to keep.

import { useState } from 'react';
import { api } from '../../services/api';
import { downloadWorkerStatement } from '../../data/exports';
import { isNativeApp } from '../../native/sharedFiles';
import { Icon } from '../Icon';
import { Chips, Field, Seg, Sheet, useMoney, useToast } from '../kit';
import { errorText, today } from '../format';
import { addDaysTo, monthEnd, monthOf } from './dates';
import { useLoad } from '../store';
import type { Worker } from '../../types';

type Preset = 'thisMonth' | 'lastMonth' | 'three' | 'year' | 'all' | 'custom';

function rangeOf(p: Preset, w: Worker, from: string, to: string): [string, string] {
  const now = today();
  switch (p) {
    case 'thisMonth':
      return [`${monthOf(now)}-01`, now];
    case 'lastMonth':
      return [`${monthOf(now, -1)}-01`, monthEnd(monthOf(now, -1))];
    case 'three':
      return [`${monthOf(now, -3)}-01`, monthEnd(monthOf(now, -1))];
    case 'year':
      return [`${now.slice(0, 4)}-01-01`, now];
    case 'all':
      return [w.start_date < now ? w.start_date : now, now];
    case 'custom':
      return [from, to];
  }
}

/** "1 – 30 Nov 2026", "1 Sep – 30 Nov 2026" */
function rangeText(a: string, b: string): string {
  const d = (s: string, o: Intl.DateTimeFormatOptions) => new Date(`${s}T12:00:00`).toLocaleDateString('en-GB', o);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8))} – ${d(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  if (a.slice(0, 4) === b.slice(0, 4)) return `${d(a, { day: 'numeric', month: 'short' })} – ${d(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  return `${d(a, { day: 'numeric', month: 'short', year: 'numeric' })} – ${d(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export function StatementSheet({ open, onClose, worker }: { open: boolean; onClose: () => void; worker: Worker }) {
  return (
    <Sheet open={open} onClose={onClose} label={`Statement for ${worker.name}`}>
      {(close) => <StatementForm worker={worker} close={close} />}
    </Sheet>
  );
}

function StatementForm({ worker: w, close }: { worker: Worker; close: () => void }) {
  const toast = useToast();
  const m = useMoney();
  const [preset, setPreset] = useState<Preset>('lastMonth');
  const [from, setFrom] = useState(`${monthOf(today(), -1)}-01`);
  const [to, setTo] = useState(addDaysTo(`${monthOf(today())}-01`, -1));
  const [format, setFormat] = useState<'pdf' | 'xlsx'>('pdf');
  const [busy, setBusy] = useState(false);
  const [a, b] = rangeOf(preset, w, from, to);
  const valid = !!a && !!b && a <= b;
  const { data: s } = useLoad(() => (valid ? api.getPeriodStatement(w.id, a, b) : Promise.resolve(null)), [a, b]);
  const salary = w.scheme === 'SALARY';
  const n = (count: number, one: string, many: string) => (count === 0 ? `No ${many}` : `${count} ${count === 1 ? one : many}`);

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h2 className="h1" style={{ fontSize: 22 }}>
            Statement
          </h2>
          <div className="muted" style={{ fontSize: 14, marginTop: 2 }}>
            {w.name}
          </div>
        </div>
        <button className="ib" type="button" aria-label="Close" onClick={() => close()}>
          <Icon name="close" />
        </button>
      </div>

      <div className="grp" style={{ gap: 10 }}>
        <span className="label">Period</span>
        <Chips<Preset>
          value={preset}
          onChange={setPreset}
          options={[
            { value: 'thisMonth', label: 'This month' },
            { value: 'lastMonth', label: 'Last month' },
            { value: 'three', label: 'Last 3 months' },
            { value: 'year', label: 'This year' },
            { value: 'all', label: 'Everything' },
            { value: 'custom', label: 'Pick dates' },
          ]}
        />
        {preset === 'custom' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <Field label="From" value={from} onChange={setFrom} type="date" />
            <Field label="To" value={to} onChange={setTo} type="date" error={valid ? null : 'Must be after From'} />
          </div>
        )}
      </div>

      <section className="card" style={{ overflow: 'hidden', boxShadow: 'inset 0 0 0 1px var(--line2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', background: 'var(--sunken)', fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>
          <Icon name="calendar" size="s" />
          {valid ? rangeText(a, b) : 'Choose the dates'}
        </div>
        {s && (
          <dl style={{ margin: 0 }}>
            {salary ? (
              <div className="kv">
                <dt>{n(s.salary.count, 'salary payment', 'salary payments')}</dt>
                <dd className="num" style={{ color: 'var(--sal)' }}>
                  {m(s.salary.total, { ghs: false })}
                </dd>
              </div>
            ) : (
              <>
                <div className="kv">
                  <dt>Owed at the start</dt>
                  <dd className="num">{m(s.opening_balance, { ghs: false })}</dd>
                </div>
                <div className="kv">
                  <dt>{n(s.payments.count, 'payment', 'payments')}</dt>
                  <dd className="num" style={{ color: 'var(--accent-text)' }}>
                    − {m(s.payments.total, { ghs: false })}
                  </dd>
                </div>
                <div className="kv">
                  <dt>{n(s.debts.count, 'debt added', 'debts added')}</dt>
                  <dd className="num" style={{ color: 'var(--debt)' }}>
                    + {m(s.debts.total, { ghs: false })}
                  </dd>
                </div>
                <div className="kv">
                  <dt style={{ color: 'var(--text)', fontWeight: 600 }}>Owed at the end</dt>
                  <dd className="num" style={{ fontSize: 17 }}>
                    {m(s.closing_balance)}
                  </dd>
                </div>
              </>
            )}
          </dl>
        )}
      </section>

      <div className="grp" style={{ gap: 10 }}>
        <span className="label">File type</span>
        <Seg
          label="File type"
          value={format}
          onChange={setFormat}
          options={[
            { value: 'pdf', label: 'PDF · to send' },
            { value: 'xlsx', label: 'Excel · to keep' },
          ]}
        />
      </div>

      <button
        className="btn btn-p"
        type="button"
        disabled={!valid || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await downloadWorkerStatement(w.id, { from: a, to: b, format });
            if (!isNativeApp) toast('Statement saved');
          } catch (err) {
            if (!/cancel/i.test(String((err as Error)?.message))) toast(errorText(err), { error: true });
          } finally {
            setBusy(false);
          }
        }}
      >
        <Icon name={isNativeApp ? 'send' : 'download'} size="s" />
        {busy ? 'Making…' : isNativeApp ? 'Share' : 'Save'}
      </button>
    </>
  );
}
