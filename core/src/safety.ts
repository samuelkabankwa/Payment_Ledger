// When to remind someone to keep a copy of their records somewhere else.
//
// The ledger lives on one device. If that phone is lost or the browser
// clears its storage, only copies made earlier survive: a backup file or a
// share file sent to another device. The reminder appears when there are
// records that exist nowhere else and the last copy is getting old.

import { TABLES, type LedgerData } from "./records";

export const BACKUP_REMINDER_DAYS = 7;
export const BACKUP_SNOOZE_DAYS = 3;

const DAY = 24 * 60 * 60 * 1000;

export interface ReminderInput {
  now: Date;
  role: "recorder" | "viewer";
  /** When a backup or share file was last made on this device. */
  lastCopyAt: string | null;
  /** "Later" was tapped: stay quiet until then. */
  snoozedUntil: string | null;
  data: LedgerData;
}

export interface ReminderState {
  due: boolean;
  /** Whole days since the last copy (or since the oldest record not yet copied). */
  days: number;
  /** No copy was ever made on this device. */
  never: boolean;
}

const t = (iso: string | null) => {
  const v = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(v) ? null : v;
};

/** Latest and earliest edit times across every record, deletions included. */
export function editTimes(data: LedgerData): { first: number | null; last: number | null } {
  let first: number | null = null;
  let last: number | null = null;
  for (const table of TABLES) {
    for (const r of data[table]) {
      const v = t(r.updated_at);
      if (v === null) continue;
      if (first === null || v < first) first = v;
      if (last === null || v > last) last = v;
    }
  }
  return { first, last };
}

/**
 * Whether to show the backup reminder. Viewers are not reminded: their
 * records come from the recorder, who keeps the copies.
 */
export function backupReminder(input: ReminderInput): ReminderState {
  const now = input.now.getTime();
  const lastCopy = t(input.lastCopyAt);
  const { first, last } = editTimes(input.data);
  const never = lastCopy === null;

  // Measured from the last copy, or from the first record if there never was one.
  const since = lastCopy ?? first;
  const days = since === null ? 0 : Math.max(0, Math.floor((now - since) / DAY));

  const uncopiedChanges = last !== null && (lastCopy === null || last > lastCopy);
  const snoozed = (t(input.snoozedUntil) ?? 0) > now;

  return {
    due: input.role === "recorder" && uncopiedChanges && days >= BACKUP_REMINDER_DAYS && !snoozed,
    days,
    never,
  };
}

/** When "Later" should stop hiding the reminder. */
export function snoozeUntil(now = new Date()): string {
  return new Date(now.getTime() + BACKUP_SNOOZE_DAYS * DAY).toISOString();
}
