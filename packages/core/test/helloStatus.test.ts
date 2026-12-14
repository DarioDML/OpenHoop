import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Command, GATT, decodeFrame, encodeCommandResponse, encodeHelloBody, parseFirmware } from '@openhoop/protocol';
import type { HelloInfo } from '@openhoop/protocol';
import { Session, identityReason, lockAfterSync, openStore, probeLock, syncHistory, trackHeartRateBroadcast } from '../src/index';
import type { Store } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { FakeTransport, VirtualClock, biometricChunk, historyComplete, reply, scriptBand } from './fakeTransport';

const OWNER_SINCE = 1_799_990_000;

interface Rev3 {
  flags: number;
  certRemainingS?: number;
  fields?: Partial<HelloInfo>;
}

/** Answers revision 3 with the given lock byte; everything else follows the usual script. `rev3` may change between replies. */
async function band(opts: { firmware: string; rev3: () => Rev3 | 'silent'; opened?: Partial<HelloInfo>; chunks?: Uint8Array[][]; complete?: Uint8Array }): Promise<{ session: Session; transport: FakeTransport }> {
  const firmware = parseFirmware(opts.firmware);
  if (firmware === null) throw new Error('bad firmware');
  const clock = new VirtualClock(OWNER_SINCE * 1000 + 50_000_000);
  const transport = new FakeTransport();
  const base = { batteryPercent: 80, unixS: Math.floor(clock.now() / 1000), firmware };
  scriptBand(transport, {
    clock,
    firmware: opts.firmware,
    pagesBehind: 120,
    ...(opts.chunks === undefined ? {} : { chunks: opts.chunks }),
    ...(opts.complete === undefined ? {} : { complete: opts.complete }),
    onCommand: (out, emit) => {
      if (out.command !== Command.GET_HELLO) return false;
      if (out.args[0] !== 3) {
        emit(GATT.cmdFromStrap, reply(out, 1, encodeHelloBody({ ...base, ...opts.opened })));
        return true;
      }
      const status = opts.rev3();
      if (status === 'silent') return true;
      const body = encodeHelloBody({ ...base, ...status.fields, revision: 3, certRemainingS: status.certRemainingS ?? 0 });
      body[103] = status.flags;
      emit(GATT.cmdFromStrap, reply(out, 1, body));
      return true;
    },
  });
  const session = new Session(transport, { clock });
  await session.open();
  return { session, transport };
}

describe('Session.helloStatus with an uninitialised lock', () => {
  it.each([0x80, 0xc0])('is a reply that is neither locked nor unlocked (flags %i)', async (flags) => {
    const { session } = await band({ firmware: '50.43.2.0', rev3: () => ({ flags }) });
    const status = await session.helloStatus();
    expect(status.kind).toBe('reply');
    expect(status.kind === 'reply' && status.hello.lockUninitialized).toBe(true);
    expect(status.kind === 'reply' && status.hello.locked).toBeUndefined();
    expect(session.hello?.lockUninitialized).toBe(true);
    expect(session.hello?.locked).toBeUndefined();
  });

  it('drops an earlier unlocked answer when the band later says uninitialised, and the other way round', async () => {
    let flags = 0;
    const { session } = await band({ firmware: '50.43.2.0', rev3: () => ({ flags }) });
    await session.helloStatus();
    expect(session.hello).toMatchObject({ locked: false, lockUninitialized: false });
    flags = 0x80;
    await session.helloStatus();
    expect(session.hello?.lockUninitialized).toBe(true);
    expect(session.hello?.locked).toBeUndefined();
    flags = 0x40;
    await session.helloStatus();
    expect(session.hello).toMatchObject({ locked: true, lockUninitialized: false });
  });

  it('takes the state bytes of the newest reply and keeps the battery and clock read at opening', async () => {
    const { session } = await band({
      firmware: '50.43.2.0',
      opened: { onWrist: false, charging: true, hrBroadcast: false },
      rev3: () => ({ flags: 0, fields: { onWrist: true, charging: false, hrBroadcast: true, pcbaId: 42, batteryPercent: 10, unixS: 1 } }),
    });
    const opened = session.hello;
    expect(opened).toMatchObject({ onWrist: false, charging: true, hrBroadcast: false });
    await session.helloStatus();
    expect(session.hello).toMatchObject({ onWrist: true, charging: false, hrBroadcast: true, pcbaId: 42, batteryPercent: 80, unixS: opened?.unixS });
  });
});

describe('probeLock with an uninitialised lock', () => {
  it.each([
    ['50.42.1.0', 0x80],
    ['50.43.2.0', 0x80],
    ['50.43.2.0', 0xc0],
  ])('does not call a silent band on %s locked or unlocked (flags %i)', async (firmware, flags) => {
    const { session } = await band({ firmware, rev3: () => ({ flags }) });
    expect(await probeLock(session)).toMatchObject({ state: 'no-data', helloSupported: true, helloLocked: null, lockUninitialized: true });
  });

  it('is open when history comes anyway', async () => {
    const { session } = await band({
      firmware: '50.43.2.0',
      rev3: () => ({ flags: 0x80 }),
      chunks: [biometricChunk(0, { firstT: OWNER_SINCE, count: 3 })],
    });
    expect(await probeLock(session)).toMatchObject({ state: 'open', lockUninitialized: true });
  });

  it('says so only when the band did', async () => {
    const locked = await band({ firmware: '50.43.2.0', rev3: () => ({ flags: 0x40 }) });
    expect(await probeLock(locked.session)).toMatchObject({ state: 'locked', helloLocked: true, lockUninitialized: false });
    const silent = await band({ firmware: '50.43.2.0', rev3: () => 'silent' });
    expect(await probeLock(silent.session)).toMatchObject({ state: 'locked', helloSupported: null, lockUninitialized: false });
  });
});

describe('syncHistory with an uninitialised lock', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openNodeDriver(':memory:'));
    deviceId = (await store.upsertDevice({ bleId: 'AA', name: null, model: null, firmware: null, serial: null, ownerSince: OWNER_SINCE, configSnapshot: null })).id;
  });

  afterEach(async () => {
    await store.driver.close();
  });

  it.each([0x80, 0xc0])('stops as idle and says why when the band sends nothing (flags %i)', async (flags) => {
    const { session } = await band({ firmware: '50.43.2.0', rev3: () => ({ flags }) });
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ stoppedBy: 'idle', chunks: 0, lockUninitialized: true });
  });

  it('asks the band again, so a lock that was set up in the meantime counts', async () => {
    let flags = 0x80;
    const { session } = await band({ firmware: '50.43.2.0', rev3: () => ({ flags }) });
    await session.helloStatus();
    flags = 0x40;
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ stoppedBy: 'locked', lockUninitialized: false });
  });

  it('does not mention the lock when history came', async () => {
    const { session } = await band({
      firmware: '50.43.2.0',
      rev3: () => ({ flags: 0x80 }),
      chunks: [biometricChunk(0, { firstT: OWNER_SINCE, count: 3 })],
      complete: historyComplete(OWNER_SINCE + 10),
    });
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ stoppedBy: 'complete', chunks: 1, lockUninitialized: false });
  });

  it('takes back an open or locked label, so the next connection checks again', () => {
    expect(lockAfterSync('open', { stoppedBy: 'idle', chunks: 0, lockUninitialized: true })).toBe('no-data');
    expect(lockAfterSync('locked', { stoppedBy: 'idle', chunks: 0, lockUninitialized: true })).toBe('no-data');
  });
});

describe('trackHeartRateBroadcast', () => {
  const set = { on: true, at: 100 };

  it('takes the state the band reports', () => {
    expect(trackHeartRateBroadcast(set, { hrBroadcast: false }, 200)).toEqual({ on: false, at: 200, reported: true });
    expect(trackHeartRateBroadcast(null, { hrBroadcast: true }, 200)).toEqual({ on: true, at: 200, reported: true });
  });

  it('keeps what was last set when the band reports nothing', () => {
    expect(trackHeartRateBroadcast(set, {}, 200)).toBe(set);
    expect(trackHeartRateBroadcast(null, {}, 200)).toBeNull();
  });
});

describe('the serial number in a hello reply', () => {
  it('keeps the whole frame out of a donation, also when no serial number is known', () => {
    for (const length of [107, 111]) {
      const body = new Uint8Array(length);
      body.set(Array.from('QQ7654321', (c) => c.charCodeAt(0)), 14);
      const frame = encodeCommandResponse({ sequence: 1, command: Command.GET_HELLO, originSequence: 1, result: 1, body });
      expect(identityReason(frame, decodeFrame(frame), [])).toBe('identityCommand');
    }
  });
});
