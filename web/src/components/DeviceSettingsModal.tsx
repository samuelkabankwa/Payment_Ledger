import { useEffect, useState } from 'react';
import { Database, Eye, Loader2, PencilLine, Settings, ShieldCheck, X } from 'lucide-react';
import type { DeviceInfo } from '@ledger/core';
import { DEVICE_NAME_MAX, markDeviceSetUp, updateDevice } from '../data/device';
import { useDevice } from '../state/DeviceContext';
import { getSafetyStatus, onSafetyChange, type SafetyStatus } from '../data/safety';
import { api, reportFileError } from '../services/api';

interface DeviceSettingsModalProps {
  isOpen: boolean;
  /** First run: explains why it is asking, and "Later" is offered. */
  firstRun?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const ROLES: Array<{ role: DeviceInfo['role']; title: string; text: string; Icon: typeof Eye }> = [
  {
    role: 'recorder',
    title: 'Recorder',
    text: 'Adds and changes records. Usually only one phone does this.',
    Icon: PencilLine,
  },
  {
    role: 'viewer',
    title: 'Viewer',
    text: 'Only looks at records. Gets updates from the share files the recorder sends.',
    Icon: Eye,
  },
];

export function DeviceSettingsModal({ isOpen, firstRun, onClose, onSaved }: DeviceSettingsModalProps) {
  const { device } = useDevice();
  const [name, setName] = useState('');
  const [role, setRole] = useState<DeviceInfo['role']>('recorder');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [safety, setSafety] = useState<SafetyStatus | null>(null);

  useEffect(() => {
    if (!isOpen || firstRun) return;
    const load = () => void getSafetyStatus().then(setSafety).catch(() => setSafety(null));
    load();
    return onSafetyChange(load);
  }, [isOpen, firstRun]);

  useEffect(() => {
    if (!isOpen || !device) return;
    setName(device.device_name === 'This device' ? '' : device.device_name);
    setRole(device.role);
    setError(null);
  }, [isOpen, device]);

  if (!isOpen || !device) return null;

  const handleLater = async () => {
    if (firstRun) await markDeviceSetUp();
    onClose();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await updateDevice({ device_name: name, role });
      onSaved(
        saved.role === device.role
          ? `Saved. This device is now called "${saved.device_name}".`
          : saved.role === 'viewer'
            ? 'This device is now a Viewer: adding and changing records is turned off.'
            : 'This device is now a Recorder: it can add and change records.'
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSave}
        className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 className="flex items-center gap-2 font-semibold text-white">
            <Settings className="w-5 h-5 text-emerald-400" />
            {firstRun ? 'Set up this device' : 'This device'}
          </h2>
          <button
            type="button"
            onClick={handleLater}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm">
          {firstRun && (
            <p className="text-slate-300">
              Give this device a name so others know where shared records come from, and choose what it is used for.
            </p>
          )}

          <label className="block space-y-1.5">
            <span className="font-semibold text-white">Device name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={DEVICE_NAME_MAX}
              placeholder="e.g. Kwame's phone"
              autoFocus={firstRun}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <span className="block text-xs text-slate-400">
              Shown to people who open this device's share files. It is not put in file names.
            </span>
          </label>

          <fieldset className="space-y-2">
            <legend className="font-semibold text-white mb-1.5">What is this device for?</legend>
            {ROLES.map(({ role: r, title, text, Icon }) => (
              <label
                key={r}
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${
                  role === r ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-700 bg-slate-800/40 hover:bg-slate-800'
                }`}
              >
                <input
                  type="radio"
                  name="role"
                  value={r}
                  checked={role === r}
                  onChange={() => setRole(r)}
                  className="mt-1 accent-emerald-500"
                />
                <Icon className={`w-5 h-5 shrink-0 ${role === r ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span>
                  <span className="block font-semibold text-white">{title}</span>
                  <span className="block text-slate-400">{text}</span>
                </span>
              </label>
            ))}
            <p className="text-xs text-slate-500">
              This keeps things tidy; it is not a lock. Anyone using this device can change it here.
            </p>
          </fieldset>

          {!firstRun && safety && <SafetySection safety={safety} />}

          {error && <p className="text-rose-300">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-800">
          <button type="button" onClick={handleLater} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white">
            {firstRun ? 'Later' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

function describeCopy(safety: SafetyStatus): string {
  const copy = safety.lastCopy;
  if (!copy) return 'No backup or share file has been made on this device yet.';
  const when = new Date(copy.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return `Last ${copy.kind === 'backup' ? 'backup' : 'share file'}: ${when}.`;
}

function SafetySection({ safety }: { safety: SafetyStatus }) {
  const { storage } = safety;
  return (
    <div className="space-y-2 pt-1">
      <div className="font-semibold text-white">Keeping records safe</div>
      <p className="flex items-start gap-2 text-slate-300">
        <ShieldCheck className={`w-4 h-4 mt-0.5 shrink-0 ${storage.protected ? 'text-emerald-400' : 'text-rose-400'}`} />
        <span>
          {storage.native
            ? 'Records are stored on this phone. They are removed only if the app is uninstalled or its storage is cleared.'
            : storage.protected
              ? 'This browser has promised to keep the records.'
              : 'This browser has not promised to keep the records and may clear them if space runs low.'}
        </span>
      </p>
      <p className="text-slate-300">{describeCopy(safety)}</p>
      <button
        type="button"
        onClick={() => void api.downloadBackup().catch(reportFileError)}
        className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
      >
        <Database className="w-4 h-4 text-cyan-400" />
        Make a backup now
      </button>
    </div>
  );
}
