import { Session, openStore, probeLock, setHeartRateProfile, syncHistory } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { describe, expect, it } from 'vitest';
import { SimBand } from '../src/index';
import type { SimOptions } from '../src/index';

const NOW = 1_800_000_000;

async function open(opts: Partial<SimOptions> = {}): Promise<{ band: SimBand; session: Session }> {
  const band = new SimBand({ seed: 7, now: () => NOW, historyDays: 0.02, firmware: '50.43.2.0', ...opts });
  const [found] = await band.scan(0);
  if (found === undefined) throw new Error('no band');
  await band.connect(found.id);
  await band.bond();
  const session = new Session(band, { now: () => NOW * 1000 });
  await session.open();
  return { band, session };
}

describe('the hello reply of the simulated band', () => {
  it('reports its state and versions in both revisions', async () => {
    const { session } = await open();
    const expected = { charging: false, onWrist: true, hrBroadcast: true, pcbaId: 7, sigprocVersion: { major: 12, minor: 0, patch: 6 } };
    expect(session.hello).toMatchObject(expected);
    const status = await session.helloStatus();
    expect(status.kind === 'reply' && status.hello).toMatchObject({ revision: 3, ...expected, locked: false, lockUninitialized: false });
  });

  it('follows the charger, the wrist and the heart rate broadcast switch', async () => {
    const { band, session } = await open();
    await setHeartRateProfile(session, false);
    band.charging = true;
    band.onWrist = false;
    await session.helloStatus();
    expect(session.hello).toMatchObject({ charging: true, onWrist: false, hrBroadcast: false });
    await setHeartRateProfile(session, true);
    await session.helloStatus();
    expect(session.hello?.hrBroadcast).toBe(true);
  });

  it('can report a lock state that is not set up, with and without the lock bit', async () => {
    const releasing = await open({ lockUninitialized: true });
    expect(await probeLock(releasing.session)).toMatchObject({ state: 'open', helloLocked: null, lockUninitialized: true });
    const withholding = await open({ locked: true, lockUninitialized: true });
    expect(await probeLock(withholding.session)).toMatchObject({ state: 'no-data', helloLocked: null, lockUninitialized: true });
  }, 30_000);

  it('makes a sync that brings nothing say the lock state is not set up', async () => {
    const { session } = await open({ locked: true, lockUninitialized: true });
    const store = await openStore(openNodeDriver(':memory:'));
    const device = await store.upsertDevice({ bleId: 'sim:7', name: null, model: null, firmware: null, serial: null, ownerSince: NOW - 86_400, configSnapshot: null });
    expect(await syncHistory(session, store, { deviceId: device.id, idleTimeoutMs: 100 })).toMatchObject({ stoppedBy: 'idle', lockUninitialized: true });
    await store.driver.close();
  });
});
