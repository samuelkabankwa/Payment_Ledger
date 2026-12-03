import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { BACKUP_REMINDER_DAYS, backupReminder, snoozeUntil, type ReminderInput } from "./safety";
import { emptyLedger } from "./records";
import { updateRecord } from "./sync/meta";
import { A, ledger, worker } from "./sync/testFixtures";

const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n, 9, 0));
const iso = (n: number) => day(n).toISOString();

function input(over: Partial<ReminderInput>): ReminderInput {
  return {
    now: day(10),
    role: "recorder",
    lastCopyAt: null,
    snoozedUntil: null,
    data: ledger({ workers: [worker("Kofi Testdriver", A, day(0), "w1")] }),
    ...over,
  };
}

describe("backupReminder", () => {
  test("no records: no reminder", () => {
    assert.equal(backupReminder(input({ data: emptyLedger() })).due, false);
  });

  test("records never copied, first one a week old: reminder", () => {
    const r = backupReminder(input({ now: day(BACKUP_REMINDER_DAYS) }));
    assert.deepEqual(r, { due: true, days: BACKUP_REMINDER_DAYS, never: true });
  });

  test("records never copied but only days old: no reminder yet", () => {
    assert.equal(backupReminder(input({ now: day(BACKUP_REMINDER_DAYS - 1) })).due, false);
  });

  test("old copy but nothing changed since: no reminder", () => {
    const r = backupReminder(input({ now: day(30), lastCopyAt: iso(1) }));
    assert.equal(r.due, false);
    assert.equal(r.days, 29);
  });

  test("changes after an old copy: reminder", () => {
    const data = ledger({ workers: [updateRecord(worker("Kofi Testdriver", A, day(0), "w1"), { notes: "x" }, A, day(5))] });
    assert.equal(backupReminder(input({ now: day(9), lastCopyAt: iso(2), data })).due, true);
  });

  test("recent copy: no reminder even with newer changes", () => {
    const data = ledger({ workers: [updateRecord(worker("Kofi Testdriver", A, day(0), "w1"), { notes: "x" }, A, day(9))] });
    assert.equal(backupReminder(input({ now: day(10), lastCopyAt: iso(8), data })).due, false);
  });

  test("viewers are not reminded", () => {
    assert.equal(backupReminder(input({ role: "viewer" })).due, false);
  });

  test("Later hides it until the snooze ends", () => {
    const later = snoozeUntil(day(10));
    assert.equal(backupReminder(input({ snoozedUntil: later })).due, false);
    assert.equal(backupReminder(input({ now: day(14), snoozedUntil: later })).due, true);
  });
});
