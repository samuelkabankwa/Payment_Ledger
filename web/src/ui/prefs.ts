// Display settings for this device only (never shared): theme, text size,
// hidden amounts, the app lock and reminders. Kept in localStorage so they
// apply before the database opens.

import { useEffect, useState } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

export type ThemeChoice = 'system' | 'light' | 'dark';

export interface Prefs {
  theme: ThemeChoice;
  bigText: boolean;
  hideAmounts: boolean;
  /** Start with amounts hidden each time the app opens. */
  hideOnOpen: boolean;
  /** SHA-256 of the salted PIN, or null when the app is not locked. */
  lockHash: string | null;
  lockSalt: string | null;
  /** Show on Home when no copy was made for a while. */
  remindBackup: boolean;
  /** Show on Home when a salary is due and not recorded. */
  remindPayday: boolean;
}

const KEY = 'ledger-prefs';
const DEFAULTS: Prefs = { theme: 'system', bigText: false, hideAmounts: false, hideOnOpen: false, lockHash: null, lockSalt: null, remindBackup: true, remindPayday: true };

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = load();
if (current.hideOnOpen) current.hideAmounts = true;
const listeners = new Set<(p: Prefs) => void>();

export const getPrefs = (): Prefs => current;

export function setPrefs(changes: Partial<Prefs>): void {
  current = { ...current, ...changes };
  localStorage.setItem(KEY, JSON.stringify(current));
  applyTheme();
  listeners.forEach((l) => l(current));
}

export function usePrefs(): Prefs {
  const [p, setP] = useState(current);
  useEffect(() => {
    listeners.add(setP);
    return () => void listeners.delete(setP);
  }, []);
  return p;
}

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

/** The theme actually shown, after following the system setting. */
export function shownTheme(p: Prefs = current): 'light' | 'dark' {
  if (p.theme !== 'system') return p.theme;
  return darkQuery?.matches ? 'dark' : 'light';
}

/** Puts the theme on the page and matches the phone's status and navigation bar icons to it. */
export function applyTheme(): void {
  const dark = shownTheme() === 'dark';
  const root = document.documentElement;
  root.classList.toggle('t-dark', dark);
  root.classList.toggle('t-light', !dark);
  root.classList.add('app');
  root.classList.toggle('big', current.bigText);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B1020' : '#F3F2EE');
  if (Capacitor.isNativePlatform()) {
    // Dark style = light icons, for the dark theme.
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }
}

darkQuery?.addEventListener('change', () => {
  if (current.theme === 'system') applyTheme();
});

// ---------------------------------------------------------------- app lock

async function hash(pin: string, salt: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function setLockPin(pin: string | null): Promise<void> {
  if (pin === null) return setPrefs({ lockHash: null, lockSalt: null });
  const salt = crypto.randomUUID();
  setPrefs({ lockSalt: salt, lockHash: await hash(pin, salt) });
}

export async function checkLockPin(pin: string): Promise<boolean> {
  if (!current.lockHash || !current.lockSalt) return true;
  return (await hash(pin, current.lockSalt)) === current.lockHash;
}
