import { api } from '../../services/api';
import { getSafetyStatus, onSafetyChange } from '../../data/safety';
import { useDevice } from '../../state/DeviceContext';
import { Icon } from '../Icon';
import { Avatar, BigMoney, Screen, SectionHead, useMoney } from '../kit';
import { dayFull, fmtShort, monthName, today, weekday } from '../format';
import { useNav } from '../nav';
import { setPrefs, usePrefs } from '../prefs';
import { useLoad } from '../store';
import { useEffect, useState } from 'react';
import type { Worker } from '../../types';

/** Reloads the backup reminder whenever a copy is made. */
export function useSafety() {
  const [n, setN] = useState(0);
  useEffect(() => onSafetyChange(() => setN((x) => x + 1)), []);
  return useLoad(() => getSafetyStatus(), [n]).data;
}

export function Home() {
  const nav = useNav();
  const { canEdit } = useDevice();
  const { hideAmounts, remindBackup, remindPayday } = usePrefs();
  const m = useMoney();
  const day = today();
  const { data } = useLoad(async () => {
    const [overview, week, salary, workers] = await Promise.all([
      api.getOverviewAnalytics(),
      api.getWeeklySummary(day, 8),
      api.getSalarySummary(),
      api.getWorkers() as Promise<Worker[]>,
    ]);
    return { overview, week, salary, workers };
  });
  const safety = useSafety();

  const header = (
    <header className="top">
      <div>
        <div className="eyebrow">{dayFull(day)}</div>
        <h1 className="h1" style={{ marginTop: 4 }}>
          Overview
        </h1>
      </div>
      <span className="pill pill-n">
        <Icon name={canEdit ? 'pencil' : 'eye'} size="xs" />
        {canEdit ? 'Recorder' : 'View only'}
      </span>
    </header>
  );
  if (!data) return <Screen header={header}>{null}</Screen>;

  const { overview, week, salary, workers } = data;
  const k = overview.kpis;
  const byId = new Map(workers.map((w) => [w.id, w]));
  const owing = workers.filter((w) => w.scheme !== 'SALARY' && w.status === 'ACTIVE' && w.outstanding_debt > 0).length;
  const total = k.total_initial_debt + k.total_debt_added;
  const repaid = total > 0 ? Math.min(100, Math.round((k.total_collected_all_time / total) * 100)) : 0;
  const weeks = [...week.recent_weeks].reverse();
  const top = Math.max(1, ...weeks.map((w: any) => Math.max(w.collected, w.expected)));
  const paidCount = week.rows.filter((r: any) => r.status === 'paid').length;
  const salPaid = salary.workers.filter((w: any) => w.paid_this_period).length;
  const salDue: any[] = remindPayday ? salary.workers.filter((w: any) => w.overdue) : [];
  const reminder = safety?.reminder;
  const empty = workers.length === 0;

  return (
    <Screen header={header}>
      {empty ? (
        <section className="card" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <span className="sq sq-a">
            <Icon name="users" size="s" />
          </span>
          <div>
            <h2 className="h2">No workers yet</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              {canEdit ? 'Add your first worker to start recording payments and salaries.' : 'Open a share file from the recorder to see the records here.'}
            </p>
          </div>
          {canEdit ? (
            <button className="btn btn-p" type="button" onClick={() => nav.go({ name: 'addWorker' })}>
              <Icon name="plus" />
              Add a worker
            </button>
          ) : (
            <button className="btn btn-p" type="button" onClick={() => nav.tab('files')}>
              <Icon name="files" />
              Open a share file
            </button>
          )}
        </section>
      ) : (
        <section className="hero" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span className="hm" style={{ fontSize: 13, fontWeight: 600 }}>
              Still owed · {owing} {owing === 1 ? 'worker' : 'workers'}
            </span>
            <button
              className="ib"
              type="button"
              aria-label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
              onClick={() => setPrefs({ hideAmounts: !hideAmounts })}
              style={{ margin: '-10px -12px -10px 0' }}
            >
              <Icon name={hideAmounts ? 'eyeoff' : 'eye'} size="s" />
            </button>
          </div>
          <BigMoney value={k.total_outstanding_debt} hero />
          <div className="bar">
            <span style={{ width: `${repaid}%` }} />
          </div>
          <div className="hm num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
            <span>{repaid}% repaid</span>
            <span>of {m(total, { dp: false })}</span>
          </div>
          <div className="rule" />
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
            <div>
              <div className="hm" style={{ fontSize: 12, fontWeight: 600 }}>
                This week so far
              </div>
              <div className="num" style={{ fontSize: 22, fontWeight: 600, marginTop: 2 }}>
                {m(week.collected, { dp: false })}
              </div>
              <div className="hm" style={{ fontSize: 12 }}>
                {week.worker_count === 0
                  ? 'Nobody due this week'
                  : paidCount === week.worker_count
                    ? `All ${paidCount} paid`
                    : `${paidCount} of ${week.worker_count} paid`}
              </div>
            </div>
            <button
              type="button"
              onClick={() => nav.go({ name: 'weekly' })}
              aria-label="Weekly summary: collected each week for the last 8 weeks"
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, padding: 6, margin: -6, borderRadius: 12, border: 0, background: 'transparent', cursor: 'pointer' }}
            >
              <span aria-hidden="true" style={{ display: 'flex', alignItems: 'flex-end', gap: 5, height: 44 }}>
                {weeks.map((w: any, i: number) => (
                  <span
                    key={w.week_start}
                    style={{
                      width: 10,
                      height: Math.max(4, Math.round((w.collected / top) * 44)),
                      borderRadius: 4,
                      background: i === weeks.length - 1 ? 'var(--hero-fill)' : 'rgba(255,255,255,.26)',
                    }}
                  />
                ))}
              </span>
              <span className="hm" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 2 }}>
                Weekly summary
                <Icon name="chevron" size="xs" />
              </span>
            </button>
          </div>
        </section>
      )}

      {canEdit && !empty && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
          <button className="btn btn-p" type="button" style={{ whiteSpace: 'nowrap' }} onClick={() => nav.go({ name: 'record' })}>
            <Icon name="plus" />
            Payment
          </button>
          <button className="btn btn-s" type="button" style={{ whiteSpace: 'nowrap' }} onClick={() => nav.go({ name: 'salary' })} disabled={salary.workers.length === 0}>
            <span style={{ color: salary.workers.length ? 'var(--sal)' : undefined, display: 'flex' }}>
              <Icon name="cash" />
            </span>
            Pay salary
          </button>
        </div>
      )}

      {((remindBackup && reminder?.due) || safety?.storageWarning) && (
        <button type="button" className="msg msg-w" onClick={() => nav.tab('files')} style={{ alignItems: 'center', border: 0, textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
          <span className="sq sq-d" style={{ width: 36, height: 36, borderRadius: 12 }}>
            <Icon name="shield" size="s" />
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: 'block', fontWeight: 600 }}>
              {remindBackup && reminder?.due
                ? reminder.never
                  ? 'No copy of your records yet'
                  : `Last copy ${reminder.days} ${reminder.days === 1 ? 'day' : 'days'} ago`
                : 'This browser may clear your records'}
            </strong>
            <span className="muted" style={{ fontSize: 13 }}>
              Send or back up your records
            </span>
          </span>
          <span className="muted">
            <Icon name="chevron" size="s" />
          </span>
        </button>
      )}

      {salary.workers.length > 0 && (
        <button
          type="button"
          className="card"
          onClick={() => (salDue.length === 1 ? nav.go({ name: 'worker', id: salDue[0].id }) : nav.go({ name: canEdit ? 'salary' : 'workers' }))}
          style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', border: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', width: '100%' }}
        >
          <span className="sq sq-s">
            <Icon name="cash" size="s" />
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>Salaries · {monthName(salary.month).slice(0, 3)}</span>
            <span className="muted" style={{ display: 'block', fontSize: 13 }}>
              {salDue.length > 0 ? (
                <span style={{ color: 'var(--debt)', fontWeight: 600 }}>
                  {salDue.length === 1 ? `${salDue[0].name.split(' ')[0]}'s salary is due` : `${salDue.length} salaries are due`}
                </span>
              ) : (
                `${salary.workers.length} on salary · ${
                  salPaid === salary.workers.length ? (salPaid === 1 ? 'paid' : salPaid === 2 ? 'both paid' : 'all paid') : `${salPaid} of ${salary.workers.length} paid`
                }`
              )}
            </span>
          </span>
          <span className="num" style={{ fontWeight: 600 }}>
            {m(salary.paid_this_month, { dp: false })}
          </span>
        </button>
      )}

      {week.rows.length > 0 && (
        <section className="grp" style={{ gap: 6, marginTop: 4 }}>
          <SectionHead
            title="This week"
            right={
              <button className="link" type="button" onClick={() => nav.go({ name: 'weekly' })}>
                Weekly summary
              </button>
            }
          />
          <div className="card" style={{ overflow: 'hidden' }}>
            {week.rows.map((r: any) => {
              const w = byId.get(r.id);
              return (
                <button key={r.id} type="button" className="row" onClick={() => nav.go({ name: 'worker', id: r.id })} style={rowButton}>
                  <Avatar id={r.id} name={r.name} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>
                      {r.name}
                    </span>
                    <span className="muted num" style={{ display: 'block', fontSize: 13 }}>
                      Owes {w ? m(w.outstanding_debt, { dp: false }) : '–'}
                    </span>
                  </span>
                  {r.status === 'paid' ? (
                    <span className="pill pill-ok">
                      <Icon name="check" size="xs" />
                      {hideAmounts ? weekday(r.paid_on[r.paid_on.length - 1]) : `${fmtShort(r.paid)} · ${weekday(r.paid_on[r.paid_on.length - 1])}`}
                    </span>
                  ) : r.status === 'part' ? (
                    <span className="pill pill-due">{hideAmounts ? 'Part paid' : `${fmtShort(r.paid)} of ${fmtShort(r.due)}`}</span>
                  ) : (
                    <span className="pill pill-due">{hideAmounts ? 'Due' : `${fmtShort(r.due)} due`}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </Screen>
  );
}

/** Makes a <button> look like a list row. */
export const rowButton = { width: '100%', border: 0, background: 'transparent', textAlign: 'left', font: 'inherit', cursor: 'pointer' } as const;
