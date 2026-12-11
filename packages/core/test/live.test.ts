import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT } from '@openhoop/protocol';
import { BROADCAST_SILENCE_MS, openStore, recordHeartRate } from '../src/index';
import type { SampleRow, Store } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { FakeTransport, VirtualClock } from './fakeTransport';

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

  it('returns at once when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await recordHeartRate(new FakeTransport(), store, { deviceId, signal: controller.signal });
    expect(result).toEqual({ seconds: 0 });
  });
});
