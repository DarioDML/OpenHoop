import { existsSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve, sep } from 'path';

import { createFixtureDays } from '@/data/fixtureSource';
import { buildWidgetFile, iconSvg, parseWidgetFile, ringSvg, serializeWidgetFile, widgetView, withStealthMask, type WidgetFile, type WidgetValues } from '@/lib/widgetSnapshot';

import { FIXTURE_NOW } from './support/appData';

const days = createFixtureDays(FIXTURE_NOW);
const latest = days[days.length - 1];
const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);

function values(overrides: Partial<WidgetValues> = {}): WidgetValues {
  return {
    v: 1,
    kind: 'values',
    language: 'en',
    day: '2026-11-25',
    syncedAt: NOW_S - 2 * 3_600,
    readiness: { value: 72, reason: null },
    calibrating: false,
    nightsLeft: null,
    sleep: { value: 81, reason: null },
    load: { value: 12.4, reason: null },
    restingHr: { value: 52, reason: null },
    hrv: { value: 64, reason: null },
    loadTarget: null,
    ...overrides,
  };
}

describe('buildWidgetFile', () => {
  it('keeps only the displayed values of the latest day', () => {
    if (!latest) throw new Error('fixture has no days');
    const file = buildWidgetFile({ enabled: true, day: latest, syncedAt: NOW_S, language: 'nl', readinessNightsLeft: null });
    if (file.kind !== 'values') throw new Error('expected values');
    expect(Object.keys(file).sort()).toEqual(['battery', 'calibrating', 'day', 'hidden', 'hrv', 'kind', 'language', 'load', 'loadTarget', 'nightsLeft', 'readiness', 'restingHr', 'sleep', 'steps', 'stress', 'syncedAt', 'v']);
    expect(file.day).toBe(latest.day);
    expect(file.readiness.value).toBe(latest.readiness.value === null ? null : Math.round(latest.readiness.value));
    expect(file.language).toBe('nl');
    const text = serializeWidgetFile(file);
    expect(text).not.toContain('samples');
    expect(text).not.toContain('periods');
    expect(text).not.toContain('deviceId');
  });

  it('stores a reason instead of a value and maps unknown reasons', () => {
    if (!latest) throw new Error('fixture has no days');
    const day = { ...latest, readiness: { ...latest.readiness, value: null, reason: 'needs-history' }, load: { ...latest.load, value: null, reason: 'something-new' } };
    const file = buildWidgetFile({ enabled: true, day, syncedAt: null, language: 'en', readinessNightsLeft: null });
    if (file.kind !== 'values') throw new Error('expected values');
    expect(file.readiness).toEqual({ value: null, reason: 'needs-history' });
    expect(file.load).toEqual({ value: null, reason: 'unknown' });
  });

  it('stores no values when turned off or when there is no day', () => {
    expect(buildWidgetFile({ enabled: false, day: latest, syncedAt: NOW_S, language: 'en', readinessNightsLeft: null })).toEqual({ v: 1, kind: 'off', language: 'en' });
    expect(buildWidgetFile({ enabled: true, day: undefined, syncedAt: NOW_S, language: 'nl', readinessNightsLeft: null })).toEqual({ v: 1, kind: 'empty', language: 'nl' });
  });
});

describe('parseWidgetFile', () => {
  it('round-trips every kind', () => {
    const files: WidgetFile[] = [values(), values({ readiness: { value: null, reason: 'no-sleep' }, syncedAt: null }), { v: 1, kind: 'off', language: 'nl' }, { v: 1, kind: 'empty', language: 'en' }];
    for (const file of files) expect(parseWidgetFile(serializeWidgetFile(file))).toEqual(file);
  });

  it('rejects anything malformed', () => {
    expect(parseWidgetFile(null)).toBeNull();
    expect(parseWidgetFile('not json')).toBeNull();
    expect(parseWidgetFile(JSON.stringify({ ...values(), v: 2 }))).toBeNull();
    expect(parseWidgetFile(JSON.stringify({ ...values(), language: 'de' }))).toBeNull();
    expect(parseWidgetFile(JSON.stringify({ ...values(), day: '25-11-2026' }))).toBeNull();
    expect(parseWidgetFile(JSON.stringify({ ...values(), readiness: { value: 250, reason: null } }))).toBeNull();
    expect(parseWidgetFile(JSON.stringify({ ...values(), hrv: { value: null, reason: 'made-up' } }))).toBeNull();
    expect(parseWidgetFile(JSON.stringify({ ...values(), load: { value: 5, reason: 'no-data' } }))).toBeNull();
    expect(parseWidgetFile(JSON.stringify({ ...values(), calibrating: 'yes' }))).toBeNull();
  });
});

describe('widgetView', () => {
  const context = { nowS: NOW_S, today: '2026-11-25', fallbackLanguage: 'en' as const };

  it('formats values in the stored language', () => {
    const view = widgetView(values({ language: 'nl' }), context);
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.scores.map((line) => [line.label, line.value])).toEqual([
      ['Paraatheid', '72%'],
      ['Slaapscore', '81%'],
      ['Belasting', '59'],
    ]);
    expect(view.vitals.map((line) => line.value)).toEqual(['52 bpm', '64 ms']);
    expect(view.scores[0].tone).toBe('readinessHigh');
    expect(view.age).toBe('Gesynchroniseerd 2 u geleden');
    expect(view.stale).toBe(false);
  });

  it('shows the reason when a value is missing', () => {
    const view = widgetView(values({ sleep: { value: null, reason: 'no-sleep' }, hrv: { value: null, reason: 'low-coverage' } }), context);
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.scores[1]).toMatchObject({ value: '–', note: 'No sleep recorded', tone: 'muted' });
    expect(view.vitals[1]).toMatchObject({ value: '–', note: 'Not enough readings' });
  });

  it('hides a calibrating readiness and keeps it neutral', () => {
    const view = widgetView(values({ calibrating: true }), context);
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.scores[0]).toMatchObject({ value: '–', note: 'Needs more nights first', tone: 'muted' });
  });

  it('marks old snapshots with their day and age', () => {
    const view = widgetView(values({ day: '2026-11-23', syncedAt: NOW_S - 2 * 86_400 }), context);
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.age).toBe('From 11/23 · Synced 2 d ago');
    expect(view.stale).toBe(true);
    const neverSynced = widgetView(values({ syncedAt: null }), context);
    expect(neverSynced.kind === 'values' && neverSynced.stale).toBe(true);
  });

  it('shows a message without values when off, empty or missing', () => {
    expect(widgetView({ v: 1, kind: 'off', language: 'en' }, context)).toMatchObject({ kind: 'message', title: 'Values are off' });
    expect(widgetView({ v: 1, kind: 'empty', language: 'nl' }, context)).toMatchObject({ kind: 'message', title: 'Nog geen data' });
    expect(widgetView(null, { ...context, fallbackLanguage: 'nl' })).toMatchObject({ kind: 'message', title: 'Nog geen scores' });
  });
});

describe('widget extras', () => {
  const context = { nowS: NOW_S, today: '2026-11-25', fallbackLanguage: 'en' as const };

  it('keeps a valid load target and rejects a broken one', () => {
    if (!latest) throw new Error('fixture has no days');
    const file = buildWidgetFile({ enabled: true, day: latest, syncedAt: NOW_S, language: 'en', readinessNightsLeft: null, loadTarget: { low: 7.64, high: 15.61 } });
    if (file.kind !== 'values') throw new Error('expected values');
    expect(file.loadTarget).toEqual({ low: 7.64, high: 15.61 });
    expect(parseWidgetFile(serializeWidgetFile(file))).toEqual(file);
    expect(parseWidgetFile(JSON.stringify({ ...values(), loadTarget: { low: 9, high: 3 } }))).toBeNull();
    const { loadTarget: _dropped, ...older } = values();
    expect(parseWidgetFile(JSON.stringify(older))).toEqual(values());
  });

  it('writes a headline, a load line and ring fractions', () => {
    const view = widgetView(values({ loadTarget: { low: 7.6, high: 15.6 } }), context);
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.headline).toBe('Ready for more');
    expect(view.loadLine).toBe('Load 59 of 36–74');
    expect(view.scores.map((line) => line.fraction)).toEqual([0.72, 0.81, 12.4 / 21]);
    const calibrating = widgetView(values({ calibrating: true }), context);
    if (calibrating.kind !== 'values') throw new Error('expected values');
    expect(calibrating.headline).toBe('No readiness yet');
    expect(calibrating.loadLine).toBe('Load 59');
    expect(calibrating.scores[0].fraction).toBeNull();
  });

  it('draws a ring as SVG with an arc only when there is a value', () => {
    expect(ringSvg(0.5, '#FF0000', '#333333')).toContain('stroke-dasharray');
    expect(ringSvg(null, '#FF0000', '#333333')).not.toContain('stroke-dasharray');
    expect(ringSvg(2, '#FF0000', '#333333')).toContain(`stroke-dasharray="${(2 * Math.PI * 29).toFixed(2)} `);
  });
});

describe('battery, stress and steps widgets', () => {
  const context = { nowS: NOW_S, today: '2026-11-25', fallbackLanguage: 'en' as const };

  it('stores the band battery, the latest stress and the steps of the day', () => {
    if (!latest) throw new Error('fixture has no days');
    const day = { ...latest, steps: 8_000.4, cadence: { algo: 'test', briskMin: 30, vigorousMin: 5, measuredMin: 600 } };
    const file = buildWidgetFile({ enabled: true, day, syncedAt: NOW_S, language: 'en', readinessNightsLeft: null, battery: { percent: 60.4, charging: false, packPercent: 80 } });
    if (file.kind !== 'values') throw new Error('expected values');
    expect(file.battery).toEqual({ percent: 60, charging: false, packPercent: 80 });
    expect(file.steps).toEqual({ total: 8_000, briskMinutes: 30 });
    expect(file.stress?.highMinutes).toBeGreaterThanOrEqual(0);
    expect(file.hidden).toEqual([]);
    expect(parseWidgetFile(serializeWidgetFile(file))).toEqual(file);
  });

  it('stores no battery when the band was never read and drops broken numbers', () => {
    if (!latest) throw new Error('fixture has no days');
    const none = buildWidgetFile({ enabled: true, day: latest, syncedAt: NOW_S, language: 'en', readinessNightsLeft: null });
    expect(none.kind === 'values' && none.battery).toEqual({ percent: null, charging: false, packPercent: null });
    const broken = buildWidgetFile({ enabled: true, day: { ...latest, steps: -5 }, syncedAt: NOW_S, language: 'en', readinessNightsLeft: null, battery: { percent: 250, charging: true, packPercent: Number.NaN } });
    if (broken.kind !== 'values') throw new Error('expected values');
    expect(broken.battery).toEqual({ percent: null, charging: true, packPercent: null });
    expect(broken.steps?.total).toBeNull();
  });

  it('shows each value with its foot line and tone, as the design draws them', () => {
    const view = widgetView(
      values({
        battery: { percent: 10, charging: false, packPercent: 70 },
        stress: { latestScore: 2.4, level: 'high', highMinutes: 25 },
        steps: { total: 12_000, briskMinutes: 40 },
      }),
      context,
    );
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.battery).toMatchObject({ label: 'Band', value: '10%', tone: 'warning', charging: false, foot: { before: 'Pack', strong: '70%', after: '', clock: false } });
    expect(view.stress).toMatchObject({ label: 'Stress', value: '2.4', tone: 'text', level: { text: 'High', tone: 'negative' }, foot: { strong: '25 min', after: 'high today' } });
    expect(view.steps).toMatchObject({ label: 'Steps', value: '12000', tone: 'text', foot: { strong: '40 min', after: 'brisk' } });
    expect(view.battery.a11y).toBe('Band 10%. Pack 70%');
    const charging = widgetView(values({ battery: { percent: 10, charging: true, packPercent: null }, stress: { latestScore: 0.4, level: 'low', highMinutes: 0 } }), context);
    if (charging.kind !== 'values') throw new Error('expected values');
    expect(charging.battery).toMatchObject({ charging: true, tone: 'text', foot: { before: 'Charging' } });
    expect(charging.stress).toMatchObject({ level: { text: 'Low', tone: 'positive' }, foot: { strong: '0 min' } });
  });

  it('greys the number and says how old it is once the last sync is more than two hours back', () => {
    const old = values({
      syncedAt: NOW_S - 5 * 3_600,
      battery: { percent: 64, charging: true, packPercent: 80 },
      stress: { latestScore: 1.6, level: 'medium', highMinutes: 38, latestAt: NOW_S - 5 * 3_600, tzOffsetS: 0 },
      steps: { total: 8_000, briskMinutes: 24 },
    });
    const view = widgetView(old, context);
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.battery).toMatchObject({ value: '64%', tone: 'muted', foot: { before: 'Synced 5 h ago', clock: true } });
    expect(view.steps).toMatchObject({ value: '8000', tone: 'muted', foot: { before: 'Synced 5 h ago', clock: true } });
    expect(view.stress.tone).toBe('muted');
    expect(view.stress.level).toEqual({ text: 'Medium', tone: 'muted' });
    expect(view.stress.foot.before).toMatch(/^From \d\d:\d\d$/);
    expect(view.stress.foot.clock).toBe(true);
  });

  it('writes Dutch numbers and words', () => {
    const view = widgetView(values({ language: 'nl', stress: { latestScore: 1.5, level: 'medium', highMinutes: 5 }, steps: { total: 12_000, briskMinutes: null } }), context);
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.stress).toMatchObject({ label: 'Stress', value: '1,5', level: { text: 'Gemiddeld' }, foot: { strong: '5 min', after: 'hoog vandaag' } });
    expect(view.steps).toMatchObject({ label: 'Stappen', value: '12000', foot: { before: 'Nog geen stevige minuten' } });
  });

  it('still reads and draws a snapshot written before these widgets existed', () => {
    const older = values();
    const parsed = parseWidgetFile(JSON.stringify(older));
    expect(parsed).toEqual(older);
    const view = widgetView(parsed, context);
    if (view.kind !== 'values') throw new Error('expected values');
    for (const item of [view.battery, view.stress, view.steps]) expect(item).toMatchObject({ value: '–', tone: 'muted', foot: { before: 'No data' } });
    expect(view.scores[0].value).toBe('72%');
  });

  it('keeps the stress time only when it is whole and plausible', () => {
    const good = parseWidgetFile(JSON.stringify(values({ stress: { latestScore: 1, level: 'medium', highMinutes: 0, latestAt: NOW_S, tzOffsetS: 3_600 } })));
    expect(good?.kind === 'values' && good.stress).toEqual({ latestScore: 1, level: 'medium', highMinutes: 0, latestAt: NOW_S, tzOffsetS: 3_600 });
    const bad = parseWidgetFile(JSON.stringify(values({ stress: { latestScore: 1, level: 'medium', highMinutes: 0, latestAt: NOW_S, tzOffsetS: 99 * 3_600 } })));
    expect(bad?.kind === 'values' && bad.stress).toEqual({ latestScore: 1, level: 'medium', highMinutes: 0 });
  });

  it('draws the band, stress and steps icons as plain stroke pictures', () => {
    const svg = iconSvg('bolt', '#BDF3E3', 18, 2.2);
    expect(svg).toContain('stroke="#BDF3E3"');
    expect(svg).toContain('width="18"');
    expect(svg).toContain('stroke-width="2.2"');
  });

  it('ignores a broken new field instead of dropping the whole snapshot', () => {
    const raw = JSON.stringify({ ...values(), battery: { percent: 'full' }, stress: { latestScore: 9, level: 'high', highMinutes: 1 }, steps: { total: 1.5 }, hidden: ['load', 'hrv'] });
    const parsed = parseWidgetFile(raw);
    expect(parsed).toEqual({ ...values(), hidden: ['load'] });
  });
});

describe('stealth mode on widgets', () => {
  const context = { nowS: NOW_S, today: '2026-11-25', fallbackLanguage: 'en' as const };

  it('never writes a hidden score to the widget copy', () => {
    if (!latest) throw new Error('fixture has no days');
    const file = buildWidgetFile({
      enabled: true,
      day: latest,
      syncedAt: NOW_S,
      language: 'en',
      readinessNightsLeft: null,
      loadTarget: { low: 8, high: 12 },
      hidden: ['readiness', 'sleepScore', 'load', 'stress'],
    });
    if (file.kind !== 'values') throw new Error('expected values');
    expect(file.readiness).toEqual({ value: null, reason: 'hidden' });
    expect(file.sleep).toEqual({ value: null, reason: 'hidden' });
    expect(file.load).toEqual({ value: null, reason: 'hidden' });
    expect(file.loadTarget).toBeNull();
    expect(file.stress).toEqual({ latestScore: null, level: null, highMinutes: 0 });
    expect(file.hidden).toEqual(['readiness', 'load', 'sleepScore', 'stress']);
    expect(file.hrv).toEqual({ value: latest.hrv.value === null ? null : Math.round(latest.hrv.value), reason: latest.hrv.value === null ? expect.any(String) : null });
    expect(parseWidgetFile(serializeWidgetFile(file))).toEqual(file);
  });

  it('draws a calm hidden state instead of a number or a reason', () => {
    const view = widgetView(
      values({
        readiness: { value: null, reason: 'hidden' },
        load: { value: null, reason: 'hidden' },
        calibrating: true,
        nightsLeft: 2,
        stress: { latestScore: null, level: null, highMinutes: 0 },
        hidden: ['readiness', 'load', 'stress'],
      }),
      context,
    );
    if (view.kind !== 'values') throw new Error('expected values');
    expect(view.scores[0]).toMatchObject({ value: '–', note: 'Hidden', tone: 'muted', fraction: null });
    expect(view.scores[1]).toMatchObject({ value: '81%' });
    expect(view.scores[2]).toMatchObject({ value: '–', note: 'Hidden' });
    expect(view.stress).toMatchObject({ value: 'Hidden', hidden: true, foot: { before: 'Stealth mode' }, a11y: 'Stress: hidden in stealth mode' });
    expect(view.headline).toBe('Scores hidden');
    expect(view.loadLine).toBe('Load Hidden');
    const nl = widgetView(values({ language: 'nl', readiness: { value: null, reason: 'hidden' }, hidden: ['readiness'] }), context);
    expect(nl.kind === 'values' && nl.scores[0].note).toBe('Verborgen');
  });

  it('masks a stored file again when stealth mode was switched on outside the app', () => {
    const file = values({ stress: { latestScore: 1.2, level: 'medium', highMinutes: 4 }, loadTarget: { low: 8, high: 12 } });
    expect(withStealthMask(file, [])).toBe(file);
    expect(withStealthMask(null, ['readiness'])).toBeNull();
    const masked = withStealthMask(file, ['readiness', 'load', 'stress']);
    if (masked === null || masked.kind !== 'values') throw new Error('expected values');
    expect(masked.readiness).toEqual({ value: null, reason: 'hidden' });
    expect(masked.load).toEqual({ value: null, reason: 'hidden' });
    expect(masked.sleep).toEqual(file.sleep);
    expect(masked.loadTarget).toBeNull();
    expect(masked.stress).toEqual({ latestScore: null, level: null, highMinutes: 0 });
    expect(masked.hidden).toEqual(['readiness', 'load', 'stress']);
    expect(masked.restingHr).toEqual(file.restingHr);
    const off = { v: 1 as const, kind: 'off' as const, language: 'en' as const };
    expect(withStealthMask(off, ['readiness'])).toBe(off);
  });

  it('keeps the values-off switch above stealth mode', () => {
    expect(buildWidgetFile({ enabled: false, day: latest, syncedAt: NOW_S, language: 'en', readinessNightsLeft: null, hidden: ['readiness'] })).toEqual({ v: 1, kind: 'off', language: 'en' });
  });
});

const SRC = resolve(__dirname, '../src');

function resolveLocal(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
  if (base === null) return null;
  return ['.ts', '.tsx', '/index.ts', '/index.tsx', ''].map((ext) => `${base}${ext}`).find((file) => existsSync(file) && /\.tsx?$/.test(file)) ?? null;
}

function runtimeFiles(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined || seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      const local = match[1] === undefined ? null : resolveLocal(file, match[1]);
      if (local !== null) queue.push(local);
    }
  }
  return new Set([...seen].map((file) => relative(SRC, file).split(sep).join('/')));
}

it('gives the headless widget task the term names without the full term registry', () => {
  const files = runtimeFiles(join(SRC, 'widgets/taskHandler.ts'));
  expect(files).toContain('lib/widgetSnapshot.ts');
  expect(files).toContain('data/termNames.ts');
  expect(files).not.toContain('data/terms.ts');
});
