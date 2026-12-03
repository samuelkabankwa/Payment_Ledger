// Tests for the SMS reader. Every message below is made up: the names,
// phone numbers, amounts and transaction IDs are not real.

process.env.TZ = "UTC";

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  parseSms,
  parseMtn,
  parseTelecel,
  parseAT,
  testPattern,
  generateRegexPattern,
  normalizeDate,
  cleanAmount,
} from "./parse";
import type { SmsPatternDef } from "../types";

const today = new Date(2026, 11, 3); // 2026-12-03
const TODAY = "2026-12-03";

const pick = (r: any) => ({
  provider: r.provider,
  amount: r.amount,
  transaction_ref: r.transaction_ref,
  sender_name: r.sender_name,
  sender_phone: r.sender_phone ?? null,
  entry_date: r.entry_date,
  date_missing: r.date_missing,
  note: r.note,
  success: r.success,
});

describe("helpers", () => {
  test("cleanAmount", () => {
    assert.equal(cleanAmount("1,234.567"), 1234.57);
    assert.equal(cleanAmount(""), null);
    assert.equal(cleanAmount("abc"), null);
  });

  test("normalizeDate accepts ISO, DD/MM/YYYY and falls back to today", () => {
    assert.deepEqual(normalizeDate("2026-11-28", today), { date: "2026-11-28", isMissing: false });
    assert.deepEqual(normalizeDate("01/12/2026", today), { date: "2026-12-01", isMissing: false });
    assert.deepEqual(normalizeDate("2026/1/5", today), { date: "2026-01-05", isMissing: false });
    assert.deepEqual(normalizeDate("", today), { date: TODAY, isMissing: true });
    assert.deepEqual(normalizeDate("not a date", today), { date: TODAY, isMissing: true });
  });
});

describe("MTN MoMo", () => {
  test("payment received, with reference note", () => {
    const sms =
      "Payment received for GHS 410.00 from Kwame Mensah Current Balance: GHS 1,234.50 . " +
      "Available Balance: GHS 1,234.50. Reference: Car week 3. Transaction ID: 12345678901. Fee charged: GHS0.00";
    assert.deepEqual(pick(parseSms(sms, { today })), {
      provider: "MTN",
      amount: 410,
      transaction_ref: "12345678901",
      sender_name: "Kwame Mensah",
      sender_phone: null,
      entry_date: TODAY,
      date_missing: true,
      note: "Car week 3",
      success: true,
    });
  });

  test("payment received with the amount split by a space and 'Reference.' note", () => {
    const sms =
      "Payment received for GHS 1250 50 from KOFI ASANTE\n\nCurrent Balance: GHS\n\n3000.75. Available\n\n" +
      "Balance: GHS\n\n3000.75 Reference.\n\nWeek 6 car. Transaction ID 12312312312.\n\nTRANSACTION FEE: 0.00";
    assert.deepEqual(pick(parseSms(sms, { today })), {
      provider: "MTN",
      amount: 1250.5,
      transaction_ref: "12312312312",
      sender_name: "KOFI ASANTE",
      sender_phone: null,
      entry_date: TODAY,
      date_missing: true,
      note: "Week 6 car",
      success: true,
    });
  });

  test("a plain amount followed by 'from' is not mistaken for split pesewas", () => {
    const r = parseMtn("Payment received for GHS 300 from ADWOA LARBI Current Balance: GHS 900.00. Transaction ID: 45645645645.", today);
    assert.equal(r?.amount, 300);
    assert.equal(r?.sender_name, "ADWOA LARBI");
  });

  test("cash in received", () => {
    const r = parseSms(
      "Cash In received for GHS 200.00 from AKWASI STORES. Current Balance GHS 500.00. Transaction ID: 99887766554.",
      { today }
    );
    assert.equal(r.provider, "MTN");
    assert.equal(r.amount, 200);
    assert.equal(r.sender_name, "AKWASI STORES");
    assert.equal(r.transaction_ref, "99887766554");
    assert.equal(r.success, true);
  });

  test("you have received, with phone and date", () => {
    const r = parseSms(
      "MTN Mobile Money: You have received GHS 1,050.00 from AMA SERWAA (233241234567) on 2026-11-28 at 14:05:11. " +
        "Your new balance is GHS 1,100.00. Transaction ID: 55443322110.",
      { today }
    );
    assert.deepEqual(pick(r), {
      provider: "MTN",
      amount: 1050,
      transaction_ref: "55443322110",
      sender_name: "AMA SERWAA",
      sender_phone: "233241234567",
      entry_date: "2026-11-28",
      date_missing: false,
      note: null,
      success: true,
    });
  });

  test("payment received from ... for GHS", () => {
    const r = parseMtn("MoMo: Payment received from YAW BOATENG for GHS 150.00. Transaction ID: 11122233344.", today);
    assert.equal(r?.amount, 150);
    assert.equal(r?.sender_name, "YAW BOATENG");
    assert.equal(r?.success, true);
  });

  test("payment of GHS ... received from", () => {
    const r = parseMtn("MoMo: Payment of GHS 75.50 received from ESI OWUSU. Transaction ID: 22233344455.", today);
    assert.equal(r?.amount, 75.5);
    assert.equal(r?.sender_name, "ESI OWUSU");
  });

  test("ignores Telecel and AT messages", () => {
    assert.equal(parseMtn("Telecel Cash: You have received GHS 5.00", today), null);
    assert.equal(parseMtn("AT Money: You have received GHS 5.00", today), null);
  });
});

describe("Telecel Cash", () => {
  test("leading 16-digit ID, phone - name, date and Ref note", () => {
    const sms =
      "0000012345678901 Confirmed. You have received GHS56.00 from 233201234567 - MENSAH-KOFI on 2026-11-20 at 06:26:04. " +
      "Ref: Week 4. Your Telecel Cash balance is GHS 80.00.";
    assert.deepEqual(pick(parseSms(sms, { today })), {
      provider: "TELECEL",
      amount: 56,
      transaction_ref: "0000012345678901",
      sender_name: "MENSAH-KOFI",
      sender_phone: "233201234567",
      entry_date: "2026-11-20",
      date_missing: false,
      note: "Week 4",
      success: true,
    });
  });

  test("name without phone and a Transaction ID", () => {
    const r = parseTelecel(
      "Telecel Cash: You have received GHS 30.00 from KWESI APPIAH on 2026-11-25. Transaction ID: AB12CD34.",
      today
    );
    assert.equal(r?.amount, 30);
    assert.equal(r?.sender_name, "KWESI APPIAH");
    assert.equal(r?.sender_phone, null);
    assert.equal(r?.entry_date, "2026-11-25");
    assert.equal(r?.transaction_ref, "AB12CD34");
    assert.equal(r?.success, true);
  });
});

describe("AT Money", () => {
  test("sender with phone and reference", () => {
    const r = parseAT("AT Money: You have received GHS 40.00 from ABENA DARKO (0271234567). Reference: 7766554433.", today);
    assert.deepEqual(pick(r), {
      provider: "AT",
      amount: 40,
      transaction_ref: "7766554433",
      sender_name: "ABENA DARKO",
      sender_phone: "0271234567",
      entry_date: TODAY,
      date_missing: true,
      note: null,
      success: true,
    });
  });
});

describe("unknown messages", () => {
  test("fall back to the generic reader", () => {
    const r = parseSms("You got GHS 20 by cash on 01/12/2026 ID: XY99", { today });
    assert.equal(r.pattern_name, "Generic Fallback");
    assert.equal(r.provider, "UNKNOWN");
    assert.equal(r.amount, 20);
    assert.equal(r.transaction_ref, "XY99");
    assert.equal(r.entry_date, "2026-12-01");
  });

  test("empty text does not crash", () => {
    const r = parseSms("", { today });
    assert.equal(r.success, false);
    assert.equal(r.amount, null);
  });
});

describe("taught formats", () => {
  const bank: SmsPatternDef = {
    name: "Bank",
    provider: "BANK",
    pattern_regex: "Credit of GHS ([\\d,.]+) ref (\\w+) from (.+?)\\.",
    amount_group: 1,
    ref_group: 2,
    sender_group: 3,
    is_active: true,
  };
  const sms = "Credit of GHS 300.00 ref QQ11 from KOJO ANTWI.";

  test("are tried before the built-in readers", () => {
    const r = parseSms(sms, { today, patterns: [bank] });
    assert.equal(r.pattern_name, "Custom Pattern: Bank");
    assert.equal(r.provider, "BANK");
    assert.equal(r.amount, 300);
    assert.equal(r.transaction_ref, "QQ11");
    assert.equal(r.sender_name, "KOJO ANTWI");
    assert.equal(r.date_missing, false);
  });

  test("inactive or broken formats are skipped", () => {
    const broken: SmsPatternDef = { ...bank, name: "Broken", pattern_regex: "(" };
    const r = parseSms(sms, { today, patterns: [broken, { ...bank, is_active: false }] });
    assert.equal(r.pattern_name, "Generic Fallback");
  });

  test("testPattern reports a bad regex instead of throwing", () => {
    const r = testPattern(sms, "(", {}, today);
    assert.equal(r.success, false);
    assert.match(r.pattern_name ?? "", /^Regex Error/);
  });

  test("a generated pattern reads new messages of the same format", () => {
    const gen = generateRegexPattern(
      "Credit of GHS 300.00 ref QQ11 from KOJO ANTWI. Thanks",
      { amount: "300.00", transaction_ref: "QQ11", sender_name: "KOJO ANTWI" },
      today
    );
    assert.equal(gen.amount_group, 1);
    assert.equal(gen.ref_group, 2);
    assert.equal(gen.test_result.amount, 300);

    const r = parseSms("Credit of GHS 1,000.00 ref ZZ22 from AKUA NYARKO. Thanks", {
      today,
      patterns: [{ name: "Generated", provider: "BANK", is_active: true, ...gen }],
    });
    assert.equal(r.amount, 1000);
    assert.equal(r.transaction_ref, "ZZ22");
  });

  test("current behaviour: a sender name at the end is cut to its first letter", () => {
    // Known weakness carried over from the server: when nothing fixed
    // follows the sender, the lazy capture stops after one character.
    const gen = generateRegexPattern(
      "Credit of GHS 300.00 ref QQ11 from KOJO ANTWI. Thanks",
      { amount: "300.00", transaction_ref: "QQ11", sender_name: "KOJO ANTWI" },
      today
    );
    assert.equal(gen.test_result.sender_name, "K");
  });
});
