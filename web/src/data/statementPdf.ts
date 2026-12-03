// A worker's statement as a PDF, to send to the worker or print.
// Loaded only when a PDF is made.

import { jsPDF } from 'jspdf';
import { attachPaymentNumbersAndRunningBalance, live, periodStatement, type LedgerData, type WorkerRecord } from '@ledger/core';

const BRAND: [number, number, number] = [36, 82, 163];
const TEXT: [number, number, number] = [21, 23, 26];
const MUTED: [number, number, number] = [92, 97, 105];
const LINE: [number, number, number] = [226, 228, 232];
const GREEN: [number, number, number] = [31, 76, 156];
const RED: [number, number, number] = [163, 71, 15];
const TEAL: [number, number, number] = [15, 110, 94];

const money = (n: number) => n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const month = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const MODE: Record<string, string> = { Momo: 'MoMo', 'Bank Transfer': 'Bank', Cash: 'Cash' };

export async function statementPdf(data: LedgerData, w: WorkerRecord, period?: { from: string; to: string }): Promise<Blob> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210;
  const M = 16;
  let y = 0;
  const salary = w.scheme === 'SALARY';

  const color = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2]);
  const font = (size: number, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
  };

  // Header band
  doc.setFillColor(BRAND[0], BRAND[1], BRAND[2]);
  doc.rect(0, 0, W, 30, 'F');
  color([255, 255, 255]);
  font(18, true);
  doc.text('Statement', M, 15);
  font(10);
  doc.text('Payment Ledger', M, 22);
  doc.text(`Made ${day(new Date().toISOString().slice(0, 10))}`, W - M, 22, { align: 'right' });
  y = 42;

  // Worker
  color(TEXT);
  font(15, true);
  doc.text(w.name, M, y);
  y += 6;
  color(MUTED);
  font(10);
  const line = [w.occupation, w.number_plate, w.car_type].filter(Boolean).join(' · ');
  if (line) {
    doc.text(line, M, y);
    y += 5;
  }
  doc.text(`${salary ? 'Salary' : 'Work and pay'} · started ${day(w.start_date)}`, M, y);
  y += 5;
  doc.text(period ? `Period: ${day(period.from)} to ${day(period.to)}` : 'All records', M, y);
  y += 9;

  // Summary box
  const st = period ? periodStatement(data, w.id, period.from, period.to) : null;
  const entries = live(data.entries).filter((e) => e.worker_id === w.id);
  const summary: Array<[string, string, [number, number, number]?]> = [];
  if (salary) {
    const paid = entries.filter((e) => e.type === 'SALARY_PAID' && (!period || (e.entry_date >= period.from && e.entry_date <= period.to)));
    summary.push(['Salary', `GHS ${money(w.salary_amount ?? 0)} ${w.salary_frequency === 'WEEKLY' ? 'a week' : 'a month'}`]);
    summary.push([`Salary paid (${paid.length})`, `GHS ${money(paid.reduce((t, e) => t + e.amount, 0))}`, TEAL]);
  } else if (st) {
    summary.push(['Owed at the start', `GHS ${money(st.opening_balance)}`]);
    summary.push([`Payments (${st.payments.count})`, `- GHS ${money(st.payments.total)}`, GREEN]);
    summary.push([`Debts added (${st.debts.count})`, `+ GHS ${money(st.debts.total)}`, RED]);
    summary.push(['Owed at the end', `GHS ${money(st.closing_balance)}`]);
  } else {
    const all = entries.filter((e) => e.type !== 'SALARY_PAID');
    const paid = all.filter((e) => e.type === 'PAYMENT').reduce((t, e) => t + e.amount, 0);
    const added = all.filter((e) => e.type === 'DEBT_ADDED').reduce((t, e) => t + e.amount, 0);
    summary.push(['Starting debt', `GHS ${money(w.initial_debt)}`]);
    if (added) summary.push(['Debts added', `+ GHS ${money(added)}`, RED]);
    summary.push(['Total paid', `- GHS ${money(paid)}`, GREEN]);
    summary.push(['Still owed', `GHS ${money(w.initial_debt + added - paid)}`]);
  }
  const boxH = summary.length * 8 + 6;
  doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
  doc.setFillColor(248, 247, 244);
  doc.roundedRect(M, y, W - 2 * M, boxH, 3, 3, 'FD');
  let by = y + 9;
  summary.forEach(([label, value, c], i) => {
    const last = i === summary.length - 1 && !salary;
    font(10.5, last);
    color(last ? TEXT : MUTED);
    doc.text(label, M + 6, by);
    color(c ?? TEXT);
    font(10.5, true);
    doc.text(value, W - M - 6, by, { align: 'right' });
    by += 8;
  });
  y += boxH + 10;

  // Table
  const inPeriod = (d: string) => !period || (d >= period.from && d <= period.to);
  type Row = { date: string; what: string; amount: string; after: string; tone: [number, number, number] };
  const rows: Row[] = salary
    ? entries
        .filter((e) => e.type === 'SALARY_PAID' && inPeriod(e.entry_date))
        .sort((a, b) => a.entry_date.localeCompare(b.entry_date))
        .map((e) => ({
          date: day(e.entry_date),
          what: [e.pay_period ? `Salary for ${e.pay_period.length === 7 ? month(e.pay_period) : `week of ${day(e.pay_period)}`}` : 'Bonus or other', MODE[e.payment_mode ?? ''] ?? e.payment_mode, e.transaction_ref ? `ID ${e.transaction_ref}` : null]
            .filter(Boolean)
            .join(' · '),
          amount: money(e.amount),
          after: '',
          tone: TEAL,
        }))
    : attachPaymentNumbersAndRunningBalance(w.initial_debt, entries.filter((e) => e.type !== 'SALARY_PAID'))
        .filter((e: any) => inPeriod(e.entry_date))
        .map((e: any) => ({
          date: day(e.entry_date),
          what:
            e.type === 'DEBT_ADDED'
              ? ['Debt added', e.note].filter(Boolean).join(' · ')
              : ['Payment', MODE[e.payment_mode ?? ''] ?? e.payment_mode, e.transaction_ref ? `ID ${e.transaction_ref}` : null].filter(Boolean).join(' · '),
          amount: `${e.type === 'PAYMENT' ? '- ' : '+ '}${money(e.amount)}`,
          after: money(e.running_balance),
          tone: e.type === 'PAYMENT' ? GREEN : RED,
        }));

  const cx = { date: M, what: M + 30, amount: W - M - (salary ? 0 : 32), after: W - M };
  const header = () => {
    font(9, true);
    color(MUTED);
    doc.text('DATE', cx.date, y);
    doc.text('DETAILS', cx.what, y);
    doc.text('AMOUNT (GHS)', cx.amount, y, { align: 'right' });
    if (!salary) doc.text('STILL OWES', cx.after, y, { align: 'right' });
    y += 3;
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.line(M, y, W - M, y);
    y += 6;
  };
  header();
  if (rows.length === 0) {
    font(10);
    color(MUTED);
    doc.text(period ? 'Nothing recorded in this period.' : 'Nothing recorded yet.', M, y);
  }
  for (const r of rows) {
    if (y > 280) {
      doc.addPage();
      y = 20;
      header();
    }
    font(10);
    color(TEXT);
    doc.text(r.date, cx.date, y);
    const what = doc.splitTextToSize(r.what, (salary ? cx.amount - 30 : cx.amount - 30) - cx.what) as string[];
    doc.text(what[0] ?? '', cx.what, y);
    color(r.tone);
    font(10, true);
    doc.text(r.amount, cx.amount, y, { align: 'right' });
    if (!salary) {
      color(TEXT);
      font(10);
      doc.text(r.after, cx.after, y, { align: 'right' });
    }
    y += 7;
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    font(8);
    color(MUTED);
    doc.text('Amounts in Ghana cedis (GHS).', M, 290);
    doc.text(`Page ${i} of ${pages}`, W - M, 290, { align: 'right' });
  }
  return doc.output('blob');
}
