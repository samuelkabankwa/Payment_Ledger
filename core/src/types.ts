// Shared types used by the core logic. Record shapes for storage and the
// share file (with sync fields) are added in Phase 2.

export type WorkerStatus = "ACTIVE" | "CLEARED" | "INACTIVE";
/** SALARY_PAID is money the business paid a worker; it never changes what they owe. */
export type LedgerEntryType = "DEBT_ADDED" | "PAYMENT" | "SALARY_PAID";
/** WORK_AND_PAY: pays back a car or loan plus interest. SALARY: is paid a fixed amount. */
export type WorkerScheme = "WORK_AND_PAY" | "SALARY";
export type SalaryFrequency = "MONTHLY" | "WEEKLY";
export type LedgerEntrySource = "SMS_PARSED" | "MANUAL";
export type SmsProvider = "MTN" | "TELECEL" | "AT" | "GMONEY" | "BANK" | "OTHER" | "UNKNOWN";

/** IN: money received. OUT: money sent, paid or withdrawn. null: cannot tell. */
export type SmsDirection = "IN" | "OUT" | null;

/** What the SMS reader pulled out of one message. */
export interface ParsedSms {
  provider: SmsProvider;
  /** Whether the message is about money received or money going out. */
  direction?: SmsDirection;
  amount: number | null;
  /** YYYY-MM-DD */
  entry_date: string;
  /** True when the message had no date and today's date was used. */
  date_missing: boolean;
  transaction_ref: string | null;
  sender_name: string | null;
  sender_phone?: string | null;
  note: string | null;
  raw_message: string;
  /** True when both an amount and a transaction ID were found. */
  success: boolean;
  pattern_name?: string;
}

/** Which regex capture group holds which field. */
export interface SmsGroupMap {
  amount_group?: number | null;
  ref_group?: number | null;
  sender_group?: number | null;
  phone_group?: number | null;
  date_group?: number | null;
  note_group?: number | null;
  date_missing?: boolean;
  provider?: string;
}

/** A message format taught by the user ("Teach a new SMS format"). */
export interface SmsPatternDef extends SmsGroupMap {
  name: string;
  provider: string;
  pattern_regex: string;
  is_active: boolean;
}

/** The parts of a worker needed to guess who sent a payment. */
export interface WorkerForMatching {
  id: string;
  name: string;
  phone: string | null;
  status?: WorkerStatus;
  car_type?: string | null;
  number_plate?: string | null;
  aliases?: Array<{ alias_name: string }>;
}
