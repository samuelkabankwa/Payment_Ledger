// Adding a worker in two steps: their details, then their scheme.

import { useState, type ReactNode } from 'react';
import { api } from '../../services/api';
import { Icon, type IconName } from '../Icon';
import { Avatar, BarHeader, Chips, Field, Note, Screen, Seg, SelectField, useToast } from '../kit';
import { WEEKDAYS, errorText, fmt, ordinal, parseAmount, today } from '../format';
import { addDaysTo } from './dates';
import { useBackClose, useNav } from '../nav';
import { changed } from '../store';
import { NameChips } from './MomoNames';

const JOBS = ['Driver', 'Mechanic', 'Sales', 'Cleaner', 'Other'] as const;
export type SalaryFreq = 'MONTHLY' | 'WEEKLY';
type Scheme = 'WORK_AND_PAY' | 'SALARY';

export function AddWorker() {
  const nav = useNav();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const backToStep1 = useBackClose(step === 2, () => setStep(1));

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [start, setStart] = useState(today());
  const [job, setJob] = useState<(typeof JOBS)[number]>('Driver');
  const [otherJob, setOtherJob] = useState('');
  const [car, setCar] = useState('');
  const [plate, setPlate] = useState('');
  const [licence, setLicence] = useState('');
  const [gName, setGName] = useState('');
  const [gPhone, setGPhone] = useState('');

  const [scheme, setScheme] = useState<Scheme | null>(null);
  const [price, setPrice] = useState('');
  const [rate, setRate] = useState('');
  const [weekly, setWeekly] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [salary, setSalary] = useState('');
  const [freq, setFreq] = useState<SalaryFreq>('MONTHLY');
  const [payday, setPayday] = useState<number | null>(28);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const driver = job === 'Driver';
  const occupation = job === 'Other' ? otherJob.trim() : job;
  const first = name.trim().split(/\s+/)[0] || 'this worker';

  const next = () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Please enter their name';
    if (job === 'Other' && !otherJob.trim()) e.job = 'Please say what job they do';
    if (!start) e.start = 'Please choose a date';
    setErrors(e);
    if (Object.keys(e).length) return;
    if (names.length === 0) setNames([name.replace(/\s+/g, ' ').trim().toUpperCase()]);
    setStep(2);
  };

  const p = parseAmount(price);
  const r = rate.trim() ? parseAmount(rate) : 0;
  const wk = parseAmount(weekly);
  const total = p > 0 ? Math.round(p * (1 + (r >= 0 ? r : 0) / 100) * 100) / 100 : NaN;
  const weeks = total > 0 && wk > 0 ? Math.ceil(total / wk) : null;

  const save = async () => {
    const e: Record<string, string> = {};
    if (!scheme) e.scheme = 'Choose a scheme';
    if (scheme === 'WORK_AND_PAY') {
      if (!(p > 0)) e.price = driver ? 'Enter the car price' : 'Enter the amount';
      if (!(r >= 0)) e.rate = 'Enter a number, or leave it empty';
      if (!(wk > 0)) e.weekly = 'Enter what they pay each week';
    }
    if (scheme === 'SALARY' && !(parseAmount(salary) > 0)) e.salary = 'Enter the salary';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const base = {
        name: name.trim(),
        phone: phone.trim(),
        occupation,
        car_type: driver ? car.trim() : '',
        number_plate: driver ? plate.trim() : '',
        licence_number: driver ? licence.trim() : '',
        guarantor_name: gName.trim(),
        guarantor_phone: gPhone.trim(),
        start_date: start,
      };
      const w =
        scheme === 'SALARY'
          ? await api.createWorker({ ...base, scheme, salary_amount: parseAmount(salary), salary_frequency: freq, payday, initial_debt: 0, expected_weekly_payment: 0 })
          : await api.createWorker({ ...base, scheme: 'WORK_AND_PAY', item_price: p, interest_rate: r, initial_debt: total, expected_weekly_payment: wk });
      if (scheme === 'WORK_AND_PAY') {
        for (const n of names) {
          try {
            await api.createWorkerAlias(w.id, n);
          } catch {
            // A name already used by another worker is skipped; it can be added later.
          }
        }
      }
      changed();
      toast(`Added ${w.name}`);
      // Leave step 2's history entry, then swap this form for the worker's page.
      backToStep1(() => nav.replace({ name: 'worker', id: w.id }));
    } catch (err) {
      setErrors({ form: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <>
      <BarHeader title="Add a worker" />
      <div style={{ padding: '14px 20px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
          <span style={{ fontWeight: 600 }}>{step === 1 ? 'Worker details' : 'Scheme'}</span>
          <span className="muted">Step {step} of 2</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <span style={{ height: 4, borderRadius: 2, background: 'var(--accent)' }} />
          <span style={{ height: 4, borderRadius: 2, background: step === 2 ? 'var(--accent)' : 'var(--line2)' }} />
        </div>
      </div>
    </>
  );

  if (step === 1) {
    return (
      <Screen
        header={header}
        padStyle={{ paddingTop: 18, gap: 18 }}
        footer={
          <button className="btn btn-p" type="button" onClick={next}>
            Next: choose scheme
          </button>
        }
      >
        <Field label="Full name" value={name} onChange={setName} error={errors.name} autoComplete="off" autoCapitalize="words" />
        <Pair>
          <Field label="Phone" value={phone} onChange={setPhone} num type="tel" inputMode="tel" placeholder="0XX XXX XXXX" />
          <Field label="Started" value={start} onChange={setStart} type="date" error={errors.start} />
        </Pair>
        <div className="grp" style={{ gap: 8 }}>
          <span className="label">Job</span>
          <Chips value={job} onChange={setJob} options={JOBS.map((j) => ({ value: j, label: j }))} />
          {job === 'Other' && <Field label="What job?" value={otherJob} onChange={setOtherJob} error={errors.job} placeholder="For example: Security" />}
        </div>
        {driver && (
          <section className="grp" style={{ gap: 12 }}>
            <h2 className="eyebrow" style={{ margin: '0 2px' }}>
              Vehicle
            </h2>
            <Pair>
              <Field label="Car" value={car} onChange={setCar} placeholder="Make and model" />
              <Field label="Number plate" value={plate} onChange={setPlate} num inputMode="text" autoCapitalize="characters" placeholder="GR 0000-24" />
            </Pair>
            <Field label="Driver's licence number" value={licence} onChange={setLicence} num inputMode="text" autoCapitalize="characters" placeholder="Optional" />
          </section>
        )}
        <section className="grp" style={{ gap: 12 }}>
          <h2 className="eyebrow" style={{ margin: '0 2px' }}>
            Guarantor <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>· optional</span>
          </h2>
          <Pair>
            <Field label="Name" value={gName} onChange={setGName} placeholder="Who vouches for them" />
            <Field label="Phone" value={gPhone} onChange={setGPhone} num type="tel" inputMode="tel" placeholder="0XX XXX XXXX" />
          </Pair>
        </section>
      </Screen>
    );
  }

  const line = [occupation, driver ? plate.trim() : '', driver ? car.trim() : ''].filter(Boolean).join(' · ');
  return (
    <Screen
      header={header}
      padStyle={{ paddingTop: 18, gap: 18 }}
      footer={
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
          <button className="btn btn-s" type="button" onClick={() => backToStep1()}>
            Back
          </button>
          <button className="btn btn-p" type="button" onClick={save} disabled={busy}>
            Add worker
          </button>
        </div>
      }
    >
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px' }}>
        <Avatar id={name} name={name} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>
            {name.trim()}
          </span>
          <span className="muted ellipsis" style={{ display: 'block', fontSize: 13 }}>
            {line}
          </span>
        </span>
        <button className="btn btn-g btn-sm" type="button" onClick={() => backToStep1()} style={{ color: 'var(--accent-text)' }}>
          Edit
        </button>
      </div>
      <div className="grp" style={{ gap: 10 }}>
        <span className="label">Which scheme is {first} on?</span>
        <SchemeCard
          on={scheme === 'WORK_AND_PAY'}
          onPick={() => setScheme('WORK_AND_PAY')}
          title="Work and pay"
          sub="Pays you back for a car or loan, plus interest, a bit each week"
          icon="in"
          sq="sq-a"
        />
        <SchemeCard on={scheme === 'SALARY'} onPick={() => setScheme('SALARY')} title="Salary" sub="You pay them a fixed amount. Nothing to pay back" icon="cash" sq="sq-s" />
        {errors.scheme && <span className="err">{errors.scheme}</span>}
      </div>

      {scheme === 'WORK_AND_PAY' && (
        <section className="grp" style={{ gap: 12 }}>
          <Pair>
            <Field label={driver ? 'Car price' : 'Amount lent'} value={price} onChange={setPrice} num prefix="GHS" error={errors.price} />
            <Field label="Interest" value={rate} onChange={setRate} num suffix="%" placeholder="0" error={errors.rate} />
          </Pair>
          <Field label="Pays each week" value={weekly} onChange={setWeekly} num prefix="GHS" error={errors.weekly} />
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="kv">
              <dt>Total to pay back</dt>
              <dd className="num">{total > 0 ? `GHS ${fmt(total)}` : '–'}</dd>
            </div>
            <div className="kv">
              <dt>Paid off in about</dt>
              <dd>
                {weeks
                  ? `${weeks} ${weeks === 1 ? 'week' : 'weeks'} · ${new Date(`${addDaysTo(start, weeks * 7)}T12:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`
                  : '–'}
              </dd>
            </div>
          </div>
          <NameChips
            hint={`Payments from these names are matched to ${first}.`}
            names={names.map((n) => ({ key: n, name: n }))}
            onRemove={(k) => setNames((l) => l.filter((n) => n !== k))}
            onAdd={(n) => setNames((l) => [...l, n])}
          />
        </section>
      )}

      {scheme === 'SALARY' && (
        <section className="grp" style={{ gap: 12 }}>
          <SalaryPlan amount={salary} setAmount={setSalary} freq={freq} setFreq={setFreq} payday={payday} setPayday={setPayday} error={errors.salary} />
          <Note icon="bell">On payday the app reminds you if {first}&#39;s salary has not been recorded.</Note>
        </section>
      )}
      {errors.form && <span className="err">{errors.form}</span>}
    </Screen>
  );
}

function Pair({ children }: { children: ReactNode }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>{children}</div>;
}

function SchemeCard({ on, onPick, title, sub, icon, sq }: { on: boolean; onPick: () => void; title: string; sub: string; icon: IconName; sq: string }) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={on}
      className="card"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        width: '100%',
        padding: '14px 16px',
        border: 0,
        font: 'inherit',
        color: 'inherit',
        cursor: 'pointer',
        boxShadow: on ? 'inset 0 0 0 2px var(--accent), var(--shadow)' : undefined,
      }}
    >
      <span className={`sq ${sq}`} style={{ width: 40, height: 40 }}>
        <Icon name={icon} size="s" />
      </span>
      <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <span style={{ display: 'block', fontWeight: 600, fontSize: 16 }}>{title}</span>
        <span className="muted" style={{ display: 'block', fontSize: 13, marginTop: 2 }}>
          {sub}
        </span>
      </span>
      <span
        aria-hidden="true"
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          flexShrink: 0,
          ...(on
            ? { background: 'var(--accent)', boxShadow: 'inset 0 0 0 5px var(--surface), 0 0 0 2px var(--accent)' }
            : { boxShadow: 'inset 0 0 0 2px var(--line2)' }),
        }}
      />
    </button>
  );
}

/** Salary amount, how often, and payday. Shared with the worker details page. */
export function SalaryPlan({
  amount,
  setAmount,
  freq,
  setFreq,
  payday,
  setPayday,
  error,
}: {
  amount: string;
  setAmount: (v: string) => void;
  freq: SalaryFreq;
  setFreq: (v: SalaryFreq) => void;
  payday: number | null;
  setPayday: (v: number | null) => void;
  error?: string;
}) {
  const days =
    freq === 'WEEKLY'
      ? WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))
      : Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `${ordinal(i + 1)} of the month` }));
  return (
    <>
      <Field label="Salary" value={amount} onChange={setAmount} num prefix="GHS" error={error} />
      <div className="grp" style={{ gap: 6 }}>
        <span className="label">How often</span>
        <Seg
          label="How often"
          value={freq}
          onChange={(f) => {
            setFreq(f);
            setPayday(f === 'WEEKLY' ? 5 : 28);
          }}
          options={[
            { value: 'MONTHLY', label: 'Monthly' },
            { value: 'WEEKLY', label: 'Weekly' },
          ]}
        />
      </div>
      <SelectField
        label="Payday"
        value={payday === null ? '' : String(payday)}
        onChange={(v) => setPayday(v ? Number(v) : null)}
        options={[{ value: '', label: 'No set day' }, ...days]}
      />
      {freq === 'MONTHLY' && payday !== null && payday > 28 && (
        <span className="hint" style={{ marginTop: -6, padding: '0 2px' }}>
          In shorter months, payday is the last day of the month.
        </span>
      )}
    </>
  );
}
