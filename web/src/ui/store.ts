// Tells screens to reload after records change (a save, an undo, an import).

import { useEffect, useState } from 'react';

let version = 0;
const listeners = new Set<(v: number) => void>();

/** Call after anything that changes records. */
export function changed(): void {
  version++;
  listeners.forEach((l) => l(version));
}

export function useLedgerVersion(): number {
  const [v, setV] = useState(version);
  useEffect(() => {
    listeners.add(setV);
    return () => void listeners.delete(setV);
  }, []);
  return v;
}

/**
 * Loads data for a screen, again whenever records change or `deps` change.
 * Keeps showing the last result while reloading, so screens do not flash.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []): { data: T | undefined; error: unknown } {
  const v = useLedgerVersion();
  const [state, setState] = useState<{ data: T | undefined; error: unknown }>({ data: undefined, error: null });
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ data, error: null }),
      (error) => live && setState((s) => ({ data: s.data, error }))
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, ...deps]);
  return state;
}
