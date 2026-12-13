import { strFromU8, Unzip, UnzipInflate } from 'fflate';

import type { ByteSource } from '../backup/source';
import type { SourceFile } from '../vendorExport/sources';
import { MAX_SETTINGS_BYTES, parseSettingsFile, type SettingsFile } from './file';

export const SETTINGS_ENTRY = 'settings.json';
const CHUNK_BYTES = 32 * 1024;

/** The settings are the first file in an export, so a zip of any size is answered from its start. Null when it holds none. */
export async function settingsTextFrom(source: ByteSource): Promise<string | null> {
  const parts: Uint8Array[] = [];
  let seen = 0;
  let state: 'waiting' | 'reading' | 'done' | 'none' = 'waiting';
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (file) => {
    if (state !== 'waiting') return;
    if (file.name !== SETTINGS_ENTRY) {
      state = 'none';
      return;
    }
    state = 'reading';
    file.ondata = (error, chunk, final) => {
      if (state !== 'reading') return;
      seen += chunk?.length ?? 0;
      if (error !== null || seen > MAX_SETTINGS_BYTES) {
        state = 'none';
        return;
      }
      parts.push(chunk);
      if (final) state = 'done';
    };
    file.start();
  };
  const finished = (): boolean => state === 'done' || state === 'none';
  try {
    while (!finished()) {
      const chunk = await source.read(CHUNK_BYTES);
      unzip.push(chunk, chunk.length === 0);
      if (chunk.length === 0) break;
    }
  } catch {
    return null;
  }
  if (!finished() || parts.length === 0 || seen > MAX_SETTINGS_BYTES) return null;
  const whole = new Uint8Array(seen);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return strFromU8(whole);
}

export function splitSettingsFile(files: readonly SourceFile[], now: Date): { settings: SettingsFile | null; rest: SourceFile[] } {
  let settings: SettingsFile | null = null;
  const rest: SourceFile[] = [];
  for (const file of files) {
    const found = /\.json$/i.test(file.name) && file.bytes.length <= MAX_SETTINGS_BYTES ? parseSettingsFile(strFromU8(file.bytes), now) : null;
    if (found === null) rest.push(file);
    else settings = found;
  }
  return { settings, rest };
}
