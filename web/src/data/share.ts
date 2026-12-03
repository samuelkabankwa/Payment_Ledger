// Creating and opening share files (.pledger) on this device.
// The file format itself lives in core/src/share.

import {
  TABLES,
  countRecords,
  looksLikeZip,
  readBackupFile,
  createShareFile,
  planImport,
  readShareFile,
  shareFileName,
  type ImportPlan,
  type ShareFile,
  type ShareManifest,
} from '@ledger/core';
import { db } from './db';
import { getDevice } from './device';
import { saveFile } from './exports';
import { recordCopy } from './safety';

/** One line per import, newest first, kept on this device only. */
export interface ImportHistoryItem {
  imported_at: string;
  from_device_id: string;
  from_device_name: string;
  file_created_at: string;
  changes: number;
}

const HISTORY_KEY = 'import_history';
const HISTORY_LIMIT = 50;

/** Makes a share file of everything on this device and saves it. */
export async function downloadShareFile(): Promise<ShareManifest['counts']> {
  const device = await getDevice();
  const now = new Date();
  const data = await db.snapshot();
  const bytes = await createShareFile(data, device, now);
  // Phones do not know the .pledger type; plain data travels best through other apps.
  await saveFile(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }), shareFileName(now));
  await recordCopy('share');
  return countRecords(data);
}

/**
 * Opens a share file (.pledger) or a backup (.json, from this app or the old
 * server) and works out what it would change. Saves nothing.
 */
export async function previewShareFile(file: Blob): Promise<{ file: ShareFile; plan: ImportPlan }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const shared = looksLikeZip(bytes) ? await readShareFile(bytes) : readBackupFile(new TextDecoder().decode(bytes));
  const device = await getDevice();
  return { file: shared, plan: planImport(await db.snapshot(), shared, device.device_id) };
}

/**
 * Saves a share file's records. The merge is worked out again inside the
 * save, so anything recorded here since the preview is kept too.
 */
export async function importShareFile(file: ShareFile): Promise<ImportPlan> {
  const device = await getDevice();
  return db.transaction('rw', [db.workers, db.aliases, db.entries, db.sms_patterns, db.meta], async () => {
    const plan = planImport(await db.snapshot(), file, device.device_id);
    if (plan.report.nothing_new) return plan;

    // Merging only adds or replaces records, so writing the merged tables
    // over the old ones loses nothing.
    for (const t of TABLES) {
      await (db[t] as any).bulkPut(plan.merged[t]);
    }

    const history = (await db.getMeta<ImportHistoryItem[]>(HISTORY_KEY)) ?? [];
    const item: ImportHistoryItem = {
      imported_at: new Date().toISOString(),
      from_device_id: file.manifest.from.device_id,
      from_device_name: file.manifest.from.device_name,
      file_created_at: file.manifest.created_at,
      changes: plan.report.changes.length,
    };
    await db.setMeta(HISTORY_KEY, [item, ...history].slice(0, HISTORY_LIMIT));
    return plan;
  });
}
