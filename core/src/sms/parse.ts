// Reads mobile money SMS messages into a payment: amount, transaction ID,
// sender, phone, date and note. Formats the user has taught come first, then
// the built-in MTN MoMo, Telecel Cash and AT Money readers, then a general
// reader (read.ts) that handles any service, G-Money and banks included, and
// fills in what the others missed.
//
// Moved from the server (api/src/services/smsParser.service.ts) with the
// message patterns unchanged. Differences from the server version:
//  • taught formats are passed in instead of read from the database;
//  • "today" can be passed in, so results do not depend on the clock.

import type { ParsedSms, SmsGroupMap, SmsPatternDef, SmsProvider } from "../types";
import { cleanAmount, formatDateYYYYMMDD, normalizeCurrency, normalizeDate, readAnyMessage, splitParty } from "./read";

export { cleanAmount, formatDateYYYYMMDD, normalizeDate, normalizeCurrency, detectDirection, detectProvider, readAnyMessage } from "./read";

export interface ParseOptions {
  /** Formats taught by the user, newest first. Inactive ones are skipped. */
  patterns?: SmsPatternDef[];
  /** Date used when the message has none. Defaults to now. */
  today?: Date;
}

const TELECEL_MARK = /Telecel|Vodafone/i;
const TELECEL_LEADING_ID = /^\d{16}\s+Confirmed\./i;
const AT_MARK = /ATMoney|AT Money|AirtelTigo/i;

/**
 * MTN MoMo formats:
 * 1. Payment received for GHS ... from ... Current Balance ... Transaction ID: ...
 * 2. Cash In received for GHS ... from ... Current Balance ... Transaction ID: ...
 * 3. You have received GHS ... from ... (phone) on ... at ... Transaction ID: ...
 * 4. Payment received from ... for GHS ... Transaction ID: ...
 * 5. Payment of GHS ... received from ... Transaction ID: ...
 */
export function parseMtn(text: string, today: Date = new Date()): ParsedSms | null {
  if (TELECEL_MARK.test(text) || TELECEL_LEADING_ID.test(text) || AT_MARK.test(text)) {
    return null;
  }

  const isMtn =
    /MTN|MoMo|Mobile Money/i.test(text) ||
    text.includes("Payment received for GHS") ||
    text.includes("Cash In received for GHS") ||
    text.includes("Current Balance: GHS") ||
    text.includes("Available Balance: GHS");

  if (!isMtn) return null;

  let amount: number | null = null;
  let senderName: string | null = null;
  let senderPhone: string | null = null;
  let transactionRef: string | null = null;
  let note: string | null = null;
  let entryDate = formatDateYYYYMMDD(today);
  let dateMissing = true;

  // 1. Standard payment received. Some messages write the pesewas after a
  //    space instead of a point ("GHS 1234 56"), so that is accepted too.
  const m1 = text.match(
    /Payment received for GHS\s*([\d,]+\.?\d*(?:\s\d{2}(?=\s+from\b))?)\s+from\s+(.+?)(?:\s+Current Balance|\s+Available Balance|\.\s*Current|\.\s*$)/i
  );
  if (m1) {
    amount = cleanAmount(m1[1].replace(/\s(\d{2})$/, ".$1"));
    senderName = m1[2].trim();
  }

  // 2. Cash In / deposit received
  if (!amount) {
    const m2 = text.match(
      /Cash In received for GHS\s*([\d,]+\.?\d*)\s+from\s+(.+?)(?:\.|\s+Current Balance|\s+Available Balance)/i
    );
    if (m2) {
      amount = cleanAmount(m2[1]);
      senderName = m2[2].trim();
    }
  }

  // 3. "You have received GHS ... from ... (phone) on YYYY-MM-DD at HH:MM:SS"
  if (!amount) {
    const m3 = text.match(
      /(?:MTN Mobile Money:?\s*)?You have received GHS\s*([\d,]+\.?\d*)\s+from\s+(.+?)(?:\s*\(([\d+]+)\))?\s+on\s+(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i
    );
    if (m3) {
      amount = cleanAmount(m3[1]);
      senderName = m3[2].trim();
      if (m3[3]) senderPhone = m3[3].trim();
      const dateResult = normalizeDate(m3[4], today);
      entryDate = dateResult.date;
      dateMissing = dateResult.isMissing;
    }
  }

  // 4. "Payment received from ... for GHS ..."
  if (!amount) {
    const m4 = text.match(/Payment received from\s+(.+?)\s+for GHS\s*([\d,]+\.?\d*)/i);
    if (m4) {
      senderName = m4[1].trim();
      amount = cleanAmount(m4[2]);
    }
  }

  // 5. "Payment of GHS ... received from ..."
  if (!amount) {
    const m5 = text.match(/Payment of GHS\s*([\d,]+\.?\d*)\s+received from\s+(.+?)(?:\s+on|\.|$)/i);
    if (m5) {
      amount = cleanAmount(m5[1]);
      senderName = m5[2].trim();
    }
  }

  const txMatch = text.match(/(?:Transaction ID|Trans ID|Txn ID|Tx ID|Reference ID)[:\s]+([A-Za-z0-9/_-]+)/i);
  if (txMatch) transactionRef = txMatch[1].trim();

  // Note after "Reference:" or "Reference."
  // ("Reference: ." means there is none.)
  const refMatch = text.match(/Reference[:.]\s*(.*?)(?:\s*\.\s*(?:Transaction ID|Trans ID|Current Balance)|$)/i);
  if (refMatch && refMatch[1].trim()) note = refMatch[1].trim();

  if (senderName) senderName = senderName.replace(/[.,;]+$/, "").trim();

  if (!amount && !transactionRef) return null;

  return {
    provider: "MTN",
    amount,
    entry_date: entryDate,
    date_missing: dateMissing,
    transaction_ref: transactionRef,
    sender_name: senderName,
    sender_phone: senderPhone,
    note,
    raw_message: text,
    success: !!(amount && transactionRef),
    pattern_name: "MTN MoMo Built-in",
  };
}

/**
 * Telecel Cash (formerly Vodafone Cash) formats:
 * 1. Leading 16-digit ID: "0000000000000000 Confirmed. You have received GHS56.00 ..."
 * 2. "Telecel Cash: You have received GHS ... on YYYY-MM-DD ... Transaction ID: ..."
 * 3. "Confirmed. You have received GHS ... from ... Transaction ID: ..."
 * 4. Cash In format: "Cash In of GHS ... confirmed on ..."
 */
export function parseTelecel(text: string, today: Date = new Date()): ParsedSms | null {
  const isTelecel =
    TELECEL_LEADING_ID.test(text) ||
    TELECEL_MARK.test(text) ||
    (text.includes("Confirmed.") && text.includes("You have received GHS"));

  if (!isTelecel) return null;

  let transactionRef: string | null = null;
  let amount: number | null = null;
  let senderPhone: string | null = null;
  let senderName: string | null = null;
  let entryDate = formatDateYYYYMMDD(today);
  let dateMissing = true;
  let note: string | null = null;

  const leadingTxMatch = text.match(/^(\d{16})\s+Confirmed\./i);
  if (leadingTxMatch) transactionRef = leadingTxMatch[1].trim();

  const amtMatch = text.match(/(?:received|of)\s+GHS\s*([\d,]+\.?\d*)/i);
  if (amtMatch) amount = cleanAmount(amtMatch[1]);

  // Sender phone, name and date:
  // A: "Transfer From: 233XXXXXXXXX-FIRST-LAST on 2026-09-22 at 06:26:04"
  // B: "from 233XXXXXXXXX - LAST-FIRST MIDDLE on 2026-09-19"
  // C: "from FIRST LAST on 2026-09-28"
  const senderWithPhone = text.match(
    /(?:from|Transfer From:?)\s*(\d{9,12})\s*-\s*([^.\n\r]+?)\s+on\s+(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i
  );
  if (senderWithPhone) {
    senderPhone = senderWithPhone[1].trim();
    senderName = senderWithPhone[2].trim();
    const dateResult = normalizeDate(senderWithPhone[3], today);
    entryDate = dateResult.date;
    dateMissing = dateResult.isMissing;
  } else {
    const senderWithoutPhone = text.match(
      /(?:from|Transfer From:?)\s*([^.\n\r]+?)\s+on\s+(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/i
    );
    if (senderWithoutPhone) {
      senderName = senderWithoutPhone[1].trim();
      const dateResult = normalizeDate(senderWithoutPhone[2], today);
      entryDate = dateResult.date;
      dateMissing = dateResult.isMissing;
    }
  }

  if (!transactionRef) {
    const txMatch = text.match(/(?:Transaction ID|Txn ID|Trans ID|Tx ID|Ref ID)[:\s]+([A-Za-z0-9]+)/i);
    if (txMatch) transactionRef = txMatch[1].trim();
  }

  // Note: prefer a standalone Ref/Reference line, then an inline one
  const standaloneRef = text.match(/(?:\r?\n|^)\s*(?:Ref|Reference):\s*([^.\r\n]+)/i);
  const inlineRef = text.match(/(?:Ref|Reference):\s*([^.\n\r]+)/i);
  if (standaloneRef) note = standaloneRef[1].trim();
  else if (inlineRef) note = inlineRef[1].trim();

  if (senderName) senderName = senderName.replace(/[.,;]+$/, "").trim();

  if (!amount && !transactionRef) return null;

  return {
    provider: "TELECEL",
    amount,
    entry_date: entryDate,
    date_missing: dateMissing,
    transaction_ref: transactionRef,
    sender_name: senderName,
    sender_phone: senderPhone,
    note,
    raw_message: text,
    success: !!(amount && transactionRef),
    pattern_name: "Telecel Cash Built-in",
  };
}

/** AT Money (formerly AirtelTigo) */
export function parseAT(text: string, today: Date = new Date()): ParsedSms | null {
  if (!AT_MARK.test(text)) return null;

  let amount: number | null = null;
  let senderName: string | null = null;
  let senderPhone: string | null = null;
  let transactionRef: string | null = null;

  const amtMatch = text.match(/(?:received|for)\s+GHS\s*([\d,]+\.?\d*)/i);
  if (amtMatch) amount = cleanAmount(amtMatch[1]);

  const senderMatch = text.match(/from\s+([^.(]+?)(?:\s*\(([\d+]+)\))?(?:\.|\s+Your|\s+Reference|$)/i);
  if (senderMatch) {
    senderName = senderMatch[1].trim();
    if (senderMatch[2]) senderPhone = senderMatch[2].trim();
  }

  const refMatch = text.match(/(?:Reference|Transaction ID|Trans ID)[:\s]+([A-Za-z0-9]+)/i);
  if (refMatch) transactionRef = refMatch[1].trim();

  return {
    provider: "AT",
    amount,
    entry_date: formatDateYYYYMMDD(today),
    date_missing: true,
    transaction_ref: transactionRef,
    sender_name: senderName,
    sender_phone: senderPhone,
    note: null,
    raw_message: text,
    success: !!(amount && transactionRef),
    pattern_name: "AT Money Built-in",
  };
}

/** Pulls fields out of a regex match using a group map. */
function extractGroups(
  text: string,
  match: RegExpMatchArray,
  map: SmsGroupMap,
  today: Date
): Omit<ParsedSms, "provider" | "success" | "pattern_name"> {
  const group = (n?: number | null) => (n && match[n] ? match[n] : null);

  const rawAmount = group(map.amount_group);
  const rawRef = group(map.ref_group);
  const rawSender = group(map.sender_group);
  const rawPhone = group(map.phone_group);
  const rawDate = group(map.date_group);
  const rawNote = group(map.note_group);

  let entryDate = formatDateYYYYMMDD(today);
  let dateMissing = map.date_missing ?? true;
  if (rawDate) {
    const dateRes = normalizeDate(rawDate, today);
    entryDate = dateRes.date;
    dateMissing = dateRes.isMissing;
  }

  return {
    amount: rawAmount ? cleanAmount(rawAmount) : null,
    transaction_ref: rawRef ? rawRef.trim() : null,
    sender_name: rawSender ? rawSender.trim().replace(/[.,;]+$/, "") : null,
    sender_phone: rawPhone ? rawPhone.trim() : null,
    entry_date: entryDate,
    date_missing: dateMissing,
    note: rawNote ? rawNote.trim() : null,
    raw_message: text,
  };
}

/** Tries the formats the user has taught, in the order given. */
export function parseWithPatterns(
  text: string,
  patterns: SmsPatternDef[],
  today: Date = new Date()
): ParsedSms | null {
  for (const p of patterns) {
    if (!p.is_active) continue;
    let match: RegExpMatchArray | null;
    try {
      match = text.match(new RegExp(p.pattern_regex, "i"));
    } catch {
      continue; // a broken taught format must not stop the others
    }
    if (!match) continue;

    const fields = extractGroups(text, match, { ...p, date_missing: p.date_missing ?? false }, today);
    if (fields.amount !== null || fields.transaction_ref !== null) {
      return {
        provider: ((p.provider as SmsProvider) || "OTHER") as SmsProvider,
        ...fields,
        success: !!(fields.amount && fields.transaction_ref),
        pattern_name: `Custom Pattern: ${p.name}`,
      };
    }
  }
  return null;
}

/** Last-resort reader for messages that match no known format. */
export function parseGeneric(text: string, today: Date = new Date()): ParsedSms {
  return readAnyMessage(text, today);
}

/**
 * Adds what the general reader found and the chosen reader missed (phone,
 * date, reference...), and the direction of the money.
 */
function complete(r: ParsedSms, general: ParsedSms, original: string): ParsedSms {
  const out: ParsedSms = { ...r, raw_message: original, direction: general.direction ?? null };
  if (out.amount === null && general.amount !== null) out.amount = general.amount;
  if (!out.transaction_ref && general.transaction_ref) out.transaction_ref = general.transaction_ref;
  // Some readers leave the phone number inside the name ("0271234567 AMA BOAKYE").
  if (out.sender_name) {
    const party = splitParty(out.sender_name);
    out.sender_name = party.name;
    if (!out.sender_phone && party.phone) out.sender_phone = party.phone;
  }
  if (!out.sender_name && general.sender_name) out.sender_name = general.sender_name;
  if (!out.sender_phone && general.sender_phone) out.sender_phone = general.sender_phone;
  if (out.date_missing && !general.date_missing) {
    out.entry_date = general.entry_date;
    out.date_missing = false;
  }
  if (!out.note && general.note) out.note = general.note;
  if (out.provider === "UNKNOWN" || out.provider === "OTHER") {
    if (general.provider !== "UNKNOWN") out.provider = general.provider;
  }
  // Money going out is never a payment received from a worker.
  if (out.direction === "OUT") out.sender_name = out.sender_phone = null;
  out.success = !!(out.amount && out.transaction_ref);
  return out;
}

/**
 * Main entry point:
 * 1. Formats the user has taught
 * 2. Built-in Telecel / AT first when the message clearly names them
 * 3. Built-in MTN, then the remaining built-ins
 * 4. The best partial result, if any
 * 5. The generic reader
 */
export function parseSms(rawText: string, options: ParseOptions = {}): ParsedSms {
  const original = (rawText || "").trim();
  const text = normalizeCurrency(original);
  const today = options.today ?? new Date();
  const general = readAnyMessage(text, today);
  const done = (r: ParsedSms) => complete(r, general, original);

  const customResult = parseWithPatterns(text, options.patterns ?? [], today);
  if (customResult && customResult.success) return done(customResult);

  const isTelecelText = TELECEL_LEADING_ID.test(text) || TELECEL_MARK.test(text);
  const isAtText = AT_MARK.test(text);

  if (isTelecelText) {
    const r = parseTelecel(text, today);
    if (r && r.success) return done(r);
  }
  if (isAtText) {
    const r = parseAT(text, today);
    if (r && r.success) return done(r);
  }

  const mtnResult = parseMtn(text, today);
  if (mtnResult && mtnResult.success) return done(mtnResult);

  if (!isTelecelText) {
    const r = parseTelecel(text, today);
    if (r && r.success) return done(r);
  }
  if (!isAtText) {
    const r = parseAT(text, today);
    if (r && r.success) return done(r);
  }

  if (general.success) return done(general);

  const candidates = [
    customResult,
    isTelecelText ? parseTelecel(text, today) : mtnResult,
    isTelecelText ? mtnResult : parseTelecel(text, today),
    parseAT(text, today),
  ].filter((r): r is ParsedSms => !!r && (r.amount !== null || r.transaction_ref !== null));

  if (candidates.length > 0) {
    return done(candidates.find((c) => c.amount !== null && c.transaction_ref !== null) || candidates[0]);
  }

  return done(general);
}

/** Runs one regex and group map on a message (used when teaching a format). */
export function testPattern(
  text: string,
  regexStr: string,
  groupMap: SmsGroupMap,
  today: Date = new Date()
): ParsedSms {
  const empty = (pattern_name: string, provider: SmsProvider): ParsedSms => ({
    provider,
    amount: null,
    entry_date: formatDateYYYYMMDD(today),
    date_missing: true,
    transaction_ref: null,
    sender_name: null,
    sender_phone: null,
    note: null,
    raw_message: text,
    success: false,
    pattern_name,
  });

  let match: RegExpMatchArray | null;
  try {
    match = text.match(new RegExp(regexStr, "i"));
  } catch (err: any) {
    return empty(`Regex Error: ${err.message}`, "UNKNOWN");
  }
  if (!match) {
    return empty("Pattern Did Not Match", ((groupMap.provider as SmsProvider) || "UNKNOWN") as SmsProvider);
  }

  const fields = extractGroups(text, match, groupMap, today);
  return {
    provider: ((groupMap.provider as SmsProvider) || "OTHER") as SmsProvider,
    ...fields,
    success: !!(fields.amount && fields.transaction_ref),
    pattern_name: "Test Result",
  };
}

export interface ExtractedFields {
  amount?: string | number | null;
  transaction_ref?: string | null;
  sender_name?: string | null;
  sender_phone?: string | null;
  date?: string | null;
  note?: string | null;
}

export interface GeneratedPattern {
  pattern_regex: string;
  amount_group: number | null;
  ref_group: number | null;
  sender_group: number | null;
  phone_group: number | null;
  date_group: number | null;
  note_group: number | null;
  date_missing: boolean;
  test_result: ParsedSms;
}

/**
 * Builds a regex from one example message and the values the user marked
 * in it (amount, ID, sender...), then checks it against that example.
 */
export function generateRegexPattern(
  exampleSms: string,
  extracted: ExtractedFields,
  today: Date = new Date()
): GeneratedPattern {
  const sms = exampleSms.trim();

  type Field = "amount" | "ref" | "sender" | "phone" | "date" | "note";
  interface TokenItem {
    field: Field;
    start: number;
    end: number;
    regexCapture: string;
  }

  const tokens: TokenItem[] = [];
  const addToken = (field: Field, val: string | number | null | undefined, capture: string) => {
    if (!val) return;
    const strVal = String(val).trim();
    if (!strVal) return;
    const idx = sms.indexOf(strVal);
    if (idx !== -1) tokens.push({ field, start: idx, end: idx + strVal.length, regexCapture: capture });
  };

  addToken("amount", extracted.amount, "([\\d,]+\\.?\\d*)");
  addToken("ref", extracted.transaction_ref, "([A-Za-z0-9/_\\-]+)");
  addToken("phone", extracted.sender_phone, "(\\+?\\d{9,15})");
  addToken("date", extracted.date, "(\\d{4}-\\d{2}-\\d{2}|\\d{2}[/-]\\d{2}[/-]\\d{4})");
  addToken("sender", extracted.sender_name, "([A-Za-z0-9\\s.,&'\\-]+?)");
  addToken("note", extracted.note, "([^.\\n\\r]+?)");

  tokens.sort((a, b) => a.start - b.start);

  const nonOverlapping: TokenItem[] = [];
  let lastEnd = 0;
  for (const t of tokens) {
    if (t.start >= lastEnd) {
      nonOverlapping.push(t);
      lastEnd = t.end;
    }
  }

  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  // Numbers in the fixed text (balances, fees, times) change from one message
  // to the next, so any number is accepted there.
  const literal = (s: string) =>
    s
      .split(/(\d[\d,]*(?:\.\d+)?)/)
      .map((part, i) => (i % 2 ? "\\d[\\d,]*(?:\\.\\d+)?" : escape(part)))
      .join("");

  let pattern = "";
  let currentIndex = 0;
  const groupMap: Partial<Record<Field, number>> = {};

  nonOverlapping.forEach((t, i) => {
    const literalBefore = sms.slice(currentIndex, t.start);
    if (literalBefore.length > 0) pattern += literal(literalBefore);
    pattern += t.regexCapture;
    groupMap[t.field] = i + 1;
    currentIndex = t.end;
  });

  // What follows the last marked value must be there too (its punctuation and
  // next word), or a name at the end would be cut to one letter.
  const rest = sms.slice(currentIndex);
  if (!rest.trim()) {
    pattern += "\\s*$";
  } else {
    const next = rest.match(/^\s*[^\sA-Za-z0-9]*\s*[A-Za-z]*/)?.[0] ?? "";
    if (next.trim()) pattern += literal(next);
    pattern += "[\\s\\S]*";
  }

  const match = sms.match(new RegExp(pattern, "i"));

  const amountGroup = groupMap.amount || null;
  const refGroup = groupMap.ref || null;
  const senderGroup = groupMap.sender || null;
  const phoneGroup = groupMap.phone || null;
  const dateGroup = groupMap.date || null;
  const noteGroup = groupMap.note || null;
  const dateMissing = !extracted.date || !dateGroup;

  const testResult: ParsedSms = {
    provider: "OTHER",
    amount: amountGroup && match ? cleanAmount(match[amountGroup]) : null,
    transaction_ref: refGroup && match ? match[refGroup].trim() : null,
    sender_name: senderGroup && match ? match[senderGroup].trim() : null,
    sender_phone: phoneGroup && match ? match[phoneGroup].trim() : null,
    entry_date: dateGroup && match ? normalizeDate(match[dateGroup], today).date : formatDateYYYYMMDD(today),
    date_missing: dateMissing,
    note: noteGroup && match ? match[noteGroup].trim() : null,
    raw_message: sms,
    success: !!(match && (amountGroup ? match[amountGroup] : true)),
    pattern_name: "Auto-Generated Pattern",
  };

  return {
    pattern_regex: pattern,
    amount_group: amountGroup,
    ref_group: refGroup,
    sender_group: senderGroup,
    phone_group: phoneGroup,
    date_group: dateGroup,
    note_group: noteGroup,
    date_missing: dateMissing,
    test_result: testResult,
  };
}
