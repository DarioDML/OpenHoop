import { crc32 as continueCrc32 } from '@openhoop/protocol';
import { Deflate } from 'fflate';

/** Android caps an app's Java heap at about 256 MB, so no single write or read may come near that. */
export const ZIP_CHUNK_BYTES = 1_048_576;

const STORED = 0;
const DEFLATED = 8;
const UTF8_NAMES = 0x0800;
const ZIP_VERSION = 20;
const ZIP64_VERSION = 45;
const ZIP64_FIELD = 0x0001;
const MAX_UINT32 = 0xffff_ffff;
const MAX_ENTRIES = 0xffff;

export type WriteBytes = (chunk: Uint8Array) => Promise<void>;
export type PartSink = (bytes: Uint8Array) => Promise<void>;
export type Parts = (onPart: PartSink) => Promise<void>;

export interface ByteReader {
  read(length: number): Promise<Uint8Array>;
  close(): void;
}

export interface Checksum {
  crc: number;
  size: number;
}

/** Deflates one zip entry from pieces of at most ZIP_CHUNK_BYTES; `end` returns the whole deflate stream. */
export interface EntryDeflate {
  push(piece: Uint8Array): Promise<void>;
  end(): Promise<{ crc: number; chunks: Uint8Array[] }>;
}

export type EntryDeflater = () => EntryDeflate;

/** Reads a whole file for its checksum without handing its bytes to JavaScript; null when it cannot. */
export type FileChecksum = () => Promise<Checksum | null>;

/**
 * Every entry carries its size and checksum in its own header, without a trailing data descriptor: a reader that
 * streams the zip (the app's restore does) then never has to search the data for the end of an entry.
 * A size or position of 4 GiB or more goes into the zip64 fields; a smaller export has none, so any tool opens it.
 */
export interface ZipStream {
  addDeflated(name: string, parts: Parts): Promise<void>;
  /** Reads the file twice: once for its checksum, once to copy it. */
  addStored(name: string, open: () => ByteReader, checksum?: FileChecksum): Promise<void>;
  finish(): Promise<void>;
}

interface Entry {
  name: Uint8Array;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
}

export function crc32(crc: number, bytes: Uint8Array): number {
  return continueCrc32(bytes, crc);
}

export const jsEntryDeflater: EntryDeflater = () => {
  const chunks: Uint8Array[] = [];
  const deflate = new Deflate({ level: 1 }, (chunk) => {
    chunks.push(chunk);
  });
  let crc = 0;
  return {
    push: async (piece) => {
      crc = crc32(crc, piece);
      deflate.push(piece);
    },
    end: async () => {
      deflate.push(new Uint8Array(0), true);
      return { crc, chunks };
    },
  };
};

function dosDateTime(date: Date): { time: number; day: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107) - 1980;
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function setUint64(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value % 2 ** 32, true);
  view.setUint32(offset + 4, Math.floor(value / 2 ** 32), true);
}

function inUint32(value: number): number {
  return Math.min(value, MAX_UINT32);
}

/** The zip64 extra field with these values; empty when there are none. */
function zip64Field(values: readonly number[]): Uint8Array {
  if (values.length === 0) return new Uint8Array(0);
  const field = new Uint8Array(4 + 8 * values.length);
  const view = new DataView(field.buffer);
  view.setUint16(0, ZIP64_FIELD, true);
  view.setUint16(2, 8 * values.length, true);
  values.forEach((value, i) => setUint64(view, 4 + 8 * i, value));
  return field;
}

/** The zip64 end record, followed by the locator that points to it. */
function zip64End(entries: number, directoryStart: number, directoryEnd: number): Uint8Array {
  const bytes = new Uint8Array(56 + 20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x0606_4b50, true);
  setUint64(view, 4, 44);
  view.setUint16(12, ZIP64_VERSION, true);
  view.setUint16(14, ZIP64_VERSION, true);
  setUint64(view, 24, entries);
  setUint64(view, 32, entries);
  setUint64(view, 40, directoryEnd - directoryStart);
  setUint64(view, 48, directoryStart);
  view.setUint32(56, 0x0706_4b50, true);
  setUint64(view, 64, directoryEnd);
  view.setUint32(72, 1, true);
  return bytes;
}

async function readAll(open: () => ByteReader, onChunk: (chunk: Uint8Array) => Promise<void>, withCrc = true): Promise<Checksum> {
  const reader = open();
  try {
    let crc = 0;
    let size = 0;
    for (let chunk = await reader.read(ZIP_CHUNK_BYTES); chunk.length > 0; chunk = await reader.read(ZIP_CHUNK_BYTES)) {
      if (withCrc) crc = crc32(crc, chunk);
      size += chunk.length;
      await onChunk(chunk);
    }
    return { crc, size };
  } finally {
    reader.close();
  }
}

export function zipStream(write: WriteBytes, modified: Date = new Date(), deflater: EntryDeflater = jsEntryDeflater): ZipStream {
  const encoder = new TextEncoder();
  const stamp = dosDateTime(modified);
  const entries: Entry[] = [];
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let written = 0;

  const flush = async (): Promise<void> => {
    if (pendingBytes === 0) return;
    const chunk = new Uint8Array(pendingBytes);
    let offset = 0;
    for (const part of pending) {
      chunk.set(part, offset);
      offset += part.length;
    }
    pending = [];
    pendingBytes = 0;
    await write(chunk);
  };

  const emit = async (bytes: Uint8Array): Promise<void> => {
    written += bytes.length;
    if (pendingBytes + bytes.length > ZIP_CHUNK_BYTES) await flush();
    if (bytes.length >= ZIP_CHUNK_BYTES) {
      for (let offset = 0; offset < bytes.length; offset += ZIP_CHUNK_BYTES) await write(bytes.slice(offset, offset + ZIP_CHUNK_BYTES));
      return;
    }
    pending.push(bytes.slice());
    pendingBytes += bytes.length;
  };

  const localHeader = async (entry: Entry): Promise<void> => {
    const large = Math.max(entry.size, entry.compressedSize) >= MAX_UINT32;
    const extra = zip64Field(large ? [entry.size, entry.compressedSize] : []);
    const header = new Uint8Array(30 + entry.name.length + extra.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x0403_4b50, true);
    view.setUint16(4, large ? ZIP64_VERSION : ZIP_VERSION, true);
    view.setUint16(6, UTF8_NAMES, true);
    view.setUint16(8, entry.method, true);
    view.setUint16(10, stamp.time, true);
    view.setUint16(12, stamp.day, true);
    view.setUint32(14, entry.crc, true);
    view.setUint32(18, large ? MAX_UINT32 : entry.compressedSize, true);
    view.setUint32(22, large ? MAX_UINT32 : entry.size, true);
    view.setUint16(26, entry.name.length, true);
    view.setUint16(28, extra.length, true);
    header.set(entry.name, 30);
    header.set(extra, 30 + entry.name.length);
    await emit(header);
  };

  const newEntry = (name: string, method: number, crc: number, compressedSize: number, size: number): Entry => {
    if (entries.length >= MAX_ENTRIES) throw new Error('Too many files for a zip file');
    const entry = { name: encoder.encode(name), method, crc, compressedSize, size, offset: written };
    entries.push(entry);
    return entry;
  };

  return {
    async addDeflated(name, parts) {
      const deflate = deflater();
      let size = 0;
      await parts(async (bytes) => {
        for (let offset = 0; offset < bytes.length; offset += ZIP_CHUNK_BYTES) await deflate.push(bytes.subarray(offset, offset + ZIP_CHUNK_BYTES));
        size += bytes.length;
      });
      const { crc, chunks: compressed } = await deflate.end();
      const compressedSize = compressed.reduce((total, chunk) => total + chunk.length, 0);
      await localHeader(newEntry(name, DEFLATED, crc, compressedSize, size));
      for (const chunk of compressed.splice(0)) await emit(chunk);
    },

    async addStored(name, open, checksum) {
      const outside = checksum === undefined ? null : await checksum();
      const first = outside ?? (await readAll(open, async () => undefined));
      await localHeader(newEntry(name, STORED, first.crc, first.size, first.size));
      const second = await readAll(open, emit, outside === null);
      const after = outside === null ? second : await checksum?.();
      if (after === null || after === undefined) throw new Error(`${name} could not be checked after it was zipped`);
      if (after.crc !== first.crc || second.size !== first.size) throw new Error(`${name} changed while it was being zipped`);
    },

    async finish() {
      const start = written;
      for (const entry of entries) {
        const extra = zip64Field([entry.size, entry.compressedSize, entry.offset].filter((value) => value >= MAX_UINT32));
        const version = extra.length > 0 ? ZIP64_VERSION : ZIP_VERSION;
        const record = new Uint8Array(46 + entry.name.length + extra.length);
        const view = new DataView(record.buffer);
        view.setUint32(0, 0x0201_4b50, true);
        view.setUint16(4, version, true);
        view.setUint16(6, version, true);
        view.setUint16(8, UTF8_NAMES, true);
        view.setUint16(10, entry.method, true);
        view.setUint16(12, stamp.time, true);
        view.setUint16(14, stamp.day, true);
        view.setUint32(16, entry.crc, true);
        view.setUint32(20, inUint32(entry.compressedSize), true);
        view.setUint32(24, inUint32(entry.size), true);
        view.setUint16(28, entry.name.length, true);
        view.setUint16(30, extra.length, true);
        view.setUint32(42, inUint32(entry.offset), true);
        record.set(entry.name, 46);
        record.set(extra, 46 + entry.name.length);
        await emit(record);
      }
      const directoryEnd = written;
      if (Math.max(start, directoryEnd - start) >= MAX_UINT32) await emit(zip64End(entries.length, start, directoryEnd));
      const end = new Uint8Array(22);
      const view = new DataView(end.buffer);
      view.setUint32(0, 0x0605_4b50, true);
      view.setUint16(8, entries.length, true);
      view.setUint16(10, entries.length, true);
      view.setUint32(12, inUint32(directoryEnd - start), true);
      view.setUint32(16, inUint32(start), true);
      await emit(end);
      await flush();
    },
  };
}
