// Record a payment from a work-and-pay worker: paste the MoMo message, or type it in.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { Icon } from '../Icon';
import { Avatar, BarHeader, Field, Screen, Seg, SelectField, Warn, useToast } from '../kit';
import { dayShort, errorText, fmt, fmtShort, parseAmount, splitMoney, today } from '../format';
import { useNav } from '../nav';
import { changed, useLoad } from '../store';
import { PaidBy, useDuplicate, type Via } from './PaidBy';
import type { Worker } from '../../types';

type Mode = 'paste' | 'manual';

const SERVICE: Record<string, string> = {
  MTN: 'MTN MoMo',
  TELECEL: 'Telecel Cash',
  AT: 'AT Money',
  GMONEY: 'G-Money',
  BANK: 'Bank',
};

interface Parsed {
  parsed: {
    provider: string;
    direction?: 'IN' | 'OUT' | null;
    amount: number | null;
    entry_date: string;
    date_missing: boolean;
    transaction_ref: string | null;
    sender_name: string | null;
    note: string | null;
    success: boolean;
  };
  suggested_worker: { id: string; name: string; similarity: number; matched_on: string } | null;
}

export function RecordPayment({ workerId, sms }: { workerId?: string; sms?: string }) {
  const nav = useNav();
  const toast = useToast();
  const { data: allWorkers } = useLoad(() => api.getWorkers() as Promise<Worker[]>);
  const workers = useMemo(
    () => (allWorkers ?? []).filter((w) => w.scheme !== 'SALARY' && (w.status !== 'INACTIVE' || w.id === workerId)).sort((a, b) => a.name.localeCompare(b.name)),
    [allWorkers, workerId]
  );

  const [mode, setMode] = useState<Mode>(workerId && !sms ? 'manual' : 'paste');
  // Paste
  const [text, setText] = useState(sms ?? '');
  const [result, setResult] = useState<Parsed | null>(null);
  const [who, setWho] = useState(workerId ?? '');
  const [remember, setRemember] = useState(true);
  // Manual
  const [worker, setWorker] = useState(workerId ?? '');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(today());
  const [via, setVia] = useState<Via>('Momo');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!worker && workers.length === 1) setWorker(workers[0].id);
  }, [workers, worker]);

  // Read the message as it is pasted or typed.
  useEffect(() => {
    if (!text.trim()) {
      setResult(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api.parseSms(text).then(
        (r: Parsed) => {
          if (!live) return;
          setResult(r);
          const s = r.suggested_worker && workers.find((w) => w.id === r.suggested_worker!.id);
          if (s) setWho(s.id);
          else if (!workerId) setWho('');
        },
        () => live && setResult(null)
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, workers, workerId]);

  const p = result?.parsed;
  // A message about money sent, paid or withdrawn is never saved as a payment received.
  const goingOut = p?.direction === 'OUT';
  const readOk = !!p && p.success && p.amount !== null && !!p.transaction_ref && !goingOut;
  const dup = useDuplicate(mode === 'paste' && readOk ? p!.transaction_ref! : '');
  const matched = result?.suggested_worker && workers.some((w) => w.id === result.suggested_worker!.id) ? result.suggested_worker : null;
  const whoWorker = workers.find((w) => w.id === who);

  const paste = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) setText(clip);
    } catch {
      toast('Press and hold in the box, then choose Paste.', { error: true });
    }
  };

  const toManual = () => {
    if (p) {
      if (p.amount !== null) setAmount(String(p.amount));
      if (p.transaction_ref) setRef(p.transaction_ref);
      if (p.entry_date) setDay(p.entry_date);
    }
    if (who) setWorker(who);
    setMode('manual');
  };

  const done = (name: string, amt: number, res: any, wid: string) => {
    changed();
    toast(`Saved GHS ${fmtShort(amt)} from ${name}`, {
      undo: async () => {
        await api.deleteLedgerEntry(wid, res.entry.id);
        changed();
      },
    });
    nav.back();
  };

  const save = async () => {
    setErrors({});
    if (mode === 'paste') {
      if (!readOk || dup) return;
      if (!who) {
        setErrors({ who: 'Choose who paid' });
        return;
      }
      setBusy(true);
      try {
        const res = await api.createLedgerEntry(who, {
          type: 'PAYMENT',
          amount: p!.amount!,
          entry_date: p!.entry_date,
          payment_mode: 'Momo',
          transaction_ref: p!.transaction_ref,
          sender_name: p!.sender_name || whoWorker?.name || null,
          source: 'SMS_PARSED',
          provider: p!.provider,
          note: p!.note,
          save_alias_if_new: !matched && remember,
        });
        done(whoWorker?.name ?? 'worker', p!.amount!, res, who);
      } catch (err) {
        setErrors({ form: errorText(err) });
      } finally {
        setBusy(false);
      }
      return;
    }
    const e: Record<string, string> = {};
    const amt = parseAmount(amount);
    if (!worker) e.worker = 'Choose a worker';
    if (!(amt > 0)) e.amount = 'Enter the amount paid';
    if (!day) e.day = 'Choose the date';
    if (via !== 'Cash' && !ref.trim()) e.ref = 'Enter the transaction ID. Only cash has none.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const res = await api.createLedgerEntry(worker, {
        type: 'PAYMENT',
        amount: amt,
        entry_date: day,
        payment_mode: via,
        transaction_ref: ref.trim() || null,
        source: 'MANUAL',
        note: note.trim() || null,
      });
      done(workers.find((w) => w.id === worker)?.name ?? 'worker', amt, res, worker);
    } catch (err) {
      setErrors({ form: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const options = workers.map((w) => ({ value: w.id, label: w.name }));
  const canSave = mode === 'manual' || (readOk && !dup);

  return (
    <Screen
      header={<BarHeader title="Record a payment" />}
      padStyle={{ paddingTop: 14, gap: 16 }}
      footer={
        <button className="btn btn-p" type="button" onClick={save} disabled={busy || !canSave}>
          Save payment
        </button>
      }
    >
      <Seg
        label="How to add it"
        value={mode}
        onChange={(m) => (m === 'manual' ? toManual() : setMode('paste'))}
        options={[
          { value: 'paste', label: 'Paste message', icon: 'sms' },
          { value: 'manual', label: 'Type it in', icon: 'pencil' },
        ]}
      />

      {mode === 'paste' ? (
        <>
          <div className="grp" style={{ gap: 8 }}>
            <div className="field" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: '12px 14px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <label className="label" htmlFor="sms">
                  Payment message
                </label>
                <button className="btn btn-g btn-sm" type="button" onClick={paste} style={{ margin: '-10px -8px -10px 0', color: 'var(--accent-text)' }}>
                  <Icon name="paste" size="s" />
                  Paste
                </button>
              </div>
              <textarea id="sms" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the whole message here" style={{ fontSize: 15 }} />
            </div>
            {!text && (
              <div className="hint" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '0 4px' }}>
                <Icon name="info" size="s" />
                <span>In Messages, press and hold the message that says you received money (MoMo, Telecel Cash, AT Money, G-Money or bank), copy it, then paste it here.</span>
              </div>
            )}
          </div>

          {result && !readOk && (
            <>
              {goingOut ? (
                <Warn title="This message is for money sent out.">
                  It says money was sent, paid or withdrawn, not received. Copy the message that says you received the payment, or type it in.
                </Warn>
              ) : (
                <Warn title="This isn't a payment message.">Copy the mobile money message that says money was received, or type the payment in.</Warn>
              )}
              <button className="btn btn-s" type="button" onClick={toManual}>
                <Icon name="pencil" size="s" />
                Type it in instead
              </button>
            </>
          )}

          {readOk && (
            <>
              <section className="card" style={{ overflow: 'hidden' }}>
                {!dup && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', background: 'var(--accent-soft)', color: 'var(--accent-text)', fontSize: 14, fontWeight: 600 }}>
                    <Icon name="check" size="s" />
                    Read from the message
                  </div>
                )}
                <div style={{ padding: '20px 16px 8px', textAlign: 'center' }}>
                  <div className="num" style={{ fontSize: 42, fontWeight: 600, lineHeight: 1, letterSpacing: '-0.03em' }}>
                    <span className="muted" style={{ fontSize: 17, fontWeight: 500, letterSpacing: 0, marginRight: 6 }}>
                      GHS
                    </span>
                    {splitMoney(p!.amount!)[0]}
                    <span className="muted">{splitMoney(p!.amount!)[1]}</span>
                  </div>
                </div>
                <dl style={{ margin: 0 }}>
                  {matched && !dup ? (
                    <div className="kv">
                      <dt>Worker</dt>
                      <dd>
                        {whoWorker && <Avatar id={whoWorker.id} name={whoWorker.name} size="sm" />}
                        <select
                          aria-label="Worker"
                          value={who}
                          onChange={(e) => setWho(e.target.value)}
                          style={{ border: 0, background: 'transparent', font: 'inherit', fontWeight: 600, color: 'var(--text)', maxWidth: 170, textAlign: 'right' }}
                        >
                          {options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </dd>
                    </div>
                  ) : (
                    <div className="kv">
                      <dt>Name on message</dt>
                      <dd>{p!.sender_name || '–'}</dd>
                    </div>
                  )}
                  <div className="kv">
                    <dt>Date</dt>
                    <dd>
                      {dayShort(p!.entry_date)}
                      {p!.date_missing && <span className="muted" style={{ fontWeight: 400 }}>(today)</span>}
                    </dd>
                  </div>
                  <div className="kv">
                    <dt>Transaction ID</dt>
                    <dd className="num">{p!.transaction_ref}</dd>
                  </div>
                  {SERVICE[p!.provider] && (
                    <div className="kv">
                      <dt>From</dt>
                      <dd>{SERVICE[p!.provider]}</dd>
                    </div>
                  )}
                  {p!.note && (
                    <div className="kv">
                      <dt>Reference</dt>
                      <dd className="ellipsis" style={{ maxWidth: 200 }}>{p!.note}</dd>
                    </div>
                  )}
                </dl>
              </section>

              {dup ? (
                <>
                  <Warn title="Already recorded.">
                    This payment was saved for {dup.worker_name} on {dayShort(dup.entry_date)}. Nothing more to do.
                  </Warn>
                  <button className="btn btn-s" type="button" onClick={() => nav.replace({ name: 'worker', id: dup.worker_id })}>
                    See {dup.worker_name.split(' ')[0]}&#39;s history
                  </button>
                </>
              ) : (
                !matched && (
                  <div className="grp">
                    <SelectField
                      label={p!.sender_name ? 'Who paid? No worker has this name yet.' : 'Who paid?'}
                      value={who}
                      onChange={setWho}
                      options={[{ value: '', label: 'Choose a worker' }, ...options]}
                    />
                    {errors.who && <span className="err">{errors.who}</span>}
                    {p!.sender_name && (
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minHeight: 44, padding: '8px 2px', fontSize: 14, color: 'var(--text2)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={remember}
                          onChange={(e) => setRemember(e.target.checked)}
                          style={{ width: 20, height: 20, margin: 0, accentColor: 'var(--accent)', flexShrink: 0 }}
                        />
                        <span>
                          Next time, match <strong style={{ fontWeight: 600, color: 'var(--text)' }}>{p!.sender_name}</strong> to this worker
                        </span>
                      </label>
                    )}
                  </div>
                )
              )}
            </>
          )}
        </>
      ) : (
        <>
          <SelectField label="Worker" value={worker} onChange={setWorker} options={[{ value: '', label: 'Choose a worker' }, ...options]} />
          {errors.worker && <span className="err" style={{ marginTop: -10 }}>{errors.worker}</span>}
          <Field label="Amount" value={amount} onChange={setAmount} num prefix="GHS" big error={errors.amount} placeholder="0.00" />
          <Field label="Date" value={day} onChange={setDay} type="date" error={errors.day} />
          <PaidBy via={via} setVia={setVia} refText={ref} setRef={setRef} error={errors.ref} />
          <Field label="Note (optional)" value={note} onChange={setNote} placeholder="For example: paid at the station" />
          {worker && parseAmount(amount) > 0 && (
            <After worker={workers.find((w) => w.id === worker)} amount={parseAmount(amount)} />
          )}
        </>
      )}
      {errors.form && <span className="err">{errors.form}</span>}
    </Screen>
  );
}

function After({ worker, amount }: { worker?: Worker; amount: number }) {
  if (!worker) return null;
  const left = worker.outstanding_debt - amount;
  return (
    <div className="msg msg-i" style={{ alignItems: 'center' }}>
      <Icon name="info" size="s" />
      <span>
        After this, {worker.name.split(' ')[0]} owes <strong className="num" style={{ fontWeight: 600, color: 'var(--text)' }}>GHS {fmt(Math.max(0, left))}</strong>.
      </span>
    </div>
  );
}
