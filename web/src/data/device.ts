// This device's identity, created on first run. The name can be changed
// later in settings (Phase 8); until then it is "This device".

import { newDevice, type DeviceInfo } from '@ledger/core';
import { db } from './db';

const KEY = 'device';
let cached: Promise<DeviceInfo> | null = null;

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
