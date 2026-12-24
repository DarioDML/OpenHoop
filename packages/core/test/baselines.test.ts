import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, DEFAULT_CALIBRATION, readinessV2 } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { DAY_RECORD_VERSION, SLOTS, activeVersions, calculationPreview, openStore, recomputeDays, saveAlgoChoice, shadowDays } from '../src/index';
import type { DayRecord, Derived, DeviceRow, OffNightRecord, RecomputeOptions, SampleRow, Store } from '../src/index';
import type { DayInputs } from '../src/day/inputs';
import { offNightRate, recoveryValues } from '../src/day/recovery';
import { blankDay } from './dayFactory';
import { openStrictDriver } from './strictDriver';
import { TZ_S, simulateDays } from './sampleFactory';

const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC',
  name: 'Band',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'SN1',
  ownerSince: null,
  configSnapshot: null,
};
const HISTORY_NIGHTS = 40;
const OLD_NIGHTS = 12;
const LAST_HISTORY_INDEX = 58;

interface Usual {
  restingHr: number;
  respiratory: number;
  skinTempC: number;
  hrv: number;
  sleepScore: number;
}

interface Seeded {
  store: Store;
  deviceId: number;
  rows: SampleRow[];
}

function measured(value: number, algo: string): Derived {
  return { value, reason: null, coverage: 1, algo };
}

function offNightRecord(flagged: boolean, level: OffNightRecord['level'] = flagged ? 'first' : 'none'): OffNightRecord {
  return { algo: ALGO.offNight, reason: null, flagged, level, run: flagged ? 1 : 0, signals: [], checks: [] };
}

function historyDay(deviceId: number, i: number, usual: Usual, flagged: boolean | null): DayRecord {
  const sign = i % 2 === 1 ? 1 : -1;
  const blank = blankDay(LAST_HISTORY_INDEX - HISTORY_NIGHTS + 1 + i, { deviceId });
  return {
    ...blank,
    sleep: { ...blank.sleep, score: measured(usual.sleepScore, ALGO.sleepScore) },
    hrv: measured(i < OLD_NIGHTS ? 30 : usual.hrv * (1 + 0.05 * sign), ALGO.hrv),
    restingHr: measured(usual.restingHr + sign, ALGO.restingHr),
    respiratoryRate: measured(usual.respiratory + 0.3 * sign, ALGO.respiratory),
    skinTempC: measured(usual.skinTempC + 0.1 * sign, ALGO.skinTemp),
    ...(flagged === null ? {} : { offNight: offNightRecord(flagged) }),
  };
}

function span(rows: SampleRow[]): { from: number; to: number } {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  return { from: first.t, to: last.t + 1 };
}

function optsOf(s: Seeded, extra: Partial<RecomputeOptions> = {}): RecomputeOptions {
  return { deviceId: s.deviceId, ...span(s.rows), profile: PROFILE, tzOffsetS: TZ_S, ...extra };
}

async function seeded(history: (deviceId: number) => DayRecord[]): Promise<Seeded> {
  const store = await openStore(openStrictDriver());
  const deviceId = (await store.upsertDevice(DEVICE)).id;
  for (const day of history(deviceId)) await store.replaceDay(day);
  const rows = simulateDays(deviceId, { days: 3 });
  await store.insertSamples(rows);
  return { store, deviceId, rows };
}

async function computed(s: Seeded): Promise<DayRecord[]> {
  await recomputeDays(s.store, optsOf(s));
  return s.store.listDays(s.deviceId, '2026-03-01', '9999-12-31');
}

function valueOf(d: Derived | undefined): number {
  if (d === undefined || d.value === null) throw new Error('expected a value');
  return d.value;
}

describe('personal baselines in the pipeline', () => {
  let probe: Seeded;
  let probeDays: DayRecord[];
  let ordinary: Seeded;
  let ordinaryDays: DayRecord[];
  let raised: Seeded;
  let raisedDays: DayRecord[];
  let raisedFlagged: Seeded;
  let raisedFlaggedDays: DayRecord[];
  let usual: Usual;

  beforeAll(async () => {
    probe = await seeded(() => []);
    probeDays = await computed(probe);
    const first = probeDays[0];
    if (first === undefined) throw new Error('no probe day');
    usual = {
      restingHr: valueOf(first.restingHr),
      respiratory: valueOf(first.respiratoryRate),
      skinTempC: valueOf(first.skinTempC),
      hrv: valueOf(first.hrv),
      sleepScore: valueOf(first.sleep.score),
    };
    const lowered = { ...usual, restingHr: usual.restingHr - 6, respiratory: usual.respiratory - 2 };
    ordinary = await seeded((id) => Array.from({ length: HISTORY_NIGHTS }, (_, i) => historyDay(id, i, usual, null)));
    ordinaryDays = await computed(ordinary);
    raised = await seeded((id) => Array.from({ length: HISTORY_NIGHTS }, (_, i) => historyDay(id, i, lowered, null)));
    raisedDays = await computed(raised);
    raisedFlagged = await seeded((id) => Array.from({ length: HISTORY_NIGHTS }, (_, i) => historyDay(id, i, lowered, i % 3 === 0)));
    raisedFlaggedDays = await computed(raisedFlagged);
  }, 240_000);

  afterAll(async () => {
    for (const s of [probe, ordinary, raised, raisedFlagged]) await s.store.driver.close();
  });

  it('registers the alternatives and bumps the day record version', () => {
    expect(SLOTS.readiness.candidates.map((c) => c.algo)).toEqual([CANDIDATE_ALGO.readinessV1, CANDIDATE_ALGO.readiness]);
    expect(SLOTS.skinTemp.candidates.map((c) => c.algo)).toEqual([CANDIDATE_ALGO.skinTemp, CANDIDATE_ALGO.skinTempCorrected]);
    expect(DAY_RECORD_VERSION).toBeGreaterThanOrEqual(13);
  });

  it('stores an unusual night when two signals rise', () => {
    expect(raisedDays).toHaveLength(3);
    const [first, second] = raisedDays;
    expect(first?.offNight).toMatchObject({ algo: ALGO.offNight, reason: null, flagged: true, level: 'first' });
    expect(first?.offNight?.signals.map((s) => s.signal)).toEqual(['restingHr', 'respiratory']);
    expect(first?.offNight?.checks.map((c) => c.signal)).toEqual(['restingHr', 'respiratory', 'skinTemp', 'lnRmssd']);
    expect(first?.offNight?.run).toBe(1);
    expect(second?.offNight).toMatchObject({ flagged: true, level: 'repeat', run: 2 });
    expect(raisedDays[2]?.offNight).toMatchObject({ flagged: true, level: 'repeat', run: 3 });
  });

  it('stores no flag on ordinary nights', () => {
    expect(ordinaryDays).toHaveLength(3);
    for (const day of ordinaryDays) expect(day.offNight).toMatchObject({ algo: ALGO.offNight, reason: null, flagged: false, level: 'none', signals: [] });
  });

  it('the flag waits for 28 nights of history', () => {
    expect(probeDays[2]?.offNight).toEqual({ algo: ALGO.offNight, reason: 'needs-history', flagged: false, level: 'none', run: 0, signals: [], checks: [] });
  });

  it('the current skin temperature change ignores flags', () => {
    expect(raisedFlaggedDays.map((d) => d.skinTempDeviationC)).toEqual(raisedDays.map((d) => d.skinTempDeviationC));
  });

  it('choosing readiness.rec-rhr@2 recomputes Readiness from 28 nights', async () => {
    await saveAlgoChoice(ordinary.store, 'readiness', CANDIDATE_ALGO.readiness);
    try {
      const days = await computed(ordinary);
      const day = days[0];
      const history = (await ordinary.store.listDays(ordinary.deviceId, '0000-01-01', '2026-02-28')).map((h) => ({
        hrv: valueOf(h.hrv),
        sleepScore: valueOf(h.sleep.score),
        rhr: valueOf(h.restingHr),
      }));
      const expected = readinessV2({ history, hrv: valueOf(day?.hrv), sleepScore: valueOf(day?.sleep.score), rhr: valueOf(day?.restingHr) });
      expect(day?.readiness.algo).toBe('readiness.rec-rhr@2');
      expect(day?.readiness.value).toBeCloseTo(expected.ok ? expected.value.score : Number.NaN, 9);
      expect(day?.readiness.value).not.toBeCloseTo(valueOf(ordinaryDays[0]?.readiness), 3);
    } finally {
      await saveAlgoChoice(ordinary.store, 'readiness', null);
      await computed(ordinary);
    }
  });

  it('the shadow pass reports every version for Readiness and skin temperature', async () => {
    const days = await shadowDays(ordinary.store, optsOf(ordinary));
    const day = days[0];
    expect((day?.values.readiness ?? []).map((v) => v.algo)).toEqual([ALGO.readiness, CANDIDATE_ALGO.readinessV1, CANDIDATE_ALGO.readiness]);
    expect((day?.values.skinTemp ?? []).map((v) => v.algo)).toEqual([ALGO.skinTemp, CANDIDATE_ALGO.skinTemp, CANDIDATE_ALGO.skinTempCorrected]);
    for (const v of (day?.values.skinTemp ?? []).slice(0, 2)) expect(typeof v.features?.['baselineC']).toBe('number');
    expect(day?.values.skinTemp?.[2]).toMatchObject({ value: null, reason: 'needs-history' });
    expect(day?.values.readiness?.[0]?.value).toBe(day?.record.readiness.value);
    expect(day?.values.readiness?.[1]?.value).not.toBeCloseTo(day?.record.readiness.value ?? 0, 3);
  });

  it('stores the HRV trend once 28 reference nights exist', () => {
    expect(ordinaryDays[0]?.day).toBe('2026-03-02');
    expect(ordinaryDays[0]?.hrvTrend).toMatchObject({ algo: ALGO.hrvTrend, reason: null, nights: 6, referenceNights: 28 });
    expect(ordinaryDays[0]?.hrvTrend?.status).not.toBeNull();
    const building = probeDays[2]?.hrvTrend;
    expect(building).toMatchObject({ algo: ALGO.hrvTrend, reason: 'needs-history', nights: 3, referenceNights: 0, low: null, high: null, status: null });
    expect(building?.meanLn).toBeCloseTo(Math.log(probeDays.reduce((p, d) => p * valueOf(d.hrv), 1)) / 3, 9);
  });

  it('the preview of Last four weeks only returns both Readiness series', async () => {
    const last = ordinary.rows[ordinary.rows.length - 1]?.t ?? 0;
    const preview = await calculationPreview(ordinary.store, {
      deviceId: ordinary.deviceId,
      profile: PROFILE,
      tzOffsetS: TZ_S,
      metric: 'readiness',
      optionAlgo: CANDIDATE_ALGO.readiness,
      nowS: last + 60,
      reference: null,
    });
    expect(preview).toMatchObject({ inUseAlgo: ALGO.readiness, optionAlgo: 'readiness.rec-rhr@2' });
    expect(preview.points.filter((p) => p.inUse !== null && p.option !== null)).toHaveLength(3);
  });
});

function stageInputs(history: DayRecord[], key = '2026-03-01'): DayInputs {
  return {
    key,
    start: 0,
    end: 86_400,
    tz: TZ_S,
    zones: [{ from: 0, offsetS: TZ_S }],
    year: 2026,
    running: false,
    samples: [],
    main: null,
    measured: null,
    periods: [],
    stageEpochs: [],
    wear: [],
    activities: [],
    history,
    existing: null,
    profile: PROFILE,
    calibration: DEFAULT_CALIBRATION,
    slots: SLOTS,
    versions: activeVersions(SLOTS, {}),
    shadow: null,
  };
}

describe('the recovery stage', () => {
  it('a day without a night has no flag but keeps the HRV trend', () => {
    const usual: Usual = { restingHr: 52, respiratory: 15, skinTempC: 33.4, hrv: 60, sleepScore: 80 };
    const history = Array.from({ length: HISTORY_NIGHTS }, (_, i) => historyDay(1, i, usual, null));
    const missing = (reason: string, algo: string): Derived => ({ value: null, reason, coverage: null, algo });
    const part = recoveryValues(
      stageInputs(history),
      {
        hrv: missing('no-sleep', ALGO.hrv),
        restingHr: missing('no-sleep', ALGO.restingHr),
        respiratoryRate: missing('no-sleep', ALGO.respiratory),
        spo2: missing('no-sleep', ALGO.spo2),
      },
      { skinTempC: missing('no-sleep', ALGO.skinTemp), skinTempDeviationC: missing('no-sleep', ALGO.skinTemp) },
    );
    expect(part.offNight).toEqual({ algo: ALGO.offNight, reason: 'no-sleep', flagged: false, level: 'none', run: 0, signals: [], checks: [] });
    expect(part.hrvTrend).toMatchObject({ reason: null, nights: 6, referenceNights: 28 });
  });

  const nightOff = (reason: string, algo: string): Derived => ({ value: null, reason, coverage: null, algo });
  const noNight = {
    hrv: nightOff('no-sleep', ALGO.hrv),
    restingHr: nightOff('no-sleep', ALGO.restingHr),
    respiratoryRate: nightOff('no-sleep', ALGO.respiratory),
    spo2: nightOff('no-sleep', ALGO.spo2),
  };
  const noSkin = { skinTempC: nightOff('no-sleep', ALGO.skinTemp), skinTempDeviationC: nightOff('no-sleep', ALGO.skinTemp) };

  it('days without any record count as missing nights in the week', () => {
    const usual: Usual = { restingHr: 52, respiratory: 15, skinTempC: 33.4, hrv: 60, sleepScore: 80 };
    const history = Array.from({ length: HISTORY_NIGHTS }, (_, i) => historyDay(1, i, usual, null));
    expect(recoveryValues(stageInputs(history, '2026-03-04'), noNight, noSkin).hrvTrend).toMatchObject({ reason: null, nights: 3, referenceNights: 28 });
  });

  it('a week with too few nights still stores the normal band', () => {
    const usual: Usual = { restingHr: 52, respiratory: 15, skinTempC: 33.4, hrv: 60, sleepScore: 80 };
    const history = Array.from({ length: HISTORY_NIGHTS }, (_, i) => historyDay(1, i, usual, null));
    const trend = recoveryValues(stageInputs(history, '2026-03-06'), noNight, noSkin).hrvTrend;
    expect(trend).toMatchObject({ reason: 'low-coverage', nights: 1, meanLn: null, status: null, referenceNights: 28 });
    expect(trend.low).toEqual(expect.any(Number));
    expect(trend.high).toBeGreaterThan(trend.low ?? Number.POSITIVE_INFINITY);
  });

  it('a flag two calendar nights ago is not the night before', () => {
    const usual: Usual = { restingHr: 52, respiratory: 15, skinTempC: 33.4, hrv: 60, sleepScore: 80 };
    const history = Array.from({ length: HISTORY_NIGHTS }, (_, i) => historyDay(1, i, usual, i === HISTORY_NIGHTS - 1));
    const measuredNight = { periods: [], onset: 0, offset: 1, asleepS: 1, inBedS: 1 };
    const raisedNight = {
      hrv: measured(60, ALGO.hrv),
      restingHr: measured(60, ALGO.restingHr),
      respiratoryRate: measured(19, ALGO.respiratory),
      spo2: measured(96, ALGO.spo2),
    };
    const skin = { skinTempC: measured(33.4, ALGO.skinTemp), skinTempDeviationC: measured(0, ALGO.skinTemp) };
    const next = recoveryValues({ ...stageInputs(history), measured: measuredNight }, raisedNight, skin);
    expect(next.offNight).toMatchObject({ flagged: true, level: 'repeat' });
    const later = recoveryValues({ ...stageInputs(history, '2026-03-02'), measured: measuredNight }, raisedNight, skin);
    expect(later.offNight).toMatchObject({ flagged: true, level: 'quiet' });
  });

  it('offNightRate counts first alerts per 30 nights', () => {
    const days = Array.from({ length: 60 }, (_, i) =>
      blankDay(i, {
        offNight: i === 10 || i === 40 ? offNightRecord(true) : i === 11 ? offNightRecord(true, 'repeat') : offNightRecord(false),
      }),
    );
    const unrated = [blankDay(60), blankDay(61, { offNight: { ...offNightRecord(false), reason: 'needs-history' } })];
    expect(offNightRate([...days, ...unrated])).toEqual({ nights: 60, perThirty: 1 });
    expect(offNightRate([])).toEqual({ nights: 0, perThirty: 0 });
  });
});
