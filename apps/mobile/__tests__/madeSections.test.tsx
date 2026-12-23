import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Pressable } from 'react-native';

import { mainNightSpan } from '@/data/dailyDerived';
import { createFixtureDays, createFixtureSettings } from '@/data/fixtureSource';
import type { TermId } from '@/data/terms';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { recordedShare } from '@/ui/explain/MadeSections';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const base = createFixtureDays(FIXTURE_NOW);
const last = base.length - 1;

function lastDay(): DayRecord {
  const day = base[last];
  if (day === undefined) throw new Error('no fixture days');
  return day;
}

/** The night with only its first half recorded. */
function halfRecorded(day: DayRecord): DayRecord {
  const span = mainNightSpan(day);
  if (span === null) throw new Error('no night');
  const mid = Math.round((span.onset + span.offset) / 2);
  return { ...day, sleep: { ...day.sleep, stateRuns: [[span.onset, mid, 1]] } };
}

function Open({ term }: { term: TermId }) {
  const explain = useExplain();
  return <Pressable testID="open" onPress={() => explain.detail({ term, index: last, shown: null })} />;
}

async function sheet(term: TermId, days: DayRecord[], units: 'metric' | 'imperial' = 'metric'): Promise<void> {
  await render(withAppData(<Open term={term} />, 'en', { days, settings: { ...createFixtureSettings('en', FIXTURE_NOW), units } }, NOW_S));
  await fireEvent.press(screen.getByTestId('open'));
}

describe('what the band measured, per calculation', () => {
  it('counts recorded time against time in bed', () => {
    expect(recordedShare(halfRecorded(lastDay()))).toBeCloseTo(0.5, 2);
    expect(recordedShare({ ...lastDay(), sleep: { ...lastDay().sleep, stateRuns: undefined } })).toBeNull();
  });

  it('gives the Sleep score the recorded time in bed, never its constant coverage', async () => {
    await sheet('sleepScore', [...base.slice(0, last), halfRecorded(lastDay())]);
    expect(screen.getByTestId('made-measured')).toHaveTextContent(/measuredThe band recorded 50% of your time in bed\.$/);
    expect(screen.getByTestId('certain-night')).toHaveTextContent(/The band recorded only 50% of your time in bed, so read it with care\.$/);
    expect(screen.getByTestId('about-sheet')).not.toHaveTextContent(/100%/);
  });

  it('gives Readiness the same recorded time and no coverage of its own', async () => {
    await sheet('readiness', [...base.slice(0, last), halfRecorded(lastDay())]);
    expect(screen.getByTestId('made-measured')).toHaveTextContent(/measuredThe band recorded 50% of your time in bed\.$/);
  });

  it('says what HRV coverage counts: usable 5-minute stretches', async () => {
    const day = { ...halfRecorded(lastDay()), hrv: { ...lastDay().hrv, value: 50, reason: null, coverage: 0.4 } };
    await sheet('hrv', [...base.slice(0, last), day]);
    expect(screen.getByTestId('made-measured')).toHaveTextContent(/The band recorded 50% of your time in bed\. Usable 5-minute stretches covered 40% of the night\.$/);
  });
});

describe('how certain the breathing rate is', () => {
  const withShare = (value: number | null): DayRecord[] => [...base.slice(0, last), { ...lastDay(), respiratoryClearShare: { value, reason: value === null ? 'low-coverage' : null, coverage: 0.9, algo: ALGO.respiratory } }];

  it('says in how many minutes breathing showed clearly', async () => {
    await sheet('respiratoryRate', withShare(0.2));
    expect(screen.getByTestId('certain-breathing')).toHaveTextContent(/Your breathing showed clearly in 20% of the minutes\..*about 9 in 10 of those at 20% or more/);
  });

  it('says so when it hardly showed', async () => {
    await sheet('respiratoryRate', withShare(0.19));
    expect(screen.getByTestId('certain-breathing')).toHaveTextContent(/clearly in only 19% of the minutes\..*only 5 to 7 in 10 of those below 20%/);
  });

  it('judges the rounded share it prints', async () => {
    await sheet('respiratoryRate', withShare(0.196));
    expect(screen.getByTestId('certain-breathing')).toHaveTextContent(/clearly in 20% of the minutes\..*20% or more/);
  });

  it('gives no test result for the other calculation, which was not tested', async () => {
    const [day] = withShare(0.7).slice(-1);
    if (day === undefined) throw new Error('no day');
    await sheet('respiratoryRate', [...base.slice(0, last), { ...day, respiratoryRate: { ...day.respiratoryRate, algo: CANDIDATE_ALGO.respiratory } }]);
    expect(screen.queryByTestId('certain-breathing')).toBeNull();
  });

  it('adds nothing for an unknown share or another value', async () => {
    await sheet('respiratoryRate', withShare(null));
    expect(screen.queryByTestId('certain-breathing')).toBeNull();
    await screen.unmount();
    await sheet('restingHr', withShare(0.5));
    expect(screen.queryByTestId('certain-breathing')).toBeNull();
  });
});

describe('the skin temperature change baseline', () => {
  it('sets the change against its own baseline, not the absolute temperature range', async () => {
    const day = { ...lastDay(), skinTempDeviationC: { value: 0.3, reason: null, coverage: 0.9, algo: ALGO.skinTemp } };
    await sheet('skinTempChange', [...base.slice(0, last), day]);
    expect(screen.getByTestId('made-against')).toHaveTextContent(/The average of your skin temperature on your last \d+ nights\./);
    expect(screen.getByTestId('made-against')).not.toHaveTextContent(/Usual/);
  });

  it('names the median of version 2, without unusual nights', async () => {
    const day = { ...lastDay(), skinTempDeviationC: { value: 0.3, reason: null, coverage: 0.9, algo: CANDIDATE_ALGO.skinTemp } };
    await sheet('skinTempChange', [...base.slice(0, last), day]);
    expect(screen.getByTestId('made-against')).toHaveTextContent(/The middle of your skin temperature on your last \d+ nights, without unusual nights\./);
  });

  it('says how many nights with both sensors the corrected change rests on', async () => {
    const withBoth = base.slice(0, last).map((d, i) => ({ ...d, skinTempAuxC: i >= last - 9 ? 31 : null, offNight: undefined }));
    const nights = withBoth.slice(-9).filter((d) => d.skinTempC.value !== null).length;
    const day = { ...lastDay(), skinTempDeviationC: { value: 0.3, reason: null, coverage: 0.9, algo: CANDIDATE_ALGO.skinTempCorrected } };
    await sheet('skinTempChange', [...withBoth, day]);
    expect(screen.getByTestId('made-against')).toHaveTextContent(new RegExp(`second sensor measured that night, worked out from ${nights} earlier nights without unusual nights\\.`));
  });
});

describe('the skin temperature range in the chosen unit', () => {
  it('prints the usual range in °F for imperial users and in °C otherwise', async () => {
    const view = await render(withAppData(<Open term="skinTemp" />, 'en', { days: base, settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }, NOW_S));
    await fireEvent.press(screen.getByTestId('open'));
    expect(screen.getByTestId('made-against')).toHaveTextContent(/Usual 9\d[.,]\d °F–9\d[.,]\d °F/);
    await view.unmount();
    await sheet('skinTemp', base);
    expect(screen.getByTestId('made-against')).toHaveTextContent(/Usual 3\d[.,]\d °C–3\d[.,]\d °C/);
  });
});

describe('unusual nights left out', () => {
  const flagged = base.map((day, i) => (i === last - 2 ? { ...day, offNight: { ...(day.offNight ?? { level: 'none', run: 0, signals: [], checks: [] }), flagged: true } } : day)) as DayRecord[];

  it('are named for a Readiness calculation that leaves them out', async () => {
    const days = flagged.map((day, i) => (i === last ? { ...day, readiness: { ...day.readiness, value: 60, reason: null, algo: ALGO.readiness } } : day));
    await sheet('readiness', days);
    expect(within(screen.getByTestId('about-made')).getByTestId('made-left')).toHaveTextContent(/1 unusual night/);
  });

  it('are not named for the version that uses every night', async () => {
    const days = flagged.map((day, i) => (i === last ? { ...day, readiness: { ...day.readiness, value: 60, reason: null, algo: 'readiness.rec-rhr@1' } } : day));
    await sheet('readiness', days);
    expect(screen.queryByTestId('made-left')).toBeNull();
  });
});
