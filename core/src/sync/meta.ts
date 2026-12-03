// Creating, changing and deleting records. All changes should go through
// these helpers so the sync fields are always kept right.

import type { DeviceInfo, SyncMeta } from "../records";

type Fields<T> = Omit<T, keyof SyncMeta>;

const META_KEYS: (keyof SyncMeta)[] = ["id", "created_at", "created_by", "rev", "updated_at", "updated_by", "deleted_at"];

/** A new permanent ID (random UUID). */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}

/** A fresh identity for this device. */
export function newDevice(device_name: string, role: DeviceInfo["role"] = "recorder", now = new Date()): DeviceInfo {
  return { device_id: newId(), device_name: device_name.trim(), role, created_at: now.toISOString() };
}

export function isLive<T extends SyncMeta>(record: T): boolean {
  return record.deleted_at === null;
}

/** Only records that are not deleted. */
export function live<T extends SyncMeta>(records: T[]): T[] {
  return records.filter(isLive);
}

export function createRecord<T extends SyncMeta>(
  fields: Fields<T>,
  device: Pick<DeviceInfo, "device_id">,
  now = new Date(),
  id = newId()
): T {
  const at = now.toISOString();
  return {
    ...stripMeta(fields),
    id,
    created_at: at,
    created_by: device.device_id,
    rev: 1,
    updated_at: at,
    updated_by: device.device_id,
    deleted_at: null,
  } as T;
}

/**
 * Applies changes and bumps the edit counter. Returns the same object when
 * nothing actually changed, so saving an untouched form is not an edit.
 */
export function updateRecord<T extends SyncMeta>(
  record: T,
  changes: Partial<Fields<T>>,
  device: Pick<DeviceInfo, "device_id">,
  now = new Date()
): T {
  const clean = stripMeta(changes) as Partial<T>;
  const changed = Object.keys(clean).some(
    (k) => JSON.stringify((record as any)[k]) !== JSON.stringify((clean as any)[k])
  );
  if (!changed) return record;
  return bump({ ...record, ...clean }, device, now);
}

/** Marks a record deleted. It stays stored so the deletion can be shared. */
export function deleteRecord<T extends SyncMeta>(record: T, device: Pick<DeviceInfo, "device_id">, now = new Date()): T {
  if (record.deleted_at !== null) return record;
  return bump({ ...record, deleted_at: now.toISOString() }, device, now);
}

/** Brings a deleted record back (the "undo" for deleteRecord). */
export function restoreRecord<T extends SyncMeta>(record: T, device: Pick<DeviceInfo, "device_id">, now = new Date()): T {
  if (record.deleted_at === null) return record;
  return bump({ ...record, deleted_at: null }, device, now);
}

function bump<T extends SyncMeta>(record: T, device: Pick<DeviceInfo, "device_id">, now: Date): T {
  return { ...record, rev: record.rev + 1, updated_at: now.toISOString(), updated_by: device.device_id };
}

function stripMeta<T extends object>(obj: T): T {
  const copy: any = { ...obj };
  for (const k of META_KEYS) delete copy[k];
  return copy;
}
