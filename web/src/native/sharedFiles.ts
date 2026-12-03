// Files in and out of the Android app (see SharedFilesPlugin.java).
// In a PC browser none of this runs: files are downloaded and chosen with
// the browser's own file picker instead.

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface ReceivedFile {
  name?: string;
  /** base64 */
  data?: string;
  error?: string;
}

interface SharedFilesPlugin {
  takeReceived(): Promise<ReceivedFile>;
  shareFile(options: { name: string; data: string; mimeType: string; title?: string }): Promise<void>;
  addListener(event: 'fileReceived', listener: () => void): Promise<PluginListenerHandle>;
}

const SharedFiles = registerPlugin<SharedFilesPlugin>('SharedFiles');

/** True inside the Android app, false in a PC browser. */
export const isNativeApp = Capacitor.isNativePlatform();

/** A file another app handed to this one, or why it could not be read. */
export type IncomingFile = { file: File } | { error: string };

function toFile(r: ReceivedFile): IncomingFile | null {
  if (r.error) return { error: r.error };
  if (!r.data) return null;
  const bin = atob(r.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { file: new File([bytes], r.name || 'shared file') };
}

let unclaimed: IncomingFile | null = null;

/**
 * Calls `handle` for every file opened with or shared to the app, including
 * the one that started it. Returns a function that stops listening.
 */
export function onIncomingFile(handle: (incoming: IncomingFile) => void): () => void {
  if (!isNativeApp) return () => {};
  let stopped = false;
  const check = async () => {
    try {
      const incoming = toFile(await SharedFiles.takeReceived());
      if (!incoming) return;
      // Taken after this listener stopped: keep it for the next one.
      if (stopped) unclaimed = incoming;
      else handle(incoming);
    } catch {
      // Plugin missing (an older app build): nothing to receive.
    }
  };
  if (unclaimed) {
    const waiting = unclaimed;
    unclaimed = null;
    queueMicrotask(() => handle(waiting));
  }
  const listener = SharedFiles.addListener('fileReceived', check);
  void check();
  return () => {
    stopped = true;
    void listener.then((l) => l.remove());
  };
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be prepared.'));
    reader.readAsDataURL(blob);
  });
}

/** Opens the phone's share sheet (WhatsApp, email, Drive, Bluetooth...) for a file. */
export async function shareFromApp(blob: Blob, filename: string): Promise<void> {
  await SharedFiles.shareFile({
    name: filename,
    data: await toBase64(blob),
    mimeType: blob.type || 'application/octet-stream',
    title: filename,
  });
}
