// Weekly summary: who paid in a week (Monday to Sunday), and recent weeks.

import { useState } from 'react';
import { api } from '../../services/api';
import { Icon } from '../Icon';
import { Avatar, BarHeader, BigMoney, Screen, SectionHead, useMoney } from '../kit';
import { fmtShort, today, weekday } from '../format';
import { addDaysTo, mondayOf } from './dates';
import { useNav } from '../nav';
import { usePrefs } from '../prefs';
import { useLoad } from '../store';
import { rowButton } from './Home';

const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function Weekly() {
  const nav = useNav();
  const m = useMoney();
  const { hideAmounts } = usePrefs();
  const thisWeek = mondayOf(today());
  const [back, setBack] = useState(0);
  const week = addDaysTo(thisWeek, -7 * back);
  const { data: w } = useLoad(() => api.getWeeklySummary(week, 8), [week]);
  const label = back === 0 ? 'This week' : back === 1 ? 'Last week' : `${back} weeks ago`;
  const top = Math.max(1, ...(w?.recent_weeks ?? []).map((x: any) => Math.max(x.collected, x.expected)));
  const paidCount = w?.rows.filter((r: any) => r.status === 'paid').length ?? 0;
  const pct = w && w.expected > 0 ? Math.min(100, Math.round((w.collected / w.expected) * 100)) : 0;

  return (
    <Screen header={<BarHeader title="Weekly summary" icon="back" label="Back" />} padStyle={{ paddingTop: 12, gap: 16 }}>
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 4, padding: 6 }}>
        <button className="ib" type="button" aria-label="Earlier week" onClick={() => setBack((b) => b + 1)} disabled={back >= 51}>
          <Icon name="back" size="s" />
        </button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ fontWeight: 600 }}>{label}</div>
          <div className="muted num" style={{ fontSize: 13 }}>
            {short(week)} – {short(addDaysTo(week, 6))}
          </div>
        </div>
        <button className="ib" type="button" aria-label="Later week" onClick={() => setBack((b) => b - 1)} disabled={back <= 0}>
          <Icon name="chevron" size="s" />
        </button>
      </div>

      {w && (
        <>
          <section className="hero" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span className="hm" style={{ fontSize: 13, fontWeight: 600 }}>
              Collected
            </span>
            <BigMoney value={w.collected} size={38} hero />
            <div className="bar">
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="hm num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
              <span>
                {w.worker_count === 0 ? 'Nobody was due' : paidCount === w.worker_count ? `All ${paidCount} paid` : `${paidCount} of ${w.worker_count} paid`}
              </span>
              <span>of {m(w.expected, { dp: false })} due</span>
            </div>
          </section>

          {w.rows.length > 0 && (
            <div className="card" style={{ overflow: 'hidden' }}>
              {w.rows.map((r: any) => (
                <button key={r.id} type="button" className="row" style={rowButton} onClick={() => nav.go({ name: 'worker', id: r.id })}>
                  <Avatar id={r.id} name={r.name} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>
                      {r.name}
                    </span>
                    <span className="muted num" style={{ display: 'block', fontSize: 13 }}>
                      Due {m(r.due, { dp: false })}
                    </span>
                  </span>
                  {r.status === 'paid' ? (
                    <span className="pill pill-ok">
                      <Icon name="check" size="xs" />
                      {hideAmounts ? weekday(r.paid_on[r.paid_on.length - 1]) : `${fmtShort(r.paid)} · ${weekday(r.paid_on[r.paid_on.length - 1])}`}
                    </span>
                  ) : r.status === 'part' ? (
                    <span className="pill pill-due">{hideAmounts ? 'Part' : `${fmtShort(r.paid)} of ${fmtShort(r.due)}`}</span>
                  ) : (
                    <span className="pill pill-due">{back === 0 ? 'Not yet' : 'Missed'}</span>
                  )}
                </button>
              ))}
            </div>
          )}

          <section className="grp">
            <SectionHead title="Recent weeks" right={<span className="hint">GHS, week starting</span>} />
            <div className="card" style={{ overflow: 'hidden' }}>
              {w.recent_weeks.map((x: any, i: number) => (
                <button
                  key={x.week_start}
                  type="button"
                  className="row"
                  style={{ ...rowButton, minHeight: 56, gap: 12 }}
                  onClick={() => setBack(back + i)}
                  aria-current={i === 0 ? 'true' : undefined}
                >
                  <span style={{ width: 92, flexShrink: 0, fontWeight: i === 0 ? 700 : 500 }}>{short(x.week_start)}</span>
                  <span className="bar" style={{ flex: 1 }}>
                    <span style={{ width: `${Math.round((x.collected / top) * 100)}%` }} />
                  </span>
                  <span className="num" style={{ width: 92, textAlign: 'right', fontWeight: 600 }}>
                    {m(x.collected, { ghs: false, dp: false })}
                    {back + i === 0 && (
                      <span className="muted" style={{ display: 'block', fontSize: 11, fontWeight: 500 }}>
                        so far
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </Screen>
  );
}
