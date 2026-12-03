// Backup files opened through the import preview. All data is made up.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { BACKUP_FORMAT, LEGACY_SOURCE_NAME, looksLikeZip, readBackupFile } from "./backupFile";
import { ShareFileError, createShareFile, planImport } from "./shareFile";
import { LEGACY_DEVICE_ID } from "../legacy";
import { SCHEMA_VERSION, emptyLedger } from "../records";
import { A, at, ledger, payment, worker } from "../sync/testFixtures";

const oldBackup = {
  backup_version: "1.0.0",
  app: "Worker Debt Ledger",
  exported_at: "2026-12-03T06:04:00.000Z",
  data: {
    workers: [
      {
        id: "cw1",
        name: "Kwame Testman",
        phone: "0240000009",
        occupation: "Driver",
        car_type: null,
        number_plate: null,
        initial_debt: "5000.00",
        expected_weekly_payment: "250.00",
        start_date: "2026-09-01T00:00:00.000Z",
        expected_end_date: "2027-01-01T00:00:00.000Z",
        status: "ACTIVE",
        details: null,
        notes: null,
        created_at: "2026-09-01T10:00:00.000Z",
        updated_at: "2026-10-01T10:00:00.000Z",
      },
    ],
    aliases: [],
    ledger_entries: [
      {
        id: "ce1",
        worker_id: "cw1",
        payment_mode_id: "pm-momo",
        type: "PAYMENT",
        amount: "250.00",
        entry_date: "2026-09-08T12:00:00.000Z",
        transaction_ref: "OLD1",
        sender_name: "K TESTMAN",
        source: "MANUAL",
        provider: null,
        note: null,
        created_at: "2026-09-08T12:30:00.000Z",
      },
    ],
    payment_modes: [{ id: "pm-momo", name: "Momo" }],
    sms_patterns: [],
  },
};

const read = (value: unknown) => readBackupFile(JSON.stringify(value), new Date("2026-12-03T08:00:00.000Z"));

function rejectsWith(fn: () => unknown, code: ShareFileError["code"]) {
  assert.throws(fn, (err: unknown) => err instanceof ShareFileError && err.code === code);
}

describe("readBackupFile: old server backup", () => {
  test("becomes records marked as from the old server", () => {
    const file = read(oldBackup);
    assert.equal(file.manifest.from.device_id, LEGACY_DEVICE_ID);
    assert.equal(file.manifest.from.device_name, LEGACY_SOURCE_NAME);
    assert.equal(file.manifest.created_at, "2026-12-03T06:04:00.000Z");
    assert.deepEqual(file.manifest.counts, { workers: 1, payments: 1, debts: 0, salaries: 0, aliases: 0, sms_patterns: 0, deleted: 0 });
    assert.equal(file.data.entries[0].payment_mode, "Momo");
  });

  test("previews as new records on an empty device", () => {
    const plan = planImport(emptyLedger(), read(oldBackup), "phone-1");
    assert.equal(plan.summary.workers.added, 1);
    assert.equal(plan.summary.payments.added, 1);
    assert.deepEqual(plan.summary.workers_affected, ["Kwame Testman"]);
  });

  test("importing the same old backup again, or on another phone, adds nothing", () => {
    const first = planImport(emptyLedger(), read(oldBackup), "phone-1").merged;
    // Read again later (different import time): still the same records.
    const again = readBackupFile(JSON.stringify(oldBackup), new Date("2027-01-01T00:00:00.000Z"));
    assert.equal(planImport(first, again, "phone-2").report.nothing_new, true);
  });

  test("a record the app cannot use is refused with the reason", () => {
    const bad = structuredClone(oldBackup);
    bad.data.workers[0].name = "  ";
    rejectsWith(() => read(bad), "INVALID");
  });

  test("an unsupported old version is refused", () => {
    rejectsWith(() => read({ ...oldBackup, backup_version: "2.0.0" }), "INVALID");
  });
});

describe("readBackupFile: this app's backup", () => {
  const data = ledger({ workers: [worker("Ama Testwoman", A, at(0), "w1")], entries: [payment("w1", 100, "R1", A, at(1), "e1")] });
  const backup = {
    format: BACKUP_FORMAT,
    schema_version: SCHEMA_VERSION,
    exported_at: "2026-12-03T09:00:00.000Z",
    device: { device_id: "dev-a", device_name: "Ama's phone" },
    data,
  };

  test("round trips every record", () => {
    const file = read(backup);
    assert.deepEqual(file.data, data);
    assert.equal(file.manifest.from.device_name, "Ama's phone");
  });

  test("a newer app's backup asks for an update", () => {
    rejectsWith(() => read({ ...backup, schema_version: SCHEMA_VERSION + 1 }), "NEWER_APP");
  });
});

describe("readBackupFile: other files", () => {
  test("not JSON, or unknown JSON, is refused as not ours", () => {
    rejectsWith(() => readBackupFile("hello"), "NOT_OUR_FILE");
    rejectsWith(() => read({ some: "thing" }), "NOT_OUR_FILE");
  });

  test("share files are told apart from backups by their first bytes", async () => {
    assert.equal(looksLikeZip(await createShareFile(emptyLedger(), { device_id: "d", device_name: "n", role: "recorder" })), true);
    assert.equal(looksLikeZip(new TextEncoder().encode(JSON.stringify(oldBackup))), false);
  });
});
