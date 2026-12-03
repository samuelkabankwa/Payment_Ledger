// The whole app flow, end to end, on simulated devices: record payments,
// share them, bring them in on another device, edit on both, merge back,
// restore a backup, read an old-server backup, make the Excel report, and
// check what a viewer device may do.
//
// Each "device" is a fresh copy of the app's modules over an in-memory
// browser database (fake-indexeddb). All names and numbers are made up.

import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

// The phone-only plugin is not needed here: this runs as the PC version.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));

// Files the app "downloads" are caught here instead.
const saved: Array<{ blob: Blob; name: string }> = [];
beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => {
      const link = { download: '', click: () => (saved[saved.length - 1].name = link.download), remove() {} };
      return link;
    },
    body: { appendChild() {} },
  });
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    saved.push({ blob: blob as Blob, name: '' });
    return 'blob:test';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const lastSaved = () => saved[saved.length - 1];

type App = Awaited<ReturnType<typeof startDevice>>;

/** A device with an empty app, as after a fresh install. */
async function startDevice(name: string) {
  vi.resetModules();
  const [{ db }, device, { api }, share, safety, exports] = await Promise.all([
    import('./db'),
    import('./device'),
    import('./localApi'),
    import('./share'),
    import('./safety'),
    import('./exports'),
  ]);
  await db.delete();
  await db.open();
  const setUpBefore = await device.isDeviceSetUp();
  const me = await device.updateDevice({ device_name: name, role: 'recorder' });
  return { db, device, api, share, safety, exports, me, setUpBefore };
}

const liveRefs = async (app: App) =>
  (await app.db.entries.toArray())
    .filter((e) => !e.deleted_at)
    .map((e) => e.transaction_ref)
    .sort();

async function openFile(app: App, blob: Blob) {
  return app.share.previewShareFile(blob);
}

describe('the full flow across devices', () => {
  let phoneA: App;
  let shareFromA: Blob;
  let backupFromA: Blob;
  let shareFromB: Blob;
  let kofiId = '';
  let esiId = '';
  let a2Id = '';

  test('device A records workers, payments, a debt and an alias', async () => {
    phoneA = await startDevice("Ama's phone");
    expect(phoneA.setUpBefore).toBe(false);

    const kofi = await phoneA.api.createWorker({
      name: 'Kofi Testdriver',
      phone: '0240000001',
      initial_debt: 5000,
      expected_weekly_payment: 250,
      start_date: '2026-10-05',
    });
    const esi = await phoneA.api.createWorker({
      name: 'Esi Madeup',
      phone: '0240000002',
      initial_debt: 3000,
      expected_weekly_payment: 150,
      start_date: '2026-10-12',
    });
    kofiId = kofi.id;
    esiId = esi.id;

    const pay = (id: string, amount: number, ref: string, day: string) =>
      phoneA.api.createLedgerEntry(id, { amount, entry_date: day, payment_mode: 'Momo', transaction_ref: ref, sender_name: 'TEST SENDER' });
    const a1 = await pay(kofiId, 250, 'A1', '2026-11-02');
    const a2 = await pay(kofiId, 250, 'A2', '2026-11-09');
    await pay(esiId, 150, 'A3', '2026-11-10');
    a2Id = (a2.entry ?? a2).id;
    expect(a1).toBeTruthy();

    await phoneA.api.createLedgerEntry(kofiId, {
      type: 'DEBT_ADDED',
      amount: 400,
      entry_date: '2026-11-05',
      payment_mode: 'Cash',
      transaction_ref: 'DEBT1',
      sender_name: '-',
      note: 'Tyre repair',
    });
    await phoneA.api.createWorkerAlias(kofiId, 'K TESTDRIVER');

    // The same transaction ID twice is refused.
    await expect(pay(esiId, 150, ' a3 ', '2026-11-11')).rejects.toMatchObject({ status: 409 });

    const k = await phoneA.api.getWorker(kofiId);
    expect(k.total_paid).toBe(500);
    expect(k.outstanding_debt).toBe(4900);
  });

  test('device A makes a share file, a backup and the Excel report', async () => {
    await phoneA.share.downloadShareFile();
    shareFromA = lastSaved().blob;
    expect(lastSaved().name).toMatch(/^Ledger \d{4}-\d{2}-\d{2} \d{4}\.pledger$/);
    expect(lastSaved().name).not.toContain('Ama');

    await phoneA.exports.downloadBackup();
    backupFromA = lastSaved().blob;
    const status = await phoneA.safety.getSafetyStatus();
    expect(status.lastCopy?.kind).toBe('backup');
    expect(status.reminder.due).toBe(false);

    await phoneA.exports.downloadLedgerReport();
    expect(lastSaved().name).toMatch(/^Payment Ledger report \d{4}-\d{2}-\d{2}\.xlsx$/);
    const ExcelJS = ((await import('exceljs')) as any).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await lastSaved().blob.arrayBuffer());
    expect(wb.worksheets.map((w: any) => w.name)).toEqual(['About', 'Summary', 'All records', 'Esi Madeup', 'Kofi Testdriver']);
    for (const ws of wb.worksheets) expect(ws.sheetProtection).toBeTruthy();

    const about = wb.getWorksheet('About');
    const value = (label: string) => {
      let found: unknown;
      about.eachRow((row: any) => {
        if (row.getCell(1).value === label) found = row.getCell(2).value;
      });
      return found;
    };
    expect(value('Total paid')).toBe(650);
    expect(value('Still owed')).toBe(8000 + 400 - 650);
    expect(wb.getWorksheet('All records').rowCount).toBe(3 + 4);
  });

  test('device B brings in A\'s share file after seeing the preview', async () => {
    const phoneB = await startDevice("Yaw's phone");
    expect(phoneB.me.device_id).not.toBe(phoneA.me.device_id);

    const { file, plan } = await openFile(phoneB, shareFromA);
    expect(plan.manifest.from.device_name).toBe("Ama's phone");
    expect(plan.summary.workers.added).toBe(2);
    expect(plan.summary.payments.added).toBe(3);
    expect(plan.summary.debts.added).toBe(1);
    expect(plan.summary.aliases.added).toBe(1);
    expect(await phoneB.db.workers.count()).toBe(0); // nothing saved by the preview

    await phoneB.share.importShareFile(file);
    const k = await phoneB.api.getWorker(kofiId);
    expect(k.outstanding_debt).toBe(4900);
    expect(k.aliases.map((a: any) => a.alias_name)).toEqual(['K TESTDRIVER']);

    // B records a new payment and removes one of A's.
    await phoneB.api.createLedgerEntry(kofiId, {
      amount: 250,
      entry_date: '2026-11-16',
      payment_mode: 'Momo',
      transaction_ref: 'B1',
      sender_name: 'TEST SENDER',
    });
    await phoneB.api.deleteLedgerEntry(kofiId, a2Id);
    expect(await liveRefs(phoneB)).toEqual(['A1', 'A3', 'B1', 'DEBT1']);

    await phoneB.share.downloadShareFile();
    shareFromB = lastSaved().blob;

    // As a viewer, B can no longer change records but can still bring files in.
    await phoneB.device.updateDevice({ role: 'viewer' });
    await expect(
      phoneB.api.createLedgerEntry(esiId, {
        amount: 1,
        entry_date: '2026-11-17',
        payment_mode: 'Cash',
        transaction_ref: 'NOPE',
        sender_name: 'X',
      })
    ).rejects.toMatchObject({ status: 403 });
    await expect(phoneB.api.updateWorker(esiId, { notes: 'x' })).rejects.toMatchObject({ status: 403 });
    const again = await openFile(phoneB, shareFromA);
    expect(again.plan.report.nothing_new).toBe(true);
    expect((await phoneB.safety.getSafetyStatus()).reminder.due).toBe(false);
  });

  test('A\'s replacement phone restores the backup, edits, then merges B\'s changes', async () => {
    const phoneA2 = await startDevice("Ama's new phone");

    const restore = await openFile(phoneA2, backupFromA);
    expect(restore.plan.summary.workers.added).toBe(2);
    await phoneA2.share.importShareFile(restore.file);
    expect(await liveRefs(phoneA2)).toEqual(['A1', 'A2', 'A3', 'DEBT1']);

    // An edit made here after B's share file was made.
    await phoneA2.api.updateWorker(kofiId, { notes: 'Edited on the new phone' });

    const fromB = await openFile(phoneA2, shareFromB);
    expect(fromB.plan.manifest.from.device_name).toBe("Yaw's phone");
    expect(fromB.plan.summary.payments).toMatchObject({ added: 1, deleted: 1 });
    expect(fromB.plan.summary.kept_local).toBeGreaterThanOrEqual(1);
    await phoneA2.share.importShareFile(fromB.file);

    expect(await liveRefs(phoneA2)).toEqual(['A1', 'A3', 'B1', 'DEBT1']);
    const k = await phoneA2.api.getWorker(kofiId);
    expect(k.notes).toBe('Edited on the new phone');
    expect(k.total_paid).toBe(500);
    expect(k.outstanding_debt).toBe(4900);

    // The same file again changes nothing, and history records the import.
    expect((await openFile(phoneA2, shareFromB)).plan.report.nothing_new).toBe(true);
    const history = await phoneA2.db.getMeta<any[]>('import_history');
    expect(history?.[0]).toMatchObject({ from_device_name: "Yaw's phone" });
  });

  test('an old-server backup comes in once, and damaged or foreign files are refused', async () => {
    const phone = await startDevice('Office PC');
    const oldBackup = {
      backup_version: '1.0.0',
      exported_at: '2026-12-03T06:04:00.000Z',
      data: {
        workers: [
          {
            id: 'cw1',
            name: 'Kwame Testman',
            phone: null,
            occupation: 'Driver',
            initial_debt: '2000.00',
            expected_weekly_payment: '100.00',
            start_date: '2026-09-01T00:00:00.000Z',
            expected_end_date: '2027-01-01T00:00:00.000Z',
            status: 'ACTIVE',
            created_at: '2026-09-01T10:00:00.000Z',
          },
        ],
        aliases: [],
        ledger_entries: [
          {
            id: 'ce1',
            worker_id: 'cw1',
            payment_mode_id: 'pm1',
            type: 'PAYMENT',
            amount: '100.00',
            entry_date: '2026-09-08T00:00:00.000Z',
            transaction_ref: 'OLD1',
            sender_name: 'K',
            source: 'MANUAL',
            created_at: '2026-09-08T10:00:00.000Z',
          },
        ],
        payment_modes: [{ id: 'pm1', name: 'Momo' }],
        sms_patterns: [],
      },
    };
    const oldFile = new Blob([JSON.stringify(oldBackup)], { type: 'application/json' });

    const first = await openFile(phone, oldFile);
    expect(first.plan.manifest.from.device_name).toBe('Old Payment Ledger server');
    await phone.share.importShareFile(first.file);
    expect((await phone.api.getWorker('cw1')).outstanding_debt).toBe(1900);
    expect((await openFile(phone, oldFile)).plan.report.nothing_new).toBe(true);

    // A share file changed after it was made.
    const { unzipSync, zipSync, strFromU8, strToU8 } = await import('../../../core/node_modules/fflate/esm/index.mjs');
    const parts = unzipSync(new Uint8Array(await shareFromA.arrayBuffer()));
    parts['ledger.json'] = strToU8(strFromU8(parts['ledger.json']).replace('"amount":250', '"amount":2500'));
    await expect(openFile(phone, new Blob([zipSync(parts)]))).rejects.toMatchObject({ code: 'DAMAGED' });

    await expect(openFile(phone, new Blob(['not a ledger file']))).rejects.toMatchObject({ code: 'NOT_OUR_FILE' });
    await expect(openFile(phone, new Blob([JSON.stringify({ hello: 1 })]))).rejects.toMatchObject({ code: 'NOT_OUR_FILE' });
  });
});
