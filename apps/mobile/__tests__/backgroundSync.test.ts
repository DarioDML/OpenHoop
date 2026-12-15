import { BackgroundSyncRunner, type BackgroundHost } from '@/data/backgroundSync/runner';
import {
  BACKGROUND_INTERVAL_MIN,
  BACKGROUND_RECENT_S,
  CUT_SHORT_RETRY_S,
  MIN_WAKE_GAP_S,
  FOREGROUND_RETRY_S,
  FOREGROUND_STALE_S,
  NO_BACKGROUND_SYNC,
  RUN_LIMIT_MS,
  SKIP_REASONS,
  TRANSFER_LIMIT_MS,
  afterOutcome,
  backgroundSkip,
  backgroundSyncOn,
  foregroundSyncDue,
  nextSyncAt,
  nextTryAt,
  parseBackgroundSync,
  serializeBackgroundSync,
  wantsBackgroundSync,
  type BackgroundSyncState,
  type ReachProblem,
  type RunResult,
  type SkipReason,
  type SyncFacts,
} from '@/data/backgroundSync/policy';

import { appendAttempt, attemptOf, parseSyncLog, serializeSyncLog, syncDay, type SyncAttempt } from '@/data/backgroundSync/log';
import { QuietRun, resultOfFailure, resultOfStop } from '@/data/backgroundSync/quiet';
import { backgroundView } from '@/data/backgroundSync/view';

const NOW = 1_800_000_000;
const HOUR = 3600;

const READY: SyncFacts = { source: 'band', bleId: 'AA:00:00:00:00:01', pairAgain: false, hasStartDate: true, lastSyncAt: NOW - 3 * HOUR, busy: false, nowS: NOW };

describe('a sync when the app comes to the front', () => {
  it('runs when the last one is old or never was', () => {
    expect(foregroundSyncDue(READY, null)).toBe(true);
    expect(foregroundSyncDue({ ...READY, lastSyncAt: null }, null)).toBe(true);
    expect(foregroundSyncDue({ ...READY, lastSyncAt: NOW - FOREGROUND_STALE_S }, null)).toBe(true);
  });

  it('does not run when the last one is recent or just failed', () => {
    expect(foregroundSyncDue({ ...READY, lastSyncAt: NOW - FOREGROUND_STALE_S + 1 }, null)).toBe(false);
    expect(foregroundSyncDue(READY, NOW - FOREGROUND_RETRY_S + 1)).toBe(false);
    expect(foregroundSyncDue(READY, NOW - FOREGROUND_RETRY_S)).toBe(true);
  });

  it.each<[string, Partial<SyncFacts>]>([
    ['in demo mode', { source: 'demo' }],
    ['without a paired band', { bleId: null }],
    ['when a restored band has to be paired again', { pairAgain: true }],
    ['without a start date', { hasStartDate: false }],
    ['while something else has the band', { busy: true }],
  ])('never runs %s', (_name, change) => {
    expect(foregroundSyncDue({ ...READY, ...change }, null)).toBe(false);
  });

  it('is not held back by a clock that was set back', () => {
    expect(foregroundSyncDue({ ...READY, lastSyncAt: NOW + HOUR }, NOW + HOUR)).toBe(true);
  });
});

describe('a sync in the background', () => {
  it('runs for a paired real band when it is switched on', () => {
    expect(backgroundSkip(true, READY, NO_BACKGROUND_SYNC)).toBeNull();
    expect(backgroundSkip(false, READY, NO_BACKGROUND_SYNC)).toBe('off');
  });

  it.each<[string, Partial<SyncFacts>]>([
    ['demo', { source: 'demo' }],
    ['no-band', { bleId: null }],
    ['pair-again', { pairAgain: true }],
    ['no-start-date', { hasStartDate: false }],
    ['busy', { busy: true }],
    ['recent', { lastSyncAt: NOW - BACKGROUND_RECENT_S + 1 }],
  ])('says why it did not run: %s', (reason, change) => {
    expect(backgroundSkip(true, { ...READY, ...change }, NO_BACKGROUND_SYNC)).toBe(reason);
  });

  it('is on unless the wearer turned it off', () => {
    expect([null, false, true].map(backgroundSyncOn)).toEqual([true, false, true]);
  });

  it('asks Android for runs only when they can do something', () => {
    expect(wantsBackgroundSync(true, 'band', 'id', false)).toBe(true);
    expect(wantsBackgroundSync(false, 'band', 'id', false)).toBe(false);
    expect(wantsBackgroundSync(true, 'demo', 'id', false)).toBe(false);
    expect(wantsBackgroundSync(true, 'band', null, false)).toBe(false);
    expect(wantsBackgroundSync(true, 'band', 'id', true)).toBe(false);
  });

  it('waits longer after each failure, up to half a day, and starts over after a success', () => {
    const failing = (failures: number): BackgroundSyncState => ({ ...NO_BACKGROUND_SYNC, lastTryAt: NOW, failures });
    expect([0, 1, 2].map((n) => nextTryAt(failing(n)))).toEqual([null, null, null]);
    expect([3, 4, 5, 20].map((n) => (nextTryAt(failing(n)) ?? 0) - NOW)).toEqual([4 * HOUR, 8 * HOUR, 12 * HOUR, 12 * HOUR]);
    expect(nextTryAt({ ...failing(9), lastTryAt: null })).toBeNull();
    const at = (nowS: number): SyncFacts => ({ ...READY, nowS, lastSyncAt: NOW - 24 * HOUR });
    expect(backgroundSkip(true, at(NOW + 4 * HOUR - 1), failing(3))).toBe('backing-off');
    expect(backgroundSkip(true, at(NOW + 4 * HOUR), failing(3))).toBeNull();
    expect(backgroundSkip(true, at(NOW - HOUR), failing(3))).toBeNull();
  });

  it('counts only tries that could not reach the band or failed', () => {
    let state = NO_BACKGROUND_SYNC;
    state = afterOutcome(state, { kind: 'ran', result: 'out-of-reach' }, NOW);
    state = afterOutcome(state, { kind: 'ran', result: 'failed' }, NOW + 1);
    expect(state).toEqual({ lastSyncAt: null, lastTryAt: NOW + 1, last: { kind: 'ran', result: 'failed' }, lastAt: NOW + 1, failures: 2 });
    state = afterOutcome(state, { kind: 'skipped', reason: 'battery-saver' }, NOW + 2);
    expect(state).toEqual({ lastSyncAt: null, lastTryAt: NOW + 1, last: { kind: 'skipped', reason: 'battery-saver' }, lastAt: NOW + 2, failures: 2 });
    state = afterOutcome(state, { kind: 'ran', result: 'cut-short' }, NOW + 3);
    expect(state).toEqual({ lastSyncAt: NOW + 3, lastTryAt: NOW + 3, last: { kind: 'ran', result: 'cut-short' }, lastAt: NOW + 3, failures: 0 });
  });

  it('reads its own state back and ignores anything else', () => {
    const state: BackgroundSyncState = { lastSyncAt: NOW, lastTryAt: NOW + 5, last: { kind: 'skipped', reason: 'recent' }, lastAt: NOW + 6, failures: 2 };
    expect(parseBackgroundSync(serializeBackgroundSync(state))).toEqual(state);
    const ran: BackgroundSyncState = { ...state, last: { kind: 'ran', result: 'done' } };
    expect(parseBackgroundSync(serializeBackgroundSync(ran))).toEqual(ran);
    for (const raw of [null, '', 'x', '[]', '5']) expect(parseBackgroundSync(raw)).toEqual(NO_BACKGROUND_SYNC);
    expect(parseBackgroundSync('{"lastSyncAt":"1","lastTryAt":-4,"last":{"kind":"ran","result":"great"},"failures":1e12}')).toEqual({ ...NO_BACKGROUND_SYNC, failures: 1_000 });
    for (const reason of SKIP_REASONS) expect(parseBackgroundSync(JSON.stringify({ last: { kind: 'skipped', reason } })).last).toEqual({ kind: 'skipped', reason });
  });
});

interface Bench {
  host: BackgroundHost;
  log: string[];
  state: BackgroundSyncState;
  facts: SyncFacts | null;
  enabled: boolean;
  problem: ReachProblem | null | Error;
  result: RunResult | 'busy' | Error;
  stop: (() => void) | null;
  sync: ((signal: AbortSignal) => Promise<RunResult | 'busy'>) | null;
  saveFails: boolean;
  settleFails: boolean;
  settle: Promise<void> | null;
}

function benchWith(change: Partial<Bench> = {}): Bench {
  const bench: Bench = {
    host: undefined as never,
    log: [],
    state: NO_BACKGROUND_SYNC,
    facts: READY,
    enabled: true,
    problem: null,
    result: 'done',
    stop: null,
    sync: null,
    saveFails: false,
    settleFails: false,
    settle: null,
    ...change,
  };
  bench.host = {
    enabled: () => bench.enabled,
    facts: () => bench.facts,
    reach: async (bleId) => {
      bench.log.push(`reach ${bleId}`);
      if (bench.problem instanceof Error) throw bench.problem;
      return bench.problem;
    },
    sync: async (signal) => {
      bench.log.push('sync');
      if (bench.sync !== null) return { result: await bench.sync(signal), samples: 0 };
      if (bench.result instanceof Error) throw bench.result;
      return { result: bench.result, samples: 10 };
    },
    settle: async () => {
      bench.log.push('settle');
      if (bench.settle !== null) return bench.settle;
      if (bench.settleFails) throw new Error('widget failed');
    },
    state: () => bench.state,
    save: async (state) => {
      bench.log.push('save');
      if (bench.saveFails) throw new Error('disk full');
      bench.state = state;
    },
    notBefore: (atS) => void bench.log.push(`notBefore ${atS ?? 'now'}`),
    onStop: (stop) => {
      bench.stop = stop;
      return () => {
        bench.stop = null;
      };
    },
    overran: async () => void bench.log.push('overran'),
    nowS: () => NOW,
  };
  return bench;
}

describe('what a screen can show', () => {
  const input = { available: true, on: true, state: NO_BACKGROUND_SYNC, nativeSkip: null, unrestrictedBattery: null, log: [] };

  it('shows the newest run or the newest reason there was none', () => {
    const state = { ...NO_BACKGROUND_SYNC, lastSyncAt: NOW, lastTryAt: NOW, last: { kind: 'ran', result: 'done' } as const, lastAt: NOW };
    expect(backgroundView(input)).toMatchObject({ lastSyncAt: null, last: null, nextTryAt: null });
    expect(backgroundView({ ...input, state }).last).toEqual({ at: NOW, outcome: { kind: 'ran', result: 'done' } });
    expect(backgroundView({ ...input, state, nativeSkip: { reason: 'battery-saver', at: NOW + 5 } }).last).toEqual({ at: NOW + 5, outcome: { kind: 'skipped', reason: 'battery-saver' } });
    expect(backgroundView({ ...input, state, nativeSkip: { reason: 'battery-saver', at: NOW - 5 } }).last?.at).toBe(NOW);
    expect(backgroundView({ ...input, nativeSkip: { reason: 'made up', at: NOW } }).last).toBeNull();
  });

  it('says when the next try is after failures', () => {
    expect(backgroundView({ ...input, state: { ...NO_BACKGROUND_SYNC, failures: 4, lastTryAt: NOW } }).nextTryAt).toBe(NOW + 8 * HOUR);
  });
});

describe('a quiet sync', () => {
  it('hides its progress until the wearer asks for a sync', () => {
    const quiet = new QuietRun('opened');
    expect(quiet.hidesProgress).toBe(false);
    quiet.begin();
    expect(quiet.hidesProgress).toBe(true);
    quiet.show();
    expect(quiet.hidesProgress).toBe(false);
    expect(quiet.isSilent).toBe(false);
  });

  it('stops with its parent or on its own', () => {
    const parent = new AbortController();
    const quiet = new QuietRun('background', parent.signal);
    expect(quiet.signal.aborted).toBe(false);
    parent.abort();
    expect(quiet.signal.aborted).toBe(true);
    expect(new QuietRun('background', parent.signal).signal.aborted).toBe(true);
    const own = new QuietRun('opened');
    own.abort();
    expect(own.signal.aborted).toBe(true);
  });

  it('tells a band that is away from a real failure', () => {
    expect(resultOfStop('complete')).toBe('done');
    expect(resultOfStop('abort')).toBe('cut-short');
    expect(resultOfFailure('error.connectFailed', 0)).toBe('out-of-reach');
    expect(resultOfFailure('error.disconnected', 0)).toBe('out-of-reach');
    expect(resultOfFailure('error.disconnected', 500)).toBe('cut-short');
    expect(resultOfFailure('error.bondRefused', 0)).toBe('failed');
    expect(resultOfFailure('error.unknown', 500)).toBe('failed');
  });
});

describe('one background run', () => {
  afterEach(() => jest.useRealTimers());

  it('syncs, waits for what follows, and remembers it', async () => {
    const bench = benchWith();
    expect(await new BackgroundSyncRunner(bench.host).run()).toEqual({ kind: 'ran', result: 'done' });
    expect(bench.log).toEqual(['reach AA:00:00:00:00:01', 'sync', 'settle', 'save', 'notBefore now']);
    expect(bench.state).toMatchObject({ lastSyncAt: NOW, failures: 0 });
    expect(bench.stop).toBeNull();
  });

  it('never touches the band when it is switched off, in demo mode or without a band', async () => {
    for (const change of [{ enabled: false }, { facts: { ...READY, source: 'demo' as const } }, { facts: { ...READY, bleId: null } }, { facts: { ...READY, busy: true } }]) {
      const bench = benchWith(change);
      const outcome = await new BackgroundSyncRunner(bench.host).run();
      expect(outcome.kind).toBe('skipped');
      expect(bench.log).toEqual(['save', 'notBefore now']);
    }
  });

  it.each<ReachProblem>(['no-permission', 'bluetooth-off', 'not-bonded'])('does not connect: %s', async (problem) => {
    const bench = benchWith({ problem });
    expect(await new BackgroundSyncRunner(bench.host).run()).toEqual({ kind: 'skipped', reason: problem });
    expect(bench.log).not.toContain('sync');
    expect(bench.state.failures).toBe(0);
  });

  it('steps back when something took the band first', async () => {
    const bench = benchWith({ result: 'busy' });
    expect(await new BackgroundSyncRunner(bench.host).run()).toEqual({ kind: 'skipped', reason: 'busy' });
    expect(bench.log).not.toContain('settle');
  });

  it('tells Android when to try again after failures', async () => {
    const bench = benchWith({ result: 'out-of-reach', state: { ...NO_BACKGROUND_SYNC, failures: 2, lastTryAt: NOW - 24 * HOUR } });
    await new BackgroundSyncRunner(bench.host).run();
    expect(bench.state.failures).toBe(3);
    expect(bench.log.at(-1)).toBe(`notBefore ${NOW + 4 * HOUR}`);
  });

  it('never throws', async () => {
    const failing = benchWith({ result: new Error('boom') });
    expect(await new BackgroundSyncRunner(failing.host).run()).toEqual({ kind: 'ran', result: 'failed' });
    const reach = benchWith({ problem: new Error('no radio') });
    expect(await new BackgroundSyncRunner(reach.host).run()).toEqual({ kind: 'ran', result: 'failed' });
    const saving = benchWith({ saveFails: true, settleFails: true });
    expect(await new BackgroundSyncRunner(saving.host).run()).toEqual({ kind: 'ran', result: 'done' });
  });

  it('does nothing when the database cannot be opened', async () => {
    const bench = benchWith({ facts: null });
    expect(await new BackgroundSyncRunner(bench.host).run()).toEqual({ kind: 'skipped', reason: 'storage' });
    expect(bench.log).toEqual([]);
  });

  it('never waits for what follows a sync past the end of the run, and lets go of the band then', async () => {
    jest.useFakeTimers();
    const bench = benchWith({ settle: new Promise<void>(() => undefined) });
    const run = new BackgroundSyncRunner(bench.host).run();
    await jest.advanceTimersByTimeAsync(RUN_LIMIT_MS - 1);
    expect(bench.log).not.toContain('overran');
    await jest.advanceTimersByTimeAsync(1);
    expect(await run).toEqual({ kind: 'ran', result: 'done' });
    expect(bench.log.slice(-3)).toEqual(['overran', 'save', 'notBefore now']);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stops waiting for a sync that does not end, counts it as cut short and lets go of the band', async () => {
    jest.useFakeTimers();
    const bench = benchWith({ sync: () => new Promise<RunResult>(() => undefined) });
    const run = new BackgroundSyncRunner(bench.host).run();
    await jest.advanceTimersByTimeAsync(RUN_LIMIT_MS);
    expect(await run).toEqual({ kind: 'ran', result: 'cut-short' });
    expect(bench.log).toContain('overran');
    expect(bench.log).not.toContain('settle');
  });

  it('ends the run at once when Android stops it', async () => {
    jest.useFakeTimers();
    const bench = benchWith({ settle: new Promise<void>(() => undefined) });
    const run = new BackgroundSyncRunner(bench.host).run();
    await jest.advanceTimersByTimeAsync(10);
    bench.stop?.();
    expect(await run).toEqual({ kind: 'ran', result: 'done' });
    expect(bench.log).toContain('overran');
  });

  it('keeps the run inside the time Android gives the task', () => {
    expect(TRANSFER_LIMIT_MS).toBeLessThan(RUN_LIMIT_MS);
    expect(RUN_LIMIT_MS).toBeLessThan(520_000);
  });

  it('stops the transfer before Android ends the run, and when Android asks for it', async () => {
    jest.useFakeTimers();
    const untilAborted = (signal: AbortSignal): Promise<RunResult> => new Promise((resolve) => signal.addEventListener('abort', () => resolve('cut-short')));
    const timed = benchWith({ sync: untilAborted });
    const run = new BackgroundSyncRunner(timed.host).run();
    await jest.advanceTimersByTimeAsync(TRANSFER_LIMIT_MS - 1);
    expect(timed.log).not.toContain('settle');
    await jest.advanceTimersByTimeAsync(1);
    expect(await run).toEqual({ kind: 'ran', result: 'cut-short' });
    expect(TRANSFER_LIMIT_MS).toBeLessThan(10 * 60_000);

    const stopped = benchWith({ sync: untilAborted });
    const second = new BackgroundSyncRunner(stopped.host).run();
    await jest.advanceTimersByTimeAsync(10);
    stopped.stop?.();
    await jest.advanceTimersByTimeAsync(0);
    expect(await second).toEqual({ kind: 'ran', result: 'cut-short' });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('runs once when it is started twice', async () => {
    const bench = benchWith();
    const runner = new BackgroundSyncRunner(bench.host);
    await Promise.all([runner.run(), runner.run()]);
    expect(bench.log.filter((line) => line === 'sync')).toHaveLength(1);
    await runner.run();
    expect(bench.log.filter((line) => line === 'sync')).toHaveLength(2);
  });
});

describe('the log of syncs', () => {
  const at = (hoursAgo: number): number => NOW - hoursAgo * HOUR;
  const ran = (hoursAgo: number, result: RunResult = 'done', samples = 100): SyncAttempt => ({ at: at(hoursAgo), trigger: 'background', result, reason: null, samples });
  const skipped = (hoursAgo: number, reason: SkipReason): SyncAttempt => ({ at: at(hoursAgo), trigger: 'background', result: 'skipped', reason, samples: 0 });

  it('records a background skip with its reason, but not the ones where nothing was wrong', () => {
    expect(attemptOf({ kind: 'skipped', reason: 'bluetooth-off' }, NOW, 0)).toEqual({ at: NOW, trigger: 'background', result: 'skipped', reason: 'bluetooth-off', samples: 0 });
    expect(attemptOf({ kind: 'skipped', reason: 'recent' }, NOW, 0)).toBeNull();
    expect(attemptOf({ kind: 'skipped', reason: 'off' }, NOW, 0)).toBeNull();
    expect(attemptOf({ kind: 'ran', result: 'done' }, NOW, 312)).toEqual({ at: NOW, trigger: 'background', result: 'done', reason: null, samples: 312 });
  });

  it('says when the iPhone safety net started a run', () => {
    expect(attemptOf({ kind: 'skipped', reason: 'busy' }, NOW, 0, 'refresh')?.trigger).toBe('refresh');
    expect(attemptOf({ kind: 'ran', result: 'done' }, NOW, 4, 'refresh')?.trigger).toBe('refresh');
    const entry: SyncAttempt = { at: NOW, trigger: 'refresh', result: 'done', reason: null, samples: 3 };
    expect(parseSyncLog(serializeSyncLog([entry]))).toEqual([entry]);
    expect(new QuietRun('refresh').trigger).toBe('refresh');
  });

  it('keeps two days and drops what lies in the future', () => {
    const log = appendAttempt([ran(49), ran(47), { ...ran(0), at: NOW + 3 * HOUR }], ran(0), NOW);
    expect(log.map((entry) => entry.at)).toEqual([at(47), NOW]);
  });

  it('reads its own log back and ignores anything else', () => {
    const log = [ran(2), skipped(1, 'battery-saver'), { at: NOW, trigger: 'manual' as const, result: 'out-of-reach' as const, reason: null, samples: 0 }];
    expect(parseSyncLog(serializeSyncLog(log))).toEqual(log);
    for (const raw of [null, '', '{}', 'x']) expect(parseSyncLog(raw)).toEqual([]);
    expect(parseSyncLog(JSON.stringify([{ at: 5, trigger: 'pull', result: 'done', reason: null }, { at: 5, trigger: 'manual', result: 'skipped', reason: null }, { at: 5, trigger: 'manual', result: 'done', reason: 'busy' }]))).toEqual([]);
  });

  it('counts the syncs of a day and finds the longest stretch without one, with the reasons given in it', () => {
    const log = [ran(30), ran(23), ran(20), skipped(17, 'bluetooth-off'), skipped(15, 'bluetooth-off'), ran(14, 'out-of-reach', 0), ran(12), ran(6), ran(1)];
    expect(syncDay(log, NOW)).toEqual({ syncs: 5, failed: 1, longestGap: { from: at(20), to: at(12), reasons: ['bluetooth-off'] } });
    expect(syncDay([], NOW)).toEqual({ syncs: 0, failed: 0, longestGap: { from: at(24), to: NOW, reasons: [] } });
    expect(syncDay([ran(23), ran(21), ran(19), ran(17), ran(15), ran(13), ran(11), ran(9), ran(7), ran(5), ran(3), ran(1)], NOW).longestGap).toBeNull();
  });
});

describe('the next sync on an iPhone', () => {
  const INTERVAL_S = BACKGROUND_INTERVAL_MIN * 60;

  it('comes one interval after the last sync', () => {
    expect(nextSyncAt(NO_BACKGROUND_SYNC, NOW - 600, NOW)).toBe(NOW - 600 + INTERVAL_S);
    expect(nextSyncAt(NO_BACKGROUND_SYNC, null, NOW)).toBe(NOW + INTERVAL_S);
  });

  it('comes back soon after a run that was cut short', () => {
    const state: BackgroundSyncState = { ...NO_BACKGROUND_SYNC, lastSyncAt: NOW, lastTryAt: NOW, last: { kind: 'ran', result: 'cut-short' }, lastAt: NOW };
    expect(CUT_SHORT_RETRY_S).toBe(15 * 60);
    expect(nextSyncAt(state, NOW, NOW)).toBe(NOW + CUT_SHORT_RETRY_S);
  });

  it('never asks for a wake right away, also when a sync is long overdue', () => {
    expect(MIN_WAKE_GAP_S).toBe(15 * 60);
    expect(nextSyncAt(NO_BACKGROUND_SYNC, NOW - 5 * HOUR, NOW)).toBe(NOW + MIN_WAKE_GAP_S);
    const cut: BackgroundSyncState = { ...NO_BACKGROUND_SYNC, lastTryAt: NOW - 3 * HOUR, last: { kind: 'ran', result: 'cut-short' }, lastAt: NOW - 3 * HOUR };
    expect(nextSyncAt(cut, NOW - 3 * HOUR, NOW)).toBe(NOW + MIN_WAKE_GAP_S);
  });

  it('waits as long as the back-off after failures asks', () => {
    const failing: BackgroundSyncState = { ...NO_BACKGROUND_SYNC, lastTryAt: NOW, failures: 5, last: { kind: 'ran', result: 'out-of-reach' }, lastAt: NOW };
    const backOff = nextTryAt(failing);
    expect(backOff).not.toBeNull();
    expect(nextSyncAt(failing, NOW - HOUR, NOW)).toBe(Math.max(backOff ?? 0, NOW - HOUR + INTERVAL_S));
  });

  it('lets a run that was cut short go on before the recent-sync pause ends', () => {
    const facts: SyncFacts = { ...READY, lastSyncAt: NOW - 60 };
    const cut: BackgroundSyncState = { ...NO_BACKGROUND_SYNC, lastSyncAt: NOW - 60, lastTryAt: NOW - 60, last: { kind: 'ran', result: 'cut-short' }, lastAt: NOW - 60 };
    expect(backgroundSkip(true, facts, cut)).toBeNull();
    expect(backgroundSkip(true, facts, { ...cut, last: { kind: 'ran', result: 'done' } })).toBe('recent');
  });
});
