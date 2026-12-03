// Reads a backup file from the old server version (GET /backup.json,
// backup_version 1.0.0) into the new record format.
//
// Old IDs are kept and every record is marked as made by the old server
// (LEGACY_DEVICE_ID), so importing the same old backup on two devices gives
// identical records. Dates become "YYYY-MM-DD" (the old
// server stored them as UTC timestamps), amounts become numbers, and each
// payment's mode becomes its name.

import type {
  AliasRecord,
  EntryRecord,
  LedgerData,
  SmsPatternRecord,
  SyncMeta,
  WorkerRecord,
} from "./records";
import { WORKER_V2_DEFAULTS } from "./records";
import type { LedgerEntrySource, LedgerEntryType, WorkerStatus } from "./types";

export class LegacyBackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacyBackupError";
  }
}

const dateOnly = (v: unknown): string => {
  const s = String(v ?? "");
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? s.slice(0, 10) : d.toISOString().slice(0, 10);
  }
  throw new LegacyBackupError(`Unreadable date: ${s || "(empty)"}`);
};

const iso = (v: unknown, fallback: string): string => {
  const d = new Date(String(v ?? ""));
  return isNaN(d.getTime()) ? fallback : d.toISOString();
};

const num = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new LegacyBackupError(`Unreadable amount: ${String(v)}`);
  return Math.round(n * 100) / 100;
};

const str = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

/** Device id recorded on everything that came from the old server. */
export const LEGACY_DEVICE_ID = "old-server";

/** True when the parsed JSON looks like an old-server backup. */
export function isLegacyBackup(json: unknown): boolean {
  const j = json as any;
  return !!j && typeof j === "object" && typeof j.backup_version === "string" && !!j.data && Array.isArray(j.data.workers);
}

/**
 * Converts an old-server backup. `importedAt` is used only where the old
 * data has no time.
 */
export function fromLegacyBackup(json: unknown, importedAt = new Date()): LedgerData {
  if (!isLegacyBackup(json)) throw new LegacyBackupError("This is not a backup from the old Payment Ledger server.");
  const j = json as any;
  if (!String(j.backup_version).startsWith("1.")) {
    throw new LegacyBackupError(`Unsupported backup version ${j.backup_version}.`);
  }

  const now = importedAt.toISOString();
  const meta = (r: any): SyncMeta => {
    if (!r?.id) throw new LegacyBackupError("A record in the backup has no id.");
    const created = iso(r.created_at, now);
    return {
      id: String(r.id),
      created_at: created,
      created_by: LEGACY_DEVICE_ID,
      rev: 1,
      updated_at: iso(r.updated_at, created),
      updated_by: LEGACY_DEVICE_ID,
      deleted_at: null,
    };
  };

  const modeName = new Map<string, string>(
    (j.data.payment_modes ?? []).map((m: any) => [String(m.id), String(m.name)])
  );

  const workers: WorkerRecord[] = j.data.workers.map((w: any) => ({
    ...meta(w),
    name: String(w.name ?? "").trim(),
    phone: str(w.phone),
    occupation: String(w.occupation ?? "Driver"),
    car_type: str(w.car_type),
    number_plate: str(w.number_plate),
    initial_debt: num(w.initial_debt),
    expected_weekly_payment: num(w.expected_weekly_payment),
    start_date: dateOnly(w.start_date),
    expected_end_date: dateOnly(w.expected_end_date),
    status: (["ACTIVE", "CLEARED", "INACTIVE"].includes(w.status) ? w.status : "ACTIVE") as WorkerStatus,
    details: w.details && typeof w.details === "object" ? w.details : null,
    notes: str(w.notes),
    ...WORKER_V2_DEFAULTS,
  }));

  const aliases: AliasRecord[] = (j.data.aliases ?? []).map((a: any) => ({
    ...meta(a),
    worker_id: String(a.worker_id),
    alias_name: String(a.alias_name ?? "").trim(),
  }));

  const entries: EntryRecord[] = (j.data.ledger_entries ?? []).map((e: any) => ({
    ...meta(e),
    worker_id: String(e.worker_id),
    type: (e.type === "DEBT_ADDED" ? "DEBT_ADDED" : "PAYMENT") as LedgerEntryType,
    amount: num(e.amount),
    entry_date: dateOnly(e.entry_date),
    payment_mode: e.payment_mode_id ? modeName.get(String(e.payment_mode_id)) ?? null : null,
    transaction_ref: str(e.transaction_ref),
    sender_name: str(e.sender_name),
    source: (e.source === "SMS_PARSED" ? "SMS_PARSED" : "MANUAL") as LedgerEntrySource,
    provider: str(e.provider),
    note: str(e.note),
    pay_period: null,
  }));

  const groupOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const sms_patterns: SmsPatternRecord[] = (j.data.sms_patterns ?? []).map((p: any) => ({
    ...meta(p),
    name: String(p.name ?? ""),
    provider: String(p.provider ?? "OTHER"),
    example_sms: String(p.example_sms ?? ""),
    pattern_regex: String(p.pattern_regex ?? ""),
    amount_group: groupOrNull(p.amount_group),
    ref_group: groupOrNull(p.ref_group),
    sender_group: groupOrNull(p.sender_group),
    phone_group: groupOrNull(p.phone_group),
    date_group: groupOrNull(p.date_group),
    note_group: groupOrNull(p.note_group),
    date_missing: Boolean(p.date_missing),
    is_active: p.is_active !== false,
  }));

  return { workers, aliases, entries, sms_patterns };
}
