import { Command, GATT, parseHeartRateMeasurement, realtimeHrBody } from '@openhoop/protocol';
import { REALTIME_WAIT_MS } from './lockProbe';
import type { Clock, Session } from './session';
import { systemClock } from './session';
import type { SampleRow, Store } from './store/types';
import type { Transport } from './transport';

export const BROADCAST_SILENCE_MS = 3_000;
export const BAND_STREAM_WAIT_MS = REALTIME_WAIT_MS;
/** Six hours of seconds: what stays in memory while the phone cannot write. */
export const LIVE_KEEP_ROWS = 21_600;

/** The band only sends on 0x2A37 while its generic heart rate profile is on; a silent band gets it switched on for this run only. */
export interface HeartRateBroadcast {
  switchOn: () => Promise<void>;
  switchOff: () => Promise<void>;
}

export interface RecordHeartRateOptions {
  deviceId: number;
  signal: AbortSignal;
  onBeat?: (hr: number, rrMs: number[]) => void;
  /** Called once when writing starts to fail; the seconds are kept and written again with the next batch. */
  onWriteError?: (error: unknown) => void;
  clock?: Clock;
  flushIntervalMs?: number;
  broadcast?: HeartRateBroadcast;
  /** The band's own live stream, tried first; a locked band accepts it and sends nothing. */
  bandStream?: Session;
}

interface Bucket {
  t: number;
  hr: number | null;
  rr: number[];
}

export async function recordHeartRate(
  transport: Transport,
  store: Store,
  opts: RecordHeartRateOptions,
): Promise<{ seconds: number }> {
  const clock = opts.clock ?? systemClock;
  const flushIntervalMs = Math.min(opts.flushIntervalMs ?? 10_000, 10_000);
  if (opts.signal.aborted) return { seconds: 0 };

  let current: Bucket | null = null;
  let ready: SampleRow[] = [];
  let unsaved: SampleRow[] = [];
  let seconds = 0;
  let writing: Promise<void> = Promise.resolve();
  let failure: unknown = null;

  const toRow = (bucket: Bucket): SampleRow => ({
    deviceId: opts.deviceId,
    t: bucket.t,
    source: 'hrm',
    hr: bucket.hr,
    rr: bucket.rr,
    steps: null,
    skinTempC: null,
    spo2Raw: null,
    state: null,
    motionG: null,
    chunkId: null,
  });

  const closeBucketBefore = (second: number): void => {
    if (current !== null && current.t < second) {
      ready.push(toRow(current));
      current = null;
    }
  };

  const flush = (): Promise<void> => {
    const batch = ready;
    ready = [];
    writing = writing.then(async () => {
      const rows = [...unsaved, ...batch];
      if (rows.length === 0) return;
      try {
        await store.insertSamples(rows);
        seconds += rows.length;
        unsaved = [];
        failure = null;
      } catch (error) {
        unsaved = rows.slice(-LIVE_KEEP_ROWS);
        if (failure === null) opts.onWriteError?.(error);
        failure = error;
      }
    });
    return writing;
  };

  let heard = false;
  let source: 'band' | 'hrm' | null = null;
  const switching: { run: Promise<void> | null } = { run: null };

  const onBeat = (from: 'band' | 'hrm', heartRate: number, rrMs: number[]): void => {
    heard = true;
    if (heartRate <= 0 && rrMs.length === 0) return;
    source ??= from;
    if (source !== from) return;
    const second = Math.floor(clock.now() / 1000);
    closeBucketBefore(second);
    const bucket: Bucket = current ?? { t: second, hr: null, rr: [] };
    if (heartRate > 0) bucket.hr = heartRate;
    bucket.rr.push(...rrMs);
    current = bucket;
    opts.onBeat?.(heartRate, rrMs);
  };

  const onData = (data: Uint8Array): void => {
    const { heartRate, rrMs } = parseHeartRateMeasurement(data);
    onBeat('hrm', heartRate, rrMs);
  };

  const unsubscribe = await transport.subscribe(GATT.heartRateService, GATT.heartRateMeasurement, onData);
  const bandStream = opts.bandStream;
  const stopListening =
    bandStream?.onPacket((packet) => {
      if (packet.kind === 'realtimeHr') onBeat('band', packet.heartRate, packet.rrMs);
    }) ?? (() => undefined);
  bandStream?.send(Command.TOGGLE_REALTIME_HR, realtimeHrBody(true)).catch(() => undefined);
  const broadcast = opts.broadcast;
  const cancelSilence =
    broadcast === undefined
      ? () => undefined
      : clock.schedule(bandStream === undefined ? BROADCAST_SILENCE_MS : BAND_STREAM_WAIT_MS, () => {
          if (heard || opts.signal.aborted) return;
          switching.run = broadcast.switchOn().catch(() => undefined);
        });

  await new Promise<void>((resolve) => {
    let cancelTimer: () => void = () => undefined;
    const tick = (): void => {
      closeBucketBefore(Math.floor(clock.now() / 1000));
      void flush();
      cancelTimer = clock.schedule(flushIntervalMs, tick);
    };
    cancelTimer = clock.schedule(flushIntervalMs, tick);
    const stop = (): void => {
      cancelTimer();
      cancelSilence();
      opts.signal.removeEventListener('abort', stop);
      removeDisconnect();
      resolve();
    };
    const removeDisconnect = transport.onDisconnect(stop);
    opts.signal.addEventListener('abort', stop);
    if (opts.signal.aborted) stop();
  });

  try {
    await unsubscribe();
  } catch {
    // the link may already be gone
  }
  stopListening();
  bandStream?.send(Command.TOGGLE_REALTIME_HR, realtimeHrBody(false)).catch(() => undefined);
  if (broadcast !== undefined && switching.run !== null) {
    await switching.run;
    try {
      await broadcast.switchOff();
    } catch {
      // the caller records that the band still broadcasts
    }
  }
  closeBucketBefore(Number.POSITIVE_INFINITY);
  await flush();
  if (failure !== null) throw failure instanceof Error ? failure : new Error(String(failure));
  return { seconds };
}
