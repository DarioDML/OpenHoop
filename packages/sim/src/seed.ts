import { decodeFrame } from '@openhoop/protocol';
import { WORN_MIN_SKIN_C, consoleRowFromPacket, eventRowFromPacket, packEventFromPacket } from '@openhoop/core';
import type { ConsoleRow, EventRow, PackEventRow, SampleRow, Store, SyncStateRow } from '@openhoop/core';
import type { SimSecond } from './physiology';
import { PAGE_RECORDS } from './ring';
import type { HistoryBacklog, SimBand } from './simBand';

const RR_MAX = 4;
const SKIN_SCALE = 0.01;
const SKIN_VALID_MIN_C = 20;
const SKIN_VALID_MAX_C = 45;
const AUX_SCALE = 0.1;
const AUX_VALID_MAX_C = 60;
const BATCH_PAGES = 1_500;

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/** What the band stores for a wrist temperature and what is read back. It sends zero when it has none. */
function auxTemp(c: number): number | null {
  const read = round4(((Math.round(c / AUX_SCALE) << 16) >> 16) * AUX_SCALE);
  return read > 0 && read <= AUX_VALID_MAX_C ? read : null;
}

/** The sample a history sync stores for this second: the record as the band encodes it, decoded and mapped. */
export function historySample(deviceId: number, unixS: number, s: SimSecond): SampleRow {
  const skinSensorC = round4((Math.round(s.skinTempC / SKIN_SCALE) & 0xffff) * SKIN_SCALE);
  if (skinSensorC > 0 && skinSensorC < WORN_MIN_SKIN_C) {
    return { deviceId, t: unixS, source: 'history', hr: null, rr: [], steps: null, skinTempC: null, spo2Raw: null, state: null, motionG: null, auxTempC: null, hrQuality: null, chunkId: null };
  }
  const heartRate = s.heartRate & 0xff;
  const hrQuality = s.hrQuality & 0xff;
  const motionG = Math.fround(s.dynamicAccelG);
  return {
    deviceId,
    t: unixS,
    source: 'history',
    hr: heartRate > 0 ? heartRate : null,
    rr: s.rrMs.slice(0, RR_MAX).map((ms) => ms & 0xffff).filter((ms) => ms !== 0),
    steps: s.stepCounter & 0xffff,
    skinTempC: skinSensorC >= SKIN_VALID_MIN_C && skinSensorC <= SKIN_VALID_MAX_C ? skinSensorC : null,
    spo2Raw: s.spo2Byte82 & 0xff,
    state: s.bandState,
    motionG: Number.isFinite(motionG) ? motionG : null,
    auxTempC: auxTemp(s.auxTempC),
    hrQuality: hrQuality === 0 ? null : hrQuality,
    chunkId: null,
  };
}

interface Batch {
  samples: SampleRow[];
  discardedBeforeOwner: number;
  events: EventRow[];
  packEvents: PackEventRow[];
  console: ConsoleRow[];
  newestSampleT: number | null;
}

function batchRows(deviceId: number, ownerSince: number, backlog: HistoryBacklog, fromAbs: number, toAbs: number): Batch {
  const out: Batch = { samples: [], discardedBeforeOwner: 0, events: [], packEvents: [], console: [], newestSampleT: null };
  const last = toAbs * PAGE_RECORDS;
  for (let rec = fromAbs * PAGE_RECORDS; rec < last; rec++) {
    const unixS = backlog.startS + rec;
    if (unixS < ownerSince) {
      out.discardedBeforeOwner += 1;
      continue;
    }
    const second = backlog.timeline.second(backlog.seed, unixS);
    if (second !== null) {
      out.samples.push(historySample(deviceId, unixS, second));
      out.newestSampleT = unixS;
    }
    for (const frame of backlog.timeline.frames(unixS)) {
      const packet = decodeFrame(frame);
      if (packet.kind === 'event') out.events.push(eventRowFromPacket(deviceId, packet));
      else if (packet.kind === 'packEvent') {
        const row = packEventFromPacket(deviceId, packet);
        if (row !== null) out.packEvents.push(row);
      } else if (packet.kind === 'console') out.console.push(consoleRowFromPacket(deviceId, packet));
    }
  }
  return out;
}

export interface SeedOptions {
  deviceId: number;
  /** Seconds of the newest history to leave on the band for a normal sync. */
  keepRecords: number;
  nowS: number;
  signal?: AbortSignal;
  onProgress?: (progress: SeedProgress) => void;
}

export interface SeedProgress {
  /** Seconds of the backlog handled so far, stored or set aside as from before the owner. */
  records: number;
  total: number;
  firstSampleT: number | null;
}

export interface SeedResult {
  samples: number;
  records: number;
  discardedBeforeOwner: number;
  firstSampleT: number | null;
  newestSampleT: number | null;
}

/**
 * Stores the simulated band's backlog the way a history sync would, without encoding, sending and decoding every
 * second. The rows match a sync's except that they have no raw chunk behind them.
 */
export const NOTHING_SEEDED: SeedResult = { samples: 0, records: 0, discardedBeforeOwner: 0, firstSampleT: null, newestSampleT: null };

export async function seedHistory(band: SimBand, store: Store, opts: SeedOptions): Promise<SeedResult> {
  const device = await store.getDevice(opts.deviceId);
  if (device?.ownerSince === null || device?.ownerSince === undefined) return NOTHING_SEEDED;
  const backlog = band.historyBacklog(opts.keepRecords);
  if (backlog === null) return NOTHING_SEEDED;
  const previous = await store.getSyncState(opts.deviceId);
  let newestSampleT = previous?.newestSampleT ?? null;
  let samples = 0;
  let records = 0;
  let discardedBeforeOwner = 0;
  let firstSampleT: number | null = null;
  const total = (backlog.toAbs - backlog.fromAbs) * PAGE_RECORDS;
  for (let from = backlog.fromAbs; from < backlog.toAbs; from += BATCH_PAGES) {
    if (opts.signal?.aborted === true) break;
    const to = Math.min(from + BATCH_PAGES, backlog.toAbs);
    const batch = batchRows(opts.deviceId, device.ownerSince, backlog, from, to);
    if (batch.newestSampleT !== null && (newestSampleT === null || batch.newestSampleT > newestSampleT)) newestSampleT = batch.newestSampleT;
    const syncState: SyncStateRow = {
      deviceId: opts.deviceId,
      lastEndToken: previous?.lastEndToken ?? null,
      lastSyncAt: Math.floor(opts.nowS),
      newestSampleT,
      readPage: previous?.readPage ?? null,
      writePage: previous?.writePage ?? null,
      trimPage: previous?.trimPage ?? null,
      totalPages: previous?.totalPages ?? null,
    };
    const stored = batch.samples.length + batch.events.length + batch.packEvents.length + batch.console.length;
    if (stored > 0) await store.commitHistory(batch.samples, { events: batch.events, packEvents: batch.packEvents, console: batch.console, syncState });
    band.trimHistory(to);
    firstSampleT ??= batch.samples[0]?.t ?? null;
    samples += batch.samples.length;
    discardedBeforeOwner += batch.discardedBeforeOwner;
    records = (to - backlog.fromAbs) * PAGE_RECORDS;
    opts.onProgress?.({ records, total, firstSampleT });
  }
  return { samples, records, discardedBeforeOwner, firstSampleT, newestSampleT };
}
