import type { DayRecord } from '@openhoop/core';

import { createFixtureDays } from '@/data/fixtureSource';
import { NO_BACKGROUND_SYNC, unwatchedSyncAt } from '@/data/backgroundSync/policy';
import { defaultHealthConnectState, keepImportResults, withoutImports, type HcSyncReport } from '@/data/healthConnectState';
import { defaultUserData, parseUserData, serializeUserData } from '@/data/userData';
import { digestFacts, nightOver } from '@/lib/notificationPlan';

const NOW = new Date('2026-11-25T12:00:00Z');

function today(): DayRecord {
  const record = createFixtureDays(NOW).at(-1);
  if (record === undefined) throw new Error('fixture has no days');
  return record;
}

function nightEnd(record: DayRecord): number {
  return Math.max(...record.sleep.periods.filter((period) => !period.nap).map((period) => period.offset));
}

describe('the morning digest after a sync in the background', () => {
  it('holds back scores of a night that may go on', () => {
    const record = today();
    const end = nightEnd(record);
    expect(nightOver(record, end + 44 * 60)).toBe(false);
    expect(nightOver(record, end + 45 * 60)).toBe(true);
    expect(nightOver(record, null)).toBe(true);
    const before = digestFacts([record], NOW, end + 60)(record.day);
    expect(before).toMatchObject({ readiness: null, sleepScore: null });
    const after = digestFacts([record], NOW, end + 60 * 60)(record.day);
    expect(after?.sleepScore).toBe(record.sleep.score.value);
    expect(after).toEqual(digestFacts([record], NOW)(record.day));
  });

  it('holds nothing back after a sync the wearer was there for', () => {
    const run = { ...NO_BACKGROUND_SYNC, lastSyncAt: 1_000 };
    expect(unwatchedSyncAt(1_000, true, NO_BACKGROUND_SYNC)).toBe(1_000);
    expect(unwatchedSyncAt(1_000, false, run)).toBe(1_000);
    expect(unwatchedSyncAt(999, false, run)).toBe(999);
    expect(unwatchedSyncAt(1_001, false, run)).toBeNull();
    expect(unwatchedSyncAt(1_000, false, NO_BACKGROUND_SYNC)).toBeNull();
    expect(unwatchedSyncAt(null, true, run)).toBeNull();
  });

  it('does not wait for a nap', () => {
    const record = today();
    const end = nightEnd(record);
    const nap = { onset: end + 5 * 3600, offset: end + 6 * 3600, asleepS: 3600, inBedS: 3600, nap: true, source: 'detected' as const, editId: null };
    expect(nightOver({ ...record, sleep: { ...record.sleep, periods: [...record.sleep.periods, nap] } }, nap.offset + 60)).toBe(true);
  });
});

describe('the health export while the app is not on screen', () => {
  it('writes but does not read', () => {
    const state = defaultHealthConnectState();
    state.export.sleep = true;
    state.import = { weight: true, bodyFat: true, steps: true, exerciseImport: true, leanBodyMass: true, menstruation: true };
    state.changeTokens = { exerciseImport: 'token-1' };
    expect(withoutImports(state)).toEqual({
      ...state,
      import: { weight: false, bodyFat: false, steps: false, exerciseImport: false, leanBodyMass: false, menstruation: false },
    });
    expect(state.import.weight).toBe(true);
  });

  it('keeps the last result of what it did not read', () => {
    const before: HcSyncReport = { at: 10, results: { weight: { status: 'ok', count: 2 }, sleep: { status: 'error', step: 'write' } } };
    const after: HcSyncReport = { at: 20, results: { sleep: { status: 'ok', count: 1 } } };
    expect(keepImportResults(before, after)).toEqual({ at: 20, results: { sleep: { status: 'ok', count: 1 }, weight: { status: 'ok', count: 2 } } });
    expect(keepImportResults(null, after)).toEqual(after);
  });
});

describe('the stored choice', () => {
  it('is open until the wearer makes it, and survives a round trip', () => {
    expect(defaultUserData().backgroundSync).toBeNull();
    expect(parseUserData('{}').backgroundSync).toBeNull();
    expect(parseUserData('{"backgroundSync":"yes"}').backgroundSync).toBeNull();
    for (const choice of [true, false]) expect(parseUserData(serializeUserData({ ...defaultUserData(), backgroundSync: choice })).backgroundSync).toBe(choice);
  });
});
