// How numbers, dates and names are shown on screen.

const money = new Intl.NumberFormat('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-GH', { maximumFractionDigits: 0 });

/** 12400 -> "12,400.00" */
export const fmt = (n: number) => money.format(n);
/** 12400.5 -> "12,401" */
export const fmt0 = (n: number) => whole.format(n);
/** Shows whole amounts without decimals: 450 -> "450", 450.5 -> "450.50". */
export const fmtShort = (n: number) => (Number.isInteger(n) ? fmt0(n) : fmt(n));

/** Splits 12400.5 into ["12,400", ".50"] for the large figures. */
export function splitMoney(n: number): [string, string] {
  const s = fmt(n);
  const i = s.lastIndexOf('.');
  return [s.slice(0, i), s.slice(i)];
}

export const HIDDEN = '••••';

/** Today in the device's time zone, as YYYY-MM-DD. */
export function today(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const asDate = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00`);

/** "Thu 3 Dec" */
export const dayShort = (day: string) =>
  asDate(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
/** "3 Dec 2026" */
export const dayLong = (day: string) =>
  asDate(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** "Thursday 3 December" */
export const dayFull = (day: string) =>
  asDate(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
/** "Thu" */
export const weekday = (day: string) => asDate(day).toLocaleDateString('en-GB', { weekday: 'short' });
/** "2026-12" -> "December 2026" */
export const monthName = (ym: string) =>
  asDate(`${ym}-15`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
/** "mid-June 2027" */
export function roughly(day: string): string {
  const d = asDate(day);
  const part = d.getDate() <= 10 ? 'early' : d.getDate() <= 20 ? 'mid' : 'late';
  return `${part}-${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;
}

export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const a = parts[0][0] ?? '';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : parts[0][1] ?? '';
  return (a + b).toUpperCase();
}

/** One of five avatar colours, always the same for a worker. */
export function tint(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return `a${(h % 5) + 1}`;
}

/** "Driver · GR 4512-22 · Toyota Vitz" */
export function jobLine(w: { occupation: string; number_plate: string | null; car_type: string | null }): string {
  return [w.occupation, w.number_plate, w.car_type].filter(Boolean).join(' · ');
}

/** Reads "1,500.00" or "1500" as a number; empty or invalid -> NaN. */
export function parseAmount(text: string): number {
  const t = text.replace(/[,\s]/g, '');
  return t === '' ? NaN : Number(t);
}

export function errorText(err: unknown): string {
  const e = err as { details?: { message?: string; error?: string }; message?: string };
  return e?.details?.message ?? e?.details?.error ?? e?.message ?? String(err);
}
