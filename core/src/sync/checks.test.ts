import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { findDuplicatePayments, findOrphans, findPossibleDuplicateWorkers, findProblems, hasProblems } from "./checks";
import { deleteRecord } from "./meta";
import { A, B, alias, at, ledger, payment, worker } from "./testFixtures";

describe("duplicate payments", () => {
  const w = worker("Kwame Mensah", A, at(0), "w1");

  test("same transaction ID ignoring case and spaces", () => {
    const data = ledger({
      workers: [w],
      entries: [
        payment(w.id, 100, "AB12", A, at(1), "e1"),
        payment(w.id, 100, " ab12", B, at(2), "e2"),
        payment(w.id, 100, "CD34", A, at(3), "e3"),
        payment(w.id, 100, null, A, at(4), "e4"),
        payment(w.id, 100, "", A, at(5), "e5"),
      ],
    });
    assert.deepEqual(findDuplicatePayments(data), [{ transaction_ref: "AB12", entry_ids: ["e1", "e2"] }]);
  });

  test("a deleted copy is not a duplicate", () => {
    const e1 = payment(w.id, 100, "AB12", A, at(1), "e1");
    const e2 = deleteRecord(payment(w.id, 100, "AB12", B, at(2), "e2"), B, at(3));
    assert.deepEqual(findDuplicatePayments(ledger({ workers: [w], entries: [e1, e2] })), []);
  });
});

describe("possible duplicate workers", () => {
  test("same phone in different formats", () => {
    const data = ledger({
      workers: [
        worker("Kwame Mensah", A, at(0), "w1", "0241234567"),
        worker("K. Mensah", B, at(1), "w2", "233241234567"),
      ],
    });
    assert.deepEqual(findPossibleDuplicateWorkers(data), [
      { worker_ids: ["w1", "w2"], reason: "same_phone", similarity: 1 },
    ]);
  });

  test("near-identical names, but not merely similar ones", () => {
    const data = ledger({
      workers: [
        worker("Kwame Mensah", A, at(0), "w1"),
        worker("KWAME  MENSAH", B, at(1), "w2"),
        worker("Kwame Asante", B, at(2), "w3"),
      ],
    });
    const found = findPossibleDuplicateWorkers(data);
    assert.equal(found.length, 1);
    assert.deepEqual(found[0].worker_ids, ["w1", "w2"]);
    assert.equal(found[0].reason, "similar_name");
  });

  test("deleted workers are ignored", () => {
    const data = ledger({
      workers: [worker("Ama Serwaa", A, at(0), "w1"), deleteRecord(worker("Ama Serwaa", B, at(1), "w2"), B, at(2))],
    });
    assert.deepEqual(findPossibleDuplicateWorkers(data), []);
  });
});

describe("orphans", () => {
  test("payments and aliases of a deleted or missing worker", () => {
    const kept = worker("Kwame Mensah", A, at(0), "w1");
    const gone = deleteRecord(worker("Ama Serwaa", A, at(0), "w2"), A, at(5));
    const data = ledger({
      workers: [kept, gone],
      entries: [
        payment("w1", 100, "R1", A, at(1), "e1"),
        payment("w2", 100, "R2", B, at(6), "e2"),
        payment("w9", 100, "R3", B, at(6), "e3"),
        deleteRecord(payment("w2", 50, "R4", A, at(1), "e4"), A, at(5)),
      ],
      aliases: [alias("w2", "Ama S", A, at(1), "a1")],
    });
    assert.deepEqual(findOrphans(data), [
      { table: "entries", id: "e2", worker_id: "w2", worker_state: "deleted" },
      { table: "entries", id: "e3", worker_id: "w9", worker_state: "missing" },
      { table: "aliases", id: "a1", worker_id: "w2", worker_state: "deleted" },
    ]);
  });

  test("a clean ledger has no problems", () => {
    const w = worker("Kwame Mensah", A, at(0), "w1");
    const p = findProblems(ledger({ workers: [w], entries: [payment("w1", 100, "R1", A, at(1), "e1")] }));
    assert.equal(hasProblems(p), false);
  });
});
