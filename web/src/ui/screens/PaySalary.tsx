// Record a salary paid to a worker on the salary scheme.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { BarHeader, Field, Screen, SelectField, useToast } from '../kit';
import { errorText, fmtShort, monthName, parseAmount, today } from '../format';
import { addDaysTo, mondayOf, monthOf } from './dates';
import { useNav } from '../nav';
import { changed, useLoad } from '../store';
import { PaidBy, type Via } from './PaidBy';
import type { Worker } from '../../types';

export function PaySalary({ id }: { id?: string }) {
  const nav = useNav();
  const toast = useToast();
  const { data } = useLoad(async () => {
    const [workers, summary] = await Promise.all([api.getWorkers() as Promise<Worker[]>, api.getSalarySummary()]);
    return { workers, summary };
  });
  const workers = useMemo(
    () => (data?.workers ?? []).filter((w) => w.scheme === 'SALARY' && (w.status !== 'INACTIVE' || w.id === id)).sort((a, b) => a.name.localeCompare(b.name)),
    [data, id]
  );

  const [who, setWho] = useState(id ?? '');
  const [period, setPeriod] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(today());
  const [via, setVia] = useState<Via>('Momo');
  const [ref, setRef] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // Choose the worker whose payday has passed (or else the first one not yet paid), and fill in their salary.
  useEffect(() => {
    if (!data || who) return;
    const listed = data.summary.workers.filter((s: any) => workers.some((w) => w.id === s.id));
    const due = listed.find((s: any) => s.overdue) ?? listed.find((s: any) => !s.paid_this_period);
    const pick = due?.id ?? workers[0]?.id;
    if (pick) setWho(pick);
  }, [data, workers, who]);
  const w = workers.find((x) => x.id === who);
  const weekly = w?.salary_frequency === 'WEEKLY';
  useEffect(() => {
    if (!w) return;
    setAmount(w.salary_amount ? String(w.salary_amount) : '');
    const s = data?.summary.workers.find((x: any) => x.id === w.id);
    const now = today();
    // This period, or the last one if this one is already paid... the user can change it.
    setPeriod(weekly ? mondayOf(now) : s?.paid_this_period ? monthOf(now, 1) : monthOf(now));
  }, [w?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = today();
  const periods: { value: string; label: string }[] = weekly
    ? [mondayOf(now), addDaysTo(mondayOf(now), -7)].map((mon) => ({ value: mon, label: mon === mondayOf(now) ? 'This week' : 'Last week' }))
    : [monthOf(now, 1), monthOf(now), monthOf(now, -1)].map((ym) => ({ value: ym, label: monthName(ym) }));
  const PERIOD_OTHER = 'other';

  const save = async () => {
    const e: Record<string, string> = {};
    const amt = parseAmount(amount);
    if (!w) e.who = 'Choose a worker';
    if (!(amt > 0)) e.amount = 'Enter the amount paid';
    if (!day) e.day = 'Choose the date';
    if (via !== 'Cash' && !ref.trim()) e.ref = 'Enter the transaction ID. Only cash has none.';
    setErrors(e);
    if (Object.keys(e).length || !w) return;
    setBusy(true);
    try {
      const res: any = await api.createLedgerEntry(w.id, {
        type: 'SALARY_PAID',
        amount: amt,
        entry_date: day,
        pay_period: period === PERIOD_OTHER ? null : period,
        payment_mode: via,
        transaction_ref: ref.trim() || null,
        source: 'MANUAL',
        note: period === PERIOD_OTHER ? 'Bonus or other' : null,
      });
      changed();
      toast(`Saved salary of GHS ${fmtShort(amt)} for ${w.name}`, {
        undo: async () => {
          await api.deleteLedgerEntry(w.id, res.entry.id);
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
      header={<BarHeader title="Pay salary" />}
      padStyle={{ paddingTop: 14, gap: 18 }}
      footer={
        <button className="btn btn-p" type="button" onClick={save} disabled={busy || !w}>
          Save salary payment
        </button>
      }
    >
      {data && workers.length === 0 ? (
        <div className="card empty">No workers are on the salary scheme. Choose Salary when adding a worker, or change a worker&#39;s scheme.</div>
      ) : (
        <>
          <div className="grp" style={{ gap: 6 }}>
            <SelectField
              label="Worker"
              value={who}
              onChange={setWho}
              options={workers.map((x) => ({ value: x.id, label: x.occupation ? `${x.name} · ${x.occupation.toLowerCase()}` : x.name }))}
            />
            <span className="hint" style={{ padding: '0 2px' }}>
              Only workers on the salary scheme are listed.
            </span>
          </div>
          <div className="grp" style={{ gap: 8 }}>
            <span className="label">For</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {[...periods, { value: PERIOD_OTHER, label: 'Bonus or other' }].map((o) => (
                <button key={o.value} className="chipbtn" type="button" aria-pressed={period === o.value} onClick={() => setPeriod(o.value)}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <Field
            label="Amount"
            value={amount}
            onChange={setAmount}
            num
            prefix="GHS"
            big
            error={errors.amount}
            hint={w?.salary_amount ? `Filled in from ${w.name.split(' ')[0]}'s salary. Change it if you paid a different amount.` : undefined}
          />
          <Field label="Date paid" value={day} onChange={setDay} type="date" error={errors.day} />
          <PaidBy via={via} setVia={setVia} refText={ref} setRef={setRef} error={errors.ref} />
          {errors.form && <span className="err">{errors.form}</span>}
        </>
      )}
    </Screen>
  );
}
