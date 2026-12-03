// Tests for lists and statistics. Names and numbers are made up. The same
// code was also checked against the old server on real data during Phase 3.

process.env.TZ = "UTC";

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { leaderboard, listWorkers, overview, workerAnalytics, workerDetail, workerEntries, occupationAnalytics } from "./analytics";
import { deleteRecord, updateRecord } from "./sync/meta";
import { A, at, ledger, payment, worker } from "./sync/testFixtures";
import type { EntryRecord } from "./records";

const NOW = new Date(Date.UTC(2026, 11, 3)); // 2026-12-03, start dates are 2026-11-01

const pay = (wid: string, amount: number, date: string, id: string, minute = 0): EntryRecord => ({
  ...payment(wid, amount, `REF-${id}`, A, at(minute), id),
  entry_date: date,
});

const kwame = worker("Kwame Mensah", A, at(1), "w1", "0241234567");
const ama = { ...worker("Ama Serwaa", A, at(2), "w2"), occupation: "Trader" };
const yaw = { ...worker("Yaw Boateng", A, at(3), "w3"), status: "CLEARED" as const };
const gone = deleteRecord(worker("Esi Owusu", A, at(4), "w4"), A, at(5));

const data = ledger({
  workers: [kwame, ama, yaw, gone],
  entries: [
    pay("w1", 400, "2026-11-08", "e1"),
    pay("w1", 400, "2026-11-20", "e2"),
    deleteRecord(pay("w1", 999, "2026-11-21", "e3"), A, at(9)),
    { ...pay("w1", 50, "2026-12-01", "e4"), type: "DEBT_ADDED" },
    pay("w2", 100, "2026-11-02", "e5"),
    pay("w4", 100, "2026-11-02", "e6"),
  ],
});

describe("listWorkers", () => {
  test("newest first, deleted workers and entries left out", () => {
    const list = listWorkers(data, {}, NOW);
    assert.deepEqual(list.map((w) => w.id), ["w3", "w2", "w1"]);
    assert.equal(list.find((w) => w.id === "w1")!.total_paid, 800);
  });

  test("filters by status, occupation (any case) and search", () => {
    assert.deepEqual(listWorkers(data, { status: "CLEARED" }, NOW).map((w) => w.id), ["w3"]);
    assert.deepEqual(listWorkers(data, { occupation: "trader" }, NOW).map((w) => w.id), ["w2"]);
    assert.deepEqual(listWorkers(data, { search: "4123" }, NOW).map((w) => w.id), ["w1"]);
  });
});

describe("worker page", () => {
  test("numbered entries and running balance skip deleted entries", () => {
    const rows = workerEntries(data, "w1")!;
    assert.deepEqual(rows.map((e) => [e.id, e.payment_number, e.running_balance]), [
      ["e1", 1, 600],
      ["e2", 2, 200],
      ["e4", null, 250],
    ]);
    assert.equal(workerEntries(data, "w4"), null, "deleted worker");
  });

  test("detail includes metrics and entries", () => {
    const d = workerDetail(data, "w1", NOW)!;
    assert.equal(d.outstanding_debt, 250);
    assert.equal(d.ledger_entries.length, 3);
  });

  test("analytics: progress and monthly history", () => {
    const a = workerAnalytics(data, "w1", NOW)!;
    assert.equal(a.metrics.progress_pct, Math.round((800 / 1050) * 1000) / 10);
    assert.deepEqual(a.monthly_history, [{ month: "2026-11", total_paid: 800, payment_count: 2 }]);
    assert.deepEqual(a.recent_entries.map((e) => e.id), ["e4", "e2", "e1"]);
  });
});

describe("dashboard figures", () => {
  test("overview totals and groups", () => {
    const o = overview(data, NOW);
    assert.equal(o.kpis.active_workers, 2);
    assert.equal(o.kpis.cleared_workers, 1);
    assert.equal(o.kpis.total_collected_all_time, 900);
    assert.equal(o.kpis.total_collected_this_month, 0);
    assert.equal(o.kpis.total_outstanding_debt, 3000 + 50 - 900);
    assert.deepEqual(o.cashflow_trend, [
      { period: "2026-11", collections: 900, debt_added: 0 },
      { period: "2026-12", collections: 0, debt_added: 50 },
    ]);
    // Ama paid once a month ago: overdue. Kwame paid 800 of 500 due, 13 days ago: fine.
    assert.deepEqual(o.workers_overdue.map((w) => w.id), ["w2"]);
  });

  test("leaderboard: active only by default, best pace first", () => {
    assert.deepEqual(leaderboard(data, {}, NOW).map((w) => w.id), ["w1", "w2"]);
    assert.deepEqual(leaderboard(data, { status: "CLEARED" }, NOW).map((w) => w.id), ["w3"]);
  });

  test("occupation totals", () => {
    const o = occupationAnalytics(data, "driver", NOW);
    assert.equal(o.total_workers, 2);
    assert.equal(o.active_workers, 1);
    assert.equal(o.total_collected_all_time, 800);
  });

  test("edits are reflected", () => {
    const edited = ledger({ ...data, workers: data.workers.map((w) => (w.id === "w2" ? updateRecord(w, { status: "INACTIVE" }, A, at(20)) : w)) });
    assert.equal(overview(edited, NOW).kpis.inactive_workers, 1);
  });
});
