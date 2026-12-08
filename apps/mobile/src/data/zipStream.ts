import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';

/** Android caps an app's Java heap at about 256 MB, so no single write or read may come near that. */
export const ZIP_CHUNK_BYTES = 1_048_576;

export type ReadBytes = (length: number) => Promise<Uint8Array>;
export type WriteBytes = (chunk: Uint8Array) => Promise<void>;

export interface ZipStream {
  addBytes(name: string, bytes: Uint8Array, level: 0 | 1): Promise<void>;
  addStream(name: string, read: ReadBytes): Promise<void>;
  finish(): Promise<void>;
}

export function zipStream(write: WriteBytes): ZipStream {
  const queue: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, data) => {
    if (error !== null) failure = error;
    else queue.push(data);
  });
  const drain = async (): Promise<void> => {
    if (failure !== null) throw failure;
    for (let chunk = queue.shift(); chunk !== undefined; chunk = queue.shift()) await write(chunk);
  };

  return {
    async addBytes(name, bytes, level) {
      const entry = level === 0 ? new ZipPassThrough(name) : new ZipDeflate(name, { level });
      zip.add(entry);
      for (let offset = 0; offset < bytes.length; offset += ZIP_CHUNK_BYTES) {
        entry.push(bytes.slice(offset, offset + ZIP_CHUNK_BYTES));
        await drain();
      }
      entry.push(new Uint8Array(0), true);
      await drain();
    },
    async addStream(name, read) {
      const entry = new ZipPassThrough(name);
      zip.add(entry);
      for (let chunk = await read(ZIP_CHUNK_BYTES); chunk.length > 0; chunk = await read(ZIP_CHUNK_BYTES)) {
        entry.push(chunk);
        await drain();
      }
      entry.push(new Uint8Array(0), true);
      await drain();
    },
    async finish() {
      zip.end();
      await drain();
    },
  };
}
