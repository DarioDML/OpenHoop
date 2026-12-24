import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT, encodeRealtimeHr } from '@openhoop/protocol';
import { BAND_STREAM_WAIT_MS, BROADCAST_SILENCE_MS, Session, openStore, recordHeartRate } from '../src/index';
import type { SampleRow, Store } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import type { Emit } from './fakeTransport';
import { FakeTransport, VirtualClock, reply, scriptBand } from './fakeTransport';

function hrm(heartRate: number, rrRaw: number[]): Uint8Array {
  const out = new Uint8Array(2 + rrRaw.length * 2);
  out[0] = rrRaw.length > 0 ? 0x10 : 0;
  out[1] = heartRate;
  const view = new DataView(out.buffer);
  rrRaw.forEach((rr, k) => view.setUint16(2 + 2 * k, rr, true));
  return out;
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

let store: Store;
let deviceId: number;

beforeEach(async () => {
  store = await openStore(openNodeDriver(':memory:'));
  const device = await store.upsertDevice({
    bleId: 'AA:CC',
    name: null,
    model: null,
    firmware: null,
    serial: null,
    ownerSince: null,
    configSnapshot: null,
  });
  deviceId = device.id;
});

afterEach(async () => {
  await store.driver.close();
});

describe('recordHeartRate', () => {
  it('writes one hrm row per second in batches and flushes on abort', async () => {
    const clock = new VirtualClock(1_800_000_000_000, true);
    const transport = new FakeTransport();
    const controller = new AbortController();
    const batches: number[] = [];
    const original = store.insertSamples.bind(store);
    store.insertSamples = async (rows: SampleRow[]) => {
      batches.push(rows.length);
      return original(rows);
    };
    const beats: number[] = [];
    const running = recordHeartRate(transport, store, {
      deviceId,
      signal: controller.signal,
      clock,
      onBeat: (hr) => beats.push(hr),
    });
    await flush();
    const notify = (hr: number, rr: number[]): void => transport.notify(GATT.heartRateMeasurement, hrm(hr, rr));

    notify(60, [1000]);
    clock.advance(400);
    notify(62, [980]);
    clock.advance(700);
    notify(64, []);
    for (let s = 0; s < 12; s++) {
      clock.advance(1_000);
      notify(70 + s, [850]);
    }
    await flush();
    expect(batches.length).toBeGreaterThanOrEqual(1);
    expect(batches.every((n) => n <= 11)).toBe(true);

    clock.advance(300);
    controller.abort();
    expect(await running).toEqual({ seconds: 14 });
    expect(transport.writes).toHaveLength(0);

    const rows = await store.samplesBetween(deviceId, 0, 2_000_000_000);
    expect(rows).toHaveLength(14);
    expect(rows.every((r) => r.source === 'hrm')).toBe(true);
    const first = rows[0];
    expect(first?.t).toBe(1_800_000_000);
    expect(first?.hr).toBe(62);
    expect(first?.rr).toEqual([1000, 980]);
    expect(rows[1]?.hr).toBe(64);
    expect(rows.at(-1)?.hr).toBe(81);
    expect(beats).toHaveLength(15);
  });

  describe('when the phone cannot write for a moment', () => {
    const record = async (failing: (call: number) => boolean) => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      const controller = new AbortController();
      const original = store.insertSamples.bind(store);
      const errors: unknown[] = [];
      let calls = 0;
      store.insertSamples = async (rows: SampleRow[]) => {
        calls += 1;
        if (failing(calls)) throw new Error('database is locked');
        return original(rows);
      };
      const running = recordHeartRate(transport, store, { deviceId, signal: controller.signal, clock, onWriteError: (error) => errors.push(error) });
      await flush();
      for (let s = 0; s < 45; s++) {
        transport.notify(GATT.heartRateMeasurement, hrm(70, [850]));
        clock.advance(1_000);
        await flush();
      }
      controller.abort();
      return { running, errors };
    };

    it('keeps the seconds of a failed write and stores them with the next one', async () => {
      const { running, errors } = await record((call) => call === 2);
      expect(await running).toEqual({ seconds: 45 });
      const rows = await store.samplesBetween(deviceId, 0, 2_000_000_000);
      expect(rows.map((row) => row.t)).toEqual(Array.from({ length: 45 }, (_, s) => 1_800_000_000 + s));
      expect(errors).toHaveLength(1);
    });

    it('reports a lasting failure once while it runs and fails at the end', async () => {
      const { running, errors } = await record((call) => call >= 2);
      await expect(running).rejects.toThrow('database is locked');
      expect(errors).toHaveLength(1);
    });
  });

  describe('broadcast', () => {
    const start = (clock: VirtualClock, transport: FakeTransport, controller: AbortController, calls: string[], failOff = false, failOn = false) =>
      recordHeartRate(transport, store, {
        deviceId,
        signal: controller.signal,
        clock,
        broadcast: {
          switchOn: async () => {
            calls.push('on');
            if (failOn) throw new Error('timed out');
          },
          switchOff: async () => {
            calls.push('off');
            if (failOff) throw new Error('gone');
          },
        },
      });

    it('switches broadcast on when the band stays silent and off again when live stops', async () => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      const controller = new AbortController();
      const calls: string[] = [];
      const running = start(clock, transport, controller, calls);
      await flush();
      clock.advance(BROADCAST_SILENCE_MS - 1);
      expect(calls).toEqual([]);
      clock.advance(1);
      await flush();
      expect(calls).toEqual(['on']);
      transport.notify(GATT.heartRateMeasurement, hrm(61, [990]));
      clock.advance(1_000);
      controller.abort();
      expect(await running).toEqual({ seconds: 1 });
      expect(calls).toEqual(['on', 'off']);
    });

    it('leaves broadcast alone when heart rate already arrives', async () => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      const controller = new AbortController();
      const calls: string[] = [];
      const running = start(clock, transport, controller, calls);
      await flush();
      transport.notify(GATT.heartRateMeasurement, hrm(58, []));
      clock.advance(BROADCAST_SILENCE_MS * 3);
      controller.abort();
      await running;
      expect(calls).toEqual([]);
    });

    it('does not touch broadcast when live stops before the band had time to answer', async () => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      const controller = new AbortController();
      const calls: string[] = [];
      const running = start(clock, transport, controller, calls);
      await flush();
      clock.advance(BROADCAST_SILENCE_MS - 1);
      controller.abort();
      await running;
      clock.advance(BROADCAST_SILENCE_MS);
      expect(calls).toEqual([]);
    });

    it('switches broadcast off even when switching it on gave no answer', async () => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      const controller = new AbortController();
      const calls: string[] = [];
      const running = start(clock, transport, controller, calls, false, true);
      await flush();
      clock.advance(BROADCAST_SILENCE_MS);
      await flush();
      controller.abort();
      await running;
      expect(calls).toEqual(['on', 'off']);
    });

    it('still ends cleanly when switching broadcast off fails', async () => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      const controller = new AbortController();
      const calls: string[] = [];
      const running = start(clock, transport, controller, calls, true);
      await flush();
      clock.advance(BROADCAST_SILENCE_MS);
      await flush();
      controller.abort();
      expect(await running).toEqual({ seconds: 0 });
      expect(calls).toEqual(['on', 'off']);
    });
  });

  describe('band stream', () => {
    const REALTIME = 3;

    const openBand = async (streams: boolean) => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      let emitData: Emit | null = null;
      scriptBand(transport, {
        clock,
        onCommand: (out, emit) => {
          if (out.command !== REALTIME) return false;
          emit(GATT.cmdFromStrap, reply(out));
          emitData = out.args[0] === 1 && streams ? emit : null;
          return true;
        },
      });
      const session = new Session(transport, { clock });
      const opening = session.open();
      await flush();
      await opening;
      const send = (heartRate: number, rrMs: number[]): void => {
        emitData?.(GATT.dataFromStrap, encodeRealtimeHr({ unixS: 1_800_000_000, heartRate, rrMs }));
      };
      return { clock, transport, session, send };
    };

    const record = (band: Awaited<ReturnType<typeof openBand>>, controller: AbortController, calls: string[], beats: [number, number[]][]) =>
      recordHeartRate(band.transport, store, {
        deviceId,
        signal: controller.signal,
        clock: band.clock,
        bandStream: band.session,
        onBeat: (hr, rr) => beats.push([hr, rr]),
        broadcast: {
          switchOn: async () => {
            calls.push('on');
          },
          switchOff: async () => {
            calls.push('off');
          },
        },
      });

    it('records the band stream and leaves broadcast alone', async () => {
      const band = await openBand(true);
      const controller = new AbortController();
      const calls: string[] = [];
      const beats: [number, number[]][] = [];
      const running = record(band, controller, calls, beats);
      await flush();
      band.send(57, [1050]);
      band.clock.advance(1_000);
      band.send(58, []);
      band.clock.advance(BAND_STREAM_WAIT_MS * 2);
      await flush();
      controller.abort();
      expect(await running).toEqual({ seconds: 2 });
      expect(beats).toEqual([
        [57, [1050]],
        [58, []],
      ]);
      expect(calls).toEqual([]);
      expect(band.transport.writes.filter((w) => w.command === REALTIME).map((w) => w.args[0])).toEqual([1, 0]);
      const rows = await store.samplesBetween(deviceId, 0, 2_000_000_000);
      expect(rows.map((r) => [r.hr, r.rr])).toEqual([
        [57, [1050]],
        [58, []],
      ]);
    });

    it('falls back to broadcast when the band stream stays silent', async () => {
      const band = await openBand(false);
      const controller = new AbortController();
      const calls: string[] = [];
      const beats: [number, number[]][] = [];
      const running = record(band, controller, calls, beats);
      await flush();
      band.clock.advance(BAND_STREAM_WAIT_MS - 1);
      await flush();
      expect(calls).toEqual([]);
      band.clock.advance(1);
      await flush();
      expect(calls).toEqual(['on']);
      band.transport.notify(GATT.heartRateMeasurement, hrm(62, [970]));
      band.clock.advance(1_000);
      controller.abort();
      expect(await running).toEqual({ seconds: 1 });
      expect(beats).toEqual([[62, [970]]]);
      expect(calls).toEqual(['on', 'off']);
      expect(band.transport.writes.filter((w) => w.command === REALTIME).map((w) => w.args[0])).toEqual([1, 0]);
    });

    it('stops at once when the band never answers the stream command', async () => {
      const clock = new VirtualClock(1_800_000_000_000, true);
      const transport = new FakeTransport();
      scriptBand(transport, { clock, onCommand: (out) => out.command === REALTIME });
      const session = new Session(transport, { clock });
      const opening = session.open();
      await flush();
      await opening;
      const controller = new AbortController();
      let done = false;
      const running = recordHeartRate(transport, store, { deviceId, signal: controller.signal, clock, bandStream: session }).then(() => {
        done = true;
      });
      await flush();
      controller.abort();
      await flush();
      expect(done).toBe(true);
      await running;
      expect(transport.writes.filter((w) => w.command === REALTIME).map((w) => w.args[0])).toEqual([1, 0]);
    });

    it('keeps one source when both send, so beat intervals are not doubled', async () => {
      const band = await openBand(true);
      const controller = new AbortController();
      const beats: [number, number[]][] = [];
      const running = record(band, controller, [], beats);
      await flush();
      band.send(60, [1000]);
      band.transport.notify(GATT.heartRateMeasurement, hrm(60, [1000]));
      band.clock.advance(1_000);
      band.transport.notify(GATT.heartRateMeasurement, hrm(61, [990]));
      band.send(61, [990]);
      band.clock.advance(1_000);
      controller.abort();
      await running;
      expect(beats).toEqual([
        [60, [1000]],
        [61, [990]],
      ]);
      const rows = await store.samplesBetween(deviceId, 0, 2_000_000_000);
      expect(rows.flatMap((r) => r.rr)).toEqual([1000, 990]);
    });
  });

  it('returns at once when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await recordHeartRate(new FakeTransport(), store, { deviceId, signal: controller.signal });
    expect(result).toEqual({ seconds: 0 });
  });
});
