// Lists, dashboard figures, leaderboard and per-worker statistics,
// worked out on the device from the stored records.
//
// Moved from the server (api/src/services/worker.service.ts and
// analytics.service.ts) with the same rules and the same result shapes.
// Deleted records are left out. "now" can be passed in for tests.

import type { AliasRecord, EntryRecord, LedgerData, WorkerRecord } from "./records";
import type { WorkerStatus } from "./types";
import { attachPaymentNumbersAndRunningBalance, computeWeeklyPaceAndConsistency } from "./calculations";
import { live } from "./sync/meta";

export type WorkerMetrics = ReturnType<typeof computeWeeklyPaceAndConsistency>;
export type WorkerView = WorkerRecord & WorkerMetrics & { aliases: AliasRecord[] };
export type NumberedEntry = EntryRecord & { payment_number: number | null; running_balance: number };

const round2 = (n: number) => Math.round(n * 100) / 100;
const month = (date: string) => date.slice(0, 7); // YYYY-MM from YYYY-MM-DD

/** Live entries and aliases grouped by worker, built once per call. */
function index(data: LedgerData) {
  const entries = new Map<string, EntryRecord[]>();
  for (const e of live(data.entries)) entries.set(e.worker_id, [...(entries.get(e.worker_id) ?? []), e]);
  const aliases = new Map<string, AliasRecord[]>();
  for (const a of live(data.aliases)) aliases.set(a.worker_id, [...(aliases.get(a.worker_id) ?? []), a]);
  return {
    workers: live(data.workers),
    entriesOf: (id: string) => entries.get(id) ?? [],
    aliasesOf: (id: string) => aliases.get(id) ?? [],
  };
}

const byCreatedDesc = (a: { created_at: string }, b: { created_at: string }) =>
  a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;

/** True for workers who pay back a debt (every worker from before schemes existed). */
export const isWorkAndPay = (w: Pick<WorkerRecord, "scheme">) => (w.scheme ?? "WORK_AND_PAY") === "WORK_AND_PAY";

export function workerMetrics(worker: WorkerRecord, entries: EntryRecord[], now = new Date()): WorkerMetrics {
  const m = computeWeeklyPaceAndConsistency(worker, entries, now);
  if (isWorkAndPay(worker)) return m;
  // Salary workers owe nothing, so pace and lateness do not apply.
  return { ...m, consistency_pct: null, pace_pct: null, is_behind_schedule: false, projected_end_date: null as any };
}

export interface WorkerFilters {
  status?: WorkerStatus;
  occupation?: string;
  search?: string;
}

/** All workers with balances and pace, newest first (the Workers list). */
export function listWorkers(data: LedgerData, filters: WorkerFilters = {}, now = new Date()): WorkerView[] {
  const ix = index(data);
  const search = filters.search?.toLowerCase();
  const occupation = filters.occupation?.toLowerCase();

  return ix.workers
    .filter((w) => !filters.status || w.status === filters.status)
    .filter((w) => !occupation || w.occupation.toLowerCase() === occupation)
    .filter(
      (w) =>
        !search ||
        [w.name, w.phone, w.number_plate, w.car_type].some((v) => v?.toLowerCase().includes(search))
    )
    .sort(byCreatedDesc)
    .map((w) => ({ ...w, ...workerMetrics(w, ix.entriesOf(w.id), now), aliases: ix.aliasesOf(w.id) }));
}

/** Entries of one worker, oldest first, with payment numbers and running balance. */
export function workerEntries(data: LedgerData, workerId: string): NumberedEntry[] | null {
  const worker = live(data.workers).find((w) => w.id === workerId);
  if (!worker) return null;
  const entries = live(data.entries).filter((e) => e.worker_id === workerId);
  return attachPaymentNumbersAndRunningBalance(worker.initial_debt, entries) as NumberedEntry[];
}

/** One worker with metrics, aliases and numbered entries (the worker page). */
export function workerDetail(
  data: LedgerData,
  workerId: string,
  now = new Date()
): (WorkerView & { ledger_entries: NumberedEntry[] }) | null {
  const ix = index(data);
  const worker = ix.workers.find((w) => w.id === workerId);
  if (!worker) return null;
  const entries = ix.entriesOf(worker.id);
  return {
    ...worker,
    ...workerMetrics(worker, entries, now),
    aliases: ix.aliasesOf(worker.id),
    ledger_entries: attachPaymentNumbersAndRunningBalance(worker.initial_debt, entries) as NumberedEntry[],
  };
}

/** Workers ranked by pace (default) or consistency. Active workers unless a status is given. */
export function leaderboard(
  data: LedgerData,
  options: { sortBy?: "pace" | "consistency"; occupation?: string; status?: WorkerStatus } = {},
  now = new Date()
) {
  const ix = index(data);
  const status = options.status ?? "ACTIVE";
  const occupation = options.occupation?.toLowerCase();

  const ranked = ix.workers
    .filter((w) => w.status === status && isWorkAndPay(w))
    .filter((w) => !occupation || w.occupation.toLowerCase() === occupation)
    .map((w) => ({
      id: w.id,
      name: w.name,
      phone: w.phone,
      occupation: w.occupation,
      car_type: w.car_type,
      number_plate: w.number_plate,
      status: w.status,
      start_date: w.start_date,
      expected_weekly_payment: Number(w.expected_weekly_payment),
      ...workerMetrics(w, ix.entriesOf(w.id), now),
    }));

  const sortBy = options.sortBy ?? "pace";
  ranked.sort((a, b) => {
    const [first, second] = sortBy === "consistency" ? (["consistency_pct", "pace_pct"] as const) : (["pace_pct", "consistency_pct"] as const);
    const diff = (b[first] ?? -1) - (a[first] ?? -1);
    return diff !== 0 ? diff : (b[second] ?? -1) - (a[second] ?? -1);
  });
  return ranked;
}

/** Progress, monthly history and recent entries for one worker. */
export function workerAnalytics(data: LedgerData, workerId: string, now = new Date()) {
  const detail = workerDetail(data, workerId, now);
  if (!detail) return null;
  const { ledger_entries, aliases, ...rest } = detail;
  const metrics = workerMetrics(detail, ledger_entries, now);

  const totalDebt = metrics.initial_debt + metrics.total_debt_added;
  const progressPct = totalDebt > 0 ? Math.min(100, Math.round((metrics.total_paid / totalDebt) * 1000) / 10) : 100;

  const monthly = new Map<string, { total: number; count: number }>();
  for (const e of ledger_entries) {
    if (e.type !== "PAYMENT") continue;
    const m = month(e.entry_date);
    const cur = monthly.get(m) ?? { total: 0, count: 0 };
    cur.total += Number(e.amount);
    cur.count += 1;
    monthly.set(m, cur);
  }

  return {
    worker: {
      id: rest.id,
      name: rest.name,
      phone: rest.phone,
      occupation: rest.occupation,
      car_type: rest.car_type,
      number_plate: rest.number_plate,
      start_date: rest.start_date,
      expected_end_date: rest.expected_end_date,
      expected_weekly_payment: Number(rest.expected_weekly_payment),
      status: rest.status,
      notes: rest.notes,
      aliases,
    },
    metrics: { ...metrics, progress_pct: progressPct },
    monthly_history: [...monthly]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([m, d]) => ({ month: m, total_paid: round2(d.total), payment_count: d.count })),
    recent_entries: ledger_entries.slice(-10).reverse(),
  };
}

/** Totals for one occupation (e.g. all drivers). */
export function occupationAnalytics(data: LedgerData, occupation: string, now = new Date()) {
  const ix = index(data);
  const thisMonth = now.toISOString().slice(0, 7);
  const workers = ix.workers.filter((w) => isWorkAndPay(w) && w.occupation.toLowerCase() === occupation.toLowerCase());

  let totalInitialDebt = 0, totalDebtAdded = 0, totalPaid = 0, collectedThisMonth = 0;
  let active = 0, behind = 0, remainingWeeks = 0, activeWithDebt = 0;

  const summaries = workers.map((w) => {
    const entries = ix.entriesOf(w.id);
    const m = workerMetrics(w, entries, now);
    totalInitialDebt += m.initial_debt;
    totalDebtAdded += m.total_debt_added;
    totalPaid += m.total_paid;

    if (w.status === "ACTIVE") {
      active += 1;
      if (m.is_behind_schedule) behind += 1;
      if (m.outstanding_debt > 0) {
        const rate = m.total_paid > 0 && m.weeks_elapsed >= 1 ? m.total_paid / m.weeks_elapsed : Number(w.expected_weekly_payment);
        if (rate > 0) {
          remainingWeeks += Math.ceil(m.outstanding_debt / rate);
          activeWithDebt += 1;
        }
      }
    }

    for (const e of entries) {
      if (e.type === "PAYMENT" && month(e.entry_date) === thisMonth) collectedThisMonth += Number(e.amount);
    }

    return {
      id: w.id,
      name: w.name,
      car_type: w.car_type,
      number_plate: w.number_plate,
      status: w.status,
      outstanding_debt: m.outstanding_debt,
      total_paid: m.total_paid,
      pace_pct: m.pace_pct,
      consistency_pct: m.consistency_pct,
      is_behind_schedule: m.is_behind_schedule,
    };
  });

  return {
    occupation,
    total_workers: workers.length,
    active_workers: active,
    behind_schedule_count: behind,
    total_initial_debt: round2(totalInitialDebt),
    total_outstanding_debt: round2(totalInitialDebt + totalDebtAdded - totalPaid),
    total_collected_all_time: round2(totalPaid),
    total_collected_this_month: round2(collectedThisMonth),
    average_time_to_clear_weeks: activeWithDebt > 0 ? Math.round(remainingWeeks / activeWithDebt) : 0,
    workers: summaries,
  };
}

/** The dashboard: totals, who is nearly done, who is late, money per month. */
export function overview(data: LedgerData, now = new Date()) {
  const ix = index(data);
  const thisMonth = now.toISOString().slice(0, 7);

  let totalInitialDebt = 0, totalDebtAdded = 0, totalPaid = 0, collectedThisMonth = 0;
  let active = 0, cleared = 0, inactive = 0, behind = 0;
  const nearClearing: any[] = [];
  const overdue: any[] = [];
  const cashflow = new Map<string, { collections: number; debt_added: number }>();
  let salaryWorkers = 0, salariesThisMonth = 0, salaryCountThisMonth = 0;

  for (const w of ix.workers) {
    const entries = ix.entriesOf(w.id);
    if (!isWorkAndPay(w)) {
      if (w.status === "ACTIVE") salaryWorkers += 1;
      for (const e of entries) {
        if (e.type === "SALARY_PAID" && month(e.entry_date) === thisMonth) {
          salariesThisMonth += Number(e.amount);
          salaryCountThisMonth += 1;
        }
      }
      continue;
    }
    const m = workerMetrics(w, entries, now);
    totalInitialDebt += m.initial_debt;
    totalDebtAdded += m.total_debt_added;
    totalPaid += m.total_paid;

    if (w.status === "ACTIVE") {
      active += 1;
      if (m.is_behind_schedule) behind += 1;

      const weekly = Number(w.expected_weekly_payment) || 1;
      if (m.outstanding_debt > 0 && m.outstanding_debt <= weekly * 2) {
        nearClearing.push({
          id: w.id,
          name: w.name,
          phone: w.phone,
          car_type: w.car_type,
          number_plate: w.number_plate,
          outstanding_debt: m.outstanding_debt,
          expected_weekly_payment: weekly,
          payments_left: Math.ceil(m.outstanding_debt / weekly),
        });
      }

      if ((m.days_since_last_payment !== null && m.days_since_last_payment > 14) || m.is_behind_schedule) {
        overdue.push({
          id: w.id,
          name: w.name,
          phone: w.phone,
          car_type: w.car_type,
          number_plate: w.number_plate,
          outstanding_debt: m.outstanding_debt,
          days_since_last_payment: m.days_since_last_payment,
          pace_pct: m.pace_pct,
          consistency_pct: m.consistency_pct,
        });
      }
    } else if (w.status === "CLEARED") {
      cleared += 1;
    } else if (w.status === "INACTIVE") {
      inactive += 1;
    }

    for (const e of entries) {
      const period = month(e.entry_date);
      const cur = cashflow.get(period) ?? { collections: 0, debt_added: 0 };
      const amt = Number(e.amount);
      if (e.type === "PAYMENT") {
        cur.collections += amt;
        if (period === thisMonth) collectedThisMonth += amt;
      } else if (e.type === "DEBT_ADDED") {
        cur.debt_added += amt;
      }
      cashflow.set(period, cur);
    }
  }

  return {
    kpis: {
      total_initial_debt: round2(totalInitialDebt),
      total_debt_added: round2(totalDebtAdded),
      total_outstanding_debt: round2(totalInitialDebt + totalDebtAdded - totalPaid),
      total_collected_all_time: round2(totalPaid),
      total_collected_this_month: round2(collectedThisMonth),
      active_workers: active,
      cleared_workers: cleared,
      inactive_workers: inactive,
      behind_schedule_count: behind,
      salary_workers: salaryWorkers,
      salaries_paid_this_month: round2(salariesThisMonth),
      salary_payments_this_month: salaryCountThisMonth,
    },
    workers_near_clearing: nearClearing,
    workers_overdue: overdue,
    cashflow_trend: [...cashflow]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, d]) => ({ period, collections: round2(d.collections), debt_added: round2(d.debt_added) })),
  };
}
