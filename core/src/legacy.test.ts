// Tests for reading old-server backups. The sample is made up.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fromLegacyBackup, isLegacyBackup, LegacyBackupError, LEGACY_DEVICE_ID } from "./legacy";
import { mergeLedger } from "./sync/merge";
import { emptyLedger } from "./records";

const sample = {
  backup_version: "1.0.0",
  app: "Worker Debt Ledger",
  exported_at: "2026-12-03T06:04:00.000Z",
  data: {
    workers: [
      {
        id: "cw1",
        name: " Kwame Mensah ",
        phone: "0241234567",
        occupation: "Driver",
        car_type: null,
        number_plate: "GT 1234-26",
        initial_debt: "5000.00",
        expected_weekly_payment: "250.50",
        start_date: "2026-09-01T00:00:00.000Z",
        expected_end_date: "2027-01-01T00:00:00.000Z",
        status: "ACTIVE",
        details: { color: "white" },
        notes: null,
        created_at: "2026-09-01T10:00:00.000Z",
        updated_at: "2026-10-01T10:00:00.000Z",
      },
    ],
    aliases: [{ id: "ca1", worker_id: "cw1", alias_name: "K MENSAH", created_at: "2026-09-02T10:00:00.000Z" }],
    ledger_entries: [
      {
        id: "ce1",
        worker_id: "cw1",
        payment_mode_id: "pm-cash",
        type: "PAYMENT",
        amount: "250.50",
        entry_date: "2026-09-08T12:00:00.000Z",
        transaction_ref: "AB12",
        sender_name: "K MENSAH",
        payment_number: 1,
        source: "SMS_PARSED",
        provider: "MTN",
        note: null,
        created_at: "2026-09-08T12:30:00.000Z",
      },
    ],
    payment_modes: [{ id: "pm-cash", name: "Cash", created_at: "2026-09-01T00:00:00.000Z" }],
    sms_patterns: [
      {
        id: "cp1",
        name: "Bank",
        provider: "BANK",
        example_sms: "Credit of GHS 1.00 ref X from Y.",
        pattern_regex: "Credit of GHS ([\\d.]+)",
        amount_group: 1,
        ref_group: null,
        sender_group: null,
        phone_group: null,
        date_group: null,
        note_group: null,
        date_missing: true,
        is_active: false,
        created_at: "2026-09-01T00:00:00.000Z",
        updated_at: "2026-09-01T00:00:00.000Z",
      },
    ],
  },
};

describe("fromLegacyBackup", () => {
  const data = fromLegacyBackup(sample, new Date("2026-12-03T07:00:00.000Z"));

  test("keeps old ids and converts amounts, dates and modes", () => {
    const w = data.workers[0];
    assert.equal(w.id, "cw1");
    assert.equal(w.name, "Kwame Mensah");
    assert.equal(w.initial_debt, 5000);
    assert.equal(w.expected_weekly_payment, 250.5);
    assert.equal(w.start_date, "2026-09-01");
    assert.deepEqual(w.details, { color: "white" });

    const e = data.entries[0];
    assert.equal(e.amount, 250.5);
    assert.equal(e.entry_date, "2026-09-08");
    assert.equal(e.payment_mode, "Cash");
    assert.equal(e.source, "SMS_PARSED");
    assert.equal("payment_number" in e, false, "computed, not stored");

    assert.equal(data.aliases[0].alias_name, "K MENSAH");
    assert.equal(data.sms_patterns[0].is_active, false);
    assert.equal(data.sms_patterns[0].ref_group, null);
  });

  test("records start at rev 1, marked as from the old server, with old times", () => {
    const w = data.workers[0];
    assert.equal(w.rev, 1);
    assert.equal(w.created_by, LEGACY_DEVICE_ID);
    assert.equal(w.updated_by, LEGACY_DEVICE_ID);
    assert.equal(w.created_at, "2026-09-01T10:00:00.000Z");
    assert.equal(w.updated_at, "2026-10-01T10:00:00.000Z");
    assert.equal(data.aliases[0].updated_at, "2026-09-02T10:00:00.000Z", "no updated_at: uses created_at");
    assert.equal(w.deleted_at, null);
  });

  test("importing the same backup on two devices gives identical records", () => {
    const onA = fromLegacyBackup(sample, new Date("2026-12-03T07:00:00.000Z"));
    const onB = fromLegacyBackup(sample, new Date("2026-12-04T09:00:00.000Z"));
    const { report } = mergeLedger(mergeLedger(emptyLedger(), onA).data, onB);
    assert.equal(report.nothing_new, true);
    assert.equal(report.tables.workers.same, 1);
    assert.equal(report.tables.entries.same, 1);
  });

  test("rejects files that are not old backups", () => {
    assert.equal(isLegacyBackup({ hello: 1 }), false);
    assert.throws(() => fromLegacyBackup({ hello: 1 }), LegacyBackupError);
    assert.throws(() => fromLegacyBackup({ ...sample, backup_version: "2.0.0" }), /Unsupported/);
    const badAmount = structuredClone(sample);
    badAmount.data.ledger_entries[0].amount = "abc";
    assert.throws(() => fromLegacyBackup(badAmount), /Unreadable amount/);
  });
});
