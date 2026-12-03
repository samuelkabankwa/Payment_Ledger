import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileDown, FileUp, Loader2, Share2, X } from 'lucide-react';
import { ShareFileError, hasProblems, type ChangeCounts, type ImportPlan, type ShareFile } from '@ledger/core';
import { downloadShareFile, importShareFile, previewShareFile } from '../data/share';
import { isNativeApp, type IncomingFile } from '../native/sharedFiles';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after records were brought in, so screens can reload. */
  onImported: (message: string) => void;
  /** A file opened with, or shared to, the app; shown at once as a preview. */
  incoming?: IncomingFile | null;
}

type Step =
  | { kind: 'menu'; created?: string }
  | { kind: 'busy'; label: string }
  | { kind: 'preview'; file: ShareFile; plan: ImportPlan }
  | { kind: 'error'; message: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 new, 1 changed" for one kind of record; empty when nothing changes. */
function describe(c: ChangeCounts, one: string, many?: string): string | null {
  const parts = [
    c.added && `${c.added} new`,
    c.updated && `${c.updated} changed`,
    c.deleted && `${c.deleted} removed`,
    c.restored && `${c.restored} brought back`,
  ].filter(Boolean);
  if (!parts.length) return null;
  const total = c.added + c.updated + c.deleted + c.restored;
  const label = total === 1 ? one : (many ?? `${one}s`);
  return `${label[0].toUpperCase()}${label.slice(1)}: ${parts.join(', ')}`;
}

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? 'an unknown time'
    : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function ShareModal({ isOpen, onClose, onImported, incoming }: ShareModalProps) {
  const [step, setStep] = useState<Step>({ kind: 'menu' });
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!incoming) return;
    if ('error' in incoming) setStep({ kind: 'error', message: incoming.error });
    else void handleFileChosen(incoming.file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  if (!isOpen) return null;

  const close = () => {
    setStep({ kind: 'menu' });
    onClose();
  };

  const handleCreate = async () => {
    setStep({ kind: 'busy', label: 'Making the share file…' });
    try {
      const counts = await downloadShareFile();
      setStep({
        kind: 'menu',
        created: `Share file made with ${plural(counts.workers, 'worker')} and ${plural(counts.payments, 'payment')}.`,
      });
    } catch (err) {
      setStep({ kind: 'error', message: err instanceof Error ? err.message : 'The share file could not be made.' });
    }
  };

  const handleFileChosen = async (chosen: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!chosen) return;
    setStep({ kind: 'busy', label: 'Reading the file…' });
    try {
      const { file, plan } = await previewShareFile(chosen);
      setStep({ kind: 'preview', file, plan });
    } catch (err) {
      const message =
        err instanceof ShareFileError
          ? err.message
          : 'This file could not be opened. Make sure it is a Payment Ledger share file (.pledger) or backup (.json).';
      setStep({ kind: 'error', message });
    }
  };

  const handleImport = async (file: ShareFile) => {
    setStep({ kind: 'busy', label: 'Saving records…' });
    try {
      const plan = await importShareFile(file);
      const n = plan.report.changes.length;
      onImported(
        n === 0
          ? 'Nothing new to bring in.'
          : `Brought in ${plural(n, 'change')} from ${file.manifest.from.device_name}.`
      );
      close();
    } catch (err) {
      setStep({ kind: 'error', message: err instanceof Error ? err.message : 'The records could not be saved.' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 className="flex items-center gap-2 font-semibold text-white">
            <Share2 className="w-5 h-5 text-emerald-400" />
            Share records
          </h2>
          <button onClick={close} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          {step.kind === 'menu' && (
            <>
              <button
                onClick={handleCreate}
                className="w-full flex items-start gap-3 p-4 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700 text-left"
              >
                <FileDown className="w-6 h-6 shrink-0 text-emerald-400" />
                <span>
                  <span className="block font-semibold text-white">Send records to another device</span>
                  <span className="block text-slate-400 mt-0.5">
                    Makes a share file with all records on this device. Send it by WhatsApp, email, Drive or USB.
                  </span>
                </span>
              </button>

              <button
                onClick={() => fileInput.current?.click()}
                className="w-full flex items-start gap-3 p-4 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700 text-left"
              >
                <FileUp className="w-6 h-6 shrink-0 text-cyan-400" />
                <span>
                  <span className="block font-semibold text-white">Open a share file or backup</span>
                  <span className="block text-slate-400 mt-0.5">
                    Brings in records from another device, a backup, or the old Payment Ledger. You will see what changes before anything is saved.
                  </span>
                </span>
              </button>
              <input
                ref={fileInput}
                type="file"
                // Phones do not know .pledger, so any file can be picked there; it is checked when opened.
                accept={isNativeApp ? undefined : '.pledger,.json'}
                className="hidden"
                onChange={(e) => handleFileChosen(e.target.files?.[0])}
              />

              {step.created && (
                <p className="flex items-center gap-2 text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {step.created}
                </p>
              )}
            </>
          )}

          {step.kind === 'busy' && (
            <p className="flex items-center justify-center gap-2 py-8 text-slate-300">
              <Loader2 className="w-5 h-5 animate-spin" />
              {step.label}
            </p>
          )}

          {step.kind === 'error' && (
            <>
              <p className="flex items-start gap-2 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                {step.message}
              </p>
              <div className="flex justify-end">
                <button onClick={() => setStep({ kind: 'menu' })} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white">
                  Back
                </button>
              </div>
            </>
          )}

          {step.kind === 'preview' && (
            <ImportPreview
              plan={step.plan}
              onCancel={() => setStep({ kind: 'menu' })}
              onConfirm={() => handleImport(step.file)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function ImportPreview({ plan, onCancel, onConfirm }: { plan: ImportPlan; onCancel: () => void; onConfirm: () => void }) {
  const { manifest, summary, report } = plan;
  const lines = [
    describe(summary.workers, 'worker'),
    describe(summary.payments, 'payment'),
    describe(summary.debts, 'debt'),
    describe(summary.aliases, 'other name', 'other names'),
    describe(summary.sms_patterns, 'SMS format'),
  ].filter((l): l is string => !!l);

  const problems = report.problems;
  const names = summary.workers_affected;

  return (
    <>
      <div className="text-slate-300">
        From <span className="font-semibold text-white">{manifest.from.device_name}</span>, made {when(manifest.created_at)}.
        {plan.same_device && <span className="block text-amber-300 mt-1">This file was made on this device.</span>}
      </div>

      {report.nothing_new ? (
        <p className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-200">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          You already have everything in this file.
        </p>
      ) : (
        <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-700 space-y-1">
          <div className="font-semibold text-white">What will change here</div>
          {lines.map((l) => (
            <div key={l} className="text-slate-300">
              • {l}
            </div>
          ))}
          {lines.length === 0 && <div className="text-slate-400">Only records that were already removed.</div>}
          {names.length > 0 && (
            <div className="text-slate-400 pt-1">
              Workers affected: {names.slice(0, 6).join(', ')}
              {names.length > 6 && ` and ${names.length - 6} more`}
            </div>
          )}
        </div>
      )}

      {summary.kept_local > 0 && (
        <p className="text-slate-400">
          {plural(summary.kept_local, 'record')} on this device {summary.kept_local === 1 ? 'is' : 'are'} newer than the file and
          will stay as {summary.kept_local === 1 ? 'it is' : 'they are'}.
        </p>
      )}

      {!report.nothing_new && hasProblems(problems) && (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4" />
            Please check after bringing these in
          </div>
          {problems.duplicate_payments.length > 0 && (
            <div>• {plural(problems.duplicate_payments.length, 'transaction ID')} recorded more than once</div>
          )}
          {problems.possible_duplicate_workers.length > 0 && (
            <div>• {plural(problems.possible_duplicate_workers.length, 'pair')} of workers that may be the same person</div>
          )}
          {problems.orphans.length > 0 && (
            <div>• {plural(problems.orphans.length, 'record')} for a worker who was removed</div>
          )}
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <button onClick={onCancel} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white">
          {report.nothing_new ? 'Back' : 'Cancel'}
        </button>
        {!report.nothing_new && (
          <button onClick={onConfirm} className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold">
            Bring in these records
          </button>
        )}
      </div>
    </>
  );
}
