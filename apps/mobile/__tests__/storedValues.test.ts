import { parseAlgoChoices, parseObservedMaxHr } from '@openhoop/core';

import { parseStoredChips } from '@/coach/reply';
import { parseAlarmPlan, parseArmedAlarm } from '@/data/alarm';
import { parseSyncLog } from '@/data/backgroundSync/log';
import { parseBackgroundSync } from '@/data/backgroundSync/policy';
import { parseUndone } from '@/data/backup/databaseFiles';
import { parseKeep } from '@/data/backup/keptDatabases';
import { parseCopySummary, parseReminder, parseRestoredNote } from '@/data/backup/settings';
import { parseBandName, parseClockSync } from '@/data/bandClock';
import { parseBandConfig } from '@/data/bandConfig';
import { parseSignal } from '@/data/bandSignal';
import { parseHealthConnectState } from '@/data/healthConnectState';
import { parseHrBroadcast } from '@/data/hrBroadcast';
import { parseLiveDraft } from '@/data/liveDraft';
import { parseNotificationState, parseSyncBattery } from '@/data/notificationState';
import { parseBirthDate, parseZoneFloors, parseZoneMode } from '@/data/profile';
import { parseFlags } from '@/data/rawStreamPolicy';
import { parseDataSource, parseLanguage, parseUnits } from '@/data/settingsCodec';
import { parseHighFreqFor } from '@/data/smartWakeHighFreq';
import { parseSmartWakeLog } from '@/data/smartWakeLog';
import { parseUpdateState } from '@/data/updateCheck';
import { defaultUserData, parseUserData, serializeUserData } from '@/data/userData';
import { parseWidgetFile } from '@/lib/widgetSnapshot';
import { parseLedger } from '@/strava/ledger';
import { parseStoredClient, parseStoredTokens } from '@/strava/vault';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

const PARSERS: readonly (readonly [string, (raw: string | null) => unknown])[] = [
  ['algorithm choices', parseAlgoChoices],
  ['highest heart rate', parseObservedMaxHr],
  ['coach chips', (raw) => parseStoredChips(raw ?? '')],
  ['alarm plan', parseAlarmPlan],
  ['armed alarm', parseArmedAlarm],
  ['sync log', parseSyncLog],
  ['background sync', parseBackgroundSync],
  ['undone restore', parseUndone],
  ['kept databases', parseKeep],
  ['copy summary', parseCopySummary],
  ['copy reminder', parseReminder],
  ['restored note', parseRestoredNote],
  ['band name', parseBandName],
  ['clock sync', parseClockSync],
  ['band signal', parseSignal],
  ['Health Connect', parseHealthConnectState],
  ['heart rate broadcast', parseHrBroadcast],
  ['live workout', (raw) => parseLiveDraft(raw, 1_800_000_000)],
  ['notifications', parseNotificationState],
  ['battery at sync', parseSyncBattery],
  ['birth date', (raw) => parseBirthDate(raw, '2027-01-01')],
  ['zone floors', parseZoneFloors],
  ['zone mode', parseZoneMode],
  ['raw stream flags', parseFlags],
  ['language', parseLanguage],
  ['data source', parseDataSource],
  ['units', parseUnits],
  ['high frequency sync', parseHighFreqFor],
  ['smart wake log', parseSmartWakeLog],
  ['update state', parseUpdateState],
  ['user data', parseUserData],
  ['widget file', parseWidgetFile],
  ['Strava uploads', parseLedger],
  ['Strava client', parseStoredClient],
  ['Strava tokens', parseStoredTokens],
];

const UNREADABLE = ['', ' ', '{', '{"a":', '[', 'null', 'true', '"text"', '[]', '[null]', '[[]]', '\u0000', 'NaN', 'undefined'];

const WRONG: readonly unknown[] = [null, true, -1, 1.5, 1e308, 'text', '', [], [null], [[]], {}, { a: null }];

function damaged(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  return Object.keys(value).flatMap((key) => [
    ...WRONG.map((wrong) => ({ ...value, [key]: wrong })),
    Object.fromEntries(Object.entries(value).filter(([name]) => name !== key)),
  ]);
}

describe.each(PARSERS)('stored %s', (_name, parse) => {
  it.each(UNREADABLE)('reads %j as nothing stored', (raw) => {
    expect(parse(raw)).toEqual(parse(null));
  });

  it('survives an object it does not know', () => {
    expect(() => parse('{"version":999,"v":999,"data":{"nested":[1,{"x":null}]},"__proto__":{"polluted":true}}')).not.toThrow();
    expect(Object.prototype).not.toHaveProperty('polluted');
  });
});

describe('a record with one damaged field', () => {
  it('keeps the rest of the user data', () => {
    const saved = { ...defaultUserData(), name: 'Test', stepsGoal: 9_000, journal: { '2026-01-01': { alcohol: true } } };
    for (const variant of damaged(saved)) {
      const read = parseUserData(JSON.stringify(variant));
      expect(() => parseUserData(serializeUserData(read))).not.toThrow();
      const kept = [read.name === 'Test', read.stepsGoal === 9_000, read.journal['2026-01-01']?.alcohol === true].filter(Boolean).length;
      expect(kept).toBeGreaterThanOrEqual(2);
    }
  });

  it('never makes another parser throw', () => {
    const shapes: readonly unknown[] = [
      { v: 1, type: 'running', gps: true, startedAt: 1_799_999_000, pausedAt: null, paused: [] },
      { version: 1, readAt: 1, source: 'band', flags: [], config: [], changes: [] },
      { pending: [], inbox: [], sent: [] },
      { export: {}, import: {}, changeTokens: {}, importedExercises: [], menstruationDays: [], lastSync: {}, steps: [] },
      { v: 1, kind: 'values', language: 'en', day: '2026-01-01', syncedAt: 1, readiness: {}, sleep: {}, load: {}, restingHr: {}, hrv: {}, battery: {}, stress: {}, steps: {}, hidden: [] },
      { rssi: -60, at: 1, source: 'pairing' },
      { percent: 50, syncAt: 1 },
      { bpm: 180, activityId: 1, at: 1 },
    ];
    for (const [, parse] of PARSERS) {
      for (const shape of shapes) for (const variant of damaged(shape)) expect(() => parse(JSON.stringify(variant))).not.toThrow();
    }
  });
});

it('tells an unreadable band configuration from a missing one', () => {
  expect(parseBandConfig(null)).toEqual({ status: 'missing' });
  for (const raw of UNREADABLE.filter((text) => text.trim() !== '')) expect(parseBandConfig(raw)).toEqual({ status: 'malformed' });
});
