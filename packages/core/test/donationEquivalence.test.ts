import { Deflate, Zip, ZipDeflate, strFromU8, strToU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Profile } from '@openhoop/analytics';
import { PACK_SOC_EVENT, encodeConsole, encodeEvent, type Packet } from '@openhoop/protocol';
import { itemAt } from '@openhoop/protocol/guards';
import {
  DONATION_TABLE_FILES,
  DonationAbortedError,
  buildDonation,
  collectBandDayFrames,
  duplicateKey,
  emptyRemovalCounts,
  frameHex,
  identityFilter,
  identityReason,
  knownIdentityValues,
  listDonationDays,
  openStore,
  recomputeDays,
} from '../src/index';
import type { DayFrame, DonationBandDay, DonationResult, EventRow, PartSink, RemovalReason, SampleRow, Store } from '../src/index';
import { ForkableDeflate } from '../src/donation/deflate';
import { partMargin } from '../src/donation/info';
import { TZ_S, decodeRow, lcg, simulateDays, toFrame } from './sampleFactory';
import { openStrictDriver } from './strictDriver';

/** The filter as it was before it looked at the bytes first. Do not change it along with the one it checks. */
function referenceReason(frame: Uint8Array, packet: Packet, known: readonly string[]): RemovalReason | null {
  const packetType = frame[8];
  const command = frame[10] ?? -1;
  if (packetType === 36 && [35, 145, 76, 77, 140, 141, 151].includes(command)) return 'identityCommand';
  if (packetType === 35 && [77, 140].includes(command)) return 'identityCommand';
  if (packet.kind === 'event' && [61, 62, 109].includes(packet.event)) return 'identityEvent';
  if (packet.kind === 'packEvent' && (packet.event !== PACK_SOC_EVENT || packet.pack === undefined)) return 'identityEvent';
  let text = '';
  for (let offset = 0; offset < frame.length; offset += 4_096) text += String.fromCharCode(...frame.subarray(offset, offset + 4_096));
  if (/(?:5A[GM]|MGB)[0-9]{6,}/.test(text)) return 'serialText';
  if (/(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}/.test(text)) return 'addressText';
  if (known.some((value) => text.includes(value))) return 'knownText';
  return null;
}

const UNKNOWN: Packet = { kind: 'unknown', packetType: 0 };
const latin1Bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);

const KNOWN_SETS: readonly (readonly string[])[] = [
  [],
  knownIdentityValues([{ serial: '5AG1234567', name: 'MyBand42', bleId: '02:1A:2B:3C:4D:5E' }]),
  knownIdentityValues([{ serial: null, name: null, bleId: '00:00:00:3A:30:41' }]),
  ['MyBand42', 'Band42', 'Band42MyBand', 'yBand4'],
  ['\0\0\0\0\0\0\0', '\xff\xfe\x80\x81\x82\x83'],
  ['ROBIN \u{1F600} band', 'Zoë’s band', 'naïveté'],
  ['ab'],
  ['Q', 'MyBand42'],
  [''],
  ['', 'MyBand42'],
  ['line\nbreak', 'aaaaaaa', 'aaaaaaab'],
];

describe('the identity filter against the one it replaces', () => {
  const pieces = ['5AG123456', '5AM0000000', 'MGB999999', '5AG12345', '5ag123456', 'MGB12345x', '02:1a:2B:3c:4D:5e', '02:1A:2B:3C:4D', '02-1A-2B-3C-4D-5E', '02:1A:2B:3C:4D:5', ':::::::', '0123456789'];

  it('gives the same answer on random and adversarial frames', () => {
    const random = lcg(20_261_225);
    const below = (n: number): number => Math.floor(random() * n);
    const alphabet = latin1Bytes('5AGMB0123456789abcdefABCDEF::::: \0\0\x80\xc5\xff');
    const seen = new Map<RemovalReason | null, number>();
    for (const known of KNOWN_SETS) {
      const filter = identityFilter(known);
      const planted = [...pieces, ...known].map(latin1Bytes);
      for (let n = 0; n < 12_000; n += 1) {
        const frame = new Uint8Array(below(n % 10 === 0 ? 8 : 150));
        const style = below(3);
        for (let i = 0; i < frame.length; i += 1) frame[i] = style === 0 ? 0 : style === 1 ? below(256) : itemAt(alphabet, below(alphabet.length));
        for (let k = below(3); k > 0; k -= 1) {
          const piece = itemAt(planted, below(planted.length)).slice();
          if (piece.length > frame.length) continue;
          if (below(4) === 0) piece[below(piece.length)] = below(256);
          const room = frame.length - piece.length;
          frame.set(piece, [0, room, below(room + 1)][below(3)]);
        }
        const expected = referenceReason(frame, UNKNOWN, known);
        const actual = filter(frame, UNKNOWN);
        if (actual !== expected) expect.fail(`${frameHex(frame)} with ${JSON.stringify(known)}: ${actual} instead of ${expected}`);
        seen.set(expected, (seen.get(expected) ?? 0) + 1);
      }
    }
    for (const reason of ['serialText', 'addressText', 'knownText', null] as const) expect(seen.get(reason) ?? 0).toBeGreaterThan(3_000);
  });

  it('finds every value at every place in a frame, against every neighbouring byte', () => {
    for (const known of KNOWN_SETS) {
      const filter = identityFilter(known);
      for (const text of [...pieces, ...known]) {
        const value = latin1Bytes(text);
        for (const filler of [0, 0x30, 0x3a, 0x47, 0x61, 0x80, 0xff]) {
          for (let before = 0; before < 14; before += 1) {
            for (const after of [0, 1, 7]) {
              const frame = new Uint8Array(before + value.length + after).fill(filler);
              frame.set(value, before);
              const expected = referenceReason(frame, UNKNOWN, known);
              if (filter(frame, UNKNOWN) !== expected) expect.fail(`${frameHex(frame)} with ${JSON.stringify(known)} should be ${expected}`);
            }
          }
        }
      }
    }
  });

  it('keeps the order of the reasons and the checks on commands and events', () => {
    const both = latin1Bytes('MyBand42 02:1A:2B:3C:4D:5E 5AG1234567');
    expect(identityReason(both, UNKNOWN, ['MyBand42'])).toBe('serialText');
    expect(identityReason(both.subarray(0, 27), UNKNOWN, ['MyBand42'])).toBe('addressText');
    for (let type = 34; type < 38; type += 1) {
      for (let command = 0; command < 256; command += 1) {
        const frame = new Uint8Array(16);
        frame[8] = type;
        frame[10] = command;
        expect(identityReason(frame, UNKNOWN, [])).toBe(referenceReason(frame, UNKNOWN, []));
      }
    }
  });

  it('writes the same hex and the same duplicate keys, also for frames shorter than a checksum', () => {
    const reference = (frame: Uint8Array): string => [...frame].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const every = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(frameHex(every)).toBe(reference(every));
    for (let length = 0; length < 9; length += 1) {
      const frame = every.slice(250 - length, 250);
      expect(duplicateKey(frame, 5)).toBe(`5:${length}:${reference(frame.subarray(length - 4))}`);
    }
  });
});

describe('the compressor against fflate', () => {
  type Source = (length: number, random: () => number) => Uint8Array;
  const letters = (count: number): Source => (length, random) => Uint8Array.from({ length }, () => 0x61 + Math.floor(random() * count));
  const sources: Record<string, Source> = {
    zeros: (length) => new Uint8Array(length),
    noise: (length, random) => Uint8Array.from({ length }, () => Math.floor(random() * 256)),
    'two letters': letters(2),
    'sixteen letters': letters(16),
    'repeats that change now and then': (length, random) => {
      const out = letters(16)(length, random);
      for (let i = 260; i < length; i += 1) if (random() > 0.03) out[i] = itemAt(out, i - 260);
      return out;
    },
    'skewed counts': (length, random) => Uint8Array.from({ length }, () => Math.min(255, Math.floor(-Math.log(1 - random()) * 9))),
  };

  function joined(chunks: readonly Uint8Array[]): string {
    return Buffer.concat(chunks).toString('base64');
  }

  function reference(pushes: readonly Uint8Array[]): string {
    const out: Uint8Array[] = [];
    const deflate = new Deflate({ level: 6 }, (chunk) => out.push(chunk));
    for (const push of pushes) deflate.push(push);
    deflate.push(new Uint8Array(0), true);
    return joined(out);
  }

  it.each(Object.entries(sources))('gives the same bytes for %s, however the data is pushed, and after a fork', (_name, source) => {
    const random = lcg(77);
    const sizes = [[], [0], [1], [2], [3], [5, 1, 0, 2], [8_191, 1, 8_192], [98_304], [98_305, 7], [32_768, 65_536, 65_537], [258_000, 258_000, 90_000, 400], [130_000, 163_841, 20, 300_000], Array.from({ length: 40 }, () => Math.floor(random() * 30_000))];
    for (const lengths of sizes) {
      const pushes = lengths.map((length) => source(length, random));
      const forkAt = Math.floor(random() * (pushes.length + 1));
      const early: Uint8Array[] = [];
      const late: Uint8Array[] = [];
      const deflate = new ForkableDeflate((chunk) => early.push(chunk));
      for (const push of pushes.slice(0, forkAt)) deflate.push(push);
      const upToFork = [...early];
      const fork = deflate.fork((chunk) => late.push(chunk));
      for (const push of pushes.slice(forkAt)) deflate.push(push);
      deflate.finish();
      const other = [...pushes.slice(0, forkAt), source(20_000, random)];
      for (const push of other.slice(forkAt)) fork.push(push);
      fork.finish();
      expect(joined(early) === reference(pushes), `pushes of ${lengths.join(', ')}`).toBe(true);
      expect(joined([...upToFork, ...late]) === reference(other), `fork after ${forkAt} of ${lengths.join(', ')}`).toBe(true);
      expect(deflate.size).toBe(early.reduce((n, chunk) => n + chunk.length, 0));
      expect(fork.size).toBe([...upToFork, ...late].reduce((n, chunk) => n + chunk.length, 0));
    }
  });
});

const FAR_FUTURE = 4_000_000_000;
const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const LINE_BATCH = 1_000;
const EVENT_PERIOD_S = 3_600;

describe('whole donations against fflate', () => {
  let store: Store;
  let bands: DonationBandDay[];
  let framesOf: Map<DonationBandDay, DayFrame[]>;
  let known: string[];

  async function seed(serial: string, bleId: string, stepS: number): Promise<void> {
    const { id: deviceId } = await store.upsertDevice({ bleId, name: 'BenchBand', model: 'MG', firmware: '50.43.2.0', serial, ownerSince: null, configSnapshot: null });
    const random = lcg(stepS);
    const rows = simulateDays(deviceId, { days: 4 }).filter((row) => row.t % stepS === 0);
    const syncState = { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
    for (let from = 0; from < rows.length; from += LINE_BATCH) {
      const frames: Uint8Array[] = [];
      const samples: SampleRow[] = [];
      const events: EventRow[] = [];
      for (const [i, row] of rows.slice(from, from + LINE_BATCH).entries()) {
        const frame = toFrame(row, from + i);
        const sample = decodeRow(deviceId, frame);
        if (sample !== null) samples.push(sample);
        frames.push(frame);
        if (row.t % EVENT_PERIOD_S !== 0) continue;
        frames.push(encodeEvent({ event: 3, unixS: row.t, payload: Uint8Array.from({ length: 40 }, () => Math.floor(random() * 256)) }));
        frames.push(encodeConsole({ consoleSequence: (row.t / EVENT_PERIOD_S) & 0xff, unixS: row.t, text: row.t % 7_200 === 0 ? `id ${serial}` : `\n 30, 5: Address = ${bleId}\n` }));
        events.push({ deviceId, t: row.t, event: 3, name: 'BATTERY_LEVEL', payloadHex: '' });
      }
      await store.commitChunk({ deviceId, endToken: null, frames, clockOffsetS: 0, receivedAt: 1 }, samples, { events, console: [], unknownFrames: 0, syncState });
    }
    await recomputeDays(store, { deviceId, from: itemAt(rows, 0).t, to: itemAt(rows, rows.length - 1).t + 1, profile: PROFILE, tzOffsetS: TZ_S });
  }

  beforeAll(async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 25, 12));
    store = await openStore(openStrictDriver());
    await seed('5AG1234567', '02:1A:2B:3C:4D:5E', 12);
    await seed('5AG7654321', '02:1A:2B:3C:4D:5F', 15);
    // Days that do not fill the compressor's first buffer.
    await seed('5AG0000003', '02:1A:2B:3C:4D:60', 400);
    known = knownIdentityValues(await store.listDevices());
    bands = (await listDonationDays(store, FAR_FUTURE)).reverse().flatMap((d) => d.bands);
    framesOf = new Map();
    for (const band of bands) framesOf.set(band, await collectBandDayFrames(store, band, null, known, emptyRemovalCounts()));
    expect(bands.filter((band) => (framesOf.get(band) ?? []).length < 300).length).toBeGreaterThan(2);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await store.driver.close();
  });

  const linesOf = (frames: readonly DayFrame[]): Uint8Array => strToU8(frames.map((f) => `{"hex":"${frameHex(f.frame)}"}\n`).join(''));

  function pushAll(frames: readonly DayFrame[], push: (lines: Uint8Array) => void): void {
    for (let offset = 0; offset < frames.length; offset += LINE_BATCH) push(linesOf(frames.slice(offset, offset + LINE_BATCH)));
  }

  function zippedSize(frames: readonly DayFrame[]): number {
    let size = 0;
    const deflate = new Deflate({ level: 6 }, (chunk) => {
      size += chunk.length;
    });
    pushAll(frames, (lines) => deflate.push(lines));
    deflate.push(new Uint8Array(0), true);
    return size;
  }

  interface Piece {
    band: DonationBandDay;
    index: number;
    count: number;
    bytes: number;
  }

  /** The split into parts as it was made before days and parts were compressed together. */
  function referencePlan(deviceId: number, budget: number): Piece[][] {
    const parts: Piece[][] = [];
    let current: Piece[] = [];
    let size = 0;
    for (const band of bands.filter((b) => b.deviceId === deviceId)) {
      const bytes = zippedSize(framesOf.get(band) ?? []);
      const count = bytes > budget ? Math.ceil(bytes / budget) : 1;
      for (let index = 0; index < count; index += 1) {
        if (current.length > 0 && size + bytes / count > budget) {
          parts.push(current);
          current = [];
          size = 0;
        }
        current.push({ band, index, count, bytes: bytes / count });
        size += bytes / count;
      }
    }
    if (current.length > 0) parts.push(current);
    return parts;
  }

  function referenceZip(pieces: readonly Piece[], entries: Record<string, Uint8Array>): Uint8Array {
    const out: Uint8Array[] = [];
    const zip = new Zip((error, chunk) => {
      if (error !== null) throw error;
      out.push(chunk);
    });
    const frames = new ZipDeflate('frames.jsonl', { level: 6 });
    zip.add(frames);
    for (const { band, index, count } of pieces) {
      const all = framesOf.get(band) ?? [];
      pushAll(all.slice(Math.floor((index * all.length) / count), Math.floor(((index + 1) * all.length) / count)), (lines) => frames.push(lines));
    }
    frames.push(new Uint8Array(0), true);
    for (const name of [...DONATION_TABLE_FILES, 'MANIFEST.json', 'README.txt']) {
      const entry = new ZipDeflate(name, { level: 6 });
      zip.add(entry);
      entry.push(entries[name] ?? new Uint8Array(0), true);
    }
    zip.end();
    return Buffer.concat(out);
  }

  async function donate(options: { limit?: number; overOnce?: boolean; signal?: AbortSignal; onProgress?: (phase: string, done: number) => void } = {}): Promise<{ result: DonationResult; files: Map<string, Uint8Array> }> {
    const files = new Map<string, Uint8Array>();
    let over = options.overOnce === true;
    const openPart = async (name: string): Promise<PartSink> => {
      const chunks: Uint8Array[] = [];
      return {
        async write(chunk) {
          chunks.push(chunk.slice());
        },
        async finish() {
          const file = Buffer.concat(chunks);
          files.set(name, file);
          if (!over) return file.length;
          over = false;
          return (options.limit ?? 0) + 1;
        },
        async discard() {
          files.delete(name);
        },
      };
    };
    const result = await buildDonation({
      store,
      days: bands.map((b) => b.day),
      nowS: FAR_FUTURE,
      appVersion: '1.0.0',
      code: 'k3f9x2ab',
      openPart,
      ...(options.limit === undefined ? {} : { partLimitBytes: options.limit }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      onProgress: ({ phase, done }) => options.onProgress?.(phase, done),
    });
    return { result, files };
  }

  // One part per band; whole days over several parts, more than may wait in memory; days cut in pieces.
  it.each([undefined, 420_000, 330_000, 90_000])('writes the bytes fflate writes, split as before, with a part limit of %s', async (limit) => {
    const { result, files } = await donate(limit === undefined ? {} : { limit });
    const budget = (limit ?? 25_165_824) - partMargin(limit ?? 25_165_824);
    const plan = [...new Set(bands.map((b) => b.deviceId))].flatMap((id) => referencePlan(id, budget));
    expect(result.parts.map((part) => part.days)).toEqual(plan.map((pieces) => [...new Set(pieces.map((p) => p.band.day))]));
    const removed = emptyRemovalCounts();
    for (const [i, part] of result.parts.entries()) {
      const file = files.get(part.fileName) ?? new Uint8Array(0);
      const entries = unzipSync(file);
      const pieces = itemAt(plan, i);
      expect(Buffer.compare(file, referenceZip(pieces, entries)), part.fileName).toBe(0);
      const manifest: unknown = JSON.parse(strFromU8(entries['MANIFEST.json'] ?? new Uint8Array(0)));
      const lines = strFromU8(entries['frames.jsonl'] ?? new Uint8Array(0)).trim().split('\n');
      const types: Record<string, number> = {};
      for (const line of lines) {
        const type = String(Number.parseInt(line.slice(8 + 16, 8 + 18), 16));
        types[type] = (types[type] ?? 0) + 1;
      }
      expect(manifest).toMatchObject({ frames: lines.length, frame_types: types });
      const counted = new Set(plan.slice(0, i).flatMap((earlier) => earlier.map((p) => p.band)));
      const expected = emptyRemovalCounts();
      for (const { band } of pieces) {
        if (counted.has(band)) continue;
        counted.add(band);
        await collectBandDayFrames(store, band, null, known, expected);
      }
      expect(manifest).toMatchObject({ removed: expected });
      for (const [reason, count] of Object.entries(expected)) Reflect.set(removed, reason, Reflect.get(removed, reason) + count);
    }
    expect(result.removed).toEqual(removed);
    expect(removed.serialText).toBeGreaterThan(0);
    expect(removed.addressText).toBeGreaterThan(0);
  });

  it('writes the same parts again after one came out over the limit', async () => {
    const limit = 420_000;
    const { result, files } = await donate({ limit, overOnce: true });
    const smaller = limit - partMargin(limit) - 1 - partMargin(limit);
    const plan = [...new Set(bands.map((b) => b.deviceId))].flatMap((id) => referencePlan(id, smaller));
    expect(result.parts).toHaveLength(plan.length);
    for (const [i, part] of result.parts.entries()) {
      const file = files.get(part.fileName) ?? new Uint8Array(0);
      expect(Buffer.compare(file, referenceZip(itemAt(plan, i), unzipSync(file))), part.fileName).toBe(0);
    }
  });

  it('stops at a cancel in any day it measures and in any part it writes', async () => {
    for (const [phase, done] of [['measure', 1], ['measure', 4], ['write', 1], ['write', 5]] as const) {
      const controller = new AbortController();
      const later: string[] = [];
      const run = donate({
        signal: controller.signal,
        onProgress: (nowPhase, nowDone) => {
          if (controller.signal.aborted) later.push(`${nowPhase} ${nowDone}`);
          if (nowPhase === phase && nowDone === done) controller.abort();
        },
      });
      await expect(run).rejects.toBeInstanceOf(DonationAbortedError);
      expect(later).toEqual([]);
    }
  });
});
