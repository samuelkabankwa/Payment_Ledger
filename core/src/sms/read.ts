// A general reader for money messages from any mobile money service or bank
// in Ghana (MTN MoMo, Telecel Cash, AT Money, G-Money, bank alerts and
// others). The networks change their wording often and publish no fixed
// templates, so this reader does not depend on exact sentences. It looks for
// what every message has: an amount next to the currency, a labelled
// transaction ID, the other person after "from" or "to", a date, and a
// reference. It also works out whether money came in or went out, so a
// "you have sent" message is not saved as a payment received.
//
// The shared helpers for amounts and dates live here too.

import type { ParsedSms, SmsDirection, SmsProvider } from "../types";

/**
 * Strips commas and non-numeric characters (except period) from amount string
 * and parses to float.
 */
export function cleanAmount(rawAmount: string | null | undefined): number | null {
  if (!rawAmount) return null;
  const cleaned = rawAmount.replace(/,/g, "").trim();
  const num = parseFloat(cleaned);
  return isNaN(num) ? null : Math.round(num * 100) / 100;
}

/** Format Date to YYYY-MM-DD in local time */
export function formatDateYYYYMMDD(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const monthNumber = (name: string): number | null => MONTHS[name.slice(0, 3).toLowerCase()] ?? null;

function ymd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/**
 * Normalizes a date into YYYY-MM-DD; falls back to today. Accepts
 * 2026-11-28, 2026/1/5, 28/11/2026, 28-11-26, 28.11.2026, 28 Nov 2026,
 * 28-Nov-2026, 28th November 2026 and Nov 28, 2026. Numbers are read day
 * first, as written in Ghana.
 */
export function normalizeDate(
  rawDateStr?: string | null,
  today: Date = new Date()
): { date: string; isMissing: boolean } {
  const missing = { date: formatDateYYYYMMDD(today), isMissing: true };
  if (!rawDateStr || !rawDateStr.trim()) return missing;
  const clean = rawDateStr.trim();
  const found = (d: string | null) => (d ? { date: d, isMissing: false } : null);

  let m = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return found(ymd(Number(m[1]), Number(m[2]), Number(m[3]))) ?? missing;

  m = clean.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/);
  if (m) return found(ymd(fullYear(m[3]), Number(m[2]), Number(m[1]))) ?? missing;

  const words = clean.replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  m = words.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]([A-Za-z]{3,9})[\s-](\d{4}|\d{2})$/);
  if (m && monthNumber(m[2])) return found(ymd(fullYear(m[3]), monthNumber(m[2])!, Number(m[1]))) ?? missing;

  m = words.match(/^([A-Za-z]{3,9})\s(\d{1,2})(?:st|nd|rd|th)?\s(\d{4})$/);
  if (m && monthNumber(m[1])) return found(ymd(Number(m[3]), monthNumber(m[1])!, Number(m[2]))) ?? missing;

  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) return { date: formatDateYYYYMMDD(parsed), isMissing: false };
  return missing;
}

/** Writes every way of showing cedis (GH₵, GH¢, GHC, ₵) as GHS. */
export function normalizeCurrency(text: string): string {
  return text.replace(/\bGH\s?[₵¢]|\bGHC\b|\bGHc\b|₵/g, "GHS");
}

const MONTH_WORD = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?";
const DATE_IN_TEXT = new RegExp(
  [
    "\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b",
    "\\b\\d{1,2}[/-]\\d{1,2}[/-](?:\\d{4}|\\d{2})\\b",
    "\\b\\d{1,2}\\.\\d{1,2}\\.\\d{4}\\b",
    `\\b\\d{1,2}(?:st|nd|rd|th)?[\\s-]${MONTH_WORD}[\\s-],?\\s?\\d{2,4}\\b`,
    `\\b${MONTH_WORD}\\s\\d{1,2}(?:st|nd|rd|th)?,?\\s\\d{4}\\b`,
  ].join("|"),
  "i"
);

// Words that say money came in, and words that say it went out.
const MONEY_IN =
  /\b(?:payment received|you have received|you received|cash in(?: received| for| of)?|received GHS|GHS\s*[\d,.]+\s+(?:has been\s+)?received|received from|money received|credited|credit alert|deposit(?:ed)?\s+(?:of|into|to)|transfer from|has been sent to (?:you|your))\b/i;
const MONEY_OUT =
  /\b(?:you have sent|you sent|payment made for|payment for GHS|your payment of|cash out|withdrawal|withdrawn|(?:sent|transferred|transfer) to (?!you\b|your\b)|you have paid|you paid|debited|debit alert|you have (?:bought|purchased)|airtime purchase|data bundle)\b/i;

/** Says whether a message is about money received (IN) or sent, paid or withdrawn (OUT). */
export function detectDirection(text: string): SmsDirection {
  const inAt = text.search(MONEY_IN);
  const outAt = text.search(MONEY_OUT);
  if (inAt < 0 && outAt < 0) return null;
  if (outAt < 0) return "IN";
  if (inAt < 0) return "OUT";
  return inAt <= outAt ? "IN" : "OUT";
}

const BANKS =
  /\bBank\b|Credit Alert|Debit Alert|\bA\/C\b|\bAcct\b|GhIPSS|GhanaPay|Ecobank|Stanbic|\bAbsa\b|Fidelity|CalBank|Zenith|\bUBA\b|Access Bank|Republic Bank|Prudential|\bADB\b|Societe Generale|Standard Chartered|First ?Bank|OmniBSIC|Consolidated Bank|\bCBG\b|\bGTBank\b|Agricultural Development/i;

/** Which service sent the message, from the names and wording in it. */
export function detectProvider(text: string): SmsProvider {
  if (/\bTelecel\b|Vodafone|^\s*\d{12,20}\s+Confirmed\b/i.test(text)) return "TELECEL";
  if (/\bAT\s?Money\b|ATMoney|Airtel\s?Tigo|\bAT Cash\b/i.test(text)) return "AT";
  if (/\bG-?Money\b/i.test(text)) return "GMONEY";
  if (/\bMTN\b|MoMo|Mobile\s?Money|Y['’]ello|Payment received for GHS|Cash In received|Cash Out made|Current Balance/i.test(text)) return "MTN";
  if (BANKS.test(text)) return "BANK";
  if (/Zeepay|ExpressPay|Hubtel|Slydepay|Paystack|Flutterwave/i.test(text)) return "OTHER";
  return "UNKNOWN";
}

// An amount right after one of these words is a balance, fee or tax, not the payment.
const NOT_THE_AMOUNT = /(?:balance|\bbal|fees?|tax(?:es)?|levy|charges?|charged|commission|limit)\W*(?:is|was|of|now|:)?\W*$/i;

function findAmount(t: string): number | null {
  const labelled = t.match(/\b(?:amount|amt)\s*[:.]?\s*(?:GHS\s*)?(\d[\d,]*(?:\.\d+)?)/i);
  if (labelled) return cleanAmount(labelled[1]);
  for (const m of t.matchAll(/GHS\s*(\d[\d,]*(?:\.\d+)?)/gi)) {
    const before = t.slice(Math.max(0, m.index! - 40), m.index);
    if (NOT_THE_AMOUNT.test(before)) continue;
    return cleanAmount(m[1]);
  }
  return null;
}

const ID_LABEL = new RegExp(
  "\\b(External\\s+)?(?:" +
    [
      "Financial\\s+Transaction\\s+I[Dd]",
      "Transaction\\s+(?:I[Dd]|No\\.?|Number|Ref(?:erence)?)",
      "Trans(?:action)?\\.?\\s?I[Dd]",
      "Txn\\.?\\s?(?:I[Dd]|No\\.?)?",
      "Tx\\s?I[Dd]",
      "TID",
      "Receipt\\s+(?:No\\.?|Number)",
      "Ref(?:erence)?\\s+(?:No\\.?|Number|I[Dd])",
      "ID(?=\\s*[:#])",
    ].join("|") +
    ")\\s*(?:is\\s+)?[:#.]?\\s*([A-Za-z0-9][A-Za-z0-9./_-]*[A-Za-z0-9]|[A-Za-z0-9])",
  "gi"
);

const PHONE = /(?:\+?233[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}|\b0\d{2}[\s-]?\d{3}[\s-]?\d{4})\b/;
const isPhone = (s: string) => /^(?:\+?233\d{9}|0\d{9})$/.test(s);

function findTransactionId(t: string): string | null {
  for (const m of t.matchAll(ID_LABEL)) {
    if (m[1]) continue; // "External Transaction Id" is the other side's, often just "-"
    const v = m[2];
    if (v.length >= 4 && /\d/.test(v)) return v;
  }
  const leading = t.match(/^\s*(\d{8,20})\s+Confirmed\b/i);
  if (leading) return leading[1];
  for (const m of t.matchAll(/\b\d{10,20}\b/g)) {
    const before = t.slice(Math.max(0, m.index! - 12), m.index);
    if (isPhone(m[0]) || /GHS\s*$/i.test(before)) continue;
    return m[0];
  }
  return null;
}

// Where the other person's name ends.
const PARTY_END =
  "(?=\\s+(?:on\\s+\\d|on\\s+[A-Za-z]{3}\\b|at\\s+\\d|Current Balance|Available Balance|Your\\b|New balance|Balance|Bal\\b|Reference|Ref\\b|Ref:|Transaction|Trans\\.?\\s?ID|Txn|TXN|Fee|via\\b|has\\b|is\\b|into\\b|to your\\b|for GHS|with\\b)|[.;](?:\\s|$)|\\s*$)";
const FROM_PARTY = new RegExp(`(?:\\bfrom|Transfer From:?|\\bSender:?)\\s+(.+?)${PARTY_END}`, "i");

/** The other person: name and phone, written in any order ("233.. - NAME", "NAME (024..)", "024.. NAME"). */
export function splitParty(raw: string): { name: string | null; phone: string | null } {
  let rest = raw;
  let phone: string | null = null;
  const pm = rest.match(PHONE);
  if (pm) {
    phone = pm[0].replace(/[\s-]/g, "");
    rest = rest.replace(pm[0], " ");
  }
  const name = rest
    .replace(/[()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-–:,.\s]+|[-–:,.\s]+$/g, "");
  return { name: /[A-Za-z]/.test(name) ? name : null, phone };
}

const NOTE = new RegExp(
  "\\b(?:Reference|Ref|Message|Narration|Description|Desc|Purpose|Remarks?|Note)\\b(?!\\s*(?:No\\.?|Number|I[Dd])\\b)\\s*[:.\\-]\\s*(.*?)" +
    "(?=\\s*(?:\\.\\s|\\.$|$|\\s(?:Transaction|Trans\\.?\\s?ID|Txn|TXN|Current Balance|Available Balance|Your\\b|Fee|Bal(?:ance)?\\b|Date\\b|Time\\b|Amt\\b|Amount\\b|Acct\\b|Ref(?:erence)?\\s+No)))",
  "i"
);

function findNote(t: string): string | null {
  const m = t.match(NOTE);
  const v = m?.[1]?.trim().replace(/[.,;]+$/, "") ?? "";
  return v && v !== "-" ? v : null;
}

/**
 * Reads any money message. Used when no built-in or taught format fits, and
 * to fill in what those readers missed.
 */
export function readAnyMessage(rawText: string, today: Date = new Date()): ParsedSms {
  const t = normalizeCurrency(rawText || "").replace(/\s+/g, " ").trim();
  const direction = detectDirection(t);
  const amount = findAmount(t);
  let transactionRef = findTransactionId(t);
  let note = findNote(t);

  // Some services (AT Money) put the transaction number after "Reference".
  if (!transactionRef && note && /^[A-Za-z0-9]{6,}$/.test(note) && /\d{4}/.test(note)) {
    transactionRef = note;
    note = null;
  }

  // Only the sender of money received is kept; on money sent out, the name
  // after "to" is not someone who paid.
  let senderName: string | null = null;
  let senderPhone: string | null = null;
  if (direction !== "OUT") {
    const fm = t.match(FROM_PARTY);
    if (fm) ({ name: senderName, phone: senderPhone } = splitParty(fm[1]));
  }

  const dm = t.match(DATE_IN_TEXT);
  const date = normalizeDate(dm?.[0] ?? null, today);

  return {
    provider: detectProvider(t),
    direction,
    amount,
    entry_date: date.date,
    date_missing: date.isMissing,
    transaction_ref: transactionRef,
    sender_name: senderName,
    sender_phone: senderPhone,
    note,
    raw_message: rawText,
    success: !!(amount && transactionRef),
    pattern_name: "General reader",
  };
}
