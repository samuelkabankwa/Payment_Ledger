// Moving between screens. Every screen and open sheet is an entry in the
// browser history, so the phone's back button (and the browser's) closes
// the sheet or returns to the screen before, and leaves the app from Home.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export type Tab = 'home' | 'workers' | 'files' | 'settings';

export type Route =
  | { name: Tab }
  | { name: 'worker'; id: string }
  | { name: 'details'; id: string }
  | { name: 'record'; workerId?: string; sms?: string }
  | { name: 'debt'; id: string }
  | { name: 'salary'; id?: string }
  | { name: 'addWorker' }
  | { name: 'weekly' }
  | { name: 'import' }
  | { name: 'sms' };

export const TABS: Tab[] = ['home', 'workers', 'files', 'settings'];
export const isTab = (r: Route): r is { name: Tab } => (TABS as string[]).includes(r.name);

interface HistState {
  idx: number;
  route: Route;
  sheet?: number;
}

interface Nav {
  route: Route;
  /** Opens a screen on top of this one. */
  go(route: Route): void;
  /** Swaps this screen for another (back skips it). */
  replace(route: Route): void;
  /** Returns to the screen before, as the back button does. */
  back(): void;
  /** Shows a main tab, with Home always underneath. */
  tab(tab: Tab): void;
}

const NavContext = createContext<Nav | null>(null);
export const useNav = () => useContext(NavContext)!;

const HOME: Route = { name: 'home' };
const read = (): HistState => (history.state && 'idx' in history.state ? history.state : { idx: 0, route: HOME });

let sheetSeq = 0;

export function NavProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => {
    // Every start begins at Home (a reload drops screens that were open).
    history.replaceState({ idx: 0, route: HOME } satisfies HistState, '');
    return HOME;
  });
  const pending = useRef<Route | null>(null);

  useEffect(() => {
    const onPop = () => {
      const s = read();
      if (pending.current && s.idx === 0) {
        const next = pending.current;
        pending.current = null;
        if (next.name !== 'home') history.pushState({ idx: 1, route: next } satisfies HistState, '');
        setRoute(next);
        return;
      }
      setRoute(s.route);
    };
    addEventListener('popstate', onPop);
    if (!Capacitor.isNativePlatform()) return () => removeEventListener('popstate', onPop);
    // Android's back button: one step back, or leave the app from the first screen.
    const handle = CapApp.addListener('backButton', () => {
      if (read().idx > 0) history.back();
      else void CapApp.exitApp();
    });
    return () => {
      removeEventListener('popstate', onPop);
      void handle.then((h) => h.remove());
    };
  }, []);

  const go = useCallback((r: Route) => {
    history.pushState({ idx: read().idx + 1, route: r } satisfies HistState, '');
    setRoute(r);
  }, []);
  const replace = useCallback((r: Route) => {
    history.replaceState({ ...read(), route: r, sheet: undefined } satisfies HistState, '');
    setRoute(r);
  }, []);
  const back = useCallback(() => {
    if (read().idx > 0) history.back();
    else setRoute(HOME);
  }, []);
  const tab = useCallback((t: Tab) => {
    const next: Route = { name: t };
    const { idx } = read();
    if (idx === 0) {
      if (t !== 'home') history.pushState({ idx: 1, route: next } satisfies HistState, '');
      setRoute(next);
    } else if (idx === 1 && t !== 'home') {
      history.replaceState({ idx: 1, route: next } satisfies HistState, '');
      setRoute(next);
    } else {
      // Go back to Home first, then open the tab on top of it.
      pending.current = next;
      history.go(-idx);
    }
  }, []);

  return <NavContext.Provider value={{ route, go, replace, back, tab }}>{children}</NavContext.Provider>;
}

/**
 * Gives an open sheet its own history entry, so the back button closes it.
 * Returns the function to call when the sheet closes itself; `after` runs
 * once the sheet's history entry is gone (for example to open another screen).
 */
export function useBackClose(open: boolean, onClose: () => void): (after?: () => void) => void {
  const id = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const afterRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    const mine = ++sheetSeq;
    id.current = mine;
    const s = read();
    history.pushState({ ...s, idx: s.idx + 1, sheet: mine } satisfies HistState, '');
    const onPop = () => {
      if (read().sheet !== mine && id.current === mine) {
        id.current = 0;
        closeRef.current();
        const after = afterRef.current;
        afterRef.current = null;
        after?.();
      }
    };
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      // Closed without the back button: remove its history entry.
      if (id.current === mine) {
        id.current = 0;
        if (read().sheet === mine) history.back();
      }
    };
  }, [open]);

  return useCallback((after?: () => void) => {
    if (id.current && read().sheet === id.current) {
      afterRef.current = after ?? null;
      history.back();
    } else {
      closeRef.current();
      after?.();
    }
  }, []);
}
