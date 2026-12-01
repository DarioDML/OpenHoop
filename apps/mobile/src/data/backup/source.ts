import { Unzip, UnzipInflate } from 'fflate';

export type SourceKind = 'plain' | 'encrypted' | 'zip' | 'other';

export const HEADER_BYTES = 16;
export const PAGE_BYTES = 4096;
export const EXPORTED_DATABASE = 'openhoop.db';
export const MAX_DATABASE_BYTES = 16 * 1024 ** 3;
const ZIP_CHUNK_BYTES = 128 * 1024;
const PLAIN_HEADER = 'SQLite format 3\u0000';

export interface ByteSource {
  read(length: number): Promise<Uint8Array>;
}

export interface ByteSink {
  write(bytes: Uint8Array): Promise<void>;
}

/** An encrypted database has no header of its own: it starts with random bytes and is a whole number of pages long. */
export function sourceKind(header: Uint8Array, bytes: number): SourceKind {
  if (header.length < HEADER_BYTES) return 'other';
  if (Array.from(PLAIN_HEADER).every((char, i) => header[i] === char.charCodeAt(0))) return 'plain';
  if (header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04) return 'zip';
  return bytes >= PAGE_BYTES && bytes % PAGE_BYTES === 0 ? 'encrypted' : 'other';
}

export class ZipLimitError extends Error {
  constructor() {
    super('The database in this zip is too large');
    this.name = 'ZipLimitError';
  }
}

/** Writes the database of an export zip to the sink; false when the zip holds none. */
export async function extractDatabase(source: ByteSource, sink: ByteSink, maxBytes = MAX_DATABASE_BYTES): Promise<boolean> {
  const state: { found: boolean; done: boolean; error: unknown; pending: Uint8Array[] } = { found: false, done: false, error: null, pending: [] };
  let written = 0;
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (file) => {
    if (state.found || file.name !== EXPORTED_DATABASE) return;
    state.found = true;
    file.ondata = (error, chunk, final) => {
      if (error !== null) {
        state.error = error;
        return;
      }
      if (chunk.length > 0) state.pending.push(chunk);
      if (final) state.done = true;
    };
    file.start();
  };
  while (!state.done) {
    const chunk = await source.read(ZIP_CHUNK_BYTES);
    unzip.push(chunk, chunk.length === 0);
    if (state.error !== null) throw state.error;
    for (const bytes of state.pending.splice(0)) {
      written += bytes.length;
      if (written > maxBytes) throw new ZipLimitError();
      await sink.write(bytes);
    }
    if (chunk.length === 0) break;
  }
  return state.found && state.done;
}
