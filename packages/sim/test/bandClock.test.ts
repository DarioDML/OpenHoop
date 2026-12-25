import { describe, expect, it } from 'vitest';
import {
  CLOCK_MAX_DRIFT_S,
  ClockSyncError,
  CommandFailedError,
  RenameError,
  Session,
  enterHighFreqSync,
  exitHighFreqSync,
  readAdvertisingName,
  renameBand,
  syncBandClock,
} from '@openhoop/core';
import { Command, ConfirmationRequiredError, fromHex, realtimeStepsBody } from '@openhoop/protocol';
import { SimBand } from '../src/index';
import type { SimOptions } from '../src/index';
import { PAGE_RECORDS } from '../src/ring';

const NOW_S = Date.UTC(2027, 0, 15, 12, 0, 0) / 1000;
const RENAME = { confirmDangerous: 'SET_ADVERTISING_NAME' } as const;

async function openBand(overrides: Partial<SimOptions> = {}): Promise<{ band: SimBand; session: Session }> {
  const band = new SimBand({ seed: 7, now: () => NOW_S, historyDays: 1 / 24, ...overrides });
  const [found] = await band.scan(1000);
  if (found === undefined) throw new Error('simulated band not found');
  await band.connect(found.id);
  await band.bond();
  const session = new Session(band, {
    clock: {
      now: () => NOW_S * 1000,
      schedule: (ms, fn) => {
        const handle = setTimeout(fn, ms);
        return () => clearTimeout(handle);
      },
    },
  });
  await session.open();
  return { band, session };
}

describe('band clock on the simulated band', () => {
  it('reads the clock offset through GET_CLOCK_DEPRECATED', async () => {
    const { session } = await openBand({ clockOffsetS: -40 });
    expect(await session.readClockOffset()).toBe(-40);
    await session.close();
  });

  it('leaves a clock within the allowed drift alone', async () => {
    const { band, session } = await openBand({ clockOffsetS: CLOCK_MAX_DRIFT_S });
    expect(await syncBandClock(session, NOW_S * 1000)).toEqual({ set: false, beforeS: 5, afterS: 5 });
    expect(band.clockSets).toEqual([]);
    expect(band.writesReceived).toBe(0);
    await session.close();
  });

  it('sets a drifting clock and reads it back', async () => {
    const { band, session } = await openBand({ clockOffsetS: 300 });
    expect(await syncBandClock(session, NOW_S * 1000)).toEqual({ set: true, beforeS: 300, afterS: 0 });
    expect(band.clockSets).toEqual([NOW_S]);
    expect(session.clockOffsetS()).toBe(0);
    await session.close();
  });

  it('keeps the history it holds, with the times it was stored with, when a restarted clock is set', async () => {
    let nowS = NOW_S;
    const { band, session } = await openBand({ clockOffsetS: 5_000 - NOW_S, now: () => nowS });
    const before = await session.dataRange();
    await syncBandClock(session, NOW_S * 1000);
    expect((await session.dataRange()).pagesBehind).toBe(before.pagesBehind);
    nowS += 10 * PAGE_RECORDS;
    expect((await session.dataRange()).pagesBehind).toBe((before.pagesBehind ?? 0) + 10);
    const times: number[] = [];
    session.onPacket((packet) => {
      if (packet.kind === 'record') times.push(packet.unixS);
    });
    const done = new Promise<void>((resolve) => {
      session.onPacket((packet) => {
        if (packet.kind === 'metadata' && packet.metaName === 'HISTORY_COMPLETE') resolve();
        if (packet.kind === 'metadata' && packet.metaName === 'HISTORY_END' && packet.endToken !== undefined) void session.acknowledgeHistory(packet.endToken);
      });
    });
    await session.send(Command.SEND_HISTORICAL_DATA, Uint8Array.of(0));
    await done;
    const early = times.filter((t) => t <= 5_000);
    expect(early.length + times.filter((t) => t > NOW_S && t <= nowS).length).toBe(times.length);
    expect(early).toHaveLength(3_600);
    expect(band.clockSets).toEqual([NOW_S]);
    await session.close();
  });

  it('sets the clock when forced or when the drift bound is tighter', async () => {
    const forced = await openBand({ clockOffsetS: 2 });
    expect((await syncBandClock(forced.session, NOW_S * 1000, { force: true })).set).toBe(true);
    expect(forced.band.clockSets).toEqual([NOW_S]);
    await forced.session.close();
    const tight = await openBand({ clockOffsetS: 2 });
    expect((await syncBandClock(tight.session, NOW_S * 1000, { maxDriftS: 1 })).set).toBe(true);
    await tight.session.close();
  });

  it('reports a clock that did not take the new time', async () => {
    const { session } = await openBand({ clockOffsetS: 600 });
    const error = await syncBandClock(session, (NOW_S - 120) * 1000).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ClockSyncError);
    expect(error instanceof ClockSyncError ? [error.beforeS, error.afterS] : null).toEqual([600, -120]);
    await session.close();
  });

  it('rejects a negative drift bound', async () => {
    const { session } = await openBand();
    await expect(syncBandClock(session, NOW_S * 1000, { maxDriftS: -1 })).rejects.toBeInstanceOf(RangeError);
    await session.close();
  });
});

describe('band name on the simulated band', () => {
  it('reads the name the band advertises', async () => {
    const { session } = await openBand();
    expect(await readAdvertisingName(session)).toBe('WHOOP SIM');
    await session.close();
  });

  it('renames with the dangerous confirmation and reads the name back', async () => {
    const { band, session } = await openBand();
    expect(await renameBand(session, 'Band Zwei é', RENAME)).toEqual({ before: 'WHOOP SIM', after: 'Band Zwei é' });
    expect(await readAdvertisingName(session)).toBe('Band Zwei é');
    expect((await band.scan(1000))[0]?.name).toBe('Band Zwei é');
    expect(band.dangerousReceived).toBe(1);
    await session.close();
  });

  it('sends nothing when the band already has the name', async () => {
    const { band, session } = await openBand();
    expect(await renameBand(session, 'WHOOP SIM', RENAME)).toEqual({ before: 'WHOOP SIM', after: 'WHOOP SIM' });
    expect(band.dangerousReceived).toBe(0);
    await session.close();
  });

  it('refuses without the exact confirmation and sends nothing', async () => {
    const { band, session } = await openBand();
    await expect(renameBand(session, 'Band', { confirmWrite: true })).rejects.toBeInstanceOf(ConfirmationRequiredError);
    await expect(renameBand(session, 'Band', { confirmDangerous: 'rename' })).rejects.toBeInstanceOf(ConfirmationRequiredError);
    expect(band.dangerousReceived).toBe(0);
    expect(band.advertisingName).toBe('WHOOP SIM');
    await session.close();
  });

  it('refuses a name longer than 15 bytes before sending anything', async () => {
    const { band, session } = await openBand();
    await expect(renameBand(session, 'é'.repeat(8), RENAME)).rejects.toBeInstanceOf(RangeError);
    expect(band.dangerousReceived).toBe(0);
    await session.close();
  });

  it('reports a band that kept its old name', async () => {
    const { band, session } = await openBand();
    const original = band.advertisingName;
    Object.defineProperty(band, 'advertisingName', {
      get: () => original,
      set: () => undefined,
    });
    await expect(renameBand(session, 'Band', RENAME)).rejects.toBeInstanceOf(RenameError);
    await session.close();
  });
});

describe('high-frequency sync on the simulated band', () => {
  it('enters and leaves high-frequency sync', async () => {
    const { band, session } = await openBand();
    await enterHighFreqSync(session);
    expect(band.highFreqSync).toEqual({ periodS: 300, durationS: 7200 });
    await exitHighFreqSync(session);
    expect(band.highFreqSync).toBeNull();
    expect([band.highFreqEnters, band.highFreqExits]).toEqual([1, 1]);
    expect(band.writesReceived + band.dangerousReceived).toBe(0);
    await session.close();
  });

  it('fails with the band result when the band does not support it', async () => {
    const { band, session } = await openBand({ highFreqUnsupported: true });
    await expect(enterHighFreqSync(session)).rejects.toBeInstanceOf(CommandFailedError);
    await expect(exitHighFreqSync(session)).rejects.toBeInstanceOf(CommandFailedError);
    expect(band.highFreqSync).toBeNull();
    await session.close();
  });

  it('takes another period and duration', async () => {
    const { band, session } = await openBand();
    await enterHighFreqSync(session, 61, 28_799);
    expect(band.highFreqSync).toEqual({ periodS: 61, durationS: 28_799 });
    await session.close();
  });

  it('sends nothing when the period or duration is out of range', async () => {
    const { band, session } = await openBand();
    await expect(enterHighFreqSync(session, 60)).rejects.toBeInstanceOf(RangeError);
    await expect(enterHighFreqSync(session, 300, 28_800)).rejects.toBeInstanceOf(RangeError);
    expect(band.highFreqEnters).toBe(0);
    await session.close();
  });

  it.each([
    ['no body, as OpenHoop sent before', ''],
    ['a body with only the revision', '02'],
    ['revision 1', '012c01201c'],
    ['a period of 60 s', '023c00201c'],
    ['no duration', '022c010000'],
    ['a duration of 8 hours', '022c018070'],
  ])('refuses %s', async (_, hex) => {
    const { band, session } = await openBand();
    await enterHighFreqSync(session);
    await expect(session.send(Command.ENTER_HIGH_FREQ_SYNC, fromHex(hex))).rejects.toBeInstanceOf(CommandFailedError);
    expect(band.highFreqSync).toEqual({ periodS: 300, durationS: 7200 });
    expect(band.highFreqEnters).toBe(1);
    await session.close();
  });

  it('switches live steps as a session command', async () => {
    const { band, session } = await openBand();
    await session.send(Command.TOGGLE_REALTIME_STEPS, realtimeStepsBody(true));
    expect(band.realtimeStepsOn).toBe(true);
    await session.send(Command.TOGGLE_REALTIME_STEPS, realtimeStepsBody(false));
    expect(band.realtimeStepsOn).toBe(false);
    await session.close();
  });
});
