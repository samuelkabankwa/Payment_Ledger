// What is stored on each device and carried in the share file.
//
// Every record carries the same sync fields (SyncMeta) so that copies
// from different devices can be merged without a server:
//  • id          permanent, the same on every device
//  • rev         edit counter: 1 when created, +1 on every change
//  • updated_at  when the last change was made (device clock, ISO time)
//  • updated_by  device that made the last change
//  • created_by  device that created the record
//  • deleted_at  set instead of erasing, so deletions reach other devices
//
// Money is a plain number in cedis. Calendar dates are "YYYY-MM-DD".

import type { LedgerEntrySource, LedgerEntryType, SalaryFrequency, WorkerScheme, WorkerStatus } from "./types";

/**
 * Version of these record shapes. Raised when a shape changes.
 * 2: worker scheme (work and pay or salary), salary and vehicle details,
 *    and SALARY_PAID entries. Older copies of the app refuse version 2 files.
 */
export const SCHEMA_VERSION = 2;

export interface SyncMeta {
  id: string;
  created_at: string;
  created_by: string;
  rev: number;
  updated_at: string;
  updated_by: string;
  deleted_at: string | null;
}

export interface WorkerFields {
  name: string;
  phone: string | null;
  occupation: string;
  car_type: string | null;
  number_plate: string | null;
  initial_debt: number;
  expected_weekly_payment: number;
  /** YYYY-MM-DD */
  start_date: string;
  /** YYYY-MM-DD */
  expected_end_date: string;
  status: WorkerStatus;
  details: Record<string, unknown> | null;
  notes: string | null;
  /** Records from version 1 files are read as WORK_AND_PAY. */
  scheme: WorkerScheme;
  /** Work and pay: price of the car or amount lent, before interest. */
  item_price: number | null;
  /** Work and pay: interest in percent of item_price. initial_debt = price + interest. */
  interest_rate: number | null;
  /** Salary: amount per period. */
  salary_amount: number | null;
  salary_frequency: SalaryFrequency | null;
  /** Salary: day of the month (1-31) for monthly pay, or day of the week (1 = Monday) for weekly pay. */
  payday: number | null;
  licence_number: string | null;
  guarantor_name: string | null;
  guarantor_phone: string | null;
}

export interface AliasFields {
  worker_id: string;
  alias_name: string;
}

export interface EntryFields {
  worker_id: string;
  type: LedgerEntryType;
  amount: number;
  /** YYYY-MM-DD */
  entry_date: string;
  /** "Momo", "Cash", "Bank Transfer"... a label, not a separate record. */
  payment_mode: string | null;
  transaction_ref: string | null;
  sender_name: string | null;
  source: LedgerEntrySource;
  provider: string | null;
  note: string | null;
  /** SALARY_PAID: the month it pays for ("2026-12"), or null for a bonus or other pay. */
  pay_period: string | null;
}

export interface SmsPatternFields {
  name: string;
  provider: string;
  example_sms: string;
  pattern_regex: string;
  amount_group: number | null;
  ref_group: number | null;
  sender_group: number | null;
  phone_group: number | null;
  date_group: number | null;
  note_group: number | null;
  date_missing: boolean;
  is_active: boolean;
}

/** Version 2 worker fields as they are for a version 1 worker (work and pay, nothing extra known). */
export const WORKER_V2_DEFAULTS = {
  scheme: "WORK_AND_PAY",
  item_price: null,
  interest_rate: null,
  salary_amount: null,
  salary_frequency: null,
  payday: null,
  licence_number: null,
  guarantor_name: null,
  guarantor_phone: null,
} as const satisfies Partial<WorkerFields>;

export type WorkerRecord = WorkerFields & SyncMeta;
export type AliasRecord = AliasFields & SyncMeta;
export type EntryRecord = EntryFields & SyncMeta;
export type SmsPatternRecord = SmsPatternFields & SyncMeta;

/** Everything that is shared between devices. */
export interface LedgerData {
  workers: WorkerRecord[];
  aliases: AliasRecord[];
  entries: EntryRecord[];
  sms_patterns: SmsPatternRecord[];
}

export type TableName = keyof LedgerData;
export const TABLES: TableName[] = ["workers", "aliases", "entries", "sms_patterns"];

export const emptyLedger = (): LedgerData => ({ workers: [], aliases: [], entries: [], sms_patterns: [] });

/** This device. Kept on the device only; never merged. */
export interface DeviceInfo {
  device_id: string;
  /** Chosen by the user, e.g. "Kwame's phone". Shown on shared files. */
  device_name: string;
  /** "viewer" hides add/edit/delete. A convenience, not a lock. */
  role: "recorder" | "viewer";
  created_at: string;
}
