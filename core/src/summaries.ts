// Figures for the weekly summary, statements for a period and salary status.
// Calendar dates are "YYYY-MM-DD" and weeks run Monday to Sunday.
// Deleted records are left out. "now" can be passed in for tests.

import type { EntryRecord, LedgerData, WorkerRecord } from "./records";
import { live } from "./sync/meta";
import { isWorkAndPay } from "./analytics";

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (entries: EntryRecord[]) => round2(entries.reduce((t, e) => t + Number(e.amount), 0));

/** Local calendar date of a time, as YYYY-MM-DD. */
export function dayOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return dayOf(new Date(y, m - 1, d + n));
}

/** The Monday of the week that holds this date. */
export function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7; // Monday = 0
  return addDays(day, -dow);
}

const liveEntries = (data: LedgerData) => live(data.entries);
const ofWorker = (entries: EntryRecord[], id: string) => entries.filter((e) => e.worker_id === id);
const between = (e: EntryRecord, from: string, to: string) => e.entry_date >= from && e.entry_date <= to;

// ---------------------------------------------------------------- weekly summary

export interface WeekWorkerRow {
  id: string;
  name: string;
  due: number;
  paid: number;
  /** Dates of this week's payments, oldest first. */
  paid_on: string[];
  status: "paid" | "part" | "not_yet";
}

/**
 * One week of collections from work-and-pay workers who were active and had
 * started by the end of that week, plus the totals of the weeks before it.
 */
export function weeklySummary(data: LedgerData, week: string, history = 8) {
  const entries = liveEntries(data);
  const workers = live(data.workers).filter((w) => isWorkAndPay(w) && w.status === "ACTIVE");

  const weekFigures = (start: string) => {
    const end = addDays(start, 6);
    const rows: WeekWorkerRow[] = workers
      .map((w) => ({
        w,
        pays: ofWorker(entries, w.id)
          .filter((e) => e.type === "PAYMENT" && between(e, start, end))
          .sort((a, b) => a.entry_date.localeCompare(b.entry_date)),
      }))
      // Due from their first full week; someone who starts mid-week is listed only if they paid.
      .filter(({ w, pays }) => w.start_date <= start || (w.start_date <= end && pays.length > 0))
      .map(({ w, pays }) => {
        const paid = sum(pays);
        const due = Number(w.expected_weekly_payment) || 0;
        return {
          id: w.id,
          name: w.name,
          due,
          paid,
          paid_on: pays.map((p) => p.entry_date),
          status: paid <= 0 ? "not_yet" : paid >= due ? "paid" : "part",
        } as WeekWorkerRow;
      });
    // Collections count every payment that week, also from workers who later finished.
    const collected = sum(entries.filter((e) => e.type === "PAYMENT" && between(e, start, end)));
    const expected = round2(rows.reduce((t, r) => t + r.due, 0));
    return { week_start: start, week_end: end, collected, expected, rows };
  };

  const start = weekStart(week);
  const current = weekFigures(start);
  const weeks = [];
  for (let i = 0; i < history; i++) {
    const s = addDays(start, -7 * i);
    const f = i === 0 ? current : weekFigures(s);
    weeks.push({ week_start: f.week_start, collected: f.collected, expected: f.expected });
  }
  return {
    ...current,
    paid_count: current.rows.filter((r) => r.status === "paid").length,
    worker_count: current.rows.length,
    recent_weeks: weeks,
  };
}

// ---------------------------------------------------------------- statement for a period

/**
 * What a worker owed at the start of a period, what was paid and added in it,
 * and what was owed at the end. A worker who started inside the period has
 * their starting debt counted as a debt added in it. Salary paid in the
 * period is shown apart; it never changes what is owed.
 */
export function periodStatement(data: LedgerData, workerId: string, from: string, to: string) {
  const worker = live(data.workers).find((w) => w.id === workerId);
  if (!worker) return null;
  const mine = ofWorker(liveEntries(data), workerId).sort(
    (a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at)
  );
  const before = mine.filter((e) => e.entry_date < from);
  const inside = mine.filter((e) => between(e, from, to));
  const initial = Number(worker.initial_debt) || 0;
  const startedBefore = worker.start_date < from;
  const startedInside = !startedBefore && worker.start_date <= to;

  const opening = round2(
    (startedBefore ? initial : 0) +
      sum(before.filter((e) => e.type === "DEBT_ADDED")) -
      sum(before.filter((e) => e.type === "PAYMENT"))
  );
  const payments = inside.filter((e) => e.type === "PAYMENT");
  const debts = inside.filter((e) => e.type === "DEBT_ADDED");
  const salary = inside.filter((e) => e.type === "SALARY_PAID");
  const debtsTotal = round2(sum(debts) + (startedInside ? initial : 0));
  const paymentsTotal = sum(payments);

  return {
    worker,
    from,
    to,
    opening_balance: opening,
    payments: { count: payments.length, total: paymentsTotal },
    debts: { count: debts.length + (startedInside && initial > 0 ? 1 : 0), total: debtsTotal },
    salary: { count: salary.length, total: sum(salary) },
    closing_balance: round2(opening + debtsTotal - paymentsTotal),
    entries: inside,
  };
}

// ---------------------------------------------------------------- salary

/** The pay period a salary paid on this date most likely covers ("2026-12", or the week's Monday). */
export function salaryPeriodFor(worker: Pick<WorkerRecord, "salary_frequency">, day: string): string {
  return worker.salary_frequency === "WEEKLY" ? weekStart(day) : day.slice(0, 7);
}

function nextPayday(worker: WorkerRecord, today: string, paidThisPeriod: boolean): string | null {
  const payday = worker.payday;
  if (payday == null) return null;
  if (worker.salary_frequency === "WEEKLY") {
    const monday = weekStart(today);
    const thisWeek = addDays(monday, Math.min(7, Math.max(1, payday)) - 1);
    return paidThisPeriod ? addDays(thisWeek, 7) : thisWeek;
  }
  const [y, m] = today.split("-").map(Number);
  const dayIn = (year: number, mon: number) => {
    const last = new Date(year, mon, 0).getDate(); // mon is 1-based here
    return dayOf(new Date(year, mon - 1, Math.min(payday, last)));
  };
  return paidThisPeriod ? dayIn(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1) : dayIn(y, m);
}

/** Salary status of every active salary worker, and the total paid this month. */
export function salarySummary(data: LedgerData, now = new Date()) {
  const today = dayOf(now);
  const thisMonth = today.slice(0, 7);
  const thisYear = today.slice(0, 4);
  const entries = liveEntries(data).filter((e) => e.type === "SALARY_PAID");

  const workers = live(data.workers)
    .filter((w) => !isWorkAndPay(w) && w.status === "ACTIVE")
    .map((w) => {
      const paid = ofWorker(entries, w.id).sort((a, b) => b.entry_date.localeCompare(a.entry_date));
      const period = salaryPeriodFor(w, today);
      const paidThisPeriod = paid.some((e) => e.pay_period === period);
      const next = nextPayday(w, today, paidThisPeriod);
      return {
        id: w.id,
        name: w.name,
        salary_amount: w.salary_amount,
        salary_frequency: w.salary_frequency,
        last_paid: paid[0]?.entry_date ?? null,
        paid_this_year: sum(paid.filter((e) => e.entry_date.startsWith(thisYear))),
        paid_this_period: paidThisPeriod,
        next_payday: next,
        /** Payday has come and this period's salary is not recorded. */
        overdue: !paidThisPeriod && next !== null && next <= today,
      };
    });

  const monthPaid = entries.filter((e) => e.entry_date.startsWith(thisMonth));
  return {
    workers,
    month: thisMonth,
    paid_this_month: sum(monthPaid),
    payments_this_month: monthPaid.length,
    all_paid: workers.every((w) => w.paid_this_period),
  };
}
