// Merging a ledger received from another device into this one.
//
// Rules, per record (matched by id):
//  • a record this device does not have is added;
//  • when both have it, the version edited more times wins (higher rev);
//    if equal, the later edit time wins; if still equal, the device ID,
//    then the content itself decide, so every device picks the same one;
//  • deletions are ordinary edits, so they spread like any other change.
//
// Because the winner is always the same whichever side it is on, merging
// gives the same result in any order, and merging the same file twice
// changes nothing.

import { TABLES, type LedgerData, type SyncMeta, type TableName } from "../records";
import { findProblems, type LedgerProblems } from "./checks";

export type ChangeKind = "added" | "updated" | "deleted" | "restored";

export interface RecordChange {
  table: TableName;
  id: string;
  kind: ChangeKind;
}

export interface TableStats {
  /** New records (not counting ones that arrive already deleted). */
  added: number;
  /** Records changed by the incoming copy. */
  updated: number;
  /** Records deleted by the incoming copy. */
  deleted: number;
  /** Deleted records brought back by the incoming copy. */
  restored: number;
  /** Records where this device already had a newer version. */
  kept_local: number;
  /** Records identical on both sides. */
  same: number;
  /** Deleted records this device never had (kept so the deletion spreads). */
  added_deleted: number;
}

export interface MergeReport {
  tables: Record<TableName, TableStats>;
  /** What the incoming copy changed here, for the import preview. */
  changes: RecordChange[];
  /** True when the merge changes nothing on this device. */
  nothing_new: boolean;
  /** Things a person should look at in the merged ledger. */
  problems: LedgerProblems;
}

/** Same JSON for the same content, whatever the key order. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v
  );
}

const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** Positive when a should win over b, negative when b wins, 0 when identical. */
export function compareVersions(a: SyncMeta, b: SyncMeta): number {
  if (a.rev !== b.rev) return a.rev - b.rev;
  const ta = time(a.updated_at), tb = time(b.updated_at);
  if (ta !== tb) return ta - tb;
  if (a.updated_by !== b.updated_by) return a.updated_by > b.updated_by ? 1 : -1;
  const ca = canonical(a), cb = canonical(b);
  return ca === cb ? 0 : ca > cb ? 1 : -1;
}

const emptyStats = (): TableStats => ({
  added: 0,
  updated: 0,
  deleted: 0,
  restored: 0,
  kept_local: 0,
  same: 0,
  added_deleted: 0,
});

/** One winner per id, sorted by id so results compare equal. */
function byId<T extends SyncMeta>(records: T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const r of records) {
    const existing = map.get(r.id);
    if (!existing || compareVersions(r, existing) > 0) map.set(r.id, r);
  }
  return map;
}

export function mergeTable<T extends SyncMeta>(
  table: TableName,
  local: T[],
  incoming: T[]
): { records: T[]; stats: TableStats; changes: RecordChange[] } {
  const result = byId(local);
  const stats = emptyStats();
  const changes: RecordChange[] = [];

  for (const inc of byId(incoming).values()) {
    const mine = result.get(inc.id);

    if (!mine) {
      result.set(inc.id, inc);
      if (inc.deleted_at === null) {
        stats.added++;
        changes.push({ table, id: inc.id, kind: "added" });
      } else {
        stats.added_deleted++;
      }
      continue;
    }

    const cmp = compareVersions(inc, mine);
    if (cmp === 0) {
      stats.same++;
    } else if (cmp < 0) {
      stats.kept_local++;
    } else {
      result.set(inc.id, inc);
      const kind: ChangeKind =
        mine.deleted_at === null && inc.deleted_at !== null
          ? "deleted"
          : mine.deleted_at !== null && inc.deleted_at === null
            ? "restored"
            : "updated";
      stats[kind]++;
      changes.push({ table, id: inc.id, kind });
    }
  }

  const records = [...result.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { records, stats, changes };
}

/** Merges a received ledger into this device's ledger. Inputs are not changed. */
export function mergeLedger(local: LedgerData, incoming: LedgerData): { data: LedgerData; report: MergeReport } {
  const data = {} as LedgerData;
  const tables = {} as Record<TableName, TableStats>;
  const changes: RecordChange[] = [];

  for (const t of TABLES) {
    const merged = mergeTable(t, local[t] as SyncMeta[], (incoming[t] ?? []) as SyncMeta[]);
    (data as any)[t] = merged.records;
    tables[t] = merged.stats;
    changes.push(...merged.changes);
  }

  const nothing_new = changes.length === 0 && TABLES.every((t) => tables[t].added_deleted === 0);

  return { data, report: { tables, changes, nothing_new, problems: findProblems(data) } };
}
