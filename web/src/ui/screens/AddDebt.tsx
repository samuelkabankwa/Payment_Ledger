// Add an extra debt to a work-and-pay worker (a repair, fuel, a fine, a loan).

import { useState } from 'react';
import { api } from '../../services/api';
import { Icon } from '../Icon';
import { Avatar, BarHeader, Field, Screen, useMoney, useToast } from '../kit';
import { errorText, fmt, fmtShort, parseAmount, today } from '../format';
import { useNav } from '../nav';
import { changed, useLoad } from '../store';
import type { Worker } from '../../types';

const REASONS = ['Repair', 'Fuel', 'Fine', 'Loan'];

export function AddDebt({ id }: { id: string }) {
  const nav = useNav();
  const toast = useToast();
  const m = useMoney();
  const { data: w } = useLoad(() => api.getWorker(id) as Promise<Worker>, [id]);
  const [amount, setAmount] = useState('');
  const [what, setWhat] = useState('');
  const [day, setDay] = useState(today());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const amt = parseAmount(amount);
  const first = w?.name.split(' ')[0] ?? '';

  const save = async () => {
    const e: Record<string, string> = {};
    if (!(amt > 0)) e.amount = 'Enter the amount';
    if (!what.trim()) e.what = 'Say what it is for';
    if (!day) e.day = 'Choose the date';
    setErrors(e);
    if (Object.keys(e).length || !w) return;
    setBusy(true);
    try {
      const res: any = await api.createLedgerEntry(id, { type: 'DEBT_ADDED', amount: amt, entry_date: day, note: what.trim(), source: 'MANUAL' });
      changed();
      toast(`Added GHS ${fmtShort(amt)} to ${first}'s debt`, {
        undo: async () => {
          await api.deleteLedgerEntry(id, res.entry.id);
          changed();
        },
      });
      nav.back();
    } catch (err) {
      setErrors({ form: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<BarHeader title="Add a debt" />}
      padStyle={{ paddingTop: 14, gap: 18 }}
      footer={
        <button className="btn btn-p" type="button" onClick={save} disabled={busy || !w}>
          Add debt
        </button>
      }
    >
      {w && (
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px' }}>
          <Avatar id={w.id} name={w.name} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 600 }}>{w.name}</span>
            <span className="muted num" style={{ display: 'block', fontSize: 13 }}>
              Owes {m(w.outstanding_debt)} now
            </span>
          </span>
        </div>
      )}
      <Field label="Amount" value={amount} onChange={setAmount} num prefix="GHS" big placeholder="0.00" error={errors.amount} autoFocus />
      <Field label="What is it for?" value={what} onChange={setWhat} placeholder="For example: tyre repair" error={errors.what} />
      <div className="grp" style={{ gap: 8 }}>
        <span className="hint" style={{ padding: '0 2px' }}>
          Common reasons
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {REASONS.map((r) => (
            <button key={r} className="chipbtn" type="button" aria-pressed={what === r} onClick={() => setWhat(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>
      <Field label="Date" value={day} onChange={setDay} type="date" error={errors.day} />
      {w && amt > 0 && (
        <div className="msg msg-w" style={{ alignItems: 'center' }}>
          <span style={{ color: 'var(--debt)', display: 'flex' }}>
            <Icon name="info" size="s" />
          </span>
          <span>
            After this, {first} owes <strong className="num" style={{ fontWeight: 600 }}>GHS {fmt(w.outstanding_debt + amt)}</strong>.
          </span>
        </div>
      )}
      {errors.form && <span className="err">{errors.form}</span>}
    </Screen>
  );
}
