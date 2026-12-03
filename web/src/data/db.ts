// The on-device database (IndexedDB through Dexie). The phone app and the
// PC browser keep their own copy here; copies are shared with share files.
//
// Records are never erased: deletions set deleted_at so they can reach
// other devices (see core/src/sync).

import Dexie, { type Table } from 'dexie';
import type {
  AliasRecord,
  DeviceInfo,
  EntryRecord,
  LedgerData,
  SmsPatternRecord,
  WorkerRecord,
} from '@ledger/core';
import { TABLES, WORKER_V2_DEFAULTS } from '@ledger/core';

/** Per-device settings and bookkeeping (never shared). */
export interface MetaRow {
  key: string;
  value: unknown;
}

export class LedgerDb extends Dexie {
  workers!: Table<WorkerRecord, string>;
  aliases!: Table<AliasRecord, string>;
  entries!: Table<EntryRecord, string>;
  sms_patterns!: Table<SmsPatternRecord, string>;
  meta!: Table<MetaRow, string>;

  constructor(name = 'payment-ledger') {
    super(name);
    this.version(1).stores({
      workers: 'id, status, created_at',
      aliases: 'id, worker_id',
      entries: 'id, worker_id, transaction_ref, entry_date',
      sms_patterns: 'id, created_at',
      meta: 'key',
    });
    // Version 2 records: every existing worker pays back a debt; add the new fields.
    this.version(2)
      .stores({})
      .upgrade(async (tx) => {
        await tx.table('workers').toCollection().modify((w: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(WORKER_V2_DEFAULTS)) if (!(k in w)) w[k] = v;
        });
        await tx.table('entries').toCollection().modify((e: Record<string, unknown>) => {
          if (!('pay_period' in e)) e.pay_period = null;
        });
      });
  }

  /** Everything that is shared, read in one consistent snapshot. */
  async snapshot(): Promise<LedgerData> {
    return this.transaction('r', this.workers, this.aliases, this.entries, this.sms_patterns, async () => ({
      workers: await this.workers.toArray(),
      aliases: await this.aliases.toArray(),
      entries: await this.entries.toArray(),
      sms_patterns: await this.sms_patterns.toArray(),
    }));
  }

  /** Replaces the shared tables with the given data (used after a merge). */
  async replaceAll(data: LedgerData): Promise<void> {
    await this.transaction('rw', this.workers, this.aliases, this.entries, this.sms_patterns, async () => {
      for (const t of TABLES) {
        await this[t].clear();
        await (this[t] as Table<any, string>).bulkPut(data[t]);
      }
    });
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.meta.get(key))?.value as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.meta.put({ key, value });
  }
}

export const db = new LedgerDb();

export type { DeviceInfo };
