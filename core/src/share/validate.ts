// Checks the records inside a share file before anything is saved.
//
// A share file may come from an older copy of the app, may have been
// damaged on the way, or may not be ours at all. Only records with every
// field present and of the right kind get through, and only the fields this
// version knows are kept, so nothing unexpected reaches the database.

import { TABLES, type LedgerData, type TableName } from "../records";

export class InvalidRecordError extends Error {
  constructor(
    readonly table: TableName,
    readonly index: number,
    readonly field: string,
    problem: string
  ) {
    super(index >= 0 ? `${table} #${index + 1}: ${field} ${problem}` : `${field} ${problem}`);
    this.name = "InvalidRecordError";
  }
}

type Kind =
  | "id" // non-empty string
  | "string"
  | "string?"
  | "number"
  | "number?"
  | "int?"
  | "rev" // whole number, 1 or more
  | "bool"
  | "date" // YYYY-MM-DD
  | "time" // ISO date-time
  | "time?"
  | "object?"
  | readonly string[]; // one of these values

const META: Record<string, Kind> = {
  id: "id",
  created_at: "time",
  created_by: "id",
  rev: "rev",
  updated_at: "time",
  updated_by: "id",
  deleted_at: "time?",
};

const FIELDS: Record<TableName, Record<string, Kind>> = {
  workers: {
    ...META,
    name: "id", // never blank
    phone: "string?",
    occupation: "string",
    car_type: "string?",
    number_plate: "string?",
    initial_debt: "number",
    expected_weekly_payment: "number",
    start_date: "date",
    expected_end_date: "date",
    status: ["ACTIVE", "CLEARED", "INACTIVE"],
    details: "object?",
    notes: "string?",
    scheme: ["WORK_AND_PAY", "SALARY"],
    item_price: "number?",
    interest_rate: "number?",
    salary_amount: "number?",
    salary_frequency: "string?",
    payday: "int?",
    licence_number: "string?",
    guarantor_name: "string?",
    guarantor_phone: "string?",
  },
  aliases: {
    ...META,
    worker_id: "id",
    alias_name: "id",
  },
  entries: {
    ...META,
    worker_id: "id",
    type: ["DEBT_ADDED", "PAYMENT", "SALARY_PAID"],
    amount: "number",
    entry_date: "date",
    payment_mode: "string?",
    transaction_ref: "string?",
    sender_name: "string?",
    source: ["SMS_PARSED", "MANUAL"],
    provider: "string?",
    note: "string?",
    pay_period: "string?",
  },
  sms_patterns: {
    ...META,
    name: "string",
    provider: "string",
    example_sms: "string",
    pattern_regex: "string",
    amount_group: "int?",
    ref_group: "int?",
    sender_group: "int?",
    phone_group: "int?",
    date_group: "int?",
    note_group: "int?",
    date_missing: "bool",
    is_active: "bool",
  },
};

/** Values for fields that files from older versions do not have. */
const DEFAULTS: Partial<Record<TableName, Record<string, unknown>>> = {
  workers: { scheme: "WORK_AND_PAY" },
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Why the value does not fit, or null when it does. */
function problemWith(value: unknown, kind: Kind): string | null {
  if (Array.isArray(kind)) {
    return kind.includes(value as string) ? null : `must be one of ${kind.join(", ")}`;
  }
  switch (kind) {
    case "id":
      return typeof value === "string" && value.trim() !== "" ? null : "is missing";
    case "string":
      return typeof value === "string" ? null : "must be text";
    case "string?":
      return value === null || typeof value === "string" ? null : "must be text or empty";
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : "must be a number";
    case "number?":
      return value === null || (typeof value === "number" && Number.isFinite(value)) ? null : "must be a number or empty";
    case "int?":
      return value === null || (Number.isInteger(value) && (value as number) >= 0) ? null : "must be a whole number or empty";
    case "rev":
      return Number.isInteger(value) && (value as number) >= 1 ? null : "must be a whole number of 1 or more";
    case "bool":
      return typeof value === "boolean" ? null : "must be true or false";
    case "date":
      return typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(value))
        ? null
        : "must be a date (YYYY-MM-DD)";
    case "time":
      return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? null : "must be a date and time";
    case "time?":
      return value === null || (typeof value === "string" && !Number.isNaN(Date.parse(value)))
        ? null
        : "must be a date and time or empty";
    case "object?":
      return value === null || (typeof value === "object" && !Array.isArray(value)) ? null : "must be a group of details or empty";
  }
  return "is not a known kind";
}

function cleanRecord(table: TableName, raw: unknown, index: number): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new InvalidRecordError(table, index, "record", "is not a record");
  }
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [field, kind] of Object.entries(FIELDS[table])) {
    // A missing optional field is read as empty.
    const value = field in src ? src[field] : (DEFAULTS[table]?.[field] ?? null);
    const problem = problemWith(value, kind);
    if (problem) throw new InvalidRecordError(table, index, field, problem);
    out[field] = value;
  }
  return out;
}

/**
 * Returns a clean copy of the ledger in a share file, or throws
 * InvalidRecordError naming the first bad field.
 */
export function validateLedger(raw: unknown): LedgerData {
  if (!raw || typeof raw !== "object") throw new InvalidRecordError("workers", -1, "ledger", "is missing");
  const src = raw as Record<string, unknown>;
  const out = {} as LedgerData;
  for (const t of TABLES) {
    const rows = src[t] ?? [];
    if (!Array.isArray(rows)) throw new InvalidRecordError(t, -1, t, "must be a list");
    (out as any)[t] = rows.map((r, i) => cleanRecord(t, r, i));
  }
  return out;
}
