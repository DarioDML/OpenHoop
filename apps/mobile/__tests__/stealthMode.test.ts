import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { createFixtureDays } from '@/data/fixtureSource';
import { parseNotificationState, serializeNotificationState } from '@/data/notificationState';
import { defaultStealthMode, hiddenMetrics, isHidden, parseStealthMode, withMetricHidden, withStealthEnabled } from '@/data/stealth';
import { defaultUserData, parseUserData, serializeUserData } from '@/data/userData';
import { translate } from '@/i18n';
import { digestFacts, maskDigest } from '@/lib/notificationPlan';
import { alertText } from '@/lib/notificationText';
import { briefLines, briefSummary, morningPlan, morningQuestion } from '@/ui/daily/briefText';

import { FIXTURE_NOW } from './support/appData';

const days = createFixtureDays(FIXTURE_NOW);
const index = days.length - 1;
const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate('en', key, params);

describe('stealth mode settings', () => {
  it('is off with nothing hidden by default and for settings saved before it existed', () => {
    expect(defaultStealthMode()).toEqual({ enabled: false, hidden: [] });
    expect(defaultUserData().stealthMode).toEqual({ enabled: false, hidden: [] });
    expect(parseUserData('{}').stealthMode).toEqual({ enabled: false, hidden: [] });
    expect(parseUserData(JSON.stringify({ widgetValues: false })).stealthMode).toEqual({ enabled: false, hidden: [] });
  });

  it('keeps only known scores, once each, in a fixed order', () => {
    expect(parseStealthMode({ enabled: true, hidden: ['stress', 'hrv', 'readiness', 'stress', 3] })).toEqual({ enabled: true, hidden: ['readiness', 'stress'] });
    expect(parseStealthMode({ enabled: 'yes', hidden: 'readiness' })).toEqual({ enabled: false, hidden: [] });
    expect(parseStealthMode(null)).toEqual({ enabled: false, hidden: [] });
    expect(parseStealthMode([true])).toEqual({ enabled: false, hidden: [] });
  });

  it('round-trips through the stored user data', () => {
    const data = { ...defaultUserData(), stealthMode: { enabled: true, hidden: ['load' as const, 'sleepScore' as const] } };
    expect(parseUserData(serializeUserData(data)).stealthMode).toEqual({ enabled: true, hidden: ['load', 'sleepScore'] });
  });

  it('hides nothing while off, even with scores picked', () => {
    const mode = { enabled: false, hidden: ['readiness' as const] };
    expect(hiddenMetrics(mode)).toEqual([]);
    expect(isHidden(mode, 'readiness')).toBe(false);
    expect(isHidden({ ...mode, enabled: true }, 'readiness')).toBe(true);
    expect(isHidden({ ...mode, enabled: true }, 'load')).toBe(false);
  });

  it('hides every score when turned on with nothing picked, and keeps the picks when turned off', () => {
    const on = withStealthEnabled(defaultStealthMode(), true);
    expect(on).toEqual({ enabled: true, hidden: ['readiness', 'load', 'sleepScore', 'stress'] });
    const fewer = withMetricHidden(on, 'load', false);
    expect(fewer.hidden).toEqual(['readiness', 'sleepScore', 'stress']);
    const off = withStealthEnabled(fewer, false);
    expect(off).toEqual({ enabled: false, hidden: ['readiness', 'sleepScore', 'stress'] });
    expect(withStealthEnabled(off, true).hidden).toEqual(['readiness', 'sleepScore', 'stress']);
    expect(withMetricHidden(off, 'load', true).hidden).toEqual(['readiness', 'load', 'sleepScore', 'stress']);
    expect(withMetricHidden(off, 'load', true).enabled).toBe(false);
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
