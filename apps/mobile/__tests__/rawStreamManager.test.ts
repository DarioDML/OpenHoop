import { RawStreamError } from '@openhoop/core/raw-streams';
import { Session } from '@openhoop/core/session';
import type { LiveImuSecond } from '@openhoop/core';
import { SimBand } from '@openhoop/sim';
import type { SimOptions } from '@openhoop/sim';

import { RawStreamManager, StreamBusyError, type StreamConnection } from '@/data/rawStreamManager';
import { parseFlags } from '@/data/rawStreamPolicy';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

const FLAGS_KEY = 'raw.cleanup.1';

interface Harness {
  band: SimBand;
  manager: RawStreamManager;
  settings: Map<string, string>;
  reports: unknown[];
  stored: LiveImuSecond[];
  gate(): () => void;
  connect(): Promise<StreamConnection>;
  drop(): Promise<void>;
  setNow(ms: number): void;
  failConnect(on: boolean): void;
  busy: { ecg: boolean; syncing: boolean };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setup(opts: Partial<SimOptions> = {}, settings = new Map<string, string>(), band?: SimBand): Harness {
  const sim = band ?? new SimBand({ seed: 7, now: () => Date.now() / 1000, historyDays: 1 / 24, model: 'MG', rawIntervalMs: 40, ...opts });
  let conn: StreamConnection | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let nowMs = 0;
  let connectFails = false;
  const reports: unknown[] = [];
  const stored: LiveImuSecond[] = [];
  const busy = { ecg: false, syncing: false };
  const exclusive = <T,>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
  };
  const connect = async (): Promise<StreamConnection> => {
    if (conn !== null && conn.session.isConnected) return conn;
    if (connectFails) throw new Error('band out of range');
    const [found] = await sim.scan(1000);
    if (found === undefined) throw new Error('no band');
    await sim.connect(found.id);
    await sim.bond();
    const session = new Session(sim);
    await session.open();
    session.onPacket((packet) => manager.onPacket(session, packet));
    conn = { session, deviceId: 1 };
    await manager.attach(conn);
    return conn;
  };
  const manager = new RawStreamManager({
    exclusive,
    current: () => conn,
    connect,
    getSetting: async (key) => settings.get(key) ?? null,
    setSetting: async (key, value) => {
      settings.set(key, value);
    },
    busy: () => busy,
    matchLinkSpeed: async () => undefined,
    storeImu: (_deviceId, second) => {
      stored.push(second);
    },
    publish: () => undefined,
    report: (error) => {
      reports.push(error);
    },
    now: () => nowMs,
  });
  return {
    band: sim,
    manager,
    settings,
    reports,
    stored,
    busy,
    gate: () => {
      let open: () => void = () => undefined;
      const blocked = new Promise<void>((resolve) => {
        open = resolve;
      });
      void exclusive(() => blocked);
      return open;
    },
    connect,
    drop: async () => {
      await sim.disconnect();
    },
    setNow: (ms) => {
      nowMs = ms;
    },
    failConnect: (on) => {
      connectFails = on;
    },
  };
}

describe('raw stream manager', () => {
  it('passes live motion to walking without storing it or stopping another owner', async () => {
    const h = setup();
    const receive = jest.fn();
    const stop = h.manager.watchWalking(receive);
    try {
      for (let i = 0; i < 40 && receive.mock.calls.length === 0; i++) await wait(50);
      expect(receive).toHaveBeenCalled();
      expect(h.stored).toEqual([]);
      expect(h.manager.imuSeconds()).toEqual([]);
      await h.manager.start('developer', ['imu']);
      stop();
      receive.mockClear();
      await wait(150);
      expect(h.band.imuOn).toBe(true);
      expect(receive).not.toHaveBeenCalled();
    } finally {
      stop();
      await h.manager.stop('developer');
      await h.drop();
    }
    expect(h.band.imuOn).toBe(false);
  });

  it('a global release stops the walking retry from turning the stream back on', async () => {
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    const h = setup();
    const receive = jest.fn();
    const stop = h.manager.watchWalking(receive);
    try {
      for (let i = 0; i < 40 && receive.mock.calls.length === 0; i++) await wait(50);
      expect(h.band.imuOn).toBe(true);
      await h.manager.releaseAll();
      expect(h.band.imuOn).toBe(false);
      expect(h.manager.hasOwner('walking')).toBe(false);
      receive.mockClear();
      h.setNow(10_000);
      jest.advanceTimersByTime(2_000);
      await wait(100);
      expect(h.band.imuOn).toBe(false);
      expect(h.manager.hasOwner('walking')).toBe(false);
    } finally {
      stop();
      jest.useRealTimers();
      await h.manager.stop('walking');
      await h.drop();
    }
  });

  it('a refused walking retry keeps the developer stream', async () => {
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    const h = setup();
    const receive = jest.fn();
    const stop = h.manager.watchWalking(receive);
    try {
      expect(await h.manager.start('developer', ['imu'])).toBe(true);
      for (let i = 0; i < 40 && receive.mock.calls.length === 0; i++) await wait(50);
      expect(h.manager.hasOwner('walking')).toBe(true);
      // The band now refuses to switch IMU on again; a retry must not re-send it or drop the developer.
      h.band.rawRefuse = [106];
      h.setNow(10_000);
      jest.advanceTimersByTime(2_000);
      await wait(150);
      expect(h.manager.live().owners.developer).toEqual(['imu']);
      expect(h.band.imuOn).toBe(true);
      expect(h.reports.some((e) => e instanceof RawStreamError)).toBe(false);
    } finally {
      stop();
      jest.useRealTimers();
      await h.manager.stop('developer');
      await h.manager.stop('walking');
      await h.drop();
    }
  });

  it('asks for walking motion again after a sync, without an error', async () => {
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    const h = setup();
    const receive = jest.fn();
    h.busy.syncing = true;
    const stop = h.manager.watchWalking(receive);
    try {
      await wait(50);
      expect(h.manager.hasOwner('walking')).toBe(false);
      h.busy.syncing = false;
      jest.advanceTimersByTime(1_000);
      await wait(50);
      expect(h.manager.hasOwner('walking')).toBe(false);
      h.setNow(6_000);
      jest.advanceTimersByTime(1_000);
      for (let i = 0; i < 40 && receive.mock.calls.length === 0; i++) await wait(50);
      expect(receive).toHaveBeenCalled();
      expect(h.reports).toEqual([]);
    } finally {
      stop();
      jest.useRealTimers();
      await h.manager.stop('walking');
      await h.drop();
    }
    expect(h.band.imuOn).toBe(false);
  });

  it('does not start walking motion when it was stopped while waiting for its turn', async () => {
    const h = setup();
    let go: () => void = () => undefined;
    const turn = new Promise<void>((resolve) => {
      go = resolve;
    });
    const stop = h.manager.watchWalking(jest.fn(), () => turn);
    stop();
    go();
    await wait(100);
    expect(h.manager.hasOwner('walking')).toBe(false);
    expect(h.band.imuOn).toBe(false);
    await h.drop();
  });

  it('a stop while the start is still queued leaves nothing on', async () => {
    const h = setup();
    await h.connect();
    const open = h.gate();
    const started = h.manager.start('workout', ['imu']);
    const stopped = h.manager.stop('workout');
    open();
    expect(await started).toBe(false);
    await stopped;
    expect(h.band.imuOn).toBe(false);
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null).imu).toBe(false);
  });

  it('a stop out of range keeps the flag, and the next connect switches the stream off', async () => {
    const h = setup();
    expect(await h.manager.start('workout', ['imu'])).toBe(true);
    expect(h.band.imuOn).toBe(true);
    await h.drop();
    await h.manager.stop('workout');
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null).imu).toBe(true);
    expect(h.band.imuOn).toBe(true);
    await h.connect();
    expect(h.band.imuOn).toBe(false);
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null).imu).toBe(false);
  });

  it('a refused stream leaves the owner its other running stream', async () => {
    const h = setup({ rawRefuse: [108] });
    expect(await h.manager.start('developer', ['imu'])).toBe(true);
    expect(await h.manager.start('developer', ['optical'])).toBe(false);
    expect(h.band.imuOn).toBe(true);
    expect(h.manager.live().owners.developer).toEqual(['imu']);
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null)).toMatchObject({ imu: true, optical: false });
    expect(h.reports.some((e) => e instanceof RawStreamError)).toBe(true);
    await h.manager.stop('developer');
    expect(h.band.imuOn).toBe(false);
  });

  it('the fail-safe cannot switch off a stream claimed after it fired', async () => {
    const first = setup();
    await first.manager.start('workout', ['imu']);
    await first.drop();
    const h = setup({}, new Map(), first.band);
    await h.connect();
    const open = h.gate();
    await wait(150);
    const claimed = h.manager.start('workout', ['imu']);
    open();
    expect(await claimed).toBe(true);
    await wait(200);
    expect(h.band.imuOn).toBe(true);
    expect(h.manager.live().owners.workout).toEqual(['imu']);
    await h.manager.stop('workout');
    expect(h.band.imuOn).toBe(false);
  });

  it('an orphaned stream with no owner is switched off by the fail-safe', async () => {
    const first = setup();
    await first.manager.start('developer', ['optical']);
    await first.drop();
    const h = setup({}, new Map(), first.band);
    await h.connect();
    await wait(300);
    expect(h.band.opticalOn).toBe(false);
  });

  it('a refused cleanup never blocks the connection, and a refused stop counts as off', async () => {
    const settings = new Map([[FLAGS_KEY, JSON.stringify({ imu: true, optical: true, band: true })]]);
    const h = setup({ rawRefuse: [82] }, settings);
    await expect(h.connect()).resolves.toBeDefined();
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null)).toEqual({ imu: false, optical: false, band: false });
    expect(h.band.rawSessionBodies.map((b) => [...b])).toEqual([[1]]);
  });

  it('a band recording stopped out of range is stopped on the next connect', async () => {
    const h = setup();
    expect(await h.manager.setBandRecording(true)).toBe(true);
    expect(h.band.rawSessionBodies.map((b) => b[0])).toEqual([2]);
    await h.drop();
    await h.manager.setBandRecording(false);
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null).band).toBe(true);
    await h.connect();
    expect(h.band.rawSessionBodies.map((b) => b[0])).toEqual([2, 1]);
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null).band).toBe(false);
  });

  it('a recording the band still runs is replaced by a new one of full length', async () => {
    const first = setup();
    expect(await first.manager.setBandRecording(true)).toBe(true);
    await first.drop();
    const h = setup({}, new Map(), first.band);
    expect(await h.manager.setBandRecording(true)).toBe(true);
    expect(h.reports).toEqual([]);
    expect(h.band.rawSessionBodies.map((b) => b[0])).toEqual([2, 2, 1, 2]);
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null).band).toBe(true);
    await h.manager.setBandRecording(false);
    expect(h.band.rawSessionBodies.at(-1)).toEqual(Uint8Array.of(1));
    expect(parseFlags(h.settings.get(FLAGS_KEY) ?? null).band).toBe(false);
  });

  it('a recording the band will not stop counts as refused', async () => {
    const first = setup({ rawRefuse: [82] });
    expect(await first.manager.setBandRecording(true)).toBe(true);
    await first.drop();
    const h = setup({}, new Map(), first.band);
    expect(await h.manager.setBandRecording(true)).toBe(false);
    expect(h.reports.some((e) => e instanceof RawStreamError)).toBe(true);
    expect(h.manager.bandRequested()).toBe(false);
  });

  it('stopping one kind keeps the other stream of the same owner', async () => {
    const h = setup();
    await h.manager.start('developer', ['imu', 'optical']);
    await h.manager.stop('developer', ['optical']);
    expect(h.band.opticalOn).toBe(false);
    expect(h.band.imuOn).toBe(true);
    expect(h.manager.live().owners.developer).toEqual(['imu']);
    await h.manager.stop('developer');
    expect(h.band.imuOn).toBe(false);
  });

  it('a band recording that cannot start leaves no intent behind', async () => {
    const h = setup();
    h.failConnect(true);
    expect(await h.manager.setBandRecording(true)).toBe(false);
    expect(h.manager.bandRequested()).toBe(false);
    h.failConnect(false);
    await h.connect();
    await wait(50);
    expect(h.band.rawSessionBodies).toEqual([]);
  });

  it('reassert re-sends a stream the band dropped on a live link', async () => {
    const h = setup();
    await h.manager.start('workout', ['imu']);
    h.band.imuOn = false;
    expect(await h.manager.reassert('workout')).toBe(true);
    expect(h.band.imuOn).toBe(true);
    await h.manager.stop('workout');
  });

  it('reassert stays quiet when the band is out of range', async () => {
    const h = setup();
    await h.manager.start('workout', ['imu']);
    await h.drop();
    h.failConnect(true);
    const before = h.reports.length;
    expect(await h.manager.reassert('workout')).toBe(false);
    expect(h.reports.length).toBe(before);
  });

  it('hands the reason of a failed start to the caller that asked for it', async () => {
    const h = setup();
    h.failConnect(true);
    const own: unknown[] = [];
    expect(await h.manager.start('workout', ['imu'], (error) => own.push(error))).toBe(false);
    expect(own).toHaveLength(1);
    expect(h.reports).toHaveLength(0);
  });

  it('releaseAll switches every stream off', async () => {
    const h = setup();
    await h.manager.start('developer', ['imu', 'optical']);
    await h.manager.start('workout', ['imu']);
    await h.manager.releaseAll();
    expect(h.band.imuOn).toBe(false);
    expect(h.band.opticalOn).toBe(false);
  });

  it('the developer cap stops the developer streams and keeps the workout one', async () => {
    const h = setup();
    await h.manager.start('developer', ['optical']);
    await h.manager.start('workout', ['imu']);
    h.setNow(600_000);
    await h.manager.checkCaps();
    expect(h.band.opticalOn).toBe(false);
    expect(h.band.imuOn).toBe(true);
    await h.manager.stop('workout');
  });

  it('background releases the developer owner only', async () => {
    const h = setup();
    await h.manager.start('developer', ['imu', 'optical']);
    await h.manager.start('workout', ['imu']);
    await h.manager.background();
    expect(h.band.opticalOn).toBe(false);
    expect(h.band.imuOn).toBe(true);
    await h.manager.stop('workout');
  });

  it('refuses a developer start during an ECG reading or a sync', async () => {
    const h = setup();
    h.busy.syncing = true;
    expect(await h.manager.start('developer', ['imu'])).toBe(false);
    expect(h.reports[0]).toBeInstanceOf(StreamBusyError);
    h.busy.syncing = false;
    h.busy.ecg = true;
    expect(await h.manager.start('workout', ['imu'])).toBe(false);
    expect(h.band.imuOn).toBe(false);
  });

  it('stores workout motion seconds and keeps a developer buffer', async () => {
    const h = setup();
    await h.manager.start('workout', ['imu']);
    await h.manager.start('developer', ['imu']);
    await wait(250);
    expect(h.stored.length).toBeGreaterThanOrEqual(2);
    expect(h.manager.imuSeconds().length).toBeGreaterThanOrEqual(2);
    expect(h.manager.live().imu?.rateHz).toBe(100);
    await h.manager.releaseAll();
  });
});
