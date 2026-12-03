import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createRecord, deleteRecord, live, newDevice, newId, restoreRecord, updateRecord } from "./meta";
import { A, B, at, worker } from "./testFixtures";

describe("ids and devices", () => {
  test("ids are unique UUIDs", () => {
    const ids = new Set(Array.from({ length: 1000 }, newId));
    assert.equal(ids.size, 1000);
    assert.match(newId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test("a new device has an id, a trimmed name and a role", () => {
    const d = newDevice("  Kwame's phone ", "viewer", at(0));
    assert.equal(d.device_name, "Kwame's phone");
    assert.equal(d.role, "viewer");
    assert.equal(d.created_at, "2026-12-01T08:00:00.000Z");
    assert.ok(d.device_id);
  });
});

describe("record changes", () => {
  test("a new record starts at rev 1, made and last changed by this device", () => {
    const w = worker("Ama Serwaa", A, at(5));
    assert.equal(w.rev, 1);
    assert.equal(w.created_by, "dev-a");
    assert.equal(w.updated_by, "dev-a");
    assert.equal(w.created_at, w.updated_at);
    assert.equal(w.deleted_at, null);
  });

  test("sync fields passed in with the data are ignored", () => {
    const r = createRecord<any>({ name: "x", rev: 99, id: "forged", deleted_at: "2020-01-01" }, A, at(0), "real-id");
    assert.equal(r.rev, 1);
    assert.equal(r.id, "real-id");
    assert.equal(r.deleted_at, null);
  });

  test("an edit bumps rev and records who and when", () => {
    const w = worker("Ama Serwaa", A, at(0));
    const w2 = updateRecord(w, { phone: "0241234567" }, B, at(10));
    assert.equal(w2.rev, 2);
    assert.equal(w2.updated_by, "dev-b");
    assert.equal(w2.updated_at, at(10).toISOString());
    assert.equal(w2.created_by, "dev-a");
    assert.equal(w2.phone, "0241234567");
    assert.equal(w.phone, null, "original left unchanged");
  });

  test("saving without real changes is not an edit", () => {
    const w = worker("Ama Serwaa");
    assert.equal(updateRecord(w, { name: "Ama Serwaa" }, B, at(10)), w);
    assert.equal(updateRecord(w, {}, B, at(10)), w);
  });

  test("an edit cannot change sync fields", () => {
    const w = worker("Ama Serwaa");
    const w2 = updateRecord(w, { name: "Ama S.", rev: 50, id: "other" } as any, A, at(1));
    assert.equal(w2.rev, 2);
    assert.equal(w2.id, w.id);
  });

  test("delete and restore are edits; repeating them does nothing", () => {
    const w = worker("Ama Serwaa");
    const del = deleteRecord(w, B, at(3));
    assert.equal(del.deleted_at, at(3).toISOString());
    assert.equal(del.rev, 2);
    assert.equal(deleteRecord(del, B, at(4)), del);
    assert.deepEqual(live([w, del]), [w]);

    const back = restoreRecord(del, A, at(5));
    assert.equal(back.deleted_at, null);
    assert.equal(back.rev, 3);
    assert.equal(restoreRecord(back, A, at(6)), back);
  });
});
