// Tests for schemes, salary, the weekly summary and statements for a period.
// Names and numbers are made up.

process.env.TZ = "UTC";

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { leaderboard, overview, workerDetail } from "./analytics";
import { addDays, periodStatement, salarySummary, weekStart, weeklySummary } from "./summaries";
import { validateLedger } from "./share/validate";
import { A, at, ledger, payment, worker } from "./sync/testFixtures";
import type { EntryRecord, WorkerRecord } from "./records";

const NOW = new Date(Date.UTC(2026, 11, 3, 12)); // Thursday 2026-12-03

const entry = (wid: string, type: EntryRecord["type"], amount: number, date: string, id: string, pay_period: string | null = null): EntryRecord => ({
  ...payment(wid, amount, `REF-${id}`, A, at(0), id),
  type,
  entry_date: date,
  pay_period,
});

const driver: WorkerRecord = { ...worker("Kofi Owusu", A, at(1), "w1"), initial_debt: 3000, expected_weekly_payment: 450, start_date: "2026-10-01" };
const late: WorkerRecord = { ...worker("Yaw Sarpong", A, at(2), "w2"), initial_debt: 2000, expected_weekly_payment: 400, start_date: "2026-10-01" };
const salaried: WorkerRecord = {
  ...worker("Kwame Adjei", A, at(3), "w3"),
  scheme: "SALARY",
  initial_debt: 0,
  expected_weekly_payment: 0,
  salary_amount: 1500,
  salary_frequency: "MONTHLY",
  payday: 28,
  start_date: "2026-03-02",
};

const data = ledger({
  workers: [driver, late, salaried],
  entries: [
    entry("w1", "PAYMENT", 450, "2026-11-23", "e1"),
    entry("w1", "PAYMENT", 450, "2026-11-30", "e2"),
    entry("w1", "DEBT_ADDED", 600, "2026-11-12", "e3"),
    entry("w2", "PAYMENT", 400, "2026-11-24", "e4"),
    entry("w3", "SALARY_PAID", 1500, "2026-10-28", "e5", "2026-10"),
    entry("w3", "SALARY_PAID", 1500, "2026-11-28", "e6", "2026-11"),
  ],
});

describe("dates", () => {
  test("weeks start on Monday", () => {
    assert.equal(weekStart("2026-12-03"), "2026-11-30");
    assert.equal(weekStart("2026-11-30"), "2026-11-30");
    assert.equal(weekStart("2026-12-06"), "2026-11-30");
    assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  });
});

describe("salary workers", () => {
  test("salary never changes what a worker owes", () => {
    const d = workerDetail(data, "w3", NOW)!;
    assert.equal(d.outstanding_debt, 0);
    assert.equal(d.total_paid, 0);
    assert.equal(d.is_behind_schedule, false);
    assert.equal(d.pace_pct, null);
  });

  test("the overview counts debt only for work and pay, and salaries apart", () => {
    const o = overview(data, NOW);
    assert.equal(o.kpis.active_workers, 2);
    assert.equal(o.kpis.salary_workers, 1);
    assert.equal(o.kpis.total_outstanding_debt, 3000 + 600 - 900 + 2000 - 400);
    assert.equal(o.kpis.salaries_paid_this_month, 0); // December: nothing yet
    assert.equal(o.workers_overdue.some((w: any) => w.id === "w3"), false);
  });

  test("the leaderboard leaves salary workers out", () => {
    assert.deepEqual(leaderboard(data, {}, NOW).map((w) => w.id).sort(), ["w1", "w2"]);
  });

  test("salary status: paid last month, next payday this month", () => {
    const s = salarySummary(data, NOW);
    assert.equal(s.workers.length, 1);
    const k = s.workers[0];
    assert.equal(k.last_paid, "2026-11-28");
    assert.equal(k.paid_this_year, 3000);
    assert.equal(k.paid_this_period, false);
    assert.equal(k.next_payday, "2026-12-28");
    assert.equal(k.overdue, false);
    assert.equal(salarySummary(data, new Date(Date.UTC(2026, 11, 29, 12))).workers[0].overdue, true);
  });

  test("a salary paid for this month moves the next payday on", () => {
    const paid = ledger({ ...data, entries: [...data.entries, entry("w3", "SALARY_PAID", 1500, "2026-12-03", "e7", "2026-12")] });
    const k = salarySummary(paid, NOW).workers[0];
    assert.equal(k.paid_this_period, true);
    assert.equal(k.next_payday, "2027-01-28");
    assert.equal(salarySummary(paid, NOW).paid_this_month, 1500);
  });
});

describe("weekly summary", () => {
  test("shows who paid the week holding the date, and earlier weeks", () => {
    const w = weeklySummary(data, "2026-12-03", 3);
    assert.equal(w.week_start, "2026-11-30");
    assert.equal(w.week_end, "2026-12-06");
    assert.equal(w.collected, 450);
    assert.equal(w.expected, 850);
    assert.deepEqual(
      w.rows.map((r) => [r.id, r.status]),
      [["w1", "paid"], ["w2", "not_yet"]]
    );
    assert.deepEqual(w.recent_weeks.map((x) => [x.week_start, x.collected]), [
      ["2026-11-30", 450],
      ["2026-11-23", 850],
      ["2026-11-16", 0],
    ]);
  });
});

describe("statement for a period", () => {
  test("November: owed at start, paid, added, owed at end", () => {
    const s = periodStatement(data, "w1", "2026-11-01", "2026-11-30")!;
    assert.equal(s.opening_balance, 3000);
    assert.deepEqual(s.payments, { count: 2, total: 900 });
    assert.deepEqual(s.debts, { count: 1, total: 600 });
    assert.equal(s.closing_balance, 2700);
  });

  test("a worker who started inside the period has the starting debt as a debt added", () => {
    const s = periodStatement(data, "w1", "2026-01-01", "2026-12-31")!;
    assert.equal(s.opening_balance, 0);
    assert.deepEqual(s.debts, { count: 2, total: 3600 });
    assert.equal(s.closing_balance, 2700);
  });

  test("salary is listed apart", () => {
    const s = periodStatement(data, "w3", "2026-11-01", "2026-11-30")!;
    assert.deepEqual(s.salary, { count: 1, total: 1500 });
    assert.equal(s.closing_balance, 0);
  });
});

describe("share files from version 1", () => {
  test("workers without a scheme are read as work and pay; salary entries are accepted", () => {
    const { scheme: _s, ...old } = driver as any;
    const clean = validateLedger({ workers: [old], entries: [entry("w3", "SALARY_PAID", 10, "2026-11-28", "x")] });
    assert.equal(clean.workers[0].scheme, "WORK_AND_PAY");
    assert.equal(clean.workers[0].salary_amount, null);
    assert.equal(clean.entries[0].type, "SALARY_PAID");
  });
});

describe("weekly summary, new workers", () => {
  test("someone who starts mid-week is not due until their first full week", () => {
    const fresh: WorkerRecord = { ...worker("Ama New", A, at(4), "w9"), initial_debt: 1000, expected_weekly_payment: 100, start_date: "2026-12-03" };
    const d = ledger({ workers: [fresh], entries: [] });
    assert.deepEqual(weeklySummary(d, "2026-12-03").rows, []);
    assert.equal(weeklySummary(d, "2026-12-07").rows.length, 1);
    const paidEarly = ledger({ workers: [fresh], entries: [entry("w9", "PAYMENT", 100, "2026-12-04", "n1")] });
    assert.equal(weeklySummary(paidEarly, "2026-12-03").rows[0].status, "paid");
  });
});
