// Tests for guessing which worker sent a payment. Names and numbers are made up.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { compareTwoStrings, matchSender, normalizeName, normalizePhone } from "./match";
import type { WorkerForMatching } from "../types";

const workers: WorkerForMatching[] = [
  {
    id: "w1",
    name: "Kwame Mensah",
    phone: "0241234567",
    status: "ACTIVE",
    aliases: [{ alias_name: "K. Mensah Ventures" }],
  },
  { id: "w2", name: "Ama Serwaa", phone: null, status: "INACTIVE" },
  { id: "w3", name: "Yaw Boateng", phone: "0209999999", status: "CLEARED" },
];

describe("compareTwoStrings (same as the string-similarity package)", () => {
  test("published examples", () => {
    assert.equal(compareTwoStrings("healed", "sealed"), 0.8);
    assert.equal(
      compareTwoStrings(
        "Olive-green table for sale, in extremely good condition.",
        "For sale: table in very good  condition, olive green in colour."
      ),
      0.6060606060606061
    );
  });

  test("edge cases", () => {
    assert.equal(compareTwoStrings("", ""), 1);
    assert.equal(compareTwoStrings("a", "b"), 0);
    assert.equal(compareTwoStrings("ab cd", "abcd"), 1); // spaces ignored
  });
});

describe("normalizing", () => {
  test("names", () => {
    assert.equal(normalizeName("  MENSAH-KOFI_jnr. "), "mensah kofi jnr");
  });

  test("phones compare on the last 9 digits", () => {
    assert.equal(normalizePhone("233241234567"), "241234567");
    assert.equal(normalizePhone("024 123 4567"), "241234567");
    assert.equal(normalizePhone(null), null);
  });
});

describe("matchSender", () => {
  test("phone number match wins", () => {
    const r = matchSender(workers, "Somebody Else", "233241234567");
    assert.equal(r?.id, "w1");
    assert.equal(r?.matched_on, "phone");
    assert.equal(r?.similarity, 1);
  });

  test("matches a name in capitals, including inactive workers", () => {
    const r = matchSender(workers, "AMA SERWAA");
    assert.equal(r?.id, "w2");
    assert.equal(r?.matched_on, "name");
    assert.equal(r?.similarity, 1);
  });

  test("matches a remembered alias", () => {
    const r = matchSender(workers, "K MENSAH VENTURES");
    assert.equal(r?.id, "w1");
    assert.equal(r?.matched_on, "alias");
    assert.equal(r?.matched_text, "K. Mensah Ventures");
  });

  test("never suggests a cleared worker", () => {
    assert.equal(matchSender(workers, "Yaw Boateng", "0209999999"), null);
  });

  test("no suggestion when nothing is close or no name is given", () => {
    assert.equal(matchSender(workers, "Zzz"), null);
    assert.equal(matchSender(workers, ""), null);
    assert.equal(matchSender(workers, null), null);
  });
});
