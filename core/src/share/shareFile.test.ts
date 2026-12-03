import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  SHARE_FORMAT_VERSION,
  ShareFileError,
  createShareFile,
  planImport,
  readShareFile,
  shareFileName,
} from "./shareFile";
import { validateLedger } from "./validate";
import { deleteRecord, updateRecord } from "../sync/meta";
import { SCHEMA_VERSION, emptyLedger, type LedgerData } from "../records";
import { A, B, alias, at, ledger, payment, worker } from "../sync/testFixtures";

const phoneA = { device_id: A.device_id, device_name: "Ama's phone", role: "recorder" as const };

function sample(): LedgerData {
  const w1 = worker("Kofi Mensah", A, at(0), "w1");
  const w2 = deleteRecord(worker("Yaw Boateng", A, at(0), "w2"), A, at(5));
  const debt = { ...payment("w1", 500, null, A, at(1), "e0"), type: "DEBT_ADDED" as const };
  return ledger({
    workers: [w1, w2],
    aliases: [alias("w1", "K MENSAH", A, at(1), "a1")],
    entries: [payment("w1", 100, "REF1", A, at(2), "e1"), debt],
  });
}

async function expectError(promise: Promise<unknown>, code: ShareFileError["code"]) {
  await assert.rejects(promise, (err: unknown) => err instanceof ShareFileError && err.code === code);
}

/** Rebuilds a share file with one part changed. */
function repack(bytes: Uint8Array, change: (files: Record<string, Uint8Array>) => void): Uint8Array {
  const files = unzipSync(bytes);
  change(files);
  return zipSync(files);
}

describe("share file", () => {
  test("round trip keeps every record, deletions included", async () => {
    const data = sample();
    const bytes = await createShareFile(data, phoneA, at(10));
    const file = await readShareFile(bytes);
    assert.deepEqual(file.data, data);
    assert.equal(file.manifest.from.device_name, "Ama's phone");
    assert.equal(file.manifest.created_at, at(10).toISOString());
    assert.equal(file.manifest.format_version, SHARE_FORMAT_VERSION);
    assert.deepEqual(file.manifest.counts, { workers: 1, payments: 1, debts: 1, aliases: 1, sms_patterns: 0, deleted: 1 });
  });

  test("an empty ledger can be shared", async () => {
    const file = await readShareFile(await createShareFile(emptyLedger(), phoneA));
    assert.deepEqual(file.data, emptyLedger());
  });

  test("contains a readme for people who unzip it", async () => {
    const files = unzipSync(await createShareFile(sample(), phoneA));
    assert.deepEqual(Object.keys(files).sort(), ["README.txt", "ledger.json", "manifest.json"]);
    assert.match(strFromU8(files["README.txt"]), /Payment Ledger/);
  });

  test("random bytes are refused as not ours", async () => {
    await expectError(readShareFile(strToU8("hello, not a zip")), "NOT_OUR_FILE");
  });

  test("another zip (like an Excel file) is refused as not ours", async () => {
    await expectError(readShareFile(zipSync({ "[Content_Types].xml": strToU8("<x/>") })), "NOT_OUR_FILE");
  });

  test("a changed record is caught by the checksum", async () => {
    const bytes = await createShareFile(sample(), phoneA);
    const tampered = repack(bytes, (f) => {
      f["ledger.json"] = strToU8(strFromU8(f["ledger.json"]).replace('"amount":100', '"amount":1000'));
    });
    await expectError(readShareFile(tampered), "DAMAGED");
  });

  test("a file from a newer app asks for an update", async () => {
    const bytes = await createShareFile(sample(), phoneA);
    for (const field of ["format_version", "schema_version"]) {
      const newer = repack(bytes, (f) => {
        const m = JSON.parse(strFromU8(f["manifest.json"]));
        m[field] = (field === "format_version" ? SHARE_FORMAT_VERSION : SCHEMA_VERSION) + 1;
        f["manifest.json"] = strToU8(JSON.stringify(m));
      });
      await expectError(readShareFile(newer), "NEWER_APP");
    }
  });

  test("records with wrong fields are refused even with a matching checksum", async () => {
    const bad = sample();
    (bad.entries[0] as any).amount = "lots";
    await expectError(readShareFile(await createShareFile(bad, phoneA)), "INVALID");
  });

  test("counts in the manifest are recounted, not trusted", async () => {
    const bytes = repack(await createShareFile(sample(), phoneA), (f) => {
      const m = JSON.parse(strFromU8(f["manifest.json"]));
      m.counts.workers = 999;
      f["manifest.json"] = strToU8(JSON.stringify(m));
    });
    assert.equal((await readShareFile(bytes)).manifest.counts.workers, 1);
  });

  test("file name is readable and safe", () => {
    const name = shareFileName({ device_name: 'Kwame: "main" phone' }, new Date(2026, 11, 3, 14, 5));
    assert.equal(name, "Ledger - Kwame main phone - 2026-12-03 1405.pledger");
    assert.equal(shareFileName({ device_name: "  " }, new Date(2026, 0, 2, 3, 4)), "Ledger - device - 2026-01-02 0304.pledger");
  });
});

describe("validateLedger", () => {
  test("drops fields it does not know", () => {
    const data = sample();
    (data.workers[0] as any).secret = "x";
    assert.equal("secret" in validateLedger(data).workers[0], false);
  });

  test("names the bad field", () => {
    const data = sample();
    (data.workers[0] as any).start_date = "3rd Dec";
    assert.throws(() => validateLedger(data), /workers #1: start_date must be a date/);
  });

  test("a missing optional field is read as empty", () => {
    const data = sample();
    delete (data.workers[0] as any).notes;
    assert.equal(validateLedger(data).workers[0].notes, null);
  });

  test("a missing table is read as empty", () => {
    const { sms_patterns, ...rest } = sample();
    assert.deepEqual(validateLedger(rest).sms_patterns, []);
  });
});

describe("planImport", () => {
  test("describes what is new, in words a person can check", async () => {
    const local = ledger({ workers: [worker("Kofi Mensah", A, at(0), "w1")] });
    const incoming = sample();
    incoming.workers[0] = updateRecord(incoming.workers[0], { phone: "0240000000" }, B, at(3));
    incoming.workers.push(worker("Esi Owusu", B, at(4), "w3"));
    const file = await readShareFile(await createShareFile(incoming, { ...phoneA, device_id: B.device_id }));

    const plan = planImport(local, file, A.device_id);
    assert.equal(plan.same_device, false);
    assert.deepEqual(plan.summary.workers, { added: 1, updated: 1, deleted: 0, restored: 0 });
    assert.deepEqual(plan.summary.payments, { added: 1, updated: 0, deleted: 0, restored: 0 });
    assert.deepEqual(plan.summary.debts, { added: 1, updated: 0, deleted: 0, restored: 0 });
    assert.equal(plan.summary.aliases.added, 1);
    assert.deepEqual(plan.summary.workers_affected, ["Esi Owusu", "Kofi Mensah"]);
    assert.equal(plan.report.nothing_new, false);
  });

  test("importing your own file changes nothing", async () => {
    const data = sample();
    const file = await readShareFile(await createShareFile(data, phoneA));
    const plan = planImport(data, file, A.device_id);
    assert.equal(plan.same_device, true);
    assert.equal(plan.report.nothing_new, true);
    assert.equal(plan.summary.workers_affected.length, 0);
  });

  test("an older file does not undo newer edits here", async () => {
    const old = sample();
    const file = await readShareFile(await createShareFile(old, phoneA));
    const mine = { ...old, workers: [updateRecord(old.workers[0], { notes: "newer" }, A, at(20)), old.workers[1]] };
    const plan = planImport(mine, file, B.device_id);
    assert.equal(plan.report.nothing_new, true);
    assert.equal(plan.summary.kept_local, 1);
    assert.equal(plan.merged.workers.find((w) => w.id === "w1")!.notes, "newer");
  });

  test("deletions in the file are reported", async () => {
    const local = sample();
    const incoming = { ...local, entries: [deleteRecord(local.entries[0], B, at(30)), local.entries[1]] };
    const plan = planImport(local, await readShareFile(await createShareFile(incoming, phoneA)), B.device_id);
    assert.equal(plan.summary.payments.deleted, 1);
    assert.deepEqual(plan.summary.workers_affected, ["Kofi Mensah"]);
  });
});
