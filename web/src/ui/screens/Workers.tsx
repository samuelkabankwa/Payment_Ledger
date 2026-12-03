import { useState } from 'react';
import { api } from '../../services/api';
import { useDevice } from '../../state/DeviceContext';
import { Icon } from '../Icon';
import { Avatar, Screen, Seg, useMoney } from '../kit';
import { dayLong, dayShort, jobLine, today } from '../format';
import { addDaysTo } from './dates';
import { useNav } from '../nav';
import { useLoad } from '../store';
import { rowButton } from './Home';
import type { Worker } from '../../types';

type Show = 'pay' | 'salary' | 'all';

export function Workers() {
  const nav = useNav();
  const { canEdit } = useDevice();
  const m = useMoney();
  const [show, setShow] = useState<Show>('pay');
  const [search, setSearch] = useState('');
  const day = today();
  const { data } = useLoad(async () => {
    const [workers, week, salary] = await Promise.all([
      api.getWorkers() as Promise<Worker[]>,
      api.getWeeklySummary(day, 1),
      api.getSalarySummary(),
    ]);
    return { workers, week, salary };
  });

  const workers = data?.workers ?? [];
  const onSalary = workers.filter((w) => w.scheme === 'SALARY').length;
  const status = new Map<string, string>((data?.week.rows ?? []).map((r: any) => [r.id, r.status]));
  const salaryOf = new Map<string, any>((data?.salary.workers ?? []).map((s: any) => [s.id, s]));
  const q = search.trim().toLowerCase();
  const rows = workers
    .filter((w) => show === 'all' || (show === 'salary') === (w.scheme === 'SALARY'))
    .filter((w) => !q || w.name.toLowerCase().includes(q) || (w.number_plate ?? '').toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || b.outstanding_debt - a.outstanding_debt || a.name.localeCompare(b.name));

  return (
    <Screen
      header={
        <>
          <header className="top">
            <div>
              <div className="eyebrow">
                {workers.length} {workers.length === 1 ? 'worker' : 'workers'}
                {onSalary > 0 && ` · ${onSalary} on salary`}
              </div>
              <h1 className="h1" style={{ marginTop: 4 }}>
                Workers
              </h1>
            </div>
            {canEdit && (
              <button className="btn btn-p btn-sm" type="button" onClick={() => nav.go({ name: 'addWorker' })}>
                <Icon name="plus" size="s" />
                Add
              </button>
            )}
          </header>
          <div style={{ padding: '10px 20px 12px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="field">
              <Icon name="search" size="s" />
              <input type="search" placeholder="Name or number plate" aria-label="Search workers" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <Seg
              label="Show"
              value={show}
              onChange={setShow}
              options={[
                { value: 'pay', label: 'Work and pay' },
                { value: 'salary', label: 'Salary' },
                { value: 'all', label: 'All' },
              ]}
            />
          </div>
        </>
      }
      padStyle={{ paddingTop: 4 }}
    >
      {data && rows.length === 0 ? (
        <div className="card empty">
          {q ? `No worker matches “${search.trim()}”.` : show === 'salary' ? 'No workers on salary yet.' : show === 'pay' ? 'No workers on work and pay yet.' : 'No workers yet.'}
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          {rows.map((w) => {
            const sal = w.scheme === 'SALARY';
            const total = w.initial_debt + w.total_debt_added;
            const pct = total > 0 ? Math.min(100, Math.round((w.total_paid / total) * 100)) : 0;
            const cleared = w.status === 'CLEARED';
            const gone = w.status === 'INACTIVE';
            let note: string;
            let warn = false;
            if (gone) note = 'No longer working here';
            else if (sal) {
              const s = salaryOf.get(w.id);
              note = s?.last_paid ? `Salary · paid ${dayShort(s.last_paid)}` : 'Salary · not paid yet';
              if (s?.overdue) {
                note = 'Salary is due';
                warn = true;
              }
            } else if (cleared) note = 'Fully paid';
            else if (status.get(w.id) === 'not_yet') {
              note = 'Not paid this week';
              warn = true;
            } else if (w.days_since_last_payment !== null) note = `Paid ${dayShort(addDaysTo(day, -w.days_since_last_payment))}`;
            else note = `Started ${dayLong(w.start_date)}`;
            return (
              <button
                key={w.id}
                type="button"
                className="row"
                onClick={() => nav.go({ name: 'worker', id: w.id })}
                style={{ ...rowButton, alignItems: 'flex-start', paddingTop: 14, paddingBottom: 14, opacity: gone ? 0.7 : 1 }}
              >
                <Avatar id={w.id} name={w.name} />
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ minWidth: 0 }}>
                      <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>
                        {w.name}
                      </span>
                      <span className="muted num ellipsis" style={{ display: 'block', fontSize: 13 }}>
                        {jobLine(w)}
                      </span>
                    </span>
                    <span className="num" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {sal
                        ? `${m(w.salary_amount ?? 0, { ghs: false, dp: false })}/${w.salary_frequency === 'WEEKLY' ? 'wk' : 'mo'}`
                        : cleared
                          ? 'Paid off'
                          : m(w.outstanding_debt, { ghs: false, dp: false })}
                    </span>
                  </span>
                  {!sal && (
                    <span className="bar">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                  )}
                  <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                    <span style={warn ? { color: 'var(--debt)', fontWeight: 600 } : { color: 'var(--muted)' }}>{note}</span>
                    {!sal && <span className="muted num">{pct}%</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <p className="hint" style={{ margin: '2px 6px 0' }}>
        Work and pay shows what is still owed. Salary shows the pay. Amounts in GHS.
      </p>
    </Screen>
  );
}

/** Active workers first, then fully paid, then those who left. */
const rank = (w: Worker) => (w.status === 'ACTIVE' ? 0 : w.status === 'CLEARED' ? 1 : 2);
