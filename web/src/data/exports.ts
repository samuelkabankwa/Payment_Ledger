// Excel reports and the backup file, made on the device.
//
// The three reports keep the old server's layout (api/src/services/
// excel.service.ts). Files are downloaded in the browser; on the phone they
// go through the Android share sheet.

import type ExcelJSType from 'exceljs';
import {
  SCHEMA_VERSION,
  attachPaymentNumbersAndRunningBalance,
  computeWeeklyPaceAndConsistency,
  live,
  type EntryRecord,
  type LedgerData,
  type WorkerRecord,
} from '@ledger/core';
import { db } from './db';
import { getDevice } from './device';
import { isNativeApp, shareFromApp } from '../native/sharedFiles';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MONEY = '"GHS "#,##0.00';
const today = () => new Date().toISOString().slice(0, 10);

/** Loaded only when a report is made, to keep the app quick to open. */
async function excel(): Promise<typeof ExcelJSType> {
  const mod: any = await import('exceljs');
  return mod.default ?? mod;
}

/** A calendar date shown in the user's own format, without time-zone shifts. */
function showDay(day: string): string {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString();
}

/** Downloads the file on a PC; on the phone, opens the share sheet. */
export async function saveFile(blob: Blob, filename: string): Promise<void> {
  if (isNativeApp) return shareFromApp(blob, filename);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function saveWorkbook(wb: ExcelJSType.Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  await saveFile(new Blob([buffer], { type: XLSX_TYPE }), filename);
}

function entriesByWorker(data: LedgerData) {
  const map = new Map<string, EntryRecord[]>();
  for (const e of live(data.entries)) map.set(e.worker_id, [...(map.get(e.worker_id) ?? []), e]);
  return (id: string) => map.get(id) ?? [];
}

const thinBorder = (argb: string) => ({
  top: { style: 'thin' as const, color: { argb } },
  bottom: { style: 'thin' as const, color: { argb } },
  left: { style: 'thin' as const, color: { argb } },
  right: { style: 'thin' as const, color: { argb } },
});

// ------------------------------------------------------------ worker statement

export async function downloadWorkerStatement(workerId: string) {
  const data = await db.snapshot();
  const worker = live(data.workers).find((w) => w.id === workerId);
  if (!worker) throw new Error('Worker not found');
  const entries = entriesByWorker(data)(worker.id);
  const metrics = computeWeeklyPaceAndConsistency(worker, entries);
  const numbered = attachPaymentNumbersAndRunningBalance(worker.initial_debt, entries);

  const ExcelJS = await excel();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Worker Debt Ledger';
  workbook.created = new Date();

  const sheetName = (worker.name || 'Statement').replace(/[*?:/\\[\]]/g, '').slice(0, 30);
  const ws = workbook.addWorksheet(sheetName, { views: [{ showGridLines: true }] });

  ws.mergeCells('A1:H1');
  const title = ws.getCell('A1');
  title.value = 'WORKER DEBT STATEMENT & PAYMENT LEDGER';
  title.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  title.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 32;

  ws.addRow([]);
  const summaryRows = [
    ['Worker Name:', worker.name, '', 'Status:', worker.status],
    ['Occupation:', worker.occupation, '', 'Car Type:', worker.car_type || 'N/A'],
    ['Phone:', worker.phone || 'N/A', '', 'Number Plate:', worker.number_plate || 'N/A'],
    ['Start Date:', showDay(worker.start_date), '', 'Expected End Date:', showDay(worker.expected_end_date)],
    [
      'Initial Debt:',
      Number(worker.initial_debt),
      '',
      'Projected End Date:',
      metrics.projected_end_date ? new Date(metrics.projected_end_date).toLocaleDateString() : 'N/A',
    ],
    ['Total Paid:', metrics.total_paid, '', 'Weekly Expected Target:', Number(worker.expected_weekly_payment)],
    [
      'Outstanding Debt:',
      metrics.outstanding_debt,
      '',
      'Pace / Consistency:',
      metrics.too_early
        ? 'Too early to calculate'
        : `${metrics.pace_pct ?? 0}% Pace | ${metrics.consistency_pct ?? 0}% Consistency`,
    ],
  ];
  for (const r of summaryRows) {
    const row = ws.addRow(r);
    row.getCell(1).font = { bold: true, color: { argb: 'FF475569' } };
    row.getCell(2).font = { bold: true };
    row.getCell(4).font = { bold: true, color: { argb: 'FF475569' } };
    row.getCell(5).font = { bold: true };
  }
  for (const ref of ['B7', 'B8', 'B9', 'E8']) ws.getCell(ref).numFmt = MONEY;
  ws.getCell('A9').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  ws.getCell('B9').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
  ws.getCell('B9').font = { bold: true, color: { argb: 'FFDC2626' } };

  ws.addRow([]);
  const header = ws.addRow(['Payment #', 'Date', 'Type', 'Amount', 'Running Balance', 'Transaction Ref', 'Sender / Alias', 'Notes']);
  header.height = 24;
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };
  });

  numbered.forEach((entry, i) => {
    const isPayment = entry.type === 'PAYMENT';
    const row = ws.addRow([
      entry.payment_number ? `#${entry.payment_number}` : '-',
      showDay(entry.entry_date),
      entry.type,
      Number(entry.amount),
      entry.running_balance,
      entry.transaction_ref || '-',
      entry.sender_name || '-',
      entry.note || '-',
    ]);
    row.height = 20;
    row.getCell(4).numFmt = MONEY;
    row.getCell(5).numFmt = MONEY;
    for (const c of [1, 2, 3]) row.getCell(c).alignment = { horizontal: 'center' };
    for (const c of [4, 5]) row.getCell(c).alignment = { horizontal: 'right' };
    row.getCell(3).font = { bold: true, color: { argb: isPayment ? 'FF16A34A' : 'FFDC2626' } };
    if (i % 2 === 1) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      });
    }
    row.eachCell((cell) => {
      cell.border = thinBorder('FFE2E8F0');
    });
  });

  ws.columns = [14, 14, 16, 18, 20, 24, 26, 32].map((width) => ({ width }));

  const safeName = worker.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'worker';
  await saveWorkbook(workbook, `statement_${safeName}_${today()}.xlsx`);
}

// --------------------------------------------------------- all workers summary

export async function downloadAllWorkersSummary() {
  const data = await db.snapshot();
  const entriesOf = entriesByWorker(data);
  const workers = live(data.workers).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));

  const ExcelJS = await excel();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Worker Debt Ledger';
  const ws = workbook.addWorksheet('All Workers Summary', { views: [{ showGridLines: true }] });

  ws.mergeCells('A1:J1');
  const title = ws.getCell('A1');
  title.value = 'ALL WORKERS DEBT & PACE SUMMARY';
  title.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  title.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 30;

  const header = ws.addRow([
    'Worker Name',
    'Occupation',
    'Car Type',
    'Plate Number',
    'Initial Debt',
    'Total Paid',
    'Outstanding Debt',
    'Pace %',
    'Consistency %',
    'Status',
  ]);
  header.height = 24;
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  let totalInitial = 0, totalPaid = 0, totalOutstanding = 0;
  workers.forEach((w: WorkerRecord, idx) => {
    const m = computeWeeklyPaceAndConsistency(w, entriesOf(w.id));
    totalInitial += m.initial_debt;
    totalPaid += m.total_paid;
    totalOutstanding += m.outstanding_debt;

    const row = ws.addRow([
      w.name,
      w.occupation,
      w.car_type || '-',
      w.number_plate || '-',
      m.initial_debt,
      m.total_paid,
      m.outstanding_debt,
      m.too_early ? 'Too early' : `${m.pace_pct ?? 0}%`,
      m.too_early ? 'Too early' : `${m.consistency_pct ?? 0}%`,
      w.status,
    ]);
    row.height = 20;
    for (const c of [5, 6, 7]) row.getCell(c).numFmt = MONEY;
    for (const c of [8, 9, 10]) row.getCell(c).alignment = { horizontal: 'center' };
    if (w.status === 'ACTIVE') row.getCell(10).font = { bold: true, color: { argb: 'FF16A34A' } };
    else if (w.status === 'CLEARED') row.getCell(10).font = { bold: true, color: { argb: 'FF2563EB' } };
    if (idx % 2 === 1) {
      row.eachCell((c) => {
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      });
    }
    row.eachCell((c) => {
      c.border = thinBorder('FFE2E8F0');
    });
  });

  const totals = ws.addRow(['TOTALS', '', '', '', totalInitial, totalPaid, totalOutstanding, '', '', '']);
  totals.height = 24;
  totals.eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.border = {
      top: { style: 'medium', color: { argb: 'FF475569' } },
      bottom: { style: 'double', color: { argb: 'FF475569' } },
    };
  });
  for (const c of [5, 6, 7]) totals.getCell(c).numFmt = MONEY;

  ws.columns = [24, 16, 16, 16, 18, 18, 20, 14, 16, 14].map((width) => ({ width }));
  await saveWorkbook(workbook, `all_workers_summary_${today()}.xlsx`);
}

// ------------------------------------------------- all records, by date

export async function downloadAllRecords() {
  const data = await db.snapshot();
  const entriesOf = entriesByWorker(data);
  const workers = live(data.workers);

  const rows: Array<{
    day: string;
    worker_name: string;
    car_type: string | null;
    number_plate: string | null;
    type: string;
    amount: number;
    running_balance: number;
    transaction_ref: string | null;
    sender_name: string | null;
    note: string | null;
  }> = [];
  for (const w of workers) {
    for (const e of attachPaymentNumbersAndRunningBalance(w.initial_debt, entriesOf(w.id))) {
      rows.push({
        day: e.entry_date,
        worker_name: w.name,
        car_type: w.car_type,
        number_plate: w.number_plate,
        type: e.type,
        amount: Number(e.amount),
        running_balance: e.running_balance,
        transaction_ref: e.transaction_ref || null,
        sender_name: e.sender_name || null,
        note: e.note || null,
      });
    }
  }
  rows.sort((a, b) => a.day.localeCompare(b.day) || a.worker_name.localeCompare(b.worker_name));

  const ExcelJS = await excel();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Worker Debt Ledger';
  workbook.created = new Date();
  const ws = workbook.addWorksheet('All Records – Chronological', { views: [{ showGridLines: true }] });

  ws.mergeCells('A1:J1');
  const title = ws.getCell('A1');
  title.value = `ALL DRIVER RECORDS – CHRONOLOGICAL  (${rows.length} entries across ${workers.length} drivers)`;
  title.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  title.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 30;

  const header = ws.addRow([
    'Date',
    'Driver Name',
    'Car Type',
    'Plate No.',
    'Entry Type',
    'Amount',
    'Driver Balance After',
    'Transaction Ref',
    'Sender / Alias',
    'Notes',
  ]);
  header.height = 24;
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };
  });

  rows.forEach((e, i) => {
    const row = ws.addRow([
      showDay(e.day),
      e.worker_name,
      e.car_type || '-',
      e.number_plate || '-',
      e.type,
      e.amount,
      e.running_balance,
      e.transaction_ref || '-',
      e.sender_name || '-',
      e.note || '-',
    ]);
    row.height = 20;
    for (const c of [1, 3, 4, 5]) row.getCell(c).alignment = { horizontal: 'center' };
    for (const c of [6, 7]) {
      row.getCell(c).alignment = { horizontal: 'right' };
      row.getCell(c).numFmt = MONEY;
    }
    row.getCell(5).font = { bold: true, color: { argb: e.type === 'PAYMENT' ? 'FF16A34A' : 'FFDC2626' } };
    if (i % 2 === 1) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      });
    }
    row.eachCell((cell) => {
      cell.border = thinBorder('FFE2E8F0');
    });
  });

  ws.columns = [14, 24, 16, 16, 16, 18, 22, 24, 26, 32].map((width) => ({ width }));
  ws.views = [{ state: 'frozen', ySplit: 2 }];
  await saveWorkbook(workbook, `all_records_chronological_${today()}.xlsx`);
}

// ---------------------------------------------------------------- backup

/**
 * Everything on this device, including deleted records, as one JSON file.
 * A safety copy until the share file (Phase 5) exists.
 */
export async function buildBackup() {
  const device = await getDevice();
  return {
    format: 'payment-ledger-backup',
    schema_version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    device: { device_id: device.device_id, device_name: device.device_name },
    data: await db.snapshot(),
  };
}

export async function downloadBackup() {
  const backup = await buildBackup();
  await saveFile(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), `payment_ledger_backup_${today()}.json`);
}
