// Work-and-pay and salary workers on one device: adding them, paying
// salaries, the cash rule, deleting a worker, and upgrading a database made
// by the previous version. All names and numbers are made up.

import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, test, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));

async function startDevice() {
  vi.resetModules();
  const [{ db }, device, { api }] = await Promise.all([import('./db'), import('./device'), import('./localApi')]);
  await db.delete();
  await db.open();
  await device.updateDevice({ device_name: 'Test phone', role: 'recorder' });
  return { db, api };
}

describe('schemes', () => {
  test('work and pay: debt is the price plus interest', async () => {
    const { api } = await startDevice();
    const w = await api.createWorker({
      name: 'Abena Mensah',
      scheme: 'WORK_AND_PAY',
      item_price: 22000,
      interest_rate: 15,
      expected_weekly_payment: 450,
      start_date: '2026-12-03',
      number_plate: 'GW 0000-24',
      licence_number: 'DL-TEST-1',
      guarantor_name: 'Test Guarantor',
    } as any);
    expect(w.initial_debt).toBe(25300);
    expect(w.scheme).toBe('WORK_AND_PAY');
    expect(w.licence_number).toBe('DL-TEST-1');
  });

  test('salary: paid by MoMo needs an ID, cash does not, and nothing is owed', async () => {
    const { api } = await startDevice();
    const w = await api.createWorker({
      name: 'Kwame Test',
      scheme: 'SALARY',
      salary_amount: 1500,
      salary_frequency: 'MONTHLY',
      payday: 28,
      start_date: '2026-03-02',
    } as any);
    expect(w.initial_debt).toBe(0);
    expect(w.outstanding_debt).toBe(0);

    await expect(
      api.createLedgerEntry(w.id, { type: 'SALARY_PAID', amount: 1500, entry_date: '2026-11-28', payment_mode: 'Momo' })
    ).rejects.toThrow(/Transaction ID/);

    await api.createLedgerEntry(w.id, { type: 'SALARY_PAID', amount: 1500, entry_date: '2026-11-28', payment_mode: 'Cash' });
    await api.createLedgerEntry(w.id, {
      type: 'SALARY_PAID',
      amount: 1500,
      entry_date: '2026-12-01',
      payment_mode: 'Momo',
      transaction_ref: 'TEST-SAL-1',
    });

    const d = await api.getWorker(w.id);
    expect(d.outstanding_debt).toBe(0);
    expect(d.ledger_entries.map((e: any) => e.pay_period)).toEqual(['2026-11', '2026-12']);

    // A salary worker owes nothing, so payments and debts are refused.
    await expect(
      api.createLedgerEntry(w.id, { type: 'PAYMENT', amount: 10, entry_date: '2026-12-01', payment_mode: 'Cash' })
    ).rejects.toThrow(/on salary/);
  });

  test('a debt needs no payment details; a cash payment needs no ID', async () => {
    const { api } = await startDevice();
    const w = await api.createWorker({ name: 'Yaw Test', initial_debt: 1000, expected_weekly_payment: 100, start_date: '2026-11-01' });
    await api.createLedgerEntry(w.id, { type: 'DEBT_ADDED', amount: 600, entry_date: '2026-11-12', note: 'Tyre repair' });
    await api.createLedgerEntry(w.id, { type: 'PAYMENT', amount: 100, entry_date: '2026-11-13', payment_mode: 'Cash' });
    expect((await api.getWorker(w.id)).outstanding_debt).toBe(1500);
    await expect(
      api.createLedgerEntry(w.id, { type: 'SALARY_PAID', amount: 10, entry_date: '2026-12-01', payment_mode: 'Cash' })
    ).rejects.toThrow(/work and pay/);
  });

  test('deleting a worker removes their entries and names everywhere', async () => {
    const { api, db } = await startDevice();
    const w = await api.createWorker({ name: 'Esi Test', initial_debt: 500, expected_weekly_payment: 50, start_date: '2026-11-01' });
    await api.createLedgerEntry(w.id, { amount: 50, entry_date: '2026-11-08', payment_mode: 'Momo', transaction_ref: 'TEST-DEL-1' });
    await api.createWorkerAlias(w.id, 'E TEST');
    await api.deleteWorker(w.id);
    expect(await api.getWorkers()).toEqual([]);
    expect((await db.entries.toArray()).every((e) => e.deleted_at)).toBe(true);
    expect((await db.aliases.toArray()).every((a) => a.deleted_at)).toBe(true);
    // The deleted worker's transaction ID can be used again.
    const v = await api.createWorker({ name: 'Other Test', initial_debt: 500, expected_weekly_payment: 50, start_date: '2026-11-01' });
    await api.createLedgerEntry(v.id, { amount: 50, entry_date: '2026-11-08', payment_mode: 'Momo', transaction_ref: 'TEST-DEL-1' });
  });
});

describe('upgrading a version 1 database', () => {
  test('existing workers become work and pay', async () => {
    vi.resetModules();
    await Dexie.delete('payment-ledger');
    const old = new Dexie('payment-ledger');
    old.version(1).stores({
      workers: 'id, status, created_at',
      aliases: 'id, worker_id',
      entries: 'id, worker_id, transaction_ref, entry_date',
      sms_patterns: 'id, created_at',
      meta: 'key',
    });
    await old.open();
    await old.table('workers').add({ id: 'old-1', name: 'Old Worker', status: 'ACTIVE', created_at: '2026-01-01T00:00:00Z' });
    await old.table('entries').add({ id: 'old-e1', worker_id: 'old-1', type: 'PAYMENT', entry_date: '2026-01-02' });
    old.close();

    const { db } = await import('./db');
    await db.open();
    const w = await db.workers.get('old-1');
    expect(w?.scheme).toBe('WORK_AND_PAY');
    expect(w?.salary_amount).toBeNull();
    expect((await db.entries.get('old-e1'))?.pay_period).toBeNull();
  });
});

describe('undo', () => {
  test('a deleted worker comes back with their entries and names', async () => {
    const { api } = await startDevice();
    const w = await api.createWorker({ name: 'Undo Test', initial_debt: 500, expected_weekly_payment: 50, start_date: '2026-11-01' });
    await api.createLedgerEntry(w.id, { amount: 50, entry_date: '2026-11-08', payment_mode: 'Momo', transaction_ref: 'TEST-UNDO-1' });
    const earlier = await api.createLedgerEntry(w.id, { amount: 20, entry_date: '2026-11-09', payment_mode: 'Cash' });
    await api.deleteLedgerEntry(w.id, (earlier as any).entry?.id ?? (earlier as any).id);
    await api.createWorkerAlias(w.id, 'U TEST');
    await api.deleteWorker(w.id);
    const back = await api.restoreWorker(w.id);
    expect(back.ledger_entries.map((e: any) => e.transaction_ref)).toEqual(['TEST-UNDO-1']);
    expect(back.aliases.map((a: any) => a.alias_name)).toEqual(['U TEST']);
    expect(back.outstanding_debt).toBe(450);
  });

  test('a removed entry comes back', async () => {
    const { api } = await startDevice();
    const w = await api.createWorker({ name: 'Entry Test', initial_debt: 500, expected_weekly_payment: 50, start_date: '2026-11-01' });
    const res: any = await api.createLedgerEntry(w.id, { amount: 50, entry_date: '2026-11-08', payment_mode: 'Cash' });
    const id = res.entry?.id ?? res.id;
    await api.deleteLedgerEntry(w.id, id);
    expect((await api.getWorker(w.id)).outstanding_debt).toBe(500);
    await api.restoreLedgerEntry(w.id, id);
    expect((await api.getWorker(w.id)).outstanding_debt).toBe(450);
  });
});
