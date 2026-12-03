// A worker's details and settings: contact, vehicle, guarantor, scheme,
// names on MoMo messages, and managing (fully paid, left, delete).

import { useState, type ReactNode } from 'react';
import { api } from '../../services/api';
import { useDevice } from '../../state/DeviceContext';
import { Icon, type IconName } from '../Icon';
import { Avatar, BarHeader, Field, Note, Screen, Seg, Sheet, useMoney, useToast } from '../kit';
import { WEEKDAYS, dayLong, errorText, fmtShort, ordinal, parseAmount } from '../format';
import { useNav } from '../nav';
import { changed, useLoad } from '../store';
import { MomoNames } from './MomoNames';
import { SalaryPlan, type SalaryFreq } from './AddWorker';
import type { LedgerEntry, Worker } from '../../types';

type Detail = Worker & { ledger_entries: LedgerEntry[] };

interface EditField {
  key: string;
  label: string;
  value: string;
  num?: boolean;
  type?: string;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  hint?: string;
}

interface Editing {
  title: string;
  fields: EditField[];
  save: (values: Record<string, string>) => Promise<unknown>;
}

export function WorkerDetails({ id }: { id: string }) {
  const nav = useNav();
  const toast = useToast();
  const { canEdit } = useDevice();
  const m = useMoney();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [schemeOpen, setSchemeOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { data: w, error } = useLoad(() => api.getWorker(id) as Promise<Detail>, [id]);

  if (!w) {
    return (
      <Screen header={<BarHeader title="Details" icon="back" label="Back" />}>
        {error ? <div className="empty">This worker could not be found.</div> : null}
      </Screen>
    );
  }

  const first = w.name.split(' ')[0];
  const salary = w.scheme === 'SALARY';
  const update = async (changes: Record<string, unknown>, done?: string) => {
    await api.updateWorker(id, changes as any);
    changed();
    if (done) toast(done);
  };
  const edit = (title: string, fields: EditField[], toChanges: (v: Record<string, string>) => Record<string, unknown>) =>
    canEdit ? () => setEditing({ title, fields, save: (v) => update(toChanges(v)) }) : undefined;
  const one = (label: string, key: keyof Worker, opts: Partial<EditField> = {}) =>
    edit(label, [{ key, label, value: String(w[key] ?? ''), ...opts }], (v) => ({ [key]: v[key] }));
  const amount = (label: string, key: keyof Worker, extra: Partial<EditField> = {}) =>
    edit(label, [{ key, label, value: w[key] === null ? '' : String(w[key]), num: true, prefix: 'GHS', ...extra }], (v) => ({ [key]: parseAmount(v[key]) }));

  const isDriver = w.occupation.toLowerCase() === 'driver' || !!w.number_plate || !!w.car_type;
  const payText =
    w.salary_frequency === 'WEEKLY'
      ? `Weekly${w.payday ? `, on ${WEEKDAYS[w.payday - 1]}` : ''}`
      : `Monthly${w.payday ? `, on the ${ordinal(w.payday)}` : ''}`;
  const priceEdit = edit(
    'Price and interest',
    [
      { key: 'item_price', label: isDriver ? 'Car price' : 'Amount lent', value: String(w.item_price ?? ''), num: true, prefix: 'GHS' },
      { key: 'interest_rate', label: 'Interest', value: String(w.interest_rate ?? 0), num: true, suffix: '%' },
    ],
    (v) => ({ item_price: parseAmount(v.item_price), interest_rate: parseAmount(v.interest_rate || '0') })
  );
  const extra = w.item_price !== null ? Math.max(0, w.initial_debt - w.item_price) : 0;

  return (
    <Screen header={<BarHeader title={`${first}'s details`} icon="back" label={`Back to ${first}`} />} padStyle={{ paddingTop: 14, gap: 20 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '4px 0 2px' }}>
        <Avatar id={w.id} name={w.name} size="xl" />
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div className="h1" style={{ fontSize: 22 }}>
            {w.name}
          </div>
          <div className="muted" style={{ fontSize: 14 }}>
            {w.occupation || 'Worker'} since {dayLong(w.start_date)}
          </div>
          {salary ? (
            <span className="pill" style={{ background: 'var(--sal-soft)', color: 'var(--sal)' }}>
              Salary
            </span>
          ) : (
            <span className="pill pill-ok">Work and pay</span>
          )}
        </div>
      </div>

      <Group title="Contact">
        <Kv label="Full name" value={w.name} onClick={one('Full name', 'name')} />
        <Kv label="Phone" value={w.phone} num onClick={one('Phone', 'phone', { type: 'tel', num: true, placeholder: '0XX XXX XXXX' })} />
        <Kv label="Job" value={w.occupation} onClick={one('Job', 'occupation', { placeholder: 'For example: Driver' })} />
        <Kv label="Started" value={dayLong(w.start_date)} onClick={one('Started', 'start_date', { type: 'date' })} />
      </Group>

      {isDriver && (
        <Group title="Vehicle">
          <Kv label={salary ? 'Car (yours)' : 'Car'} value={w.car_type} onClick={one('Car', 'car_type', { placeholder: 'Make and model' })} />
          <Kv label="Number plate" value={w.number_plate} num onClick={one('Number plate', 'number_plate', { num: true, placeholder: 'GR 0000-24' })} />
          <Kv label="Driver's licence number" value={w.licence_number} num onClick={one("Driver's licence number", 'licence_number', { num: true })} />
        </Group>
      )}

      <Group title="Guarantor">
        <Kv label="Name" value={w.guarantor_name} onClick={one('Guarantor', 'guarantor_name', { placeholder: 'Who vouches for them' })} />
        <Kv label="Phone" value={w.guarantor_phone} num onClick={one("Guarantor's phone", 'guarantor_phone', { type: 'tel', num: true })} />
      </Group>

      {salary ? (
        <Group title="Scheme: salary" hint="The app reminds you on payday if a salary has not been recorded.">
          <Kv label="Salary" value={m(w.salary_amount ?? 0, { dp: false })} num onClick={amount('Salary', 'salary_amount')} />
          <Kv label="How often" value={payText} onClick={canEdit ? () => setSchemeOpen(true) : undefined} />
          {canEdit && <ChangeScheme onClick={() => setSchemeOpen(true)} />}
        </Group>
      ) : (
        <Group title="Scheme: work and pay" hint={`Debts added later are added to what ${first} owes.`}>
          {w.item_price !== null ? (
            <>
              <Kv label={isDriver ? 'Car price' : 'Amount lent'} value={m(w.item_price, { dp: false })} num onClick={priceEdit} />
              <Kv label="Interest" value={`${fmtShort(w.interest_rate ?? 0)}% · ${m(extra, { dp: false })}`} num onClick={priceEdit} />
            </>
          ) : (
            <Kv label="Starting debt" value={m(w.initial_debt, { dp: false })} num onClick={amount('Starting debt', 'initial_debt')} />
          )}
          <Kv label="Pays each week" value={m(w.expected_weekly_payment, { dp: false })} num onClick={amount('Pays each week', 'expected_weekly_payment')} />
          {canEdit && <ChangeScheme onClick={() => setSchemeOpen(true)} />}
        </Group>
      )}

      {!salary && <MomoNames worker={w} canEdit={canEdit} />}

      {canEdit && (
        <section className="grp">
          <h2 className="eyebrow" style={{ margin: '0 2px' }}>
            Manage
          </h2>
          <div className="card" style={{ overflow: 'hidden' }}>
            {!salary &&
              (w.status === 'CLEARED' ? (
                <SetRow icon="clock" title="Still paying" sub="Show the debt as open again" onClick={() => update({ status: 'ACTIVE' }, `${first} is paying again`)} />
              ) : (
                <SetRow icon="check" title="Mark as fully paid" sub="Keeps all history" onClick={() => update({ status: 'CLEARED' }, `${first} is marked as fully paid`)} />
              ))}
            {w.status === 'INACTIVE' ? (
              <SetRow icon="users" title="Working here again" sub={`Shows ${first} in daily lists again`} onClick={() => update({ status: 'ACTIVE' }, `${first} is back in the daily lists`)} />
            ) : (
              <SetRow
                icon="clock"
                title="No longer working here"
                sub={`Keeps the history, hides ${first} from daily lists`}
                onClick={() => update({ status: 'INACTIVE' }, `${first} is hidden from daily lists`)}
              />
            )}
            <button className="set" type="button" onClick={() => setDeleting(true)}>
              <span className="sq sq-x">
                <Icon name="trash" size="s" />
              </span>
              <span style={{ flex: 1, fontWeight: 500, color: 'var(--danger)' }}>Delete worker</span>
            </button>
          </div>
        </section>
      )}

      <EditSheet editing={editing} onClose={() => setEditing(null)} />
      <SchemeSheet open={schemeOpen} onClose={() => setSchemeOpen(false)} worker={w} />
      <Sheet open={deleting} onClose={() => setDeleting(false)} label={`Delete ${w.name}?`}>
        {(close) => {
          const payments = w.ledger_entries.filter((e) => e.type !== 'DEBT_ADDED').length;
          const debts = w.ledger_entries.filter((e) => e.type === 'DEBT_ADDED').length;
          return (
            <>
              <span className="sq sq-x" style={{ width: 52, height: 52, borderRadius: 17 }}>
                <Icon name="trash" />
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h2 className="h1" style={{ fontSize: 23 }}>
                  Delete {w.name}?
                </h2>
                <p style={{ margin: 0, color: 'var(--text2)' }}>
                  This removes {first} and {payments === 1 ? 'the' : 'all'} <span className="num">{payments}</span>{' '}
                  {salary ? (payments === 1 ? 'salary payment' : 'salary payments') : payments === 1 ? 'payment' : 'payments'}
                  {!salary && debts > 0 && (
                    <>
                      {' '}
                      and <span className="num">{debts}</span> {debts === 1 ? 'debt' : 'debts'}
                    </>
                  )}{' '}
                  from this device. Other devices remove them too when they open your next share file.
                </p>
              </div>
              {!salary && w.status !== 'CLEARED' && (
                <Note>
                  Has {first} finished paying? <strong style={{ fontWeight: 600, color: 'var(--text)' }}>Mark as fully paid</strong> keeps the history instead.
                </Note>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  className="btn btn-d"
                  type="button"
                  onClick={async () => {
                    try {
                      await api.deleteWorker(id);
                      changed();
                      close(() => {
                        nav.tab('workers');
                        toast(`Deleted ${w.name}`, {
                          undo: async () => {
                            await api.restoreWorker(id);
                            changed();
                          },
                        });
                      });
                    } catch (err) {
                      toast(errorText(err), { error: true });
                    }
                  }}
                >
                  Delete {first} and all records
                </button>
                {!salary && w.status !== 'CLEARED' && (
                  <button
                    className="btn btn-s"
                    type="button"
                    onClick={() => close(() => void update({ status: 'CLEARED' }, `${first} is marked as fully paid`))}
                  >
                    Mark as fully paid instead
                  </button>
                )}
                <button className="btn btn-g" type="button" onClick={() => close()}>
                  Cancel
                </button>
              </div>
            </>
          );
        }}
      </Sheet>
    </Screen>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="grp">
      <h2 className="eyebrow" style={{ margin: '0 2px' }}>
        {title}
      </h2>
      <div className="card" style={{ overflow: 'hidden' }}>
        {children}
      </div>
      {hint && (
        <p className="hint" style={{ margin: '0 4px' }}>
          {hint}
        </p>
      )}
    </section>
  );
}

function Kv({ label, value, num, onClick }: { label: string; value: string | null; num?: boolean; onClick?: () => void }) {
  const body = (
    <span style={{ flex: 1, minWidth: 0 }}>
      <span className="muted" style={{ display: 'block', fontSize: 13 }}>
        {label}
      </span>
      <span className={`${num && value ? 'num ' : ''}ellipsis`} style={{ display: 'block', fontWeight: 600, color: value ? undefined : 'var(--muted)' }}>
        {value || 'Not added'}
      </span>
    </span>
  );
  if (!onClick) return <div className="set" style={{ minHeight: 58 }}>{body}</div>;
  return (
    <button className="set" type="button" style={{ minHeight: 58 }} onClick={onClick}>
      {body}
      <span className="muted">
        <Icon name="pencil" size="s" />
      </span>
    </button>
  );
}

function SetRow({ icon, title, sub, onClick }: { icon: IconName; title: string; sub: string; onClick: () => void }) {
  return (
    <button className="set" type="button" onClick={onClick}>
      <span className="sq sq-n">
        <Icon name={icon} size="s" />
      </span>
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontWeight: 500 }}>{title}</span>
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

function ChangeScheme({ onClick }: { onClick: () => void }) {
  return (
    <button className="set" type="button" style={{ minHeight: 58 }} onClick={onClick}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 600, color: 'var(--accent-text)' }}>Change scheme or pay</span>
        <span className="muted" style={{ display: 'block', fontSize: 13 }}>
          Past records stay as they are
        </span>
      </span>
      <span className="muted">
        <Icon name="chevron" size="s" />
      </span>
    </button>
  );
}

function EditSheet({ editing, onClose }: { editing: Editing | null; onClose: () => void }) {
  return (
    <Sheet open={!!editing} onClose={onClose} label={editing?.title ?? 'Edit'}>
      {(close) => editing && <EditForm key={editing.title} editing={editing} close={close} />}
    </Sheet>
  );
}

function EditForm({ editing, close }: { editing: Editing; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(editing.fields.map((f) => [f.key, f.value])));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        try {
          await editing.save(values);
          close();
        } catch (error) {
          setErr(errorText(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="h2" style={{ fontSize: 19 }}>
        {editing.title}
      </h2>
      {editing.fields.map((f, i) => (
        <Field
          key={f.key}
          label={f.label}
          value={values[f.key]}
          onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
          num={f.num}
          type={f.type}
          prefix={f.prefix}
          suffix={f.suffix}
          placeholder={f.placeholder}
          hint={f.hint}
          autoFocus={i === 0 && f.type !== 'date'}
        />
      ))}
      {err && <span className="err">{err}</span>}
      <button className="btn btn-p" type="submit" disabled={busy}>
        Save
      </button>
      <button className="btn btn-g" type="button" onClick={() => close()}>
        Cancel
      </button>
    </form>
  );
}

/** Switch between work and pay and salary, or change the salary plan. */
function SchemeSheet({ open, onClose, worker }: { open: boolean; onClose: () => void; worker: Detail }) {
  return (
    <Sheet open={open} onClose={onClose} label="Scheme">
      {(close) => <SchemeForm worker={worker} close={close} />}
    </Sheet>
  );
}

function SchemeForm({ worker: w, close }: { worker: Detail; close: () => void }) {
  const toast = useToast();
  const [scheme, setScheme] = useState<'WORK_AND_PAY' | 'SALARY'>(w.scheme);
  const isDriver = w.occupation.toLowerCase() === 'driver';
  const [price, setPrice] = useState(w.item_price !== null ? String(w.item_price) : '');
  const [rate, setRate] = useState(w.interest_rate !== null ? String(w.interest_rate) : '');
  const [weekly, setWeekly] = useState(w.expected_weekly_payment ? String(w.expected_weekly_payment) : '');
  const [sal, setSal] = useState(w.salary_amount !== null ? String(w.salary_amount) : '');
  const [freq, setFreq] = useState<SalaryFreq>(w.salary_frequency ?? 'MONTHLY');
  const [payday, setPayday] = useState<number | null>(w.payday);
  const [err, setErr] = useState<string | null>(null);
  const owes = w.outstanding_debt > 0;
  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        try {
          if (scheme === 'SALARY') {
            await api.updateWorker(w.id, { scheme, salary_amount: parseAmount(sal), salary_frequency: freq, payday });
          } else {
            if (!price.trim() && w.initial_debt === 0) {
              setErr(`Enter ${isDriver ? 'the car price' : 'the amount lent'}`);
              return;
            }
            const changes: Record<string, unknown> = { scheme, expected_weekly_payment: parseAmount(weekly) };
            if (price.trim()) Object.assign(changes, { item_price: parseAmount(price), interest_rate: rate.trim() ? parseAmount(rate) : 0 });
            await api.updateWorker(w.id, changes as any);
          }
          changed();
          close();
          toast(scheme === w.scheme ? 'Saved' : `${w.name.split(' ')[0]} is now on ${scheme === 'SALARY' ? 'salary' : 'work and pay'}`);
        } catch (error) {
          setErr(errorText(error));
        }
      }}
    >
      <h2 className="h2" style={{ fontSize: 19 }}>
        Scheme
      </h2>
      <Seg
        label="Scheme"
        value={scheme}
        onChange={setScheme}
        options={[
          { value: 'WORK_AND_PAY', label: 'Work and pay' },
          { value: 'SALARY', label: 'Salary' },
        ]}
      />
      {scheme === 'SALARY' ? (
        <>
          {w.scheme !== 'SALARY' && owes && (
            <Note warn icon="alert">
              {w.name.split(' ')[0]} still owes money. On salary, the debt is no longer shown or counted. Past payments stay in the history.
            </Note>
          )}
          <SalaryPlan amount={sal} setAmount={setSal} freq={freq} setFreq={setFreq} payday={payday} setPayday={setPayday} />
        </>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            <Field label={isDriver ? 'Car price' : 'Amount lent'} value={price} onChange={setPrice} num prefix="GHS" placeholder={w.item_price === null ? String(w.initial_debt) : undefined} />
            <Field label="Interest" value={rate} onChange={setRate} num suffix="%" placeholder="0" />
          </div>
          <Field label="Pays each week" value={weekly} onChange={setWeekly} num prefix="GHS" />
          <p className="hint" style={{ margin: '-6px 2px 0' }}>
            Changing the price or interest changes what is owed. Payments already made stay counted.
          </p>
        </>
      )}
      {err && <span className="err">{err}</span>}
      <button className="btn btn-p" type="submit">
        Save
      </button>
      <button className="btn btn-g" type="button" onClick={() => close()}>
        Cancel
      </button>
    </form>
  );
}
