// Guesses which worker sent a payment, from the sender name and phone
// number read out of the SMS.
//
// Moved from the server (api/src/services/fuzzyMatch.service.ts). The
// worker list is passed in instead of read from the database, and the
// name similarity score is computed here, giving the same results as the
// "string-similarity" package the server used.

import type { WorkerForMatching } from "../types";

export const SIMILARITY_THRESHOLD = 0.6;

export interface SuggestedWorker {
  id: string;
  name: string;
  phone: string | null;
  matched_on: "name" | "alias" | "phone";
  matched_text: string;
  similarity: number;
}

/**
 * Similarity of two strings from 0 to 1 (Sørensen–Dice on letter pairs,
 * spaces ignored). Same result as string-similarity's compareTwoStrings.
 */
export function compareTwoStrings(first: string, second: string): number {
  first = first.replace(/\s+/g, "");
  second = second.replace(/\s+/g, "");

  if (first === second) return 1;
  if (first.length < 2 || second.length < 2) return 0;

  const firstBigrams = new Map<string, number>();
  for (let i = 0; i < first.length - 1; i++) {
    const bigram = first.substring(i, i + 2);
    firstBigrams.set(bigram, (firstBigrams.get(bigram) ?? 0) + 1);
  }

  let intersectionSize = 0;
  for (let i = 0; i < second.length - 1; i++) {
    const bigram = second.substring(i, i + 2);
    const count = firstBigrams.get(bigram) ?? 0;
    if (count > 0) {
      firstBigrams.set(bigram, count - 1);
      intersectionSize++;
    }
  }

  return (2.0 * intersectionSize) / (first.length + second.length - 2);
}

/** Lowercase, hyphens/underscores to spaces, drop other symbols, collapse spaces. */
export function normalizeName(str: string): string {
  return str
    .toLowerCase()
    .replace(/[-_]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Last 9 digits, so 233XXXXXXXXX and 0XXXXXXXXX compare equal. */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

/**
 * Finds the most likely worker for a payment. A phone number match wins
 * outright; otherwise the closest name or alias at or above the threshold.
 * Cleared workers are not suggested.
 */
export function matchSender(
  workers: WorkerForMatching[],
  senderName: string | null,
  senderPhone?: string | null
): SuggestedWorker | null {
  const candidates = workers.filter((w) => !w.status || w.status === "ACTIVE" || w.status === "INACTIVE");

  const normSenderPhone = normalizePhone(senderPhone);
  if (normSenderPhone) {
    for (const worker of candidates) {
      const normWorkerPhone = normalizePhone(worker.phone);
      if (normWorkerPhone && normWorkerPhone === normSenderPhone) {
        return {
          id: worker.id,
          name: worker.name,
          phone: worker.phone,
          matched_on: "phone",
          matched_text: worker.phone || senderPhone || "",
          similarity: 1.0,
        };
      }
    }
  }

  if (!senderName || senderName.trim().length === 0) return null;

  const normSender = normalizeName(senderName);
  let best: SuggestedWorker | null = null;
  let highestScore = 0;

  for (const worker of candidates) {
    const nameScore = compareTwoStrings(normSender, normalizeName(worker.name));
    if (nameScore > highestScore && nameScore >= SIMILARITY_THRESHOLD) {
      highestScore = nameScore;
      best = {
        id: worker.id,
        name: worker.name,
        phone: worker.phone,
        matched_on: "name",
        matched_text: worker.name,
        similarity: Math.round(nameScore * 100) / 100,
      };
    }

    for (const alias of worker.aliases ?? []) {
      const aliasScore = compareTwoStrings(normSender, normalizeName(alias.alias_name));
      if (aliasScore > highestScore && aliasScore >= SIMILARITY_THRESHOLD) {
        highestScore = aliasScore;
        best = {
          id: worker.id,
          name: worker.name,
          phone: worker.phone,
          matched_on: "alias",
          matched_text: alias.alias_name,
          similarity: Math.round(aliasScore * 100) / 100,
        };
      }
    }
  }

  return best;
}
