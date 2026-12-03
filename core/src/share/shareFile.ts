// The share file (.pledger): how ledger records move between devices.
//
// It is a zip archive that only this app reads. Inside:
//   manifest.json  who made it, when, what it holds, and a checksum
//   ledger.json    every record, including deletions (a full copy, so
//                  importing any newer file brings a device fully up to date)
//   README.txt     a note for anyone who opens it by hand
//
// Opening a file never changes anything by itself: the app first shows what
// would change (planImport), and saves only when the person agrees.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { SCHEMA_VERSION, TABLES, type DeviceInfo, type LedgerData, type TableName } from "../records";
import { mergeLedger, type MergeReport } from "../sync/merge";
import { InvalidRecordError, validateLedger } from "./validate";

export const SHARE_FORMAT = "payment-ledger-share";
/** Version of the file layout. Raised when the layout changes. */
export const SHARE_FORMAT_VERSION = 1;
export const SHARE_EXTENSION = ".pledger";
export const SHARE_MIME_TYPE = "application/vnd.paymentledger.share+zip";

/** Largest share file accepted, unpacked (far above any real ledger). */
const MAX_UNPACKED_BYTES = 100 * 1024 * 1024;

export interface ShareCounts {
  workers: number;
  payments: number;
  debts: number;
  /** Salary payments (version 2). Missing in files from version 1. */
  salaries?: number;
  aliases: number;
  sms_patterns: number;
  /** Deleted records carried so the deletions reach other devices. */
  deleted: number;
}

export interface ShareManifest {
  format: typeof SHARE_FORMAT;
  format_version: number;
  schema_version: number;
  app: string;
  created_at: string;
  from: Pick<DeviceInfo, "device_id" | "device_name" | "role">;
  /** Records that are not deleted, by kind. */
  counts: ShareCounts;
  /** SHA-256 of ledger.json, to catch files damaged on the way. */
  ledger_sha256: string;
}

export interface ShareFile {
  manifest: ShareManifest;
  data: LedgerData;
}

export type ShareFileErrorCode = "NOT_OUR_FILE" | "NEWER_APP" | "DAMAGED" | "INVALID";

/** A share file that cannot be used. The message is meant for the person. */
export class ShareFileError extends Error {
  constructor(
    readonly code: ShareFileErrorCode,
    message: string,
    readonly detail?: string
  ) {
    super(message);
    this.name = "ShareFileError";
  }
}

const README = `This file holds records from the Payment Ledger app.

To use it, open it with the Payment Ledger app (or choose "Open share file"
inside the app). The app shows what will change before saving anything.

Please do not edit or rename the files inside: the app checks them and will
refuse a changed copy. For a spreadsheet you can read, use "Export Excel"
in the app instead.
`;

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function countRecords(data: LedgerData): ShareCounts {
  const liveOf = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => r.deleted_at === null);
  const entries = liveOf(data.entries);
  return {
    workers: liveOf(data.workers).length,
    payments: entries.filter((e) => e.type === "PAYMENT").length,
    debts: entries.filter((e) => e.type === "DEBT_ADDED").length,
    salaries: entries.filter((e) => e.type === "SALARY_PAID").length,
    aliases: liveOf(data.aliases).length,
    sms_patterns: liveOf(data.sms_patterns).length,
    deleted: TABLES.reduce((n, t) => n + data[t].filter((r) => r.deleted_at !== null).length, 0),
  };
}

/** Packs this device's whole ledger into a share file. */
export async function createShareFile(
  data: LedgerData,
  device: Pick<DeviceInfo, "device_id" | "device_name" | "role">,
  now = new Date()
): Promise<Uint8Array> {
  const ledgerBytes = strToU8(JSON.stringify(data));
  const manifest: ShareManifest = {
    format: SHARE_FORMAT,
    format_version: SHARE_FORMAT_VERSION,
    schema_version: SCHEMA_VERSION,
    app: "Payment Ledger",
    created_at: now.toISOString(),
    from: { device_id: device.device_id, device_name: device.device_name, role: device.role },
    counts: countRecords(data),
    ledger_sha256: await sha256(ledgerBytes),
  };
  // The manifest goes first so it can be read without unpacking the rest.
  return zipSync(
    {
      "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
      "ledger.json": ledgerBytes,
      "README.txt": strToU8(README),
    },
    { level: 6, mtime: now }
  );
}

/**
 * A file name people can recognise, e.g. "Ledger 2026-12-03 1405.pledger".
 * The device name stays inside the file: names show wherever a file is sent.
 */
export function shareFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` + `${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `Ledger ${stamp}${SHARE_EXTENSION}`;
}

const NOT_OURS = "This is not a Payment Ledger share file.";

function unpack(bytes: Uint8Array): Record<string, Uint8Array> {
  let total = 0;
  try {
    return unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_UNPACKED_BYTES) throw new ShareFileError("DAMAGED", "This share file is too large to be real.");
        return f.name === "manifest.json" || f.name === "ledger.json";
      },
    });
  } catch (err) {
    if (err instanceof ShareFileError) throw err;
    throw new ShareFileError("NOT_OUR_FILE", NOT_OURS, err instanceof Error ? err.message : String(err));
  }
}

function parseJson(bytes: Uint8Array | undefined, what: string): unknown {
  if (!bytes) throw new ShareFileError("NOT_OUR_FILE", NOT_OURS, `${what} is missing`);
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    throw new ShareFileError("DAMAGED", "This share file is damaged and cannot be read.", `${what} is not readable`);
  }
}

/**
 * Opens a share file and checks it fully. Throws ShareFileError when it is
 * not ours, made by a newer app, damaged, or holds invalid records.
 */
export async function readShareFile(bytes: Uint8Array): Promise<ShareFile> {
  const files = unpack(bytes);
  const manifest = parseJson(files["manifest.json"], "manifest.json") as Partial<ShareManifest> | null;

  if (!manifest || manifest.format !== SHARE_FORMAT) {
    throw new ShareFileError("NOT_OUR_FILE", NOT_OURS, "unknown format");
  }
  if (
    typeof manifest.format_version !== "number" ||
    typeof manifest.schema_version !== "number" ||
    manifest.format_version > SHARE_FORMAT_VERSION ||
    manifest.schema_version > SCHEMA_VERSION
  ) {
    throw new ShareFileError(
      "NEWER_APP",
      "This file was made by a newer version of Payment Ledger. Update the app on this device, then open the file again."
    );
  }

  const ledgerBytes = files["ledger.json"];
  if (!ledgerBytes) throw new ShareFileError("DAMAGED", "This share file is incomplete.", "ledger.json is missing");
  if (typeof manifest.ledger_sha256 !== "string" || (await sha256(ledgerBytes)) !== manifest.ledger_sha256) {
    throw new ShareFileError(
      "DAMAGED",
      "This share file was changed or damaged after it was made. Ask for a new copy.",
      "checksum does not match"
    );
  }

  let data: LedgerData;
  try {
    data = validateLedger(parseJson(ledgerBytes, "ledger.json"));
  } catch (err) {
    if (err instanceof InvalidRecordError) {
      throw new ShareFileError("INVALID", "This share file holds records the app cannot use.", err.message);
    }
    throw err;
  }

  const from = (manifest.from ?? {}) as Partial<ShareManifest["from"]>;
  return {
    manifest: {
      format: SHARE_FORMAT,
      format_version: manifest.format_version,
      schema_version: manifest.schema_version,
      app: String(manifest.app ?? "Payment Ledger"),
      created_at: String(manifest.created_at ?? ""),
      from: {
        device_id: String(from.device_id ?? ""),
        device_name: String(from.device_name ?? "Unknown device"),
        role: from.role === "viewer" ? "viewer" : "recorder",
      },
      // Recounted rather than trusted.
      counts: countRecords(data),
      ledger_sha256: manifest.ledger_sha256,
    },
    data,
  };
}

// ── Import preview ───────────────────────────────────────────────────────

export interface ChangeCounts {
  added: number;
  updated: number;
  deleted: number;
  restored: number;
}

export interface ImportSummary {
  workers: ChangeCounts;
  payments: ChangeCounts;
  debts: ChangeCounts;
  salaries: ChangeCounts;
  aliases: ChangeCounts;
  sms_patterns: ChangeCounts;
  /** Names of workers who are new or whose records change, for the preview. */
  workers_affected: string[];
  /** Records where this device already had a newer version. */
  kept_local: number;
}

export interface ImportPlan {
  manifest: ShareManifest;
  /** The file was made on this same device. */
  same_device: boolean;
  /** The merged ledger that would be saved. */
  merged: LedgerData;
  report: MergeReport;
  summary: ImportSummary;
}

const zero = (): ChangeCounts => ({ added: 0, updated: 0, deleted: 0, restored: 0 });

/** Works out what importing a share file would change. Saves nothing. */
export function planImport(local: LedgerData, file: ShareFile, thisDeviceId: string): ImportPlan {
  const { data: merged, report } = mergeLedger(local, file.data);

  const summary: ImportSummary = {
    workers: zero(),
    payments: zero(),
    debts: zero(),
    salaries: zero(),
    aliases: zero(),
    sms_patterns: zero(),
    workers_affected: [],
    kept_local: TABLES.reduce((n, t) => n + report.tables[t].kept_local, 0),
  };

  const byId = Object.fromEntries(TABLES.map((t) => [t, new Map(merged[t].map((r) => [r.id, r]))])) as Record<
    TableName,
    Map<string, any>
  >;
  const affected = new Set<string>();

  for (const c of report.changes) {
    const record = byId[c.table].get(c.id);
    let bucket: ChangeCounts;
    if (c.table === "entries") {
      bucket =
        record?.type === "DEBT_ADDED" ? summary.debts : record?.type === "SALARY_PAID" ? summary.salaries : summary.payments;
    } else {
      bucket = summary[c.table];
    }
    bucket[c.kind]++;
    const workerId = c.table === "workers" ? c.id : record?.worker_id;
    if (workerId) affected.add(workerId);
  }

  summary.workers_affected = [...affected]
    .map((id) => byId.workers.get(id)?.name as string | undefined)
    .filter((n): n is string => !!n)
    .sort((a, b) => a.localeCompare(b));

  return {
    manifest: file.manifest,
    same_device: file.manifest.from.device_id === thisDeviceId,
    merged,
    report,
    summary,
  };
}
