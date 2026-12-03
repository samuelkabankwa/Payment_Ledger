// "Paid by" MoMo, Bank or Cash, and the transaction ID that goes with it.

import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Field, Seg, Warn } from '../kit';
import { dayShort, fmt } from '../format';

export type Via = 'Momo' | 'Bank Transfer' | 'Cash';

export function PaidBy({
  via,
  setVia,
  refText,
  setRef,
  error,
}: {
  via: Via;
  setVia: (v: Via) => void;
  refText: string;
  setRef: (v: string) => void;
  error?: string | null;
}) {
  const cash = via === 'Cash';
  const dup = useDuplicate(refText);
  return (
    <>
      <div className="grp" style={{ gap: 6 }}>
        <span className="label">Paid by</span>
        <Seg
          label="Paid by"
          value={via}
          onChange={setVia}
          options={[
            { value: 'Momo', label: 'MoMo' },
            { value: 'Bank Transfer', label: 'Bank' },
            { value: 'Cash', label: 'Cash' },
          ]}
        />
      </div>
      <Field
        label={cash ? 'Receipt number (optional)' : 'Transaction ID'}
        value={refText}
        onChange={setRef}
        num
        inputMode="text"
        autoCapitalize="characters"
        placeholder={cash ? 'If you wrote a receipt' : via === 'Bank Transfer' ? 'Reference on the bank slip' : 'From the MoMo message'}
        error={error}
        hint={cash ? 'Cash has no transaction ID.' : 'The app warns you if this ID was already saved, so nothing is counted twice.'}
      />
      {dup && (
        <Warn title="Already recorded.">
          This ID was saved for {dup.worker_name} on {dayShort(dup.entry_date)} (GHS {fmt(dup.amount)}).
        </Warn>
      )}
    </>
  );
}

/** Looks up a transaction ID as it is typed. */
export function useDuplicate(ref: string) {
  const [hit, setHit] = useState<Awaited<ReturnType<typeof api.findTransaction>>>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      void api.findTransaction(ref).then((h) => live && setHit(h));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ref]);
  return ref.trim() ? hit : null;
}
