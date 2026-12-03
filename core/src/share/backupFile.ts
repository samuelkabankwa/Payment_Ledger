// Backup files (.json) opened like share files, so they get the same checks
// and the same "what will change" preview before anything is saved.
//
// Two kinds are understood:
//  • a backup from the old server version (GET /backup.json): records keep
//    their old IDs and are marked as from the old server, so importing the
//    same old backup on two devices never makes duplicates;
//  • a backup made by this app ("Backup" button), which holds every record
//    including deletions.

import { SCHEMA_VERSION } from "../records";
import { LEGACY_DEVICE_ID, LegacyBackupError, fromLegacyBackup, isLegacyBackup } from "../legacy";
import { SHARE_FORMAT, SHARE_FORMAT_VERSION, ShareFileError, countRecords, type ShareFile } from "./shareFile";
import { InvalidRecordError, validateLedger } from "./validate";

export const BACKUP_FORMAT = "payment-ledger-backup";

/** Shown in the import preview as where old-server records came from. */
export const LEGACY_SOURCE_NAME = "Old Payment Ledger server";

const NOT_A_BACKUP = "This is not a Payment Ledger share file or backup.";

/** True when the bytes look like a zip (share files are zips). */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function validated(raw: unknown) {
  try {
    return validateLedger(raw);
  } catch (err) {
    if (err instanceof InvalidRecordError) {
      throw new ShareFileError("INVALID", "This backup holds records the app cannot use.", err.message);
    }
    throw err;
  }
}

const timeOr = (value: unknown, fallback: string) => {
  const t = Date.parse(String(value ?? ""));
  return Number.isNaN(t) ? fallback : new Date(t).toISOString();
};

/**
 * Reads a backup file's text into the same shape as an opened share file.
 * Throws ShareFileError when it is not a backup this app understands.
 */
export function readBackupFile(text: string, now = new Date()): ShareFile {
  let json: any;
  try {
    json = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new ShareFileError("NOT_OUR_FILE", NOT_A_BACKUP, "not JSON");
  }

  if (isLegacyBackup(json)) {
    let data;
    try {
      data = validated(fromLegacyBackup(json, now));
    } catch (err) {
      if (err instanceof LegacyBackupError) {
        throw new ShareFileError("INVALID", "This old backup could not be read.", err.message);
      }
      throw err;
    }
    return {
      manifest: {
        format: SHARE_FORMAT,
        format_version: SHARE_FORMAT_VERSION,
        schema_version: SCHEMA_VERSION,
        app: "Payment Ledger (old server)",
        created_at: timeOr(json.exported_at, now.toISOString()),
        from: { device_id: LEGACY_DEVICE_ID, device_name: LEGACY_SOURCE_NAME, role: "recorder" },
        counts: countRecords(data),
        ledger_sha256: "",
      },
      data,
    };
  }

  if (json && json.format === BACKUP_FORMAT) {
    if (typeof json.schema_version !== "number" || json.schema_version > SCHEMA_VERSION) {
      throw new ShareFileError(
        "NEWER_APP",
        "This backup was made by a newer version of Payment Ledger. Update the app on this device, then open it again."
      );
    }
    const data = validated(json.data);
    return {
      manifest: {
        format: SHARE_FORMAT,
        format_version: SHARE_FORMAT_VERSION,
        schema_version: json.schema_version,
        app: "Payment Ledger",
        created_at: timeOr(json.exported_at, now.toISOString()),
        from: {
          device_id: String(json.device?.device_id ?? ""),
          device_name: String(json.device?.device_name ?? "Unknown device"),
          role: "recorder",
        },
        counts: countRecords(data),
        ledger_sha256: "",
      },
      data,
    };
  }

  throw new ShareFileError("NOT_OUR_FILE", NOT_A_BACKUP, "unknown JSON");
}
