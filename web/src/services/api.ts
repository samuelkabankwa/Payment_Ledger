// The screens' data access. Everything is stored on this device now (see
// src/data); the old server is no longer used.
export { api, ApiError } from '../data/localApi';

/** Tells the user a report or backup file could not be made. */
export function reportFileError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  window.alert(`Sorry, the file could not be made.\n\n${message}`);
}
