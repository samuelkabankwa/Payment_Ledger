// Excel reports and the backup file, made on the device.
//
// The report is a copy for reading, printing and sending to people without
// the app. It is never read back in: records move between devices only
// through share files. Every sheet says so and is locked against accidental
// edits (anyone can unlock it in Excel; there is no password).
//
// Files are downloaded in the browser; on the phone they go through the
// Android share sheet.

import type ExcelJSType from 'exceljs';
import {
  BACKUP_FORMAT,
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
import { recordCopy } from './safety';

type Workbook = ExcelJSType.Workbook;
type Worksheet = ExcelJSType.Worksheet;
type Row = ExcelJSType.Row;

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MONEY = '"GHS "#,##0.00';
const DATE = 'dd mmm yyyy';
const PERCENT = '0.0"%"';

const DARK = 'FF0F172A';
const HEADER = 'FF334155';
const LABEL = 'FF475569';
const STRIPE = 'FFF8FAFC';
const LINE = 'FFE2E8F0';
const GREEN = 'FF16A34A';
const RED = 'FFDC2626';
const BLUE = 'FF2563EB';
const NOTICE_FILL = 'FFFEF3C7';
const NOTICE_TEXT = 'FF92400E';

const READ_ONLY_NOTICE =
  'READ ONLY: changes made in this spreadsheet are not brought back into the app. ' +
  'To send records to another phone, use Share in the Payment Ledger app.';

const TYPE_LABEL: Record<string, string> = { PAYMENT: 'Payment', DEBT_ADDED: 'Debt added' };
const STATUS_LABEL: Record<string, string> = { ACTIVE: 'Active', CLEARED: 'Cleared', INACTIVE: 'Inactive' };

/** Loaded only when a report is made, to keep the app quick to open. */
async function excel(): Promise<typeof ExcelJSType> {
  const mod: any = await import('exceljs');
  return mod.default ?? mod;
}

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * A calendar day ("YYYY-MM-DD" or a Date) as an Excel date. Built at UTC
 * midnight so it shows the same day in every time zone.
 */
function excelDay(day: string | Date | null | undefined): Date | null {
  if (!day) return null;
  const text = day instanceof Date ? localDay(day) : day.slice(0, 10);
  const [y, m, d] = text.split('-').map(Number);
  return y && m && d ? new Date(Date.UTC(y, m - 1, d)) : null;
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

async function saveWorkbook(wb: Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  await saveFile(new Blob([buffer], { type: XLSX_TYPE }), filename);
}

/** File names people can recognise; no characters phones or Windows reject. */
function fileSafe(text: string): string {
  return text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 40) || 'report';
}

function entriesByWorker(data: LedgerData) {
  const map = new Map<string, EntryRecord[]>();
  for (const e of live(data.entries)) map.set(e.worker_id, [...(map.get(e.worker_id) ?? []), e]);
  return (id: string) => map.get(id) ?? [];
}

const byName = (a: WorkerRecord, b: WorkerRecord) => a.name.localeCompare(b.name);

// ------------------------------------------------------------- sheet helpers

function newWorkbook(ExcelJS: typeof ExcelJSType): Workbook {
  const wb = new ExcelJS.Workbook();
  // No device name here: file details travel with the file.
  wb.creator = 'Payment Ledger';
  wb.created = new Date();
  wb.title = 'Payment Ledger report';
  wb.description = READ_ONLY_NOTICE;
  return wb;
}

/** Excel sheet names: at most 31 characters, some characters banned, unique. */
function sheetNamer(reserved: string[]) {
  const used = new Set(reserved.map((n) => n.toLowerCase()));
  return (wanted: string) => {
    const base = wanted.replace(/[*?:/\\[\]']/g, '').trim().slice(0, 26) || 'Worker';
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} (${i})`;
    used.add(name.toLowerCase());
    return name;
  };
}

/** Title across the top, then the read-only notice under it. */
function addHeading(ws: Worksheet, title: string, width: number) {
  const last = String.fromCharCode(64 + width);
  ws.mergeCells(`A1:${last}1`);
  const t = ws.getCell('A1');
  t.value = title;
  t.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: DARK } };
  t.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  ws.mergeCells(`A2:${last}2`);
  const n = ws.getCell('A2');
  n.value = READ_ONLY_NOTICE;
  n.font = { size: 9, bold: true, color: { argb: NOTICE_TEXT } };
  n.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NOTICE_FILL } };
  n.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
  ws.getRow(2).height = 30;
}

function styleHeaderRow(row: Row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
}

function styleDataRow(row: Row, index: number) {
  row.eachCell({ includeEmpty: true }, (cell) => {
    if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } };
    cell.border = { bottom: { style: 'thin', color: { argb: LINE } } };
  });
}

function setFormats(row: Row, formats: Record<number, string>) {
  for (const [col, fmt] of Object.entries(formats)) row.getCell(Number(col)).numFmt = fmt;
}

/** Locked against accidental typing; sorting and filtering still work. No password. */
async function lock(ws: Worksheet) {
  await ws.protect('', {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatColumns: true,
    formatRows: true,
    sort: true,
    autoFilter: true,
  });
}

/** A label/value pair, as used on the About sheet and worker statements. */
function addPair(ws: Worksheet, label: string, value: ExcelJSType.CellValue, fmt?: string): Row {
  const row = ws.addRow([label, value ?? '-']);
  row.getCell(1).font = { bold: true, color: { argb: LABEL } };
  row.getCell(2).font = { bold: true };
  row.getCell(2).alignment = { horizontal: 'left' };
  if (fmt) row.getCell(2).numFmt = fmt;
  return row;
}

type Metrics = ReturnType<typeof computeWeeklyPaceAndConsistency>;

const paceValue = (m: Metrics, pct: number | null) => (m.too_early ? 'Too early' : (pct ?? 0));

// ---------------------------------------------------------------- the sheets

function addAboutSheet(
  wb: Workbook,
  deviceName: string,
  data: LedgerData,
  metricsOf: (w: WorkerRecord) => Metrics,
  sheets: Array<[string, string]>
) {
  const ws = wb.addWorksheet('About', { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 26 }, { width: 58 }];
  addHeading(ws, 'Payment Ledger report', 2);

  ws.addRow([]);
  const now = new Date();
  addPair(ws, 'Made on', deviceName);
  addPair(ws, 'Made at', now.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));

  const workers = live(data.workers);
  const entries = live(data.entries);
  let initial = 0, added = 0, paid = 0, outstanding = 0;
  for (const w of workers) {
    const m = metricsOf(w);
    initial += m.initial_debt;
    added += m.total_debt_added;
    paid += m.total_paid;
    outstanding += m.outstanding_debt;
  }
  const count = (s: string) => workers.filter((w) => w.status === s).length;

  ws.addRow([]);
  addPair(
    ws,
    'Workers',
    `${workers.length} (${count('ACTIVE')} active, ${count('CLEARED')} cleared, ${count('INACTIVE')} inactive)`
  );
  addPair(ws, 'Payments recorded', entries.filter((e) => e.type === 'PAYMENT').length);
  addPair(ws, 'Starting debt', initial, MONEY);
  addPair(ws, 'Debt added later', added, MONEY);
  addPair(ws, 'Total paid', paid, MONEY).getCell(2).font = { bold: true, color: { argb: GREEN } };
  addPair(ws, 'Still owed', outstanding, MONEY).getCell(2).font = { bold: true, color: { argb: RED } };

  ws.addRow([]);
  const h = ws.addRow(['Sheets in this file']);
  h.getCell(1).font = { bold: true, size: 12 };
  for (const [name, about] of sheets) {
    const row = ws.addRow([name, about]);
    row.getCell(1).font = { bold: true };
    row.getCell(2).alignment = { wrapText: true };
  }
  return ws;
}

function addSummarySheet(wb: Workbook, workers: WorkerRecord[], metricsOf: (w: WorkerRecord) => Metrics) {
  const ws = wb.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 3, xSplit: 1 }] });
  const cols = ['Worker', 'Status', 'Phone', 'Car', 'Plate', 'Weekly target', 'Starting debt', 'Debt added', 'Total paid', 'Still owed', 'Pace %', 'Consistency %', 'Last payment (days ago)'];
  ws.columns = [24, 11, 15, 14, 13, 14, 15, 14, 15, 15, 10, 13, 13].map((width) => ({ width }));
  addHeading(ws, 'Summary: one line per worker', cols.length);
  styleHeaderRow(ws.addRow(cols));

  const totals = { initial: 0, added: 0, paid: 0, owed: 0 };
  workers.forEach((w, i) => {
    const m = metricsOf(w);
    totals.initial += m.initial_debt;
    totals.added += m.total_debt_added;
    totals.paid += m.total_paid;
    totals.owed += m.outstanding_debt;
    const row = ws.addRow([
      w.name,
      STATUS_LABEL[w.status] ?? w.status,
      w.phone || '-',
      w.car_type || '-',
      w.number_plate || '-',
      w.expected_weekly_payment,
      m.initial_debt,
      m.total_debt_added,
      m.total_paid,
      m.outstanding_debt,
      paceValue(m, m.pace_pct),
      paceValue(m, m.consistency_pct),
      m.days_since_last_payment ?? 'No payments',
    ]);
    setFormats(row, { 6: MONEY, 7: MONEY, 8: MONEY, 9: MONEY, 10: MONEY, 11: PERCENT, 12: PERCENT });
    row.getCell(1).font = { bold: true };
    const statusColor = w.status === 'ACTIVE' ? GREEN : w.status === 'CLEARED' ? BLUE : LABEL;
    row.getCell(2).font = { bold: true, color: { argb: statusColor } };
    if (m.is_behind_schedule) row.getCell(11).font = { bold: true, color: { argb: RED } };
    for (const c of [11, 12, 13]) row.getCell(c).alignment = { horizontal: 'center' };
    styleDataRow(row, i);
  });

  const t = ws.addRow(['TOTAL', '', '', '', '', '', totals.initial, totals.added, totals.paid, totals.owed]);
  setFormats(t, { 7: MONEY, 8: MONEY, 9: MONEY, 10: MONEY });
  t.eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LINE } };
    c.border = { top: { style: 'medium', color: { argb: LABEL } } };
  });

  if (workers.length) ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + workers.length, column: cols.length } };
  return ws;
}

function addAllRecordsSheet(wb: Workbook, workers: WorkerRecord[], entriesOf: (id: string) => EntryRecord[]) {
  const rows = workers.flatMap((w) =>
    attachPaymentNumbersAndRunningBalance(w.initial_debt, entriesOf(w.id)).map((e) => ({ w, e }))
  );
  rows.sort((a, b) => a.e.entry_date.localeCompare(b.e.entry_date) || a.w.name.localeCompare(b.w.name));

  const ws = wb.addWorksheet('All records', { views: [{ state: 'frozen', ySplit: 3 }] });
  const cols = ['Date', 'Worker', 'Type', 'Amount', 'Worker still owes', 'How paid', 'Transaction ID', 'Sent by', 'Note'];
  ws.columns = [13, 24, 12, 14, 16, 12, 20, 24, 30].map((width) => ({ width }));
  addHeading(ws, `All records by date (${rows.length})`, cols.length);
  styleHeaderRow(ws.addRow(cols));

  rows.forEach(({ w, e }, i) => {
    const row = ws.addRow([
      excelDay(e.entry_date),
      w.name,
      TYPE_LABEL[e.type] ?? e.type,
      e.amount,
      e.running_balance,
      e.payment_mode || '-',
      e.transaction_ref || '-',
      e.sender_name || '-',
      e.note || '',
    ]);
    setFormats(row, { 1: DATE, 4: MONEY, 5: MONEY });
    row.getCell(3).font = { bold: true, color: { argb: e.type === 'PAYMENT' ? GREEN : RED } };
    row.getCell(9).alignment = { wrapText: true };
    styleDataRow(row, i);
  });

  if (rows.length) ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + rows.length, column: cols.length } };
  return ws;
}

function addWorkerSheet(wb: Workbook, sheetName: string, w: WorkerRecord, entries: EntryRecord[], m: Metrics) {
  const ws = wb.addWorksheet(sheetName);
  const cols = ['#', 'Date', 'Type', 'Amount', 'Still owes', 'How paid', 'Transaction ID', 'Sent by', 'Note'];
  ws.columns = [22, 16, 12, 14, 15, 12, 20, 24, 30].map((width) => ({ width }));
  addHeading(ws, `Statement: ${w.name}`, cols.length);

  ws.addRow([]);
  addPair(ws, 'Status', STATUS_LABEL[w.status] ?? w.status);
  addPair(ws, 'Phone', w.phone || '-');
  addPair(ws, 'Work', w.occupation || '-');
  addPair(ws, 'Car', [w.car_type, w.number_plate].filter(Boolean).join(', ') || '-');
  addPair(ws, 'Started', excelDay(w.start_date), DATE);
  addPair(ws, 'Expected to finish', excelDay(w.expected_end_date), DATE);
  addPair(ws, 'Finish at current pace', excelDay(m.projected_end_date as string | Date), DATE);
  addPair(ws, 'Weekly target', w.expected_weekly_payment, MONEY);
  addPair(ws, 'Starting debt', m.initial_debt, MONEY);
  if (m.total_debt_added) addPair(ws, 'Debt added later', m.total_debt_added, MONEY);
  addPair(ws, 'Total paid', m.total_paid, MONEY).getCell(2).font = { bold: true, color: { argb: GREEN } };
  addPair(ws, 'Still owed', m.outstanding_debt, MONEY).getCell(2).font = { bold: true, color: { argb: RED } };
  addPair(ws, 'Pace', paceValue(m, m.pace_pct), m.too_early ? undefined : PERCENT);
  addPair(ws, 'Consistency', paceValue(m, m.consistency_pct), m.too_early ? undefined : PERCENT);
  if (w.notes) addPair(ws, 'Notes', w.notes).getCell(2).alignment = { wrapText: true };

  ws.addRow([]);
  const headerRow = ws.addRow(cols);
  styleHeaderRow(headerRow);

  const numbered = attachPaymentNumbersAndRunningBalance(w.initial_debt, entries);
  numbered.forEach((e, i) => {
    const row = ws.addRow([
      e.payment_number ? `Payment ${e.payment_number}` : '-',
      excelDay(e.entry_date),
      TYPE_LABEL[e.type] ?? e.type,
      e.amount,
      e.running_balance,
      e.payment_mode || '-',
      e.transaction_ref || '-',
      e.sender_name || '-',
      e.note || '',
    ]);
    setFormats(row, { 2: DATE, 4: MONEY, 5: MONEY });
    row.getCell(3).font = { bold: true, color: { argb: e.type === 'PAYMENT' ? GREEN : RED } };
    row.getCell(9).alignment = { wrapText: true };
    styleDataRow(row, i);
  });
  if (!numbered.length) ws.addRow(['No payments recorded yet.']);
  return ws;
}

// ---------------------------------------------------------------- reports

async function prepare() {
  const [data, device, ExcelJS] = await Promise.all([db.snapshot(), getDevice(), excel()]);
  const entriesOf = entriesByWorker(data);
  const cache = new Map<string, Metrics>();
  const metricsOf = (w: WorkerRecord) => {
    if (!cache.has(w.id)) cache.set(w.id, computeWeeklyPaceAndConsistency(w, entriesOf(w.id)));
    return cache.get(w.id)!;
  };
  return { data, device, ExcelJS, entriesOf, metricsOf };
}

/**
 * The full report: About, Summary, All records, then one statement sheet per
 * worker (A to Z).
 */
export async function downloadLedgerReport() {
  const { data, device, ExcelJS, entriesOf, metricsOf } = await prepare();
  const workers = live(data.workers).sort(byName);
  const wb = newWorkbook(ExcelJS);

  const sheets: Array<[string, string]> = [
    ['Summary', 'One line per worker: what they owe, what they have paid, and how they are keeping up.'],
    ['All records', 'Every payment and added debt, by date. Use the arrows in the top row to sort or filter.'],
    ['One sheet per worker', 'Each worker\'s details and full payment history, named after the worker.'],
  ];
  const sheetsToLock = [
    addAboutSheet(wb, device.device_name, data, metricsOf, sheets),
    addSummarySheet(wb, workers, metricsOf),
    addAllRecordsSheet(wb, workers, entriesOf),
  ];
  const nameFor = sheetNamer(['About', 'Summary', 'All records']);
  for (const w of workers) {
    sheetsToLock.push(addWorkerSheet(wb, nameFor(w.name), w, entriesOf(w.id), metricsOf(w)));
  }
  for (const ws of sheetsToLock) await lock(ws);

  await saveWorkbook(wb, `Payment Ledger report ${localDay()}.xlsx`);
}

/** One worker's statement, with the read-only notice. */
export async function downloadWorkerStatement(workerId: string) {
  const { data, ExcelJS, entriesOf, metricsOf } = await prepare();
  const worker = live(data.workers).find((w) => w.id === workerId);
  if (!worker) throw new Error('Worker not found');

  const wb = newWorkbook(ExcelJS);
  const ws = addWorkerSheet(wb, sheetNamer([])(worker.name), worker, entriesOf(worker.id), metricsOf(worker));
  await lock(ws);
  await saveWorkbook(wb, `Statement - ${fileSafe(worker.name)} - ${localDay()}.xlsx`);
}

// ---------------------------------------------------------------- backup

/**
 * Everything on this device, including deleted records, as one JSON file.
 * A safety copy alongside share files.
 */
export async function buildBackup() {
  const device = await getDevice();
  return {
    format: BACKUP_FORMAT,
    schema_version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    device: { device_id: device.device_id, device_name: device.device_name },
    data: await db.snapshot(),
  };
}

export async function downloadBackup() {
  const backup = await buildBackup();
  await saveFile(
    new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
    `payment_ledger_backup_${localDay()}.json`
  );
  await recordCopy('backup');
}
