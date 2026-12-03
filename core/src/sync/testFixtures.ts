// Shared helpers for the sync tests. Names and numbers are made up.

import { createRecord } from "./meta";
import { emptyLedger, WORKER_V2_DEFAULTS, type EntryRecord, type LedgerData, type WorkerRecord, type AliasRecord } from "../records";

export const A = { device_id: "dev-a" };
export const B = { device_id: "dev-b" };
export const C = { device_id: "dev-c" };

export const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 8, minute));

export function worker(name: string, device = A, now = at(0), id?: string, phone: string | null = null): WorkerRecord {
  return createRecord<WorkerRecord>(
    {
      name,
      phone,
      occupation: "Driver",
      car_type: null,
      number_plate: null,
      initial_debt: 1000,
      expected_weekly_payment: 100,
      start_date: "2026-11-01",
      expected_end_date: "2027-01-10",
      status: "ACTIVE",
      details: null,
      notes: null,
      ...WORKER_V2_DEFAULTS,
    },
    device,
    now,
    id
  );
}

export function payment(
  worker_id: string,
  amount: number,
  ref: string | null,
  device = A,
  now = at(0),
  id?: string
): EntryRecord {
  return createRecord<EntryRecord>(
    {
      worker_id,
      type: "PAYMENT",
      amount,
      entry_date: "2026-12-01",
      payment_mode: "Momo",
      transaction_ref: ref,
      sender_name: null,
      source: "MANUAL",
      provider: null,
      note: null,
      pay_period: null,
    },
    device,
    now,
    id
  );
}

export function alias(worker_id: string, alias_name: string, device = A, now = at(0), id?: string): AliasRecord {
  return createRecord<AliasRecord>({ worker_id, alias_name }, device, now, id);
}

export function ledger(parts: Partial<LedgerData>): LedgerData {
  return { ...emptyLedger(), ...parts };
}
