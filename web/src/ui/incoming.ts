// A share file opened from another app, waiting for the import screen.
import type { IncomingFile } from '../native/sharedFiles';

let pending: IncomingFile | null = null;

export function setIncoming(f: IncomingFile): void {
  pending = f;
}

/** The file to open. Kept (not cleared) so a second render still finds it; the import screen is only opened after setIncoming. */
export function takeIncoming(): IncomingFile | null {
  return pending;
}

let openOnStart = false;

/** Asks the app to open the import screen as soon as it starts (from the first-start screen). */
export function openImportOnStart(): void {
  openOnStart = true;
}

export function consumeOpenOnStart(): boolean {
  const v = openOnStart;
  openOnStart = false;
  return v;
}
