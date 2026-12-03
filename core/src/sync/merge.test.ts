import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { canonical, compareVersions, mergeLedger } from "./merge";
import { deleteRecord, restoreRecord, updateRecord } from "./meta";
import { TABLES, emptyLedger, type EntryRecord, type LedgerData, type WorkerRecord } from "../records";
import { A, B, C, at, ledger, payment, worker } from "./testFixtures";

const sorted = (data: LedgerData): LedgerData =>
  Object.fromEntries(TABLES.map((t) => [t, [...data[t]].sort((a, b) => (a.id < b.id ? -1 : 1))])) as any;

describe("compareVersions", () => {
  const w = worker("Ama", A, at(0), "w1");

  test("more edits win, even with an older clock", () => {
    const twoEdits = updateRecord(updateRecord(w, { notes: "x" }, A, at(1)), { notes: "y" }, A, at(2));
    const oneLaterEdit = updateRecord(w, { notes: "z" }, B, at(59));
    assert.ok(compareVersions(twoEdits, oneLaterEdit) > 0);
  });

  test("same number of edits: later time wins", () => {
    const early = updateRecord(w, { notes: "early" }, B, at(1));
    const late = updateRecord(w, { notes: "late" }, A, at(2));
    assert.ok(compareVersions(late, early) > 0);
    assert.ok(compareVersions(early, late) < 0);
  });

  test("same edits and time: device id decides, then content", () => {
    const fromA = updateRecord(w, { notes: "a" }, A, at(1));
    const fromB = updateRecord(w, { notes: "b" }, B, at(1));
    assert.ok(compareVersions(fromB, fromA) > 0);
    const sameMetaOther = { ...fromA, notes: "other" };
    assert.notEqual(compareVersions(fromA, sameMetaOther), 0);
    assert.equal(Math.sign(compareVersions(fromA, sameMetaOther)), -Math.sign(compareVersions(sameMetaOther, fromA)));
    assert.equal(compareVersions(fromA, { ...fromA }), 0);
  });

  test("canonical ignores key order", () => {
    assert.equal(canonical({ b: 1, a: { d: 2, c: 3 } }), canonical({ a: { c: 3, d: 2 }, b: 1 }));
  });
});

describe("mergeLedger scenarios", () => {
  const kwame = worker("Kwame Mensah", A, at(0), "w-kwame");

  test("viewer receives the recorder's ledger: everything is added", () => {
    const recorder = ledger({ workers: [kwame], entries: [payment(kwame.id, 100, "T1", A, at(1), "e1")] });
    const { data, report } = mergeLedger(emptyLedger(), recorder);
    assert.deepEqual(data, sorted(recorder));
    assert.equal(report.tables.workers.added, 1);
    assert.equal(report.tables.entries.added, 1);
    assert.deepEqual(report.changes.map((c) => c.kind), ["added", "added"]);
    assert.equal(report.nothing_new, false);
  });

  test("receiving the same file again changes nothing", () => {
    const recorder = ledger({ workers: [kwame], entries: [payment(kwame.id, 100, "T1", A, at(1), "e1")] });
    const once = mergeLedger(emptyLedger(), recorder).data;
    const twice = mergeLedger(once, recorder);
    assert.deepEqual(twice.data, once);
    assert.equal(twice.report.nothing_new, true);
    assert.equal(twice.report.tables.entries.same, 1);
  });

  test("an older file does not undo newer changes", () => {
    const e1 = payment(kwame.id, 100, "T1", A, at(1), "e1");
    const oldFile = ledger({ workers: [kwame], entries: [e1] });
    const fixed = updateRecord(e1, { amount: 150 }, A, at(5));
    const mine = ledger({ workers: [kwame], entries: [fixed] });

    const { data, report } = mergeLedger(mine, oldFile);
    assert.equal(data.entries[0].amount, 150);
    assert.equal(report.tables.entries.kept_local, 1);
    assert.equal(report.nothing_new, true);
  });

  test("two recorders add different payments: both are kept", () => {
    const base = ledger({ workers: [kwame] });
    const onA = ledger({ ...base, entries: [payment(kwame.id, 100, "TA", A, at(1), "ea")] });
    const onB = ledger({ ...base, entries: [payment(kwame.id, 200, "TB", B, at(2), "eb")] });
    const { data } = mergeLedger(onA, onB);
    assert.deepEqual(data.entries.map((e) => e.amount), [100, 200]);
  });

  test("a deletion spreads, and a restore after it wins", () => {
    const e1 = payment(kwame.id, 100, "T1", A, at(1), "e1");
    const viewer = mergeLedger(emptyLedger(), ledger({ workers: [kwame], entries: [e1] })).data;

    const deleted = deleteRecord(e1, A, at(2));
    const afterDelete = mergeLedger(viewer, ledger({ workers: [kwame], entries: [deleted] }));
    assert.equal(afterDelete.report.tables.entries.deleted, 1);
    assert.notEqual(afterDelete.data.entries[0].deleted_at, null);

    const restored = restoreRecord(deleted, A, at(3));
    const afterRestore = mergeLedger(afterDelete.data, ledger({ workers: [kwame], entries: [restored] }));
    assert.equal(afterRestore.report.tables.entries.restored, 1);
    assert.equal(afterRestore.data.entries[0].deleted_at, null);
  });

  test("a deletion of something never received is kept, not shown as new", () => {
    const gone = deleteRecord(payment(kwame.id, 100, "T1", A, at(1), "e1"), A, at(2));
    const { data, report } = mergeLedger(emptyLedger(), ledger({ workers: [kwame], entries: [gone] }));
    assert.equal(data.entries.length, 1);
    assert.equal(report.tables.entries.added, 0);
    assert.equal(report.tables.entries.added_deleted, 1);
    assert.equal(report.nothing_new, false);
  });

  test("the same record edited on two devices: the same winner everywhere", () => {
    const onA = updateRecord(kwame, { phone: "0241111111" }, A, at(5));
    const onB = updateRecord(kwame, { phone: "0242222222" }, B, at(6));
    const ab = mergeLedger(ledger({ workers: [onA] }), ledger({ workers: [onB] }));
    const ba = mergeLedger(ledger({ workers: [onB] }), ledger({ workers: [onA] }));
    assert.equal(ab.data.workers[0].phone, "0242222222");
    assert.deepEqual(ab.data, ba.data);
    assert.equal(ab.report.tables.workers.updated, 1);
    assert.equal(ba.report.tables.workers.kept_local, 1);
  });

  test("inputs are not modified", () => {
    const mine = ledger({ workers: [kwame] });
    const theirs = ledger({ workers: [updateRecord(kwame, { notes: "n" }, B, at(1))] });
    const before = JSON.stringify([mine, theirs]);
    mergeLedger(mine, theirs);
    assert.equal(JSON.stringify([mine, theirs]), before);
  });

  test("a file missing a table (e.g. from an older version) still merges", () => {
    const partial = { workers: [kwame] } as unknown as LedgerData;
    const { data } = mergeLedger(emptyLedger(), partial);
    assert.equal(data.workers.length, 1);
    assert.deepEqual(data.entries, []);
  });

  test("problems in the merged ledger are reported", () => {
    const onA = ledger({ workers: [kwame], entries: [payment(kwame.id, 100, "MOMO-1", A, at(1), "ea")] });
    const onB = ledger({ workers: [kwame], entries: [payment(kwame.id, 100, "momo-1 ", B, at(2), "eb")] });
    const { report } = mergeLedger(onA, onB);
    assert.deepEqual(report.problems.duplicate_payments, [{ transaction_ref: "MOMO-1", entry_ids: ["ea", "eb"] }]);
  });
});

// ---------------------------------------------------------------------------
// Random tests: three devices make random changes and swap files in random
// order. Whatever happens, merging must not depend on order or repetition.

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulate(seed: number) {
  const rand = rng(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const devices = [A, B, C];
  // Device C's clock runs 3 hours slow, to prove clocks do not break merging.
  const skew = [0, 0, -180];
  const copies: LedgerData[] = [emptyLedger(), emptyLedger(), emptyLedger()];
  let clock = 0, counter = 0;
  const id = (p: string) => `${p}-${seed}-${counter++}`;

  for (let step = 0; step < 120; step++) {
    const d = Math.floor(rand() * 3);
    const dev = devices[d];
    const now = at(clock++ + skew[d]);
    const data = copies[d];
    const r = rand();

    if (r < 0.12 || data.workers.length === 0) {
      data.workers.push(worker(`Worker ${counter}`, dev, now, id("w")));
    } else if (r < 0.45) {
      const w = pick(data.workers);
      data.entries.push(payment(w.id, Math.round(rand() * 500), rand() < 0.2 ? "SAME-REF" : id("ref"), dev, now, id("e")));
    } else if (r < 0.6 && data.entries.length) {
      const i = Math.floor(rand() * data.entries.length);
      data.entries[i] = updateRecord(data.entries[i], { amount: Math.round(rand() * 500) }, dev, now);
    } else if (r < 0.7 && data.entries.length) {
      const i = Math.floor(rand() * data.entries.length);
      data.entries[i] = rand() < 0.7 ? deleteRecord(data.entries[i], dev, now) : restoreRecord(data.entries[i], dev, now);
    } else if (r < 0.78) {
      const i = Math.floor(rand() * data.workers.length);
      data.workers[i] =
        rand() < 0.8
          ? updateRecord(data.workers[i], { notes: `note ${counter++}` } as Partial<WorkerRecord>, dev, now)
          : deleteRecord(data.workers[i], dev, now);
    } else {
      // receive another device's file
      const from = Math.floor(rand() * 3);
      copies[d] = mergeLedger(copies[d], copies[from]).data;
    }
  }
  return copies;
}

const strip = (d: LedgerData) => JSON.stringify(d);

describe("merging is order-independent (random tests)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    test(`run ${seed}`, () => {
      const [a, b, c] = simulate(seed);
      const m = (x: LedgerData, y: LedgerData) => mergeLedger(x, y).data;

      // same result in either order
      assert.equal(strip(m(a, b)), strip(m(b, a)));
      // receiving a file twice changes nothing
      assert.equal(strip(m(m(a, b), b)), strip(m(a, b)));
      assert.equal(strip(m(a, a)), strip(sorted(a)));
      // grouping does not matter
      assert.equal(strip(m(m(a, b), c)), strip(m(a, m(b, c))));
      // every device ends up the same after receiving the others' files, in any order
      const all = [m(m(a, b), c), m(m(c, a), b), m(m(b, c), a), m(m(m(a, c), b), c)];
      for (const x of all) assert.equal(strip(x), strip(all[0]));
      // nothing is ever lost: every id from every device is still there
      const ids = new Set([a, b, c].flatMap((d) => TABLES.flatMap((t) => d[t].map((r) => r.id))));
      assert.equal(TABLES.reduce((n, t) => n + all[0][t].length, 0), ids.size);
    });
  }
});
