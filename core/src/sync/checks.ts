// Things in a ledger a person should look at, mostly after merging copies
// from several devices. Nothing here changes data; the app asks the user.

import type { LedgerData } from "../records";
import { compareTwoStrings, normalizeName, normalizePhone } from "../sms/match";
import { live } from "./meta";

/** Names this similar (0–1) are flagged as possibly the same person. */
export const DUPLICATE_NAME_SIMILARITY = 0.9;

export interface DuplicatePayment {
  /** The transaction ID shared by more than one entry. */
  transaction_ref: string;
  entry_ids: string[];
}

export interface PossibleDuplicateWorker {
  worker_ids: [string, string];
  reason: "same_phone" | "similar_name";
  similarity: number;
}

export interface OrphanRecord {
  table: "entries" | "aliases";
  id: string;
  worker_id: string;
  /** The worker was deleted on some device, or was never received. */
  worker_state: "deleted" | "missing";
}

export interface LedgerProblems {
  duplicate_payments: DuplicatePayment[];
  possible_duplicate_workers: PossibleDuplicateWorker[];
  orphans: OrphanRecord[];
}

export const hasProblems = (p: LedgerProblems) =>
  p.duplicate_payments.length + p.possible_duplicate_workers.length + p.orphans.length > 0;

/** The same MoMo transaction recorded more than once (e.g. on two phones). */
export function findDuplicatePayments(data: LedgerData): DuplicatePayment[] {
  const groups = new Map<string, string[]>();
  for (const e of live(data.entries)) {
    const ref = e.transaction_ref?.trim().toUpperCase();
    if (!ref) continue;
    groups.set(ref, [...(groups.get(ref) ?? []), e.id]);
  }
  return [...groups]
    .filter(([, ids]) => ids.length > 1)
    .map(([transaction_ref, ids]) => ({ transaction_ref, entry_ids: ids.sort() }))
    .sort((a, b) => (a.transaction_ref < b.transaction_ref ? -1 : 1));
}

/** One person added separately on two devices gets two IDs; spot them. */
export function findPossibleDuplicateWorkers(data: LedgerData): PossibleDuplicateWorker[] {
  const workers = live(data.workers).sort((a, b) => (a.id < b.id ? -1 : 1));
  const found: PossibleDuplicateWorker[] = [];

  for (let i = 0; i < workers.length; i++) {
    for (let j = i + 1; j < workers.length; j++) {
      const a = workers[i], b = workers[j];
      const pa = normalizePhone(a.phone), pb = normalizePhone(b.phone);
      if (pa && pa.length >= 9 && pa === pb) {
        found.push({ worker_ids: [a.id, b.id], reason: "same_phone", similarity: 1 });
        continue;
      }
      const score = compareTwoStrings(normalizeName(a.name), normalizeName(b.name));
      if (score >= DUPLICATE_NAME_SIMILARITY) {
        found.push({ worker_ids: [a.id, b.id], reason: "similar_name", similarity: Math.round(score * 100) / 100 });
      }
    }
  }
  return found;
}

/** Payments or aliases whose worker is deleted or was never received. */
export function findOrphans(data: LedgerData): OrphanRecord[] {
  const workers = new Map(data.workers.map((w) => [w.id, w]));
  const state = (id: string): OrphanRecord["worker_state"] | null => {
    const w = workers.get(id);
    if (!w) return "missing";
    return w.deleted_at === null ? null : "deleted";
  };

  const orphans: OrphanRecord[] = [];
  for (const table of ["entries", "aliases"] as const) {
    for (const r of live<{ id: string; worker_id: string } & any>(data[table])) {
      const s = state(r.worker_id);
      if (s) orphans.push({ table, id: r.id, worker_id: r.worker_id, worker_state: s });
    }
  }
  return orphans;
}

export function findProblems(data: LedgerData): LedgerProblems {
  return {
    duplicate_payments: findDuplicatePayments(data),
    possible_duplicate_workers: findPossibleDuplicateWorkers(data),
    orphans: findOrphans(data),
  };
}
