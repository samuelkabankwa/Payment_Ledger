// Characterization tests for the ledger calculations.
// They pin down how the current app computes balances, payment numbers,
// pace, consistency and projected end dates, so the same answers can be
// checked after this code moves into the shared core used by the phone app.
//
// Run with: npm test (from the api folder)

process.env.TZ = "UTC";

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  calculateSuggestedEndDate,
  computeWorkerBalance,
  attachPaymentNumbersAndRunningBalance,
  computeWeeklyPaceAndConsistency,
} from "./calculations";

const d = (y: number, m: number, day: number, h = 0) => new Date(y, m - 1, day, h);
const iso = (date: Date | string) => new Date(date).toISOString().slice(0, 10);

const pay = (amount: number | string, date: Date) => ({ type: "PAYMENT" as const, amount, entry_date: date });
const debt = (amount: number | string, date: Date) => ({ type: "DEBT_ADDED" as const, amount, entry_date: date });

const worker = {
  start_date: d(2026, 1, 1),
  expected_weekly_payment: "100",
  expected_end_date: d(2026, 3, 12),
  initial_debt: "1000",
};

describe("calculateSuggestedEndDate", () => {
  test("rounds partial weeks up", () => {
    assert.equal(iso(calculateSuggestedEndDate(d(2026, 1, 1), 1000, 300)), "2026-01-29"); // 4 weeks
  });

  test("exact number of weeks", () => {
    assert.equal(iso(calculateSuggestedEndDate(d(2026, 1, 1), 900, 300)), "2026-01-22"); // 3 weeks
  });

  test("returns the start date when weekly payment or debt is zero", () => {
    assert.equal(iso(calculateSuggestedEndDate(d(2026, 1, 1), 1000, 0)), "2026-01-01");
    assert.equal(iso(calculateSuggestedEndDate(d(2026, 1, 1), 0, 300)), "2026-01-01");
  });

  test("does not change the date passed in", () => {
    const start = d(2026, 1, 1);
    calculateSuggestedEndDate(start, 1000, 300);
    assert.equal(iso(start), "2026-01-01");
  });
});

describe("computeWorkerBalance", () => {
  test("adds debts, subtracts payments, accepts strings", () => {
    const result = computeWorkerBalance("1000.50", [
      debt(200, d(2026, 1, 2)),
      pay("300.25", d(2026, 1, 3)),
      pay("100", d(2026, 1, 4)),
    ]);
    assert.deepEqual(result, {
      initial_debt: 1000.5,
      total_debt_added: 200,
      total_paid: 400.25,
      outstanding_debt: 800.25,
    });
  });

  test("no entries and missing initial debt give zeros", () => {
    assert.deepEqual(computeWorkerBalance(null, []), {
      initial_debt: 0,
      total_debt_added: 0,
      total_paid: 0,
      outstanding_debt: 0,
    });
  });

  test("rounds to two decimal places", () => {
    const result = computeWorkerBalance(1, [pay(0.1, d(2026, 1, 2)), pay(0.2, d(2026, 1, 3))]);
    assert.equal(result.total_paid, 0.3);
    assert.equal(result.outstanding_debt, 0.7);
  });
});

describe("attachPaymentNumbersAndRunningBalance", () => {
  const entries = [
    { id: "a", type: "PAYMENT", amount: 100, entry_date: d(2026, 1, 10), created_at: d(2026, 1, 10, 10) },
    { id: "b", type: "DEBT_ADDED", amount: "50", entry_date: d(2026, 1, 5), created_at: d(2026, 1, 5) },
    { id: "c", type: "PAYMENT", amount: 200, entry_date: d(2026, 1, 10), created_at: d(2026, 1, 10, 9) },
    { id: "d", type: "PAYMENT", amount: 300, entry_date: d(2026, 1, 15), created_at: d(2026, 1, 15) },
  ];

  test("sorts by date then creation time, numbers payments only, tracks the balance", () => {
    const result = attachPaymentNumbersAndRunningBalance("1000", entries);
    assert.deepEqual(
      result.map((e) => [e.id, e.payment_number, e.running_balance]),
      [
        ["b", null, 1050],
        ["c", 1, 850],
        ["a", 2, 750],
        ["d", 3, 450],
      ]
    );
  });

  test("keeps the other fields and leaves the input order alone", () => {
    const result = attachPaymentNumbersAndRunningBalance(1000, entries);
    assert.equal(result[0].amount, "50");
    assert.deepEqual(entries.map((e) => e.id), ["a", "b", "c", "d"]);
  });
});

describe("computeWeeklyPaceAndConsistency", () => {
  test("first week is too early to judge", () => {
    const r = computeWeeklyPaceAndConsistency(worker, [pay(100, d(2026, 1, 3))], d(2026, 1, 5));
    assert.equal(r.too_early, true);
    assert.equal(r.days_since_start, 4);
    assert.equal(r.weeks_elapsed, 0);
    assert.equal(r.pace_pct, null);
    assert.equal(r.consistency_pct, null);
    assert.equal(r.is_behind_schedule, false);
    assert.equal(r.days_since_last_payment, 2);
    assert.equal(r.projected_end_date, worker.expected_end_date);
    assert.equal(r.outstanding_debt, 900);
  });

  test("mixed payments with extra debt, behind on pace", () => {
    const r = computeWeeklyPaceAndConsistency(
      worker,
      [
        pay(100, d(2026, 1, 2)), // week 1
        pay(100, d(2026, 1, 9)), // week 2
        pay(50, d(2026, 1, 10)), // week 2
        debt(200, d(2026, 1, 15)),
        pay(100, d(2026, 1, 23)), // week 4
      ],
      d(2026, 1, 29)
    );
    assert.equal(r.days_since_start, 28);
    assert.equal(r.weeks_elapsed, 5); // the current, partly finished week counts
    assert.equal(r.too_early, false);
    assert.equal(r.distinct_weeks_paid, 3);
    assert.equal(r.consistency_pct, 60);
    assert.equal(r.total_paid, 350);
    assert.equal(r.outstanding_debt, 850);
    assert.equal(r.pace_pct, 70);
    assert.equal(r.is_behind_schedule, true);
    assert.equal(r.days_since_last_payment, 6);
    // 350 paid over 5 weeks = 70/week; 850 left = 13 weeks from today
    assert.equal(iso(r.projected_end_date), "2026-04-30");
  });

  test("paying every week is on schedule", () => {
    const r = computeWeeklyPaceAndConsistency(
      worker,
      [1, 8, 15, 22, 29].map((day) => pay(100, d(2026, 1, day))),
      d(2026, 1, 29)
    );
    assert.equal(r.pace_pct, 100);
    assert.equal(r.consistency_pct, 100);
    assert.equal(r.days_since_last_payment, 0);
    assert.equal(r.is_behind_schedule, false);
    assert.equal(iso(r.projected_end_date), "2026-03-05");
  });

  test("ahead on money but no payment for over 14 days is behind", () => {
    const r = computeWeeklyPaceAndConsistency(worker, [pay(600, d(2026, 1, 2))], d(2026, 1, 29));
    assert.equal(r.pace_pct, 120);
    assert.equal(r.consistency_pct, 20);
    assert.equal(r.days_since_last_payment, 27);
    assert.equal(r.is_behind_schedule, true);
    assert.equal(iso(r.projected_end_date), "2026-02-26");
  });

  test("fully paid: projected end is the last payment date", () => {
    const r = computeWeeklyPaceAndConsistency(
      worker,
      [pay(500, d(2026, 1, 2)), pay(500, d(2026, 1, 20))],
      d(2026, 1, 29)
    );
    assert.equal(r.outstanding_debt, 0);
    assert.equal(r.pace_pct, 200);
    assert.equal(r.is_behind_schedule, false);
    assert.equal(iso(r.projected_end_date), "2026-01-20");
  });

  test("no payments yet keeps the expected end date", () => {
    const r = computeWeeklyPaceAndConsistency(worker, [], d(2026, 1, 29));
    assert.equal(r.total_paid, 0);
    assert.equal(r.pace_pct, 0);
    assert.equal(r.consistency_pct, 0);
    assert.equal(r.days_since_last_payment, null);
    assert.equal(r.is_behind_schedule, true);
    assert.equal(r.projected_end_date, worker.expected_end_date);
  });

  test("payment before the start date counts as money but not as a paid week", () => {
    const r = computeWeeklyPaceAndConsistency(worker, [pay(100, d(2025, 12, 30))], d(2026, 1, 29));
    assert.equal(r.total_paid, 100);
    assert.equal(r.distinct_weeks_paid, 0);
    assert.equal(r.consistency_pct, 0);
    assert.equal(r.pace_pct, 20);
  });

  test("percentages round to one decimal place", () => {
    const r = computeWeeklyPaceAndConsistency(worker, [pay(100, d(2026, 1, 2))], d(2026, 1, 15));
    assert.equal(r.weeks_elapsed, 3);
    assert.equal(r.consistency_pct, 33.3);
    assert.equal(r.pace_pct, 33.3);
  });

  test("current behaviour: a weekly target of 0 is treated as 1", () => {
    const r = computeWeeklyPaceAndConsistency(
      { ...worker, expected_weekly_payment: 0 },
      [pay(10, d(2026, 1, 2))],
      d(2026, 1, 8)
    );
    assert.equal(r.weeks_elapsed, 2);
    assert.equal(r.pace_pct, 500);
  });
});
