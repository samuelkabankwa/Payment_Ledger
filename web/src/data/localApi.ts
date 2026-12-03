// The app's data layer. It offers the same functions, inputs, results and
// errors the screens used to get from the server, but reads and writes the
// on-device database, so the app works with no server and no internet.
//
// Rules (required fields, duplicate transaction check, alias remembering)
// are carried over from the old server (api/src/services, api/src/schemas).

import {
  calculateSuggestedEndDate,
  createRecord,
  deleteRecord,
  restoreRecord,
  generateRegexPattern,
  leaderboard,
  listWorkers,
  live,
  matchSender,
  occupationAnalytics,
  overview,
  periodStatement,
  salaryPeriodFor,
  salarySummary,
  weeklySummary,
  parseSms as readSms,
  testPattern,
  updateRecord,
  workerAnalytics,
  workerDetail,
  workerEntries,
  workerMetrics,
  type AliasRecord,
  type EntryRecord,
  type SmsPatternRecord,
  type WorkerRecord,
  type WorkerScheme,
  type WorkerStatus,
} from '@ledger/core';
import { db } from './db';
import { getDevice } from './device';

/** Same shape as the server's errors, so the screens handle them unchanged. */
export class ApiError extends Error {
  status: number;
  details: any;
  constructor(status: number, details: any) {
    super(details.message || details.error || 'Request failed');
    this.status = status;
    this.details = details;
  }
}

const notFound = (what: string) => new ApiError(404, { error: `${what} not found` });
const invalid = (field: string, message: string) =>
  new ApiError(400, { error: 'Validation failed', message, details: { [field]: [message] } });

/** Results go through JSON like a server reply: dates become ISO strings. */
const out = <T>(value: T): any => JSON.parse(JSON.stringify(value));

const DEFAULT_MODES = ['Bank Transfer', 'Cash', 'Momo'];

// ---------------------------------------------------------------- helpers

const VIEW_ONLY_MESSAGE =
  'This device is set to view only. To add or change records here, switch it to Recorder in Settings.';

/** Viewer devices only read records; their screens hide these actions, and this stops the rest. */
async function requireRecorder() {
  if ((await getDevice()).role === 'viewer') {
    throw new ApiError(403, { error: 'View only', message: VIEW_ONLY_MESSAGE });
  }
}

const trimOrNull = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s.length ? s : null;
};

/** "YYYY-MM-DD" from a date input value or ISO time. */
function toDay(v: unknown, field: string): string {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (!s || isNaN(d.getTime())) throw invalid(field, 'A valid date is required');
  return d.toISOString().slice(0, 10);
}

function toAmount(v: unknown, field: string, rule: 'positive' | 'zero-or-more'): number {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !Number.isFinite(n)) throw invalid(field, 'A number is required');
  if (rule === 'positive' && n <= 0) throw invalid(field, 'Must be greater than 0');
  if (rule === 'zero-or-more' && n < 0) throw invalid(field, 'Must be greater than or equal to 0');
  return Math.round(n * 100) / 100;
}

const STATUSES: WorkerStatus[] = ['ACTIVE', 'CLEARED', 'INACTIVE'];

const isCash = (mode: string | null | undefined) => (mode ?? '').trim().toLowerCase() === 'cash';

const optAmount = (v: unknown, field: string): number | null =>
  v === undefined || v === null || v === '' ? null : toAmount(v, field, 'zero-or-more');

/** Scheme details sent by the add and edit worker screens. */
export interface SchemeInput {
  scheme?: WorkerScheme;
  item_price?: number | null;
  interest_rate?: number | null;
  salary_amount?: number | null;
  salary_frequency?: 'MONTHLY' | 'WEEKLY' | null;
  payday?: number | null;
  licence_number?: string | null;
  guarantor_name?: string | null;
  guarantor_phone?: string | null;
}

/** Checks scheme fields; for work and pay with a price, works out the debt (price plus interest). */
function schemeFields(data: SchemeInput & { initial_debt?: number; expected_weekly_payment?: number }, current?: WorkerRecord) {
  const scheme: WorkerScheme = data.scheme ?? current?.scheme ?? 'WORK_AND_PAY';
  if (scheme !== 'WORK_AND_PAY' && scheme !== 'SALARY') throw invalid('scheme', 'Unknown scheme');
  const f: Partial<WorkerRecord> = { scheme };
  for (const k of ['licence_number', 'guarantor_name', 'guarantor_phone'] as const) {
    if (data[k] !== undefined) f[k] = trimOrNull(data[k]);
  }
  if (scheme === 'SALARY') {
    const amount = data.salary_amount ?? current?.salary_amount;
    f.salary_amount = toAmount(amount, 'salary_amount', 'positive');
    const freq = data.salary_frequency ?? current?.salary_frequency ?? 'MONTHLY';
    if (freq !== 'MONTHLY' && freq !== 'WEEKLY') throw invalid('salary_frequency', 'Choose monthly or weekly');
    f.salary_frequency = freq;
    const payday = data.payday === undefined ? current?.payday ?? null : data.payday;
    if (payday !== null) {
      const max = freq === 'WEEKLY' ? 7 : 31;
      if (!Number.isInteger(Number(payday)) || Number(payday) < 1 || Number(payday) > max) {
        throw invalid('payday', freq === 'WEEKLY' ? 'Choose a day of the week' : 'Choose a day from 1 to 31');
      }
    }
    f.payday = payday === null ? null : Number(payday);
    f.item_price = null;
    f.interest_rate = null;
    f.initial_debt = 0;
    f.expected_weekly_payment = 0;
    return f;
  }
  f.salary_amount = null;
  f.salary_frequency = null;
  f.payday = null;
  if (data.item_price !== undefined) f.item_price = optAmount(data.item_price, 'item_price');
  if (data.interest_rate !== undefined) f.interest_rate = optAmount(data.interest_rate, 'interest_rate');
  const price = f.item_price !== undefined ? f.item_price : current?.item_price ?? null;
  const rate = f.interest_rate !== undefined ? f.interest_rate : current?.interest_rate ?? null;
  if (price !== null && (data.item_price !== undefined || data.interest_rate !== undefined)) {
    f.initial_debt = Math.round(price * (1 + (rate ?? 0) / 100) * 100) / 100;
  } else if (data.initial_debt !== undefined) {
    f.initial_debt = toAmount(data.initial_debt, 'initial_debt', 'zero-or-more');
  }
  if (data.expected_weekly_payment !== undefined || !current) {
    f.expected_weekly_payment = toAmount(data.expected_weekly_payment, 'expected_weekly_payment', 'positive');
  }
  return f;
}

function entryView(e: EntryRecord & Record<string, any>) {
  const mode = e.payment_mode;
  return { ...e, payment_mode_id: mode, payment_mode: mode ? { id: mode, name: mode } : null };
}

async function liveWorker(id: string): Promise<WorkerRecord> {
  const w = await db.workers.get(id);
  if (!w || w.deleted_at !== null) throw notFound('Worker');
  return w;
}

async function workerBalance(worker: WorkerRecord) {
  const entries = live(await db.entries.where('worker_id').equals(worker.id).toArray());
  return workerMetrics(worker, entries);
}

async function workerWithMetrics(worker: WorkerRecord) {
  const aliases = live(await db.aliases.where('worker_id').equals(worker.id).toArray());
  return out({ ...worker, ...(await workerBalance(worker)), aliases });
}

/**
 * Refuses a second entry with the same transaction ID. Letter case does not
 * matter ("ab12" is "AB12"), as in the check run after merging share files.
 */
async function assertRefFree(ref: string, ignoreId?: string) {
  const clash = live(await db.entries.where('transaction_ref').equalsIgnoreCase(ref).toArray()).find(
    (e) => e.id !== ignoreId
  );
  if (!clash) return;
  const owner = await db.workers.get(clash.worker_id);
  const name = owner?.name ?? 'another worker';
  throw new ApiError(409, {
    error: 'DUPLICATE_TRANSACTION',
    message:
      `Transaction reference ${ref} is already recorded under worker "${name}". ` +
      `If this transaction belongs to a different worker, the ref may have been entered against the wrong account.`,
    existing_entry: {
      id: clash.id,
      worker_id: clash.worker_id,
      worker_name: name,
      entry_date: clash.entry_date,
      amount: clash.amount,
      transaction_ref: clash.transaction_ref,
    },
  });
}

function resolveMode(data: { payment_mode_id?: string | null; payment_mode?: string | null }): string | null | undefined {
  const m = trimOrNull(data.payment_mode_id) ?? trimOrNull(data.payment_mode);
  return m ?? undefined;
}

// ---------------------------------------------------------------- the API

export const api = {
  // Workers
  async getWorkers(params?: { status?: string; occupation?: string; search?: string }) {
    const status = STATUSES.includes(params?.status as WorkerStatus) ? (params!.status as WorkerStatus) : undefined;
    return out(listWorkers(await db.snapshot(), { status, occupation: params?.occupation, search: params?.search }));
  },

  async getWorker(id: string) {
    const d = workerDetail(await db.snapshot(), id);
    if (!d) throw notFound('Worker');
    return out({ ...d, ledger_entries: d.ledger_entries.map(entryView) });
  },

  async createWorker(data: {
    name: string;
    phone?: string;
    occupation?: string;
    car_type?: string;
    number_plate?: string;
    initial_debt: number;
    expected_weekly_payment: number;
    start_date: string;
    expected_end_date?: string;
    status?: WorkerStatus;
    notes?: string;
    details?: Record<string, any>;
  } & SchemeInput) {
    await requireRecorder();
    const name = trimOrNull(data.name);
    if (!name) throw invalid('name', 'Name is required');
    const scheme = schemeFields(data);
    const initial_debt = scheme.initial_debt ?? toAmount(data.initial_debt, 'initial_debt', 'zero-or-more');
    const expected_weekly_payment = scheme.expected_weekly_payment!;
    const start_date = toDay(data.start_date, 'start_date');
    const expected_end_date =
      scheme.scheme === 'SALARY'
        ? start_date
        : data.expected_end_date
          ? toDay(data.expected_end_date, 'expected_end_date')
          : calculateSuggestedEndDate(new Date(`${start_date}T00:00:00Z`), initial_debt, expected_weekly_payment)
              .toISOString()
              .slice(0, 10);

    const device = await getDevice();
    const worker = createRecord<WorkerRecord>(
      {
        name,
        phone: trimOrNull(data.phone),
        occupation: data.occupation === undefined ? 'Driver' : String(data.occupation).trim(),
        car_type: trimOrNull(data.car_type),
        number_plate: trimOrNull(data.number_plate),
        initial_debt,
        expected_weekly_payment,
        start_date,
        expected_end_date,
        status: STATUSES.includes(data.status as WorkerStatus) ? (data.status as WorkerStatus) : 'ACTIVE',
        details: data.details ?? null,
        notes: trimOrNull(data.notes),
        scheme: scheme.scheme!,
        item_price: scheme.item_price ?? null,
        interest_rate: scheme.interest_rate ?? null,
        salary_amount: scheme.salary_amount ?? null,
        salary_frequency: scheme.salary_frequency ?? null,
        payday: scheme.payday ?? null,
        licence_number: scheme.licence_number ?? null,
        guarantor_name: scheme.guarantor_name ?? null,
        guarantor_phone: scheme.guarantor_phone ?? null,
      },
      device
    );
    await db.workers.add(worker);
    return out({ ...worker, ...workerMetrics(worker, []), aliases: [] });
  },

  async updateWorker(
    id: string,
    data: {
      name?: string;
      phone?: string;
      occupation?: string;
      car_type?: string;
      number_plate?: string;
      initial_debt?: number;
      expected_weekly_payment?: number;
      start_date?: string;
      expected_end_date?: string;
      status?: WorkerStatus;
      notes?: string;
      details?: Record<string, any>;
    } & SchemeInput
  ) {
    await requireRecorder();
    const changes: Partial<WorkerRecord> = {};
    const touchesScheme = (
      ['scheme', 'item_price', 'interest_rate', 'salary_amount', 'salary_frequency', 'payday', 'licence_number', 'guarantor_name', 'guarantor_phone'] as const
    ).some((k) => data[k] !== undefined);
    if (data.name !== undefined) {
      const name = trimOrNull(data.name);
      if (!name) throw invalid('name', 'Name is required');
      changes.name = name;
    }
    if (data.phone !== undefined) changes.phone = trimOrNull(data.phone);
    if (data.occupation !== undefined) changes.occupation = String(data.occupation).trim();
    if (data.car_type !== undefined) changes.car_type = trimOrNull(data.car_type);
    if (data.number_plate !== undefined) changes.number_plate = trimOrNull(data.number_plate);
    if (data.initial_debt !== undefined) changes.initial_debt = toAmount(data.initial_debt, 'initial_debt', 'zero-or-more');
    if (data.expected_weekly_payment !== undefined) {
      changes.expected_weekly_payment = toAmount(data.expected_weekly_payment, 'expected_weekly_payment', 'positive');
    }
    if (data.start_date) changes.start_date = toDay(data.start_date, 'start_date');
    if (data.expected_end_date) changes.expected_end_date = toDay(data.expected_end_date, 'expected_end_date');
    if (data.status !== undefined) {
      if (!STATUSES.includes(data.status)) throw invalid('status', 'Unknown status');
      changes.status = data.status;
    }
    if (data.details !== undefined) changes.details = data.details ?? null;
    if (data.notes !== undefined) changes.notes = trimOrNull(data.notes);

    const device = await getDevice();
    const updated = await db.transaction('rw', db.workers, async () => {
      const current = await liveWorker(id);
      if (touchesScheme) {
        const s = schemeFields(
          { ...data, initial_debt: changes.initial_debt, expected_weekly_payment: changes.expected_weekly_payment },
          current
        );
        Object.assign(changes, s);
        if (s.scheme === 'SALARY') changes.expected_end_date = changes.start_date ?? current.start_date;
      }
      // A new debt, weekly amount, start or scheme moves the planned end date, unless one was given.
      const scheme = changes.scheme ?? current.scheme;
      const plan = ['initial_debt', 'expected_weekly_payment', 'start_date', 'scheme'] as const;
      if (scheme === 'WORK_AND_PAY' && !data.expected_end_date && plan.some((k) => changes[k] !== undefined && changes[k] !== current[k])) {
        const start = changes.start_date ?? current.start_date;
        changes.expected_end_date = calculateSuggestedEndDate(
          new Date(`${start}T00:00:00Z`),
          changes.initial_debt ?? current.initial_debt,
          changes.expected_weekly_payment ?? current.expected_weekly_payment
        )
          .toISOString()
          .slice(0, 10);
      }
      const next = updateRecord(current, changes, device);
      await db.workers.put(next);
      return next;
    });
    return workerWithMetrics(updated);
  },

  /**
   * Deletes a worker with all their entries and names. Deletions are kept as
   * markers so they reach other devices through the next share file.
   */
  async deleteWorker(id: string) {
    await requireRecorder();
    const device = await getDevice();
    // One time for all of them, so restoreWorker knows what went together.
    const now = new Date();
    await db.transaction('rw', db.workers, db.entries, db.aliases, async () => {
      const worker = await liveWorker(id);
      for (const e of live(await db.entries.where('worker_id').equals(id).toArray())) {
        await db.entries.put(deleteRecord(e, device, now));
      }
      for (const a of live(await db.aliases.where('worker_id').equals(id).toArray())) {
        await db.aliases.put(deleteRecord(a, device, now));
      }
      await db.workers.put(deleteRecord(worker, device, now));
    });
    return { success: true, deleted_id: id };
  },

  /** Undoes deleteWorker: brings back the worker and the entries and names removed with them. */
  async restoreWorker(id: string) {
    await requireRecorder();
    const device = await getDevice();
    await db.transaction('rw', db.workers, db.entries, db.aliases, async () => {
      const worker = await db.workers.get(id);
      if (!worker || worker.deleted_at === null) throw notFound('Deleted worker');
      const when = worker.deleted_at;
      for (const e of await db.entries.where('worker_id').equals(id).toArray()) {
        if (e.deleted_at === when) {
          if (e.transaction_ref) await assertRefFree(e.transaction_ref, e.id);
          await db.entries.put(restoreRecord(e, device));
        }
      }
      for (const a of await db.aliases.where('worker_id').equals(id).toArray()) {
        if (a.deleted_at === when) await db.aliases.put(restoreRecord(a, device));
      }
      await db.workers.put(restoreRecord(worker, device));
    });
    return api.getWorker(id);
  },

  async markWorkerCleared(id: string) {
    await requireRecorder();
    return api.updateWorker(id, { status: 'CLEARED' });
  },

  // Payment modes: the usual three plus any other label already used.
  async getPaymentModes() {
    const used = new Set(DEFAULT_MODES);
    for (const e of live(await db.entries.toArray())) if (e.payment_mode) used.add(e.payment_mode);
    return [...used].sort().map((name) => ({ id: name, name }));
  },

  // Ledger entries
  async getWorkerEntries(workerId: string) {
    const rows = workerEntries(await db.snapshot(), workerId);
    if (!rows) throw notFound('Worker');
    return out(rows.map(entryView));
  },

  async createLedgerEntry(
    workerId: string,
    data: {
      type?: 'DEBT_ADDED' | 'PAYMENT' | 'SALARY_PAID';
      amount: number;
      entry_date: string;
      pay_period?: string | null;
      payment_mode_id?: string | null;
      payment_mode?: string | null;
      transaction_ref?: string | null;
      sender_name?: string | null;
      source?: 'SMS_PARSED' | 'MANUAL';
      provider?: string | null;
      note?: string | null;
      remember_alias?: boolean;
      save_alias_if_new?: boolean;
    }
  ) {
    await requireRecorder();
    const amount = toAmount(data.amount, 'amount', 'positive');
    const entry_date = toDay(data.entry_date, 'entry_date');
    const type = data.type === 'DEBT_ADDED' || data.type === 'SALARY_PAID' ? data.type : 'PAYMENT';
    const isDebt = type === 'DEBT_ADDED';
    // Money that moved (payments, salary) needs how it was paid, and a
    // transaction ID unless it was cash. A debt added is just a note.
    const payment_mode = isDebt ? resolveMode(data) ?? null : resolveMode(data);
    if (!isDebt && !payment_mode) throw invalid('payment_mode', 'Choose how it was paid: MoMo, Bank or Cash');
    const transaction_ref = trimOrNull(data.transaction_ref);
    if (!isDebt && !transaction_ref && !isCash(payment_mode)) {
      throw invalid('transaction_ref', 'Transaction ID is required for MoMo and bank payments');
    }
    const sender_name = trimOrNull(data.sender_name);
    if (type === 'PAYMENT' && data.source === 'SMS_PARSED' && !sender_name) throw invalid('sender_name', 'Sender name is required');

    const device = await getDevice();
    const result = await db.transaction('rw', db.workers, db.entries, db.aliases, async () => {
      const worker = await liveWorker(workerId);
      if (type === 'SALARY_PAID' && worker.scheme !== 'SALARY') {
        throw invalid('type', `${worker.name} is on work and pay, not salary`);
      }
      if (type !== 'SALARY_PAID' && worker.scheme === 'SALARY') {
        throw invalid('type', `${worker.name} is on salary and does not owe anything`);
      }
      if (transaction_ref) await assertRefFree(transaction_ref);

      let alias_created = false;
      if (sender_name && (data.remember_alias || data.save_alias_if_new) && sender_name.toLowerCase() !== worker.name.toLowerCase()) {
        const existing = live(await db.aliases.where('worker_id').equals(workerId).toArray()).find(
          (a) => a.alias_name.toLowerCase() === sender_name.toLowerCase()
        );
        if (!existing) {
          await db.aliases.add(createRecord<AliasRecord>({ worker_id: workerId, alias_name: sender_name }, device));
          alias_created = true;
        }
      }

      const entry = createRecord<EntryRecord>(
        {
          worker_id: workerId,
          type,
          amount,
          entry_date,
          payment_mode: payment_mode ?? null,
          transaction_ref,
          sender_name,
          source: data.source === 'SMS_PARSED' ? 'SMS_PARSED' : 'MANUAL',
          provider: trimOrNull(data.provider),
          note: trimOrNull(data.note),
          pay_period:
            type === 'SALARY_PAID'
              ? data.pay_period === undefined
                ? salaryPeriodFor(worker, entry_date)
                : trimOrNull(data.pay_period)
              : null,
        },
        device
      );
      await db.entries.add(entry);
      return { worker, entry, alias_created };
    });

    const metrics = await workerBalance(result.worker);
    return out({
      entry: entryView(result.entry),
      alias_created: result.alias_created,
      worker_balance: metrics,
      worker: {
        id: result.worker.id,
        name: result.worker.name,
        initial_debt: metrics.initial_debt,
        total_debt_added: metrics.total_debt_added,
        total_paid: metrics.total_paid,
        outstanding_debt: metrics.outstanding_debt,
      },
    });
  },

  async updateLedgerEntry(
    workerId: string,
    entryId: string,
    data: {
      amount?: number;
      entry_date?: string;
      type?: 'DEBT_ADDED' | 'PAYMENT' | 'SALARY_PAID';
      pay_period?: string | null;
      payment_mode_id?: string | null;
      payment_mode?: string | null;
      transaction_ref?: string | null;
      sender_name?: string | null;
      source?: 'SMS_PARSED' | 'MANUAL';
      provider?: string | null;
      note?: string | null;
    }
  ) {
    await requireRecorder();
    const changes: Partial<EntryRecord> = {};
    if (data.type !== undefined) changes.type = data.type === 'DEBT_ADDED' || data.type === 'SALARY_PAID' ? data.type : 'PAYMENT';
    if (data.pay_period !== undefined) changes.pay_period = trimOrNull(data.pay_period);
    if (data.amount !== undefined) changes.amount = toAmount(data.amount, 'amount', 'positive');
    if (data.entry_date) changes.entry_date = toDay(data.entry_date, 'entry_date');
    if (data.transaction_ref !== undefined && data.transaction_ref !== null) {
      const ref = trimOrNull(data.transaction_ref);
      if (!ref) throw invalid('transaction_ref', 'Transaction reference cannot be empty');
      changes.transaction_ref = ref;
    }
    if (data.sender_name !== undefined && data.sender_name !== null) {
      const sender = trimOrNull(data.sender_name);
      if (!sender) throw invalid('sender_name', 'Sender name cannot be empty');
      changes.sender_name = sender;
    }
    if (data.source !== undefined) changes.source = data.source;
    if (data.provider !== undefined) changes.provider = trimOrNull(data.provider);
    if (data.note !== undefined) changes.note = trimOrNull(data.note);
    if (data.payment_mode_id !== undefined || data.payment_mode !== undefined) {
      const mode = resolveMode(data);
      if (mode) changes.payment_mode = mode;
    }

    const device = await getDevice();
    const { worker, entry } = await db.transaction('rw', db.workers, db.entries, async () => {
      const worker = await liveWorker(workerId);
      const current = await db.entries.get(entryId);
      if (!current || current.deleted_at !== null || current.worker_id !== workerId) throw notFound('Ledger entry');
      if (changes.transaction_ref && changes.transaction_ref !== current.transaction_ref) {
        await assertRefFree(changes.transaction_ref, entryId);
      }
      const entry = updateRecord(current, changes, device);
      await db.entries.put(entry);
      return { worker, entry };
    });

    return out({ entry: entryView(entry), worker_balance: await workerBalance(worker) });
  },

  async deleteLedgerEntry(workerId: string, entryId: string) {
    await requireRecorder();
    const device = await getDevice();
    const worker = await db.transaction('rw', db.workers, db.entries, async () => {
      const worker = await liveWorker(workerId);
      const current = await db.entries.get(entryId);
      if (!current || current.deleted_at !== null || current.worker_id !== workerId) throw notFound('Ledger entry');
      await db.entries.put(deleteRecord(current, device));
      return worker;
    });
    return out({ success: true, deleted_id: entryId, worker_balance: await workerBalance(worker) });
  },

  /** The saved entry with this transaction ID (any letter case), if there is one. */
  async findTransaction(ref: string) {
    const r = trimOrNull(ref);
    if (!r) return null;
    const hit = live(await db.entries.where('transaction_ref').equalsIgnoreCase(r).toArray())[0];
    if (!hit) return null;
    const w = await db.workers.get(hit.worker_id);
    return { id: hit.id, worker_id: hit.worker_id, worker_name: w?.name ?? 'another worker', entry_date: hit.entry_date, amount: hit.amount, type: hit.type };
  },

  /** Undoes deleteLedgerEntry (and undoes a save, through deleteLedgerEntry). */
  async restoreLedgerEntry(workerId: string, entryId: string) {
    await requireRecorder();
    const device = await getDevice();
    await db.transaction('rw', db.workers, db.entries, async () => {
      await liveWorker(workerId);
      const current = await db.entries.get(entryId);
      if (!current || current.deleted_at === null || current.worker_id !== workerId) throw notFound('Removed entry');
      if (current.transaction_ref) await assertRefFree(current.transaction_ref, current.id);
      await db.entries.put(restoreRecord(current, device));
    });
    return { success: true };
  },

  // Aliases
  async getWorkerAliases(workerId: string) {
    await liveWorker(workerId);
    const aliases = live(await db.aliases.where('worker_id').equals(workerId).toArray());
    return out(aliases.sort((a, b) => (a.created_at < b.created_at ? 1 : -1)));
  },

  async createWorkerAlias(workerId: string, alias_name: string) {
    await requireRecorder();
    const name = trimOrNull(alias_name);
    if (!name) throw invalid('alias_name', 'Alias name is required');
    const device = await getDevice();
    return out(
      await db.transaction('rw', db.workers, db.aliases, async () => {
        await liveWorker(workerId);
        const existing = live(await db.aliases.where('worker_id').equals(workerId).toArray()).find(
          (a) => a.alias_name.toLowerCase() === name.toLowerCase()
        );
        if (existing) return existing;
        const alias = createRecord<AliasRecord>({ worker_id: workerId, alias_name: name }, device);
        await db.aliases.add(alias);
        return alias;
      })
    );
  },

  async deleteWorkerAlias(workerId: string, aliasId: string) {
    await requireRecorder();
    const device = await getDevice();
    await db.transaction('rw', db.aliases, async () => {
      const alias = await db.aliases.get(aliasId);
      if (!alias || alias.deleted_at !== null || alias.worker_id !== workerId) {
        throw new ApiError(404, { error: 'Alias not found for this worker' });
      }
      await db.aliases.put(deleteRecord(alias, device));
    });
    return { message: 'Alias removed successfully' };
  },

  // SMS reading
  async parseSms(message: string) {
    const text = trimOrNull(message);
    if (!text) throw invalid('message', 'SMS message text is required');
    const data = await db.snapshot();
    const patterns = live(data.sms_patterns).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const parsed = readSms(text, { patterns });

    const aliasesOf = new Map<string, AliasRecord[]>();
    for (const a of live(data.aliases)) aliasesOf.set(a.worker_id, [...(aliasesOf.get(a.worker_id) ?? []), a]);
    const candidates = live(data.workers)
      .filter((w) => w.status === 'ACTIVE' || w.status === 'INACTIVE')
      .map((w) => ({ ...w, aliases: aliasesOf.get(w.id) ?? [] }));

    return out({
      parsed,
      suggested_worker: matchSender(candidates, parsed.sender_name, parsed.sender_phone),
      all_workers: candidates.map((w) => ({ id: w.id, name: w.name, car_type: w.car_type, number_plate: w.number_plate })),
    });
  },

  // Taught SMS formats
  async getSmsPatterns() {
    const patterns = live(await db.sms_patterns.toArray());
    return out(patterns.sort((a, b) => (a.created_at < b.created_at ? 1 : -1)));
  },

  async generateSmsPattern(data: {
    example_sms: string;
    provider?: string;
    amount?: string | number | null;
    transaction_ref?: string | null;
    sender_name?: string | null;
    sender_phone?: string | null;
    date?: string | null;
    note?: string | null;
  }) {
    const { example_sms, provider, ...extracted } = data;
    if (!trimOrNull(example_sms)) throw invalid('example_sms', 'Example SMS is required');
    return out({ ...generateRegexPattern(example_sms.trim(), extracted), provider: trimOrNull(provider) ?? 'MTN' });
  },

  async testSmsPattern(data: {
    test_sms: string;
    pattern_regex: string;
    amount_group?: number | null;
    ref_group?: number | null;
    sender_group?: number | null;
    phone_group?: number | null;
    date_group?: number | null;
    note_group?: number | null;
    date_missing?: boolean;
    provider?: string;
  }) {
    const { test_sms, pattern_regex, ...groupMap } = data;
    if (!trimOrNull(test_sms)) throw invalid('test_sms', 'Test SMS is required');
    if (!trimOrNull(pattern_regex)) throw invalid('pattern_regex', 'Regex is required');
    return out(
      testPattern(test_sms.trim(), pattern_regex.trim(), {
        ...groupMap,
        date_missing: groupMap.date_missing ?? false,
        provider: groupMap.provider || undefined,
      })
    );
  },

  async createSmsPattern(data: {
    name: string;
    provider: string;
    example_sms: string;
    pattern_regex: string;
    amount_group?: number | null;
    ref_group?: number | null;
    sender_group?: number | null;
    phone_group?: number | null;
    date_group?: number | null;
    note_group?: number | null;
    date_missing?: boolean;
    is_active?: boolean;
  }) {
    await requireRecorder();
    const name = trimOrNull(data.name);
    if (!name) throw invalid('name', 'Pattern name is required');
    const example_sms = trimOrNull(data.example_sms);
    if (!example_sms) throw invalid('example_sms', 'Example SMS is required');
    const pattern_regex = trimOrNull(data.pattern_regex);
    if (!pattern_regex) throw invalid('pattern_regex', 'Regex pattern is required');
    try {
      new RegExp(pattern_regex, 'i');
    } catch (e: any) {
      throw new ApiError(400, { error: `Invalid regular expression: ${e.message}` });
    }
    const group = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));

    const pattern = createRecord<SmsPatternRecord>(
      {
        name,
        provider: trimOrNull(data.provider) ?? 'MTN',
        example_sms,
        pattern_regex,
        amount_group: group(data.amount_group),
        ref_group: group(data.ref_group),
        sender_group: group(data.sender_group),
        phone_group: group(data.phone_group),
        date_group: group(data.date_group),
        note_group: group(data.note_group),
        date_missing: data.date_missing ?? false,
        is_active: data.is_active ?? true,
      },
      await getDevice()
    );
    await db.sms_patterns.add(pattern);
    return out(pattern);
  },

  async toggleSmsPattern(id: string) {
    await requireRecorder();
    const device = await getDevice();
    return out(
      await db.transaction('rw', db.sms_patterns, async () => {
        const p = await db.sms_patterns.get(id);
        if (!p || p.deleted_at !== null) throw notFound('Pattern');
        const next = updateRecord(p, { is_active: !p.is_active }, device);
        await db.sms_patterns.put(next);
        return next;
      })
    );
  },

  async deleteSmsPattern(id: string) {
    await requireRecorder();
    const device = await getDevice();
    await db.transaction('rw', db.sms_patterns, async () => {
      const p = await db.sms_patterns.get(id);
      if (!p || p.deleted_at !== null) throw notFound('Pattern');
      await db.sms_patterns.put(deleteRecord(p, device));
    });
    return { success: true, deleted_id: id };
  },

  // Statistics
  async getLeaderboard(params?: { sortBy?: 'pace' | 'consistency'; occupation?: string; status?: string }) {
    const status = STATUSES.includes(params?.status as WorkerStatus) ? (params!.status as WorkerStatus) : undefined;
    return out(
      leaderboard(await db.snapshot(), {
        sortBy: params?.sortBy === 'consistency' ? 'consistency' : 'pace',
        occupation: params?.occupation,
        status,
      })
    );
  },

  async getOverviewAnalytics() {
    return out(overview(await db.snapshot()));
  },

  async getSalarySummary() {
    return out(salarySummary(await db.snapshot()));
  },

  /** Collections in the week holding this date (YYYY-MM-DD), and the weeks before it. */
  async getWeeklySummary(day: string, history = 8) {
    return out(weeklySummary(await db.snapshot(), day, history));
  },

  async getPeriodStatement(workerId: string, from: string, to: string) {
    const s = periodStatement(await db.snapshot(), workerId, toDay(from, 'from'), toDay(to, 'to'));
    if (!s) throw notFound('Worker');
    return out(s);
  },

  async getWorkerAnalytics(workerId: string) {
    const a = workerAnalytics(await db.snapshot(), workerId);
    if (!a) throw notFound('Worker');
    return out(a);
  },

  async getOccupationAnalytics(occupation: string) {
    return out(occupationAnalytics(await db.snapshot(), occupation));
  },
};

export type Api = typeof api;
