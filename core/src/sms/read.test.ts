// Tests for reading messages from every service: MTN MoMo, Telecel Cash,
// AT Money, G-Money and banks, money in and money out. Every message below
// is made up: the names, phone numbers, amounts and IDs are not real. The
// wording follows the shapes these services use, which change over time, so
// small changes in wording are tested too.

process.env.TZ = "UTC";

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseSms, generateRegexPattern } from "./parse";
import { detectDirection, detectProvider, normalizeCurrency, normalizeDate, readAnyMessage } from "./read";

const today = new Date(2026, 11, 3); // 2026-12-03
const TODAY = "2026-12-03";
const read = (sms: string) => parseSms(sms, { today });

const pick = (r: any) => ({
  provider: r.provider,
  direction: r.direction,
  amount: r.amount,
  transaction_ref: r.transaction_ref,
  sender_name: r.sender_name,
  sender_phone: r.sender_phone ?? null,
  entry_date: r.entry_date,
  note: r.note,
  success: r.success,
});

describe("money received, every service", () => {
  test("MTN: payment received, written with GH₵", () => {
    const r = read(
      "Payment received for GH₵ 250.00 from ESI MENSAH Current Balance: GH₵ 900.00 . Available Balance: GH₵ 900.00. " +
        "Reference: car. Transaction ID: 60011122233. TRANSACTION FEE: 0.00"
    );
    assert.deepEqual(pick(r), {
      provider: "MTN",
      direction: "IN",
      amount: 250,
      transaction_ref: "60011122233",
      sender_name: "ESI MENSAH",
      sender_phone: null,
      entry_date: TODAY,
      note: "car",
      success: true,
    });
  });

  test("MTN: an empty reference is no note", () => {
    const r = read(
      "Payment received for GHS 40.00 from ADJOA SAM Current Balance: GHS 90.00 . Available Balance: GHS 90.00. Reference: . Transaction ID: 60099988877. TRANSACTION FEE: 0.00"
    );
    assert.equal(r.success, true);
    assert.equal(r.note, null);
  });

  test("Telecel: amount before 'received from', phone after the name, date with a month name", () => {
    const r = read(
      "0000020011122233 Confirmed. GHS75.00 received from KWAKU DUAH 0201234567 on 28-Nov-2026 at 09:15:00. Ref: week 2. " +
        "Your Telecel Cash balance is GHS 100.00."
    );
    assert.deepEqual(pick(r), {
      provider: "TELECEL",
      direction: "IN",
      amount: 75,
      transaction_ref: "0000020011122233",
      sender_name: "KWAKU DUAH",
      sender_phone: "0201234567",
      entry_date: "2026-11-28",
      note: "week 2",
      success: true,
    });
  });

  test("AT Money: phone before the name is split off", () => {
    const r = read("You have received GHS 10.00 from 0271234567 AMA BOAKYE. Your AT Money balance is GHS 25.00. Trans ID: 31122334455.");
    assert.deepEqual(pick(r), {
      provider: "AT",
      direction: "IN",
      amount: 10,
      transaction_ref: "31122334455",
      sender_name: "AMA BOAKYE",
      sender_phone: "0271234567",
      entry_date: TODAY,
      note: null,
      success: true,
    });
  });

  test("G-Money", () => {
    const r = read(
      "G-Money: You have received GHS 150.00 from YAW FRIMPONG (0551234567) on 01/12/2026. Your G-Money balance is GHS 300.00. Transaction ID: GM2612010001."
    );
    assert.deepEqual(pick(r), {
      provider: "GMONEY",
      direction: "IN",
      amount: 150,
      transaction_ref: "GM2612010001",
      sender_name: "YAW FRIMPONG",
      sender_phone: "0551234567",
      entry_date: "2026-12-01",
      note: null,
      success: true,
    });
  });

  test("bank credit alert with labelled amount, reference number and description", () => {
    const r = read("Credit Alert! Acct: 1234XXXX5678 Amt: GHS 500.00 Desc: KOFI ADJEI week 5 Date: 02-12-2026 Bal: GHS 2,450.00 Ref No: FT26336ABC12");
    assert.equal(r.provider, "BANK");
    assert.equal(r.direction, "IN");
    assert.equal(r.amount, 500);
    assert.equal(r.transaction_ref, "FT26336ABC12");
    assert.equal(r.entry_date, "2026-12-02");
    assert.equal(r.note, "KOFI ADJEI week 5");
    assert.equal(r.success, true);
  });

  test("the balance is not taken for the amount, even when it comes first", () => {
    const r = read("Your balance is GHS 1,000.00. You have received GHS 200.00 from PAPA ARTHUR. Transaction ID: 80011122233.");
    assert.equal(r.amount, 200);
    assert.equal(r.sender_name, "PAPA ARTHUR");
    assert.equal(r.direction, "IN");
  });

  test("a message from an unknown service is still read", () => {
    const r = read("Zeepay: You received GHC 60.00 from NANA AMA 0241234567 on 30/11/26. TID: ZP99887766");
    assert.equal(r.amount, 60);
    assert.equal(r.transaction_ref, "ZP99887766");
    assert.equal(r.sender_name, "NANA AMA");
    assert.equal(r.sender_phone, "0241234567");
    assert.equal(r.entry_date, "2026-11-30");
    assert.equal(r.success, true);
  });
});

describe("money going out is recognised", () => {
  test("MTN: payment made to someone", () => {
    const r = read(
      "Payment made for GHS 50.00 to DAVID BOATENG. Current Balance: GHS 450.00. Reference: school fees. Transaction ID: 70011122233. Fee charged: GHS 0.50"
    );
    assert.equal(r.direction, "OUT");
    assert.equal(r.amount, 50);
    assert.equal(r.transaction_ref, "70011122233");
    assert.equal(r.sender_name, null);
  });

  test("MTN: cash out at an agent", () => {
    const r = read("Cash Out made for GHS 100.00 to KASOA AGENT ENT. Current Balance: GHS 20.00 Financial Transaction Id: 70033344455. Fee charged: GHS 1.00");
    assert.equal(r.direction, "OUT");
    assert.equal(r.amount, 100);
    assert.equal(r.transaction_ref, "70033344455");
  });

  test("MTN: sent to another network; the other side's empty ID is ignored", () => {
    const r = read(
      "Your payment of GHS 20.00 to TELECEL PUSH has been completed at 2026-11-30 10:12:00. Your new balance: GHS 80.00. Fee was GHS 0.00 Tax was GHS 0.00. " +
        "Reference: KOFI, 0201234567,1. Financial Transaction Id: 70022233344. External Transaction Id: -."
    );
    assert.equal(r.direction, "OUT");
    assert.equal(r.amount, 20);
    assert.equal(r.transaction_ref, "70022233344");
    assert.equal(r.entry_date, "2026-11-30");
    assert.equal(r.sender_phone, null);
  });

  test("Telecel: you have sent", () => {
    const r = read(
      "0000015061132227 Confirmed. You have sent GHS50.00 to 0241234567 - JOHN MENSAH on 2026-11-10 at 13:51:07. Your Telecel Cash balance is GHS654.03."
    );
    assert.equal(r.provider, "TELECEL");
    assert.equal(r.direction, "OUT");
    assert.equal(r.amount, 50);
    assert.equal(r.transaction_ref, "0000015061132227");
    assert.equal(r.sender_name, null);
  });

  test("AirtelTigo: TXN number first", () => {
    const r = read("TXN 987654321. GHS 30.00 sent to KWAME ASANTE (0271234567). Balance: GHS 120.50. Thank you for using AirtelTigo Money.");
    assert.equal(r.provider, "AT");
    assert.equal(r.direction, "OUT");
    assert.equal(r.amount, 30);
    assert.equal(r.transaction_ref, "987654321");
  });

  test("a data bundle message is not a payment", () => {
    const r = read("Y'ello! You have successfully purchased 1GB Data Bundle and received 1GB.");
    assert.equal(r.success, false);
  });
});

describe("helpers", () => {
  test("detectDirection", () => {
    assert.equal(detectDirection("Payment received for GHS 5.00 from A"), "IN");
    assert.equal(detectDirection("You have sent GHS 5.00 to A"), "OUT");
    assert.equal(detectDirection("GHS 5.00 has been sent to your wallet"), "IN");
    assert.equal(detectDirection("Your account has been credited with GHS 5.00"), "IN");
    assert.equal(detectDirection("Debit Alert: GHS 5.00"), "OUT");
    assert.equal(detectDirection("Hello"), null);
  });

  test("detectProvider", () => {
    assert.equal(detectProvider("Your Vodafone Cash balance"), "TELECEL");
    assert.equal(detectProvider("Thank you for using AirtelTigo Money."), "AT");
    assert.equal(detectProvider("Your G-Money balance"), "GMONEY");
    assert.equal(detectProvider("MTN Mobile Money: ..."), "MTN");
    assert.equal(detectProvider("Ecobank: your account was credited"), "BANK");
    assert.equal(detectProvider("hello"), "UNKNOWN");
  });

  test("normalizeCurrency", () => {
    assert.equal(normalizeCurrency("GH₵ 5, GH¢5, GHC 5, ₵5"), "GHS 5, GHS5, GHS 5, GHS5");
  });

  test("normalizeDate reads month names, short years and dots", () => {
    for (const [raw, want] of [
      ["28 Nov 2026", "2026-11-28"],
      ["28-Nov-2026", "2026-11-28"],
      ["28th November 2026", "2026-11-28"],
      ["Nov 28, 2026", "2026-11-28"],
      ["28/11/26", "2026-11-28"],
      ["28.11.2026", "2026-11-28"],
    ]) {
      assert.deepEqual(normalizeDate(raw, today), { date: want, isMissing: false }, raw);
    }
    assert.deepEqual(normalizeDate("40/13/2026", today), { date: TODAY, isMissing: true });
  });

  test("readAnyMessage on its own", () => {
    const r = readAnyMessage("Cash In received for GHS 200.00 from AKWASI STORES. Current Balance GHS 500.00. Transaction ID: 99887766554.", today);
    assert.equal(r.amount, 200);
    assert.equal(r.sender_name, "AKWASI STORES");
    assert.equal(r.transaction_ref, "99887766554");
    assert.equal(r.direction, "IN");
  });
});

describe("teaching a format", () => {
  test("a taught format still reads messages with a different balance", () => {
    const gen = generateRegexPattern(
      "Credit of GHS 300.00 ref QQ11 from KOJO ANTWI. Bal GHS 1,000.00. Thanks",
      { amount: "300.00", transaction_ref: "QQ11", sender_name: "KOJO ANTWI" },
      today
    );
    assert.equal(gen.test_result.sender_name, "KOJO ANTWI");
    const r = parseSms("Credit of GHS 75.50 ref RR22 from AKUA NYARKO. Bal GHS 2,345.10. Thanks", {
      today,
      patterns: [{ name: "Taught", provider: "BANK", is_active: true, ...gen }],
    });
    assert.equal(r.pattern_name, "Custom Pattern: Taught");
    assert.equal(r.amount, 75.5);
    assert.equal(r.transaction_ref, "RR22");
    assert.equal(r.sender_name, "AKUA NYARKO");
  });

  test("a value at the very end of the message", () => {
    const gen = generateRegexPattern("Received GHS 40.00 from ABA KUMI ID 5566", { amount: "40.00", transaction_ref: "5566" }, today);
    assert.equal(gen.test_result.transaction_ref, "5566");
    assert.match(gen.pattern_regex, /\\s\*\$$/);
  });
});
