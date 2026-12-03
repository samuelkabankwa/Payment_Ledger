import { useState } from 'react';
import { api } from '../../services/api';
import { useDevice } from '../../state/DeviceContext';
import { Icon } from '../Icon';
import { Avatar, BigMoney, Chips, Screen, SectionHead, Sheet, useMoney, useToast } from '../kit';
import { dayLong, dayShort, errorText, fmt, fmtShort, jobLine, monthName, roughly } from '../format';
import { useNav } from '../nav';
import { changed, useLoad } from '../store';
import { usePrefs } from '../prefs';
import { StatementSheet } from './Statement';
import type { LedgerEntry, Worker } from '../../types';

type Detail = Worker & { ledger_entries: LedgerEntry[] };
type Filter = 'all' | 'PAYMENT' | 'DEBT_ADDED';
const PAGE = 20;

export function WorkerPage({ id }: { id: string }) {
  const nav = useNav();
  const { canEdit } = useDevice();
  const m = useMoney();
  const [filter, setFilter] = useState<Filter>('all');
  const [shown, setShown] = useState(PAGE);
  const [statement, setStatement] = useState(false);
  const [entry, setEntry] = useState<LedgerEntry | null>(null);
  const { data, error } = useLoad(async () => {
    const [w, salary] = await Promise.all([api.getWorker(id) as Promise<Detail>, api.getSalarySummary()]);
    return { w, sal: salary.workers.find((s: any) => s.id === id) };
  }, [id]);

  const header = (
    <header className="bartop" style={{ justifyContent: 'space-between' }}>
      <button className="ib" type="button" aria-label="Back" onClick={nav.back}>
        <Icon name="back" />
      </button>
      {data &&
        (canEdit ? (
          <button className="btn btn-g btn-sm" type="button" onClick={() => setStatement(true)} style={{ marginRight: 4, color: 'var(--accent-text)' }}>
            <Icon name="download" size="s" />
            Statement
          </button>
        ) : (
          <span className="pill pill-n" style={{ marginRight: 8 }}>
            <Icon name="eye" size="xs" />
            View only
          </span>
        ))}
    </header>
  );
  if (!data) return <Screen header={header}>{error ? <div className="empty">This worker could not be found. They may have been deleted.</div> : null}</Screen>;

  const { w, sal } = data;
  const salary = w.scheme === 'SALARY';
  const all = [...w.ledger_entries].sort((a, b) => (a.entry_date === b.entry_date ? (a.created_at < b.created_at ? 1 : -1) : a.entry_date < b.entry_date ? 1 : -1));
  const list = salary ? all : all.filter((e) => filter === 'all' || e.type === filter);
  const visible = list.slice(0, shown);
  const newest = visible[0]?.entry_date;
  const oldest = visible[visible.length - 1]?.entry_date;
  const span = newest && oldest ? (newest.slice(0, 7) === oldest.slice(0, 7) ? monthName(newest.slice(0, 7)) : `Since ${dayLong(oldest)}`) : '';

  return (
    <Screen header={header} padStyle={{ paddingTop: 6, gap: 16 }}>
      <button
        type="button"
        onClick={() => nav.go({ name: 'details', id })}
        aria-label={`${w.name}: details and settings`}
        style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 8, margin: -8, borderRadius: 18, border: 0, background: 'transparent', color: 'var(--text)', textAlign: 'left', cursor: 'pointer', font: 'inherit' }}
      >
        <Avatar id={w.id} name={w.name} size="lg" />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="h1" style={{ display: 'block', fontSize: 26 }}>
            {w.name}
          </span>
          <span className="muted ellipsis" style={{ display: 'block', fontSize: 14, marginTop: 2 }}>
            {jobLine(w) || 'No job set'}
          </span>
        </span>
        <span className="sq sq-n" style={{ width: 36, height: 36, borderRadius: 12 }}>
          <Icon name="sliders" size="s" />
        </span>
      </button>

      {w.status === 'INACTIVE' && (
        <div className="msg msg-i" style={{ alignItems: 'center' }}>
          <Icon name="clock" size="s" />
          <span>No longer working here. The history is kept.</span>
        </div>
      )}

      {salary ? (
        <>
          <section className="card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
                Salary
              </span>
              <span className="pill" style={{ background: 'var(--sal-soft)', color: 'var(--sal)' }}>
                Salary scheme
              </span>
            </div>
            <BigMoney value={w.salary_amount ?? 0} size={38} suffix={w.salary_frequency === 'WEEKLY' ? 'a week' : 'a month'} />
            <div className="rule" style={{ background: 'var(--line)' }} />
            <div className="num" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, fontSize: 13 }}>
              <span className="muted">
                Paid in {new Date().getFullYear()}
                <strong style={{ display: 'block', color: 'var(--text)', fontSize: 17, fontWeight: 600 }}>{m(sal?.paid_this_year ?? 0, { dp: false })}</strong>
              </span>
              <span className="muted">
                Next pay due
                <strong style={{ display: 'block', color: sal?.overdue ? 'var(--debt)' : 'var(--text)', fontSize: 17, fontWeight: 600 }}>
                  {sal?.next_payday ? dayShort(sal.next_payday) : 'Not set'}
                </strong>
              </span>
            </div>
            <div className="hint" style={{ display: 'flex', alignItems: 'center', gap: 8, color: sal?.overdue ? 'var(--debt)' : undefined }}>
              <Icon name={sal?.overdue ? 'alert' : sal?.paid_this_period ? 'check' : 'clock'} size="s" />
              <span>
                {sal?.overdue
                  ? 'This salary is due and not recorded yet.'
                  : sal?.paid_this_period
                    ? `Paid for this ${w.salary_frequency === 'WEEKLY' ? 'week' : 'month'}.`
                    : sal?.last_paid
                      ? `Last paid ${dayShort(sal.last_paid)}.`
                      : 'No salary recorded yet.'}
              </span>
            </div>
          </section>
          {canEdit && w.status !== 'INACTIVE' && (
            <button className="btn btn-p" type="button" onClick={() => nav.go({ name: 'salary', id })}>
              <Icon name="cash" />
              Pay salary
            </button>
          )}
        </>
      ) : (
        <>
          <PayHero w={w} />
          {canEdit && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <button className="btn btn-p" type="button" onClick={() => nav.go({ name: 'record', workerId: id })}>
                <Icon name="plus" />
                Payment
              </button>
              <button className="btn btn-s" type="button" onClick={() => nav.go({ name: 'debt', id })}>
                <span style={{ color: 'var(--debt)', display: 'flex' }}>
                  <Icon name="plus" />
                </span>
                Debt
              </button>
            </div>
          )}
        </>
      )}

      <section className="grp">
        <SectionHead title={salary ? 'Salary paid' : 'History'} right={<span className="hint">{span}</span>} />
        {!salary && (
          <Chips
            value={filter}
            onChange={(f) => {
              setFilter(f);
              setShown(PAGE);
            }}
            options={[
              { value: 'all', label: 'All' },
              { value: 'PAYMENT', label: 'Payments' },
              { value: 'DEBT_ADDED', label: 'Debts' },
            ]}
          />
        )}
        <div className="card" style={{ overflow: 'hidden' }}>
          {visible.length === 0 && <div className="empty">{salary ? 'No salary paid yet.' : filter === 'DEBT_ADDED' ? 'No debts added.' : 'No payments yet.'}</div>}
          {visible.map((e) => (
            <EntryRow key={e.id} e={e} onOpen={() => setEntry(e)} />
          ))}
        </div>
        {list.length > shown && (
          <button className="link" type="button" style={{ alignSelf: 'center' }} onClick={() => setShown((n) => n + PAGE)}>
            Show older
          </button>
        )}
      </section>

      <StatementSheet open={statement} onClose={() => setStatement(false)} worker={w} />
      <EntrySheet entry={entry} worker={w} onClose={() => setEntry(null)} canEdit={canEdit} />
    </Screen>
  );
}

function PayHero({ w }: { w: Detail }) {
  const m = useMoney();
  const total = w.initial_debt + w.total_debt_added;
  const pct = total > 0 ? Math.min(100, Math.round((w.total_paid / total) * 100)) : 0;
  const price = w.item_price;
  const strong = { display: 'block', color: '#FFFFFF', fontSize: 14, fontWeight: 600 } as const;
  const cleared = w.status === 'CLEARED' || w.outstanding_debt <= 0;
  return (
    <section className="hero" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <span className="hm" style={{ fontSize: 13, fontWeight: 600 }}>
          {cleared ? 'Fully paid' : 'Still owes'}
        </span>
        <span className="hm" style={{ fontSize: 12, fontWeight: 600, padding: '4px 9px', borderRadius: 8, background: 'rgba(255,255,255,.12)' }}>
          Work and pay
        </span>
      </div>
      <BigMoney value={Math.max(0, w.outstanding_debt)} size={38} hero />
      <div className="bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="hm num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
        <span>Repaid {m(w.total_paid, { ghs: false, dp: false })}</span>
        <span>of {m(total, { ghs: false, dp: false })}</span>
      </div>
      <div className="rule" />
      <div className="hm num stats3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, fontSize: 12 }}>
        {price !== null ? (
          <>
            <span>
              {w.occupation.toLowerCase() === 'driver' ? 'Car' : 'Amount lent'}
              <strong style={strong}>{m(price, { ghs: false, dp: false })}</strong>
            </span>
            <span>
              Interest + debts<strong style={strong}>{m(Math.max(0, total - price), { ghs: false, dp: false })}</strong>
            </span>
          </>
        ) : (
          <>
            <span>
              Starting debt<strong style={strong}>{m(w.initial_debt, { ghs: false, dp: false })}</strong>
            </span>
            <span>
              Debts added<strong style={strong}>{m(w.total_debt_added, { ghs: false, dp: false })}</strong>
            </span>
          </>
        )}
        <span>
          Each week<strong style={strong}>{m(w.expected_weekly_payment, { ghs: false, dp: false })}</strong>
        </span>
      </div>
      <div className="hm" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
        <Icon name={cleared ? 'check' : 'calendar'} size="s" />
        <span>
          {cleared ? (
            'Nothing left to pay.'
          ) : w.projected_end_date && !w.too_early ? (
            <>
              At this pace, paid off around <strong style={{ color: '#FFFFFF', fontWeight: 600 }}>{roughly(w.projected_end_date)}</strong>
            </>
          ) : (
            <>
              Planned to finish around <strong style={{ color: '#FFFFFF', fontWeight: 600 }}>{roughly(w.expected_end_date)}</strong>
            </>
          )}
        </span>
      </div>
    </section>
  );
}

const MODE: Record<string, string> = { Momo: 'MoMo', 'Bank Transfer': 'Bank', Bank: 'Bank', Cash: 'Cash' };
export const modeLabel = (e: LedgerEntry) => (e.payment_mode_id ? MODE[e.payment_mode_id] ?? e.payment_mode_id : '');

/** "MoMo · ID 504…", "Cash · receipt 0142", "Debt added · tyre repair", "November salary · Bank · ref …" */
export function entrySub(e: LedgerEntry): string {
  if (e.type === 'DEBT_ADDED') return ['Debt added', e.note].filter(Boolean).join(' · ');
  const mode = modeLabel(e);
  const ref = e.transaction_ref ? (mode === 'Cash' ? `receipt ${e.transaction_ref}` : mode === 'Bank' ? `ref ${e.transaction_ref}` : `ID ${e.transaction_ref}`) : null;
  const parts = [mode, ref];
  if (e.type === 'SALARY_PAID') parts.unshift(e.pay_period ? `${monthName(e.pay_period).split(' ')[0]} salary` : 'Bonus or other');
  else if (!ref && e.note) parts.push(e.note);
  return parts.filter(Boolean).join(' · ');
}

function EntryRow({ e, onOpen }: { e: LedgerEntry; onOpen: () => void }) {
  const { hideAmounts } = usePrefs();
  const look =
    e.type === 'PAYMENT'
      ? { sq: 'sq-a', color: 'var(--accent-text)', icon: 'in' as const, sign: '+' }
      : e.type === 'DEBT_ADDED'
        ? { sq: 'sq-d', color: 'var(--debt)', icon: 'out' as const, sign: '' }
        : { sq: 'sq-s', color: 'var(--sal)', icon: 'out' as const, sign: '' };
  return (
    <button type="button" className="row" onClick={onOpen} style={{ minHeight: 62, width: '100%', border: 0, background: 'transparent', textAlign: 'left', font: 'inherit', cursor: 'pointer' }}>
      <span className={`sq ${look.sq}`} style={{ width: 42, height: 42 }}>
        <Icon name={look.icon} size="s" />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 600 }}>{dayShort(e.entry_date)}</span>
        <span className="muted num ellipsis" style={{ display: 'block', fontSize: 13 }}>
          {entrySub(e)}
        </span>
      </span>
      <span className="num" style={{ fontWeight: 600, color: look.color, whiteSpace: 'nowrap' }}>
        {hideAmounts ? '••••' : `${look.sign}${fmt(e.amount)}`}
      </span>
    </button>
  );
}

function EntrySheet({ entry, worker, onClose, canEdit }: { entry: LedgerEntry | null; worker: Detail; onClose: () => void; canEdit: boolean }) {
  const toast = useToast();
  const m = useMoney();
  const [busy, setBusy] = useState(false);
  const e = entry;
  const title = e?.type === 'DEBT_ADDED' ? 'Debt added' : e?.type === 'SALARY_PAID' ? 'Salary paid' : 'Payment';
  return (
    <Sheet open={!!e} onClose={onClose} label={title}>
      {(close) =>
        e && (
          <>
            <div>
              <div className="eyebrow">{title}</div>
              <div className="h1" style={{ marginTop: 6 }}>
                {m(e.amount)}
              </div>
            </div>
            <dl className="card" style={{ margin: 0, overflow: 'hidden', boxShadow: 'inset 0 0 0 1px var(--line2)' }}>
              <div className="kv">
                <dt>Worker</dt>
                <dd>{worker.name}</dd>
              </div>
              <div className="kv">
                <dt>Date</dt>
                <dd>{dayLong(e.entry_date)}</dd>
              </div>
              {e.type === 'SALARY_PAID' && (
                <div className="kv">
                  <dt>For</dt>
                  <dd>{e.pay_period ? monthName(e.pay_period) : 'Bonus or other'}</dd>
                </div>
              )}
              {e.type !== 'DEBT_ADDED' && (
                <div className="kv">
                  <dt>Paid by</dt>
                  <dd>{modeLabel(e) || '–'}</dd>
                </div>
              )}
              {e.transaction_ref && (
                <div className="kv">
                  <dt>{modeLabel(e) === 'Cash' ? 'Receipt' : 'Transaction ID'}</dt>
                  <dd className="num">{e.transaction_ref}</dd>
                </div>
              )}
              {e.sender_name && (
                <div className="kv">
                  <dt>Name on message</dt>
                  <dd>{e.sender_name}</dd>
                </div>
              )}
              {e.note && (
                <div className="kv">
                  <dt>{e.type === 'DEBT_ADDED' ? 'For' : 'Note'}</dt>
                  <dd style={{ fontWeight: 500 }}>{e.note}</dd>
                </div>
              )}
              {e.running_balance !== undefined && e.type !== 'SALARY_PAID' && (
                <div className="kv">
                  <dt>Owed after this</dt>
                  <dd className="num">{m(e.running_balance)}</dd>
                </div>
              )}
            </dl>
            {canEdit && (
              <button
                className="btn btn-s"
                type="button"
                disabled={busy}
                style={{ color: 'var(--danger)' }}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.deleteLedgerEntry(worker.id, e.id);
                    changed();
                    close();
                    toast(`Removed ${title.toLowerCase()} of GHS ${fmtShort(e.amount)}`, {
                      undo: async () => {
                        await api.restoreLedgerEntry(worker.id, e.id);
                        changed();
                      },
                    });
                  } catch (err) {
                    toast(errorText(err), { error: true });
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Icon name="trash" size="s" />
                Remove this {e.type === 'DEBT_ADDED' ? 'debt' : e.type === 'SALARY_PAID' ? 'salary payment' : 'payment'}
              </button>
            )}
            <button className="btn btn-g" type="button" onClick={() => close()}>
              Close
            </button>
          </>
        )
      }
    </Sheet>
  );
}
