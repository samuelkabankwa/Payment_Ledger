// This device's identity and settings, kept on this device only.
//
// The name (e.g. "Kwame's phone") is shown to people who import this
// device's share files. The role decides whether the screens offer adding
// and changing records: a "viewer" only reads records and brings in share
// files. The role is a convenience, not a lock: anyone holding the device
// can switch it back.

import { newDevice, type DeviceInfo } from '@ledger/core';
import { db } from './db';

const KEY = 'device';
const SETUP_KEY = 'device_setup_done';
export const DEVICE_NAME_MAX = 40;

let cached: Promise<DeviceInfo> | null = null;
const listeners = new Set<(device: DeviceInfo) => void>();

export function getDevice(): Promise<DeviceInfo> {
  if (!cached) {
    cached = db.transaction('rw', db.meta, async () => {
      const existing = await db.getMeta<DeviceInfo>(KEY);
      if (existing) return existing;
      const created = newDevice('This device');
      await db.setMeta(KEY, created);
      return created;
    });
    cached.catch(() => (cached = null));
  }
  return cached;
}

/** Calls `listener` whenever the name or role changes. Returns an unsubscribe function. */
export function onDeviceChange(listener: (device: DeviceInfo) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Renames this device and/or changes its role. The id never changes. */
export async function updateDevice(changes: { device_name?: string; role?: DeviceInfo['role'] }): Promise<DeviceInfo> {
  const current = await getDevice();
  const device_name =
    changes.device_name === undefined ? current.device_name : changes.device_name.replace(/\s+/g, ' ').trim();
  if (!device_name) throw new Error('Please give this device a name.');
  if (device_name.length > DEVICE_NAME_MAX) throw new Error(`Please use a name of ${DEVICE_NAME_MAX} letters or fewer.`);
  const role = changes.role ?? current.role;
  if (role !== 'recorder' && role !== 'viewer') throw new Error('Unknown role.');

  const updated: DeviceInfo = { ...current, device_name, role };
  await db.transaction('rw', db.meta, async () => {
    await db.setMeta(KEY, updated);
    await db.setMeta(SETUP_KEY, true);
  });
  cached = Promise.resolve(updated);
  for (const l of listeners) l(updated);
  return updated;
}

/** True once this device has been named (or the setup was skipped). */
export async function isDeviceSetUp(): Promise<boolean> {
  return (await db.getMeta<boolean>(SETUP_KEY)) === true;
}

export async function markDeviceSetUp(): Promise<void> {
  await db.setMeta(SETUP_KEY, true);
}

/**
 * Asks the browser not to clear this app's data when space runs low.
 * Returns whether storage is protected. Safe to call more than once.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
