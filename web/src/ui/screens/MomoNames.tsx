// The names a worker's payments arrive under on MoMo messages.

import { useState } from 'react';
import { api } from '../../services/api';
import { Icon } from '../Icon';
import { useToast } from '../kit';
import { errorText } from '../format';
import { changed } from '../store';
import type { Worker } from '../../types';

/** Chips with remove buttons and an "add" field. Works on a saved worker. */
export function MomoNames({ worker, canEdit }: { worker: Worker; canEdit: boolean }) {
  const toast = useToast();
  const first = worker.name.split(' ')[0];
  const names = worker.aliases ?? [];
  return (
    <section className="grp">
      <h2 className="eyebrow" style={{ margin: '0 2px' }}>
        Names on MoMo messages
      </h2>
      <NameChips
        hint={`Payments from these names are matched to ${first}.`}
        names={names.map((a) => ({ key: a.id, name: a.alias_name }))}
        canEdit={canEdit}
        onRemove={async (key) => {
          try {
            await api.deleteWorkerAlias(worker.id, key);
            changed();
          } catch (err) {
            toast(errorText(err), { error: true });
          }
        }}
        onAdd={async (name) => {
          await api.createWorkerAlias(worker.id, name);
          changed();
        }}
      />
    </section>
  );
}

/** The card itself, also used while adding a worker (names kept in memory). */
export function NameChips({
  hint,
  names,
  canEdit = true,
  onRemove,
  onAdd,
  placeholder = 'Another name',
}: {
  hint: string;
  names: { key: string; name: string }[];
  canEdit?: boolean;
  onRemove: (key: string) => void | Promise<void>;
  onAdd: (name: string) => Promise<void> | void;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    const name = text.replace(/\s+/g, ' ').trim().toUpperCase();
    if (!name) return;
    if (names.some((n) => n.name.toUpperCase() === name)) {
      setErr('That name is already in the list.');
      return;
    }
    try {
      await onAdd(name);
      setText('');
      setErr(null);
    } catch (error) {
      setErr(errorText(error));
    }
  };
  return (
    <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <p className="hint" style={{ margin: 0 }}>
        {hint}
      </p>
      {names.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {names.map((n) => (
            <span key={n.key} className="chip" style={canEdit ? { minHeight: 44, paddingRight: 4 } : undefined}>
              {n.name}
              {canEdit && (
                <button className="ib" type="button" aria-label={`Remove ${n.name}`} style={{ width: 36, height: 36 }} onClick={() => void onRemove(n.key)}>
                  <Icon name="close" size="xs" />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : (
        <span className="muted" style={{ fontSize: 14 }}>
          No names yet. The name on the first pasted payment can be added.
        </span>
      )}
      {canEdit && (
        <div style={{ display: 'flex', gap: 8 }}>
          <label className="field" style={{ flex: 1, minWidth: 0 }}>
            <input
              placeholder={placeholder}
              aria-label="Another MoMo name"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void add();
                }
              }}
              autoCapitalize="characters"
            />
          </label>
          <button className="btn btn-s" type="button" style={{ minHeight: 50, padding: '0 18px' }} onClick={() => void add()}>
            Add
          </button>
        </div>
      )}
      {err && <span className="err">{err}</span>}
    </div>
  );
}
