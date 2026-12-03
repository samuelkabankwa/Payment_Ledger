// Keeping records safe on this device: when a copy (backup or share file)
// was last made, whether the browser has promised to keep the data, and
// whether to remind the person to make a copy. Rules are in core/src/safety.

import { backupReminder, snoozeUntil, type ReminderState } from '@ledger/core';
import { db } from './db';
import { getDevice, requestPersistentStorage } from './device';
import { isNativeApp } from '../native/sharedFiles';

const LAST_COPY_KEY = 'last_copy';
const SNOOZE_KEY = 'backup_reminder_snoozed_until';
const STORAGE_DISMISSED_KEY = 'storage_warning_dismissed';

export interface LastCopy {
  at: string;
  kind: 'backup' | 'share';
}

export interface StorageStatus {
  /**
   * True when the data will not be cleared to free space: always in the
   * phone app (removed only by uninstalling or clearing its storage), and in
   * a browser once it has granted persistent storage.
   */
  protected: boolean;
  native: boolean;
  /** Space used by this app, in bytes, when the browser says. */
  usage: number | null;
}

export interface SafetyStatus {
  lastCopy: LastCopy | null;
  reminder: ReminderState;
  storage: StorageStatus;
  /** Show the "this browser may clear your data" warning. */
  storageWarning: boolean;
}

const listeners = new Set<() => void>();

/** Calls `listener` after a copy is made or a warning is dismissed. */
export function onSafetyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const changed = () => listeners.forEach((l) => l());

/** Notes that a full copy of the records now exists outside this device. */
export async function recordCopy(kind: LastCopy['kind']): Promise<void> {
  await db.setMeta(LAST_COPY_KEY, { at: new Date().toISOString(), kind } satisfies LastCopy);
  changed();
}

export async function snoozeBackupReminder(): Promise<void> {
  await db.setMeta(SNOOZE_KEY, snoozeUntil());
  changed();
}

export async function dismissStorageWarning(): Promise<void> {
  await db.setMeta(STORAGE_DISMISSED_KEY, true);
  changed();
}

/** Asks the browser again to keep the data. Returns whether it agreed. */
export async function retryPersistentStorage(): Promise<boolean> {
  const granted = await requestPersistentStorage();
  changed();
  return granted;
}

async function storageStatus(): Promise<StorageStatus> {
  let usage: number | null = null;
  try {
    usage = (await navigator.storage?.estimate?.())?.usage ?? null;
  } catch {
    // Not offered by this browser.
  }
  if (isNativeApp) return { protected: true, native: true, usage };
  let persisted = false;
  try {
    persisted = (await navigator.storage?.persisted?.()) ?? false;
  } catch {
    // Not offered by this browser.
  }
  return { protected: persisted, native: false, usage };
}

export async function getSafetyStatus(now = new Date()): Promise<SafetyStatus> {
  const [device, data, lastCopy, snoozedUntil, dismissed, storage] = await Promise.all([
    getDevice(),
    db.snapshot(),
    db.getMeta<LastCopy>(LAST_COPY_KEY),
    db.getMeta<string>(SNOOZE_KEY),
    db.getMeta<boolean>(STORAGE_DISMISSED_KEY),
    storageStatus(),
  ]);
  const reminder = backupReminder({
    now,
    role: device.role,
    lastCopyAt: lastCopy?.at ?? null,
    snoozedUntil: snoozedUntil ?? null,
    data,
  });
  const hasRecords = data.workers.length > 0;
  return {
    lastCopy: lastCopy ?? null,
    reminder,
    storage,
    storageWarning: !storage.protected && hasRecords && dismissed !== true,
  };
}
