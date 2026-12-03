import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Database, Share2, ShieldAlert, X } from 'lucide-react';
import {
  dismissStorageWarning,
  getSafetyStatus,
  onSafetyChange,
  retryPersistentStorage,
  snoozeBackupReminder,
  type SafetyStatus,
} from '../data/safety';
import { api, reportFileError } from '../services/api';

interface SafetyBannerProps {
  /** Changes whenever records change, so the reminder is checked again. */
  refreshKey: number;
  onOpenShare: () => void;
}

/** Reminders to keep a copy of the records, shown under the top bar. */
export function SafetyBanner({ refreshKey, onOpenShare }: SafetyBannerProps) {
  const [status, setStatus] = useState<SafetyStatus | null>(null);

  const check = useCallback(() => {
    void getSafetyStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(check, [check, refreshKey]);
  useEffect(() => onSafetyChange(check), [check]);

  if (!status) return null;
  const { reminder, storageWarning } = status;
  if (!reminder.due && !storageWarning) return null;

  return (
    <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4 space-y-3">
      {reminder.due && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm">
          <div className="flex items-start gap-3 flex-1">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" />
            <p className="text-amber-100">
              {reminder.never
                ? 'Your records are only on this device. '
                : `Your last copy was made ${reminder.days} days ago, and records have changed since. `}
              Make a backup, or send a share file to another device, so nothing is lost if this device is.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            <button
              onClick={() => void api.downloadBackup().catch(reportFileError)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold"
            >
              <Database className="w-4 h-4" />
              Make a backup
            </button>
            <button
              onClick={onOpenShare}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
            >
              <Share2 className="w-4 h-4" />
              Share
            </button>
            <button
              onClick={() => void snoozeBackupReminder()}
              className="px-3 py-2 rounded-lg text-amber-200 hover:bg-amber-500/10"
            >
              Later
            </button>
          </div>
        </div>
      )}

      {storageWarning && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm">
          <div className="flex items-start gap-3 flex-1">
            <ShieldAlert className="w-5 h-5 shrink-0 text-rose-400" />
            <p className="text-rose-100">
              This browser has not promised to keep your records, and may clear them if the computer runs low on space.
              Make backups often. Bookmarking this page or installing it as an app can help the browser keep them.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            <button
              onClick={() => void retryPersistentStorage()}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
            >
              Ask again
            </button>
            <button
              onClick={() => void dismissStorageWarning()}
              aria-label="Hide this warning"
              className="p-2 rounded-lg text-rose-200 hover:bg-rose-500/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
