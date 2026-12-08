import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { createFixtureDays } from '@/data/fixtureSource';
import { parseNotificationState, serializeNotificationState } from '@/data/notificationState';
import {
  decodeHidden,
  defaultStealthMode,
  encodeHidden,
  hiddenMetrics,
  isHidden,
  nativeHiddenMetrics,
  parseNativeStealth,
  parseStealthMode,
  reconcileStealth,
  withMetricHidden,
  withStealthEnabled,
} from '@/data/stealth';
import { defaultUserData, parseUserData, serializeUserData } from '@/data/userData';
import { translate } from '@/i18n';
import { digestFacts, maskDigest, shownGoalFacts } from '@/lib/notificationPlan';
import { alertText } from '@/lib/notificationText';
import { briefLines, briefSummary, morningPlan, morningQuestion } from '@/ui/daily/briefText';

import { FIXTURE_NOW } from './support/appData';

const days = createFixtureDays(FIXTURE_NOW);
const index = days.length - 1;
const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate('en', key, params);

describe('stealth mode settings', () => {
  const off = { enabled: false, hidden: [], changedAt: 0 };

  it('is off with nothing hidden by default and for settings saved before it existed', () => {
    expect(defaultStealthMode()).toEqual(off);
    expect(defaultUserData().stealthMode).toEqual(off);
    expect(parseUserData('{}').stealthMode).toEqual(off);
    expect(parseUserData(JSON.stringify({ widgetValues: false })).stealthMode).toEqual(off);
    expect(parseStealthMode({ enabled: true, hidden: ['load'] })).toEqual({ enabled: true, hidden: ['load'], changedAt: 0 });
  });

  it('keeps only known scores, once each, in a fixed order', () => {
    expect(parseStealthMode({ enabled: true, hidden: ['stress', 'hrv', 'readiness', 'stress', 3], changedAt: 1_000 })).toEqual({ enabled: true, hidden: ['readiness', 'stress'], changedAt: 1_000 });
    expect(parseStealthMode({ enabled: 'yes', hidden: 'readiness', changedAt: -5 })).toEqual(off);
    expect(parseStealthMode({ enabled: false, hidden: [], changedAt: 'soon' })).toEqual(off);
    expect(parseStealthMode(null)).toEqual(off);
    expect(parseStealthMode([true])).toEqual(off);
  });

  it('round-trips through the stored user data', () => {
    const data = { ...defaultUserData(), stealthMode: { enabled: true, hidden: ['load' as const, 'sleepScore' as const], changedAt: 2_000 } };
    expect(parseUserData(serializeUserData(data)).stealthMode).toEqual({ enabled: true, hidden: ['load', 'sleepScore'], changedAt: 2_000 });
  });

  it('hides nothing while off, even with scores picked', () => {
    const mode = { enabled: false, hidden: ['readiness' as const], changedAt: 0 };
    expect(hiddenMetrics(mode)).toEqual([]);
    expect(isHidden(mode, 'readiness')).toBe(false);
    expect(isHidden({ ...mode, enabled: true }, 'readiness')).toBe(true);
    expect(isHidden({ ...mode, enabled: true }, 'load')).toBe(false);
  });

  it('hides every score when turned on with nothing picked, keeps the picks when turned off and stamps each change', () => {
    const on = withStealthEnabled(defaultStealthMode(), true, 100);
    expect(on).toEqual({ enabled: true, hidden: ['readiness', 'load', 'sleepScore', 'stress'], changedAt: 100 });
    const fewer = withMetricHidden(on, 'load', false, 200);
    expect(fewer).toEqual({ enabled: true, hidden: ['readiness', 'sleepScore', 'stress'], changedAt: 200 });
    const turnedOff = withStealthEnabled(fewer, false, 300);
    expect(turnedOff).toEqual({ enabled: false, hidden: ['readiness', 'sleepScore', 'stress'], changedAt: 300 });
    expect(withStealthEnabled(turnedOff, true, 400).hidden).toEqual(['readiness', 'sleepScore', 'stress']);
    expect(withMetricHidden(turnedOff, 'load', true, 500).hidden).toEqual(['readiness', 'load', 'sleepScore', 'stress']);
    expect(withMetricHidden(turnedOff, 'load', true, 500).enabled).toBe(false);
  });
});

describe('stealth mode from the quick settings tile and the icon shortcut', () => {
  const app = { enabled: false, hidden: ['readiness' as const], changedAt: 1_000 };

  it('reads only well-formed native state', () => {
    expect(parseNativeStealth({ enabled: true, changedAt: 5, hidden: 'load' })).toEqual({ enabled: true, changedAt: 5, hidden: 'load' });
    expect(parseNativeStealth(null)).toBeNull();
    expect(parseNativeStealth({ enabled: 'yes', changedAt: 5, hidden: '' })).toBeNull();
    expect(parseNativeStealth({ enabled: true, changedAt: Number.NaN, hidden: '' })).toBeNull();
    expect(parseNativeStealth({ enabled: true, changedAt: -1, hidden: '' })).toBeNull();
    expect(parseNativeStealth({ enabled: true, changedAt: 5 })).toBeNull();
  });

  it('encodes the picked scores for the native side and ignores anything unknown on the way back', () => {
    expect(encodeHidden(['stress', 'readiness'])).toBe('readiness,stress');
    expect(decodeHidden('stress,hrv,,readiness')).toEqual(['readiness', 'stress']);
    expect(decodeHidden('')).toEqual([]);
    expect(encodeHidden([])).toBe('none');
    expect(decodeHidden(encodeHidden([]))).toEqual([]);
  });

  it('copies the app state to the native side the first time', () => {
    expect(reconcileStealth(app, null)).toEqual({ app: null, native: { enabled: false, changedAt: 1_000, hidden: 'readiness' } });
  });

  it('does nothing when both sides agree', () => {
    expect(reconcileStealth(app, { enabled: false, changedAt: 1_000, hidden: 'readiness' })).toEqual({ app: null, native: null });
  });

  it('takes a newer flip from the tile and keeps the picked scores', () => {
    const result = reconcileStealth(app, { enabled: true, changedAt: 2_000, hidden: 'readiness' });
    expect(result).toEqual({ app: { enabled: true, hidden: ['readiness'], changedAt: 2_000 }, native: null });
  });

  it('picks every score when the tile turns it on with nothing picked, and tells the native side', () => {
    const empty = { enabled: false, hidden: [], changedAt: 1_000 };
    const result = reconcileStealth(empty, { enabled: true, changedAt: 2_000, hidden: '' });
    expect(result.app).toEqual({ enabled: true, hidden: ['readiness', 'load', 'sleepScore', 'stress'], changedAt: 2_000 });
    expect(result.native).toEqual({ enabled: true, changedAt: 2_000, hidden: 'readiness,load,sleepScore,stress' });
  });

  it('pushes a newer change made in the app', () => {
    const newer = { enabled: true, hidden: ['load' as const], changedAt: 3_000 };
    expect(reconcileStealth(newer, { enabled: false, changedAt: 2_000, hidden: 'readiness' })).toEqual({ app: null, native: { enabled: true, changedAt: 3_000, hidden: 'load' } });
  });

  it('lets a widget hide scores when the tile turned stealth on before the app ran', () => {
    expect(nativeHiddenMetrics(null)).toEqual([]);
    expect(nativeHiddenMetrics({ enabled: false, changedAt: 1, hidden: 'load' })).toEqual([]);
    expect(nativeHiddenMetrics({ enabled: true, changedAt: 1, hidden: 'load' })).toEqual(['load']);
    expect(nativeHiddenMetrics({ enabled: true, changedAt: 1, hidden: '' })).toEqual(['readiness', 'load', 'sleepScore', 'stress']);
    expect(nativeHiddenMetrics({ enabled: true, changedAt: 1, hidden: encodeHidden([]) })).toEqual([]);
    const unticked = withMetricHidden(withStealthEnabled(defaultStealthMode(), true, 1), 'readiness', false, 2);
    const lastOff = (['load', 'sleepScore', 'stress'] as const).reduce((mode, metric) => withMetricHidden(mode, metric, false, 3), unticked);
    const pushed = reconcileStealth(lastOff, null).native;
    expect(lastOff).toMatchObject({ enabled: true, hidden: [] });
    expect(nativeHiddenMetrics(pushed)).toEqual(hiddenMetrics(lastOff));
  });
});

describe('stealth mode pauses score notifications', () => {
  const facts = [
    { goal: 'load' as const, week: '2026-01-05', count: 3, target: 3, scoreMin: null },
    { goal: 'sleep' as const, week: '2026-01-05', count: 5, target: 5, scoreMin: 70 },
    { goal: 'strength' as const, week: '2026-01-05', count: 2, target: 2, scoreMin: null },
  ];

  it('holds goal alerts about a hidden score and keeps the others', () => {
    expect(shownGoalFacts(facts, [])).toEqual(facts);
    expect(shownGoalFacts(facts, ['load']).map((fact) => fact.goal)).toEqual(['sleep', 'strength']);
    expect(shownGoalFacts(facts, ['sleepScore', 'load', 'readiness']).map((fact) => fact.goal)).toEqual(['strength']);
  });
});

describe('stealth mode in the morning digest', () => {
  const now = new Date(FIXTURE_NOW.getTime() + 86_400_000);
  const day = days[index]?.day ?? '';

  it('leaves out hidden scores and says why instead of claiming there is no data', () => {
    const shown = digestFacts(days, now)(day);
    const masked = digestFacts(days, now, null, ['readiness', 'sleepScore', 'load'])(day);
    if (shown === null || masked === null) throw new Error('expected digest facts');
    expect(shown.hidden).toBeUndefined();
    expect(masked).toEqual({ readiness: null, sleepScore: null, load: null, hidden: true });
    const text = alertText('en', { kind: 'digest', day, ...masked });
    expect(text.body).toBe('Your scores are hidden. Open OpenHoop to see your day.');
    expect(alertText('nl', { kind: 'digest', day, ...masked }).body).toBe('Je scores zijn verborgen. Open OpenHoop om je dag te zien.');
  });

  it('keeps the scores that are not hidden', () => {
    const shown = digestFacts(days, now)(day);
    const masked = digestFacts(days, now, null, ['load'])(day);
    if (shown === null || masked === null) throw new Error('expected digest facts');
    expect(masked).toEqual({ readiness: shown.readiness, sleepScore: shown.sleepScore, load: null, hidden: true });
    expect(digestFacts(days, now, null, ['stress'])(day)).toEqual(shown);
  });

  it('masks a digest that already reached the inbox before stealth was turned on', () => {
    const past = { kind: 'digest' as const, day, readiness: 71, sleepScore: 82, load: 40 };
    expect(maskDigest(past, [])).toEqual(past);
    expect(maskDigest(past, ['stress'])).toEqual(past);
    expect(maskDigest(past, ['readiness'])).toEqual({ ...past, readiness: null, hidden: true });
    expect(alertText('en', maskDigest(past, ['readiness', 'sleepScore', 'load'])).body).toBe('Your scores are hidden. Open OpenHoop to see your day.');
    const other = { kind: 'syncFailed' as const };
    expect(maskDigest(other, ['readiness'])).toBe(other);
  });

  it('keeps the hidden mark on a planned digest after a restart', () => {
    const alert = { kind: 'digest' as const, id: `digest:${day}`, at: 1_800_000_000_000, day, readiness: null, sleepScore: null, load: null, hidden: true as const };
    const state = parseNotificationState(serializeNotificationState({ pending: [alert], sent: [], inbox: [] }));
    expect(state.pending).toEqual([alert]);
    const plain = { ...alert, hidden: undefined };
    expect(parseNotificationState(serializeNotificationState({ pending: [plain], sent: [], inbox: [] })).pending[0]).not.toHaveProperty('hidden');
  });
});

describe('stealth mode in the brief', () => {
  it('swaps the readiness line for a calm one and keeps the rest', () => {
    const plain = briefLines(t, 'en', days, index);
    const masked = briefLines(t, 'en', days, index, { kind: 'none' }, ['readiness']);
    expect(masked.find((line) => line.id === 'readiness')?.text).toBe('Your Readiness is hidden, so go by how you feel.');
    expect(masked.filter((line) => line.id !== 'readiness')).toEqual(plain.filter((line) => line.id !== 'readiness'));
    expect(masked.map((line) => line.text).join(' ')).not.toMatch(/Readiness (is )?(high|medium|low|\d)/i);
  });

  it('titles the plan without the readiness band', () => {
    const plan = morningPlan(t, 'en', days, index, NO_FEELING_LOGS, null, false, { kind: 'none' }, ['readiness']);
    expect(plan[0]?.title).toBe('Go by how you feel');
    expect(plan[0]?.reason).toContain('Your Readiness is hidden');
  });

  it('opens the teaser with the calm line and asks a neutral question', () => {
    expect(briefSummary(t, 'en', days, index, NO_FEELING_LOGS, false, ['readiness'])[0]).toBe('Your Readiness is hidden, so go by how you feel.');
    expect(morningQuestion(t, days, index, ['readiness'])).not.toBe(t('brief.ask.readinessLow'));
  });
});
