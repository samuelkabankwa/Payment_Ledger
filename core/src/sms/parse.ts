// Reads mobile money SMS messages (MTN MoMo, Telecel Cash, AT Money and
// formats the user has taught the app) into a payment: amount, transaction
// ID, sender, phone, date and note.
//
// Moved from the server (api/src/services/smsParser.service.ts) with the
// message patterns unchanged. Differences from the server version:
//  • taught formats are passed in instead of read from the database;
//  • "today" can be passed in, so results do not depend on the clock.

import type { ParsedSms, SmsGroupMap, SmsPatternDef, SmsProvider } from "../types";

export interface ParseOptions {
  /** Formats taught by the user, newest first. Inactive ones are skipped. */
  patterns?: SmsPatternDef[];
  /** Date used when the message has none. Defaults to now. */
  today?: Date;
}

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

/** Normalizes date string into YYYY-MM-DD; falls back to today. */
export function normalizeDate(
  rawDateStr?: string | null,
  today: Date = new Date()
): { date: string; isMissing: boolean } {
  if (!rawDateStr || !rawDateStr.trim()) {
    return { date: formatDateYYYYMMDD(today), isMissing: true };
  }
  const clean = rawDateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return { date: clean, isMissing: false };
  }
  const parts = clean.split(/[/-]/);
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      return {
        date: `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`,
        isMissing: false,
      };
    } else if (parts[2].length === 4) {
      return {
        date: `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`,
        isMissing: false,
      };
    }
  }
  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) {
    return { date: formatDateYYYYMMDD(parsed), isMissing: false };
  }
  return { date: formatDateYYYYMMDD(today), isMissing: true };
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
  const refMatch = text.match(/Reference[:.]\s*(.+?)(?:\.\s*(?:Transaction ID|Trans ID|Current Balance)|$)/i);
  if (refMatch) note = refMatch[1].trim();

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
  let amount: number | null = null;
  const amountMatch = text.match(/(?:GHS|GH[¢c]|GHC)\s*([\d,]+\.?\d*)/i);
  if (amountMatch) amount = cleanAmount(amountMatch[1]);

  let transactionRef: string | null = null;
  const txMatch = text.match(
    /(?:Transaction ID|Trans\.?\s*ID|Txn\.?\s*ID|Tx ID|Reference ID|Ref ID|Ref|ID)[:\s]+([A-Za-z0-9/_-]+)/i
  );
  if (txMatch) {
    transactionRef = txMatch[1].trim();
  } else {
    const numMatch = text.match(/\b\d{10,18}\b/);
    if (numMatch) transactionRef = numMatch[0];
  }

  let senderName: string | null = null;
  const senderMatch = text.match(
    /(?:from|by|Transfer From:?)\s+([A-Za-z0-9\s-]+?)(?:\s+(?:Current Balance|Available Balance|on|\.|\n|$))/i
  );
  if (senderMatch) senderName = senderMatch[1].trim().replace(/[.,;]+$/, "");

  let entryDate = formatDateYYYYMMDD(today);
  let dateMissing = true;
  const dateMatch = text.match(/(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/);
  if (dateMatch) {
    const d = normalizeDate(dateMatch[1], today);
    entryDate = d.date;
    dateMissing = d.isMissing;
  }

  let provider: SmsProvider = "UNKNOWN";
  if (/MTN|MoMo/i.test(text)) provider = "MTN";
  else if (TELECEL_MARK.test(text)) provider = "TELECEL";
  else if (AT_MARK.test(text)) provider = "AT";
  else if (/Bank|Credit Alert|GhanaPay/i.test(text)) provider = "BANK";

  return {
    provider,
    amount,
    entry_date: entryDate,
    date_missing: dateMissing,
    transaction_ref: transactionRef,
    sender_name: senderName,
    sender_phone: null,
    note: null,
    raw_message: text,
    success: !!(amount && transactionRef),
    pattern_name: "Generic Fallback",
  };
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
  const text = (rawText || "").trim();
  const today = options.today ?? new Date();

  const customResult = parseWithPatterns(text, options.patterns ?? [], today);
  if (customResult && customResult.success) return customResult;

  const isTelecelText = TELECEL_LEADING_ID.test(text) || TELECEL_MARK.test(text);
  const isAtText = AT_MARK.test(text);

  if (isTelecelText) {
    const r = parseTelecel(text, today);
    if (r && r.success) return r;
  }
  if (isAtText) {
    const r = parseAT(text, today);
    if (r && r.success) return r;
  }

  const mtnResult = parseMtn(text, today);
  if (mtnResult && mtnResult.success) return mtnResult;

  if (!isTelecelText) {
    const r = parseTelecel(text, today);
    if (r && r.success) return r;
  }
  if (!isAtText) {
    const r = parseAT(text, today);
    if (r && r.success) return r;
  }

  const candidates = [
    customResult,
    isTelecelText ? parseTelecel(text, today) : mtnResult,
    isTelecelText ? mtnResult : parseTelecel(text, today),
    parseAT(text, today),
  ].filter((r): r is ParsedSms => !!r && (r.amount !== null || r.transaction_ref !== null));

  if (candidates.length > 0) {
    return candidates.find((c) => c.amount !== null && c.transaction_ref !== null) || candidates[0];
  }

  return parseGeneric(text, today);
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

  let pattern = "";
  let currentIndex = 0;
  const groupMap: Partial<Record<Field, number>> = {};

  nonOverlapping.forEach((t, i) => {
    const literalBefore = sms.slice(currentIndex, t.start);
    if (literalBefore.length > 0) pattern += escape(literalBefore);
    pattern += t.regexCapture;
    groupMap[t.field] = i + 1;
    currentIndex = t.end;
  });

  if (currentIndex < sms.length) {
    const snippet = sms.slice(currentIndex).trim().slice(0, 30);
    if (snippet) pattern += `.*?(?:${escape(snippet)})?`;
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
