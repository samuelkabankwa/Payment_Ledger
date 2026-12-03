// Opening a share file or backup: shows what would change before saving.

import { useEffect, useState } from 'react';
import { ShareFileError, hasProblems, type ChangeCounts, type ImportPlan, type ShareFile } from '@ledger/core';
import { importShareFile, previewShareFile } from '../../data/share';
import { Icon } from '../Icon';
import { Avatar, BarHeader, Note, Screen, Warn, useToast } from '../kit';
import { useNav } from '../nav';
import { changed } from '../store';
import { takeIncoming } from '../incoming';

type State = { kind: 'busy'; label: string } | { kind: 'preview'; file: ShareFile; plan: ImportPlan } | { kind: 'error'; message: string } | { kind: 'none' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const total = (c: ChangeCounts) => c.added + c.updated + c.deleted + c.restored;

export function ImportFile() {
  const nav = useNav();
  const toast = useToast();
  const [state, setState] = useState<State>({ kind: 'busy', label: 'Reading the file…' });

  useEffect(() => {
    const incoming = takeIncoming();
    if (!incoming) {
      setState({ kind: 'none' });
      return;
    }
    if ('error' in incoming) {
      setState({ kind: 'error', message: incoming.error });
      return;
    }
    previewShareFile(incoming.file).then(
      ({ file, plan }) => setState({ kind: 'preview', file, plan }),
      (err) =>
        setState({
          kind: 'error',
          message:
            err instanceof ShareFileError
              ? err.message
              : 'This file could not be opened. Make sure it is a Payment Ledger share file (.pledger) or backup (.json).',
        })
    );
  }, []);

  const bringIn = async (file: ShareFile) => {
    setState({ kind: 'busy', label: 'Saving records…' });
    try {
      const plan = await importShareFile(file);
      changed();
      const n = plan.report.changes.length;
      toast(n === 0 ? 'Nothing new to bring in' : `Brought in ${plural(n, 'change')} from ${file.manifest.from.device_name}`);
      nav.tab('home');
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : 'The records could not be saved.' });
    }
  };

  if (state.kind !== 'preview') {
    return (
      <Screen header={<BarHeader title="Open a share file" />}>
        {state.kind === 'busy' && <div className="empty">{state.label}</div>}
        {state.kind === 'none' && <div className="empty">No file was chosen.</div>}
        {state.kind === 'error' && (
          <>
            <Warn title="This file cannot be used.">{state.message}</Warn>
            <button className="btn btn-s" type="button" onClick={nav.back}>
              Back
            </button>
          </>
        )}
      </Screen>
    );
  }

  const { file, plan } = state;
  const { manifest, summary, report } = plan;
  const problems = report.problems;
  const made = new Date(manifest.created_at);
  const madeText = Number.isNaN(made.getTime())
    ? 'Made at an unknown time'
    : `Made ${made.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} at ${made.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  // "new" when everything in the tile is new to this device, otherwise "changed".
  const tile = (c: ChangeCounts, label: string, accent = false) => ({ n: total(c), label, accent, word: c.added === total(c) ? 'new' : 'changed' });
  const tiles = [
    tile(summary.payments, 'payment', true),
    tile(summary.salaries, 'salary payment'),
    tile(summary.debts, 'debt'),
    tile(summary.workers, 'worker'),
    tile(summary.aliases, 'MoMo name'),
    tile(summary.sms_patterns, 'SMS format'),
  ].filter((t) => t.n > 0);
  const names = summary.workers_affected;

  return (
    <Screen
      header={<BarHeader title="Open a share file" />}
      padStyle={{ paddingTop: 14, gap: 18 }}
      footer={
        report.nothing_new ? (
          <button className="btn btn-p" type="button" onClick={nav.back}>
            Done
          </button>
        ) : (
          <>
            <button className="btn btn-p" type="button" onClick={() => bringIn(file)}>
              Bring these in
            </button>
            <button className="btn btn-g" type="button" onClick={nav.back}>
              Not now
            </button>
          </>
        )
      }
    >
      <section className="card" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16 }}>
        <span className="sq sq-n" style={{ width: 46, height: 46, borderRadius: 15 }}>
          <Icon name="phone" />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>
            From {manifest.from.device_name}
          </span>
          <span className="muted" style={{ display: 'block', fontSize: 13 }}>
            {madeText}
          </span>
        </span>
        <span className="pill pill-ok">
          <Icon name="check" size="xs" />
          Checked
        </span>
      </section>

      {plan.same_device && <Note>This file was made on this device.</Note>}

      {report.nothing_new ? (
        <Note icon="check">You already have everything in this file.</Note>
      ) : (
        <section className="grp">
          <h2 className="eyebrow" style={{ margin: 0 }}>
            This device will get
          </h2>
          {tiles.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              {tiles.slice(0, 4).map((t) => (
                <div key={t.label} className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span className="num" style={{ fontSize: 34, fontWeight: 600, lineHeight: 1.1, color: t.accent ? 'var(--accent-text)' : undefined }}>
                    {t.n}
                  </span>
                  <span style={{ fontWeight: 500 }}>{t.word === 'new' ? 'new ' : ''}{t.n === 1 ? t.label : `${t.label}s`}{t.word === 'new' ? '' : ' changed'}</span>
                </div>
              ))}
            </div>
          )}
          {names.length > 0 && (
            <div className="card" style={{ overflow: 'hidden' }}>
              {names.slice(0, 8).map((n) => (
                <div key={n} className="row" style={{ minHeight: 60 }}>
                  <Avatar id={n} name={n} />
                  <span style={{ flex: 1 }}>{n}</span>
                </div>
              ))}
              {names.length > 8 && <div className="empty" style={{ padding: 14 }}>and {names.length - 8} more</div>}
            </div>
          )}
        </section>
      )}

      {summary.kept_local > 0 && (
        <Note>
          <span className="num">{summary.kept_local}</span> {summary.kept_local === 1 ? 'record on this device is' : 'records on this device are'} newer than the one in the file.
          Yours {summary.kept_local === 1 ? 'is' : 'are'} kept.
        </Note>
      )}

      {!report.nothing_new && hasProblems(problems) && (
        <Warn title="Please check after bringing these in">
          {[
            problems.duplicate_payments.length > 0 && `${plural(problems.duplicate_payments.length, 'transaction ID')} recorded more than once.`,
            problems.possible_duplicate_workers.length > 0 && `${plural(problems.possible_duplicate_workers.length, 'pair')} of workers may be the same person.`,
            problems.orphans.length > 0 && `${plural(problems.orphans.length, 'record')} for a worker who was removed.`,
          ]
            .filter(Boolean)
            .join(' ')}
        </Warn>
      )}
    </Screen>
  );
}
