import { sleepNeedMs } from '@openhoop/analytics';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import { needBreakdown } from '@/data/sleepDerived';
import { translate } from '@/i18n';
import { formatShortDay } from '@/lib/format';
import { formatHm, formatMinutes, mainNightSpan } from '@/data/dailyDerived';
import { rangeWindow } from '@/data/viewRange';
import type { HeartRatePoint } from '@/data/types';
import { defaultUserData, type SavedJetLagPlan, type UserData } from '@/data/userData';
import { defaultPlan } from '@/data/weeklyPlan';

import { DEFAULT_ALARM_PLAN, type AlarmPlan } from '@/data/alarm';
import type { AlarmView } from '@/data/types';

import { FIXTURE_NOW, fixtureAlarmActions, withAppData } from './support/appData';
import { regularityDays } from './support/regularityDays';
import { TONIGHT_HM, tonightDays } from './support/tonightDays';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import SleepScreen from '@/app/(tabs)/sleep';
import SleepNeedScreen from '@/app/sleep/need';
import TonightScreen from '@/app/sleep/tonight';
import { AlarmSection } from '@/ui/sleep/tonight/AlarmSection';
import { JetLagSection as JetLagScreen } from '@/ui/sleep/tonight/JetLagSection';
import { PlannerSection } from '@/ui/sleep/tonight/PlannerSection';
import { TonightCard } from '@/ui/daily/cards';
import { SleepTonightCard } from '@/ui/sleep/SleepDayView';

const onAlarm = jest.fn();
const HapticAlarmScreen = () => <AlarmSection fromPlanner={null} />;
const SleepPlannerScreen = () => <PlannerSection onAlarm={onAlarm} />;

const days = createFixtureDays(FIXTURE_NOW);
const last = days[days.length - 1];

function nightPoints(surges: number): HeartRatePoint[] {
  const span = last === undefined ? null : mainNightSpan(last);
  const start = span?.onset ?? 0;
  const calm = Array.from({ length: 36 }, (_, i) => ({ t: start + i * 300, hr: 54 + (i % 3) }));
  const high = Array.from({ length: surges }, (_, i) => ({ t: start + (40 + i) * 300, hr: 72 }));
  return [...calm, ...high];
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  onAlarm.mockClear();
});

describe('Sleep deep dive', () => {
  it('rates each contributor and computes high sleep stress from the night heart rate', async () => {
    const heartRateBetween = jest.fn(async () => nightPoints(4));
    await render(withAppData(<SleepScreen />, 'en', { heartRateBetween }));
    await waitFor(() => expect(screen.getByTestId('contrib-stress-value')).toHaveTextContent('10%'));
    expect(heartRateBetween).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 300);
    expect(screen.getByTestId('contrib-stress-status-word')).toHaveTextContent('Optimal');
    expect(within(screen.getByTestId('contrib-hours')).getByTestId('contrib-hours-status')).toBeTruthy();
  });

  it('explains a missing sleep stress value instead of a dash', async () => {
    await render(withAppData(<SleepScreen />));
    await waitFor(() => expect(screen.getByTestId('contrib-stress-why')).toHaveTextContent(/\w/));
    await fireEvent.press(screen.getByTestId('contrib-stress'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });

  it('asks the coach about the weakest contributor', async () => {
    await render(withAppData(<SleepScreen />, 'en', { heartRateBetween: async () => nightPoints(20) }));
    await waitFor(() => expect(screen.getByTestId('contrib-stress-status-word')).toHaveTextContent('Poor'));
    await fireEvent.press(screen.getByTestId('sleep-coach'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/coach', params: { ask: 'What raised my heart rate while I slept?' } });
  });

  it('breaks the need into parts and links to the need page', async () => {
    await render(withAppData(<SleepScreen />));
    expect(screen.getByTestId('need-bar')).toBeTruthy();
    expect(screen.getByTestId('need-legend-baseline')).toHaveTextContent(/^Base need 7:44$/);
    expect(screen.getByTestId('need-legend-load')).toHaveTextContent(/^Load \+\d:\d\d$/);
    expect(within(screen.getByTestId('link-need')).getByTestId('need-name')).toHaveTextContent(/^Sleep you needed$/);
    await fireEvent.press(screen.getByTestId('link-need'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/need');
    await render(withAppData(<SleepScreen />, 'nl'));
    expect(within(screen.getByTestId('link-need')).getByTestId('need-name')).toHaveTextContent(/^Slaap die je nodig had$/);
  });

  it('shows tonight\'s plan and sets the alarm to the planned wake time', async () => {
    await render(withAppData(<SleepScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, sleepGoal: 'getBy' } }));
    expect(screen.getByTestId('planner-goal')).toHaveTextContent('Just get by');
    await fireEvent.press(screen.getByTestId('planner-set-alarm'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/sleep/tonight', params: { section: 'alarm', minutes: expect.stringMatching(/^\d+$/) } });
    const [href] = mockPush.mock.calls[0] as [{ params: { minutes: string } }];
    expect(screen.getByTestId('planner-wake')).toHaveTextContent(`Wake ${formatMinutes(Number(href.params.minutes))}`);
  });

  it('follows the weekly plan by default once there is one', async () => {
    await render(withAppData(<SleepScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, weeklyPlan: defaultPlan(null) } }));
    expect(screen.getByTestId('planner-goal')).toHaveTextContent('Follow your Week review');
  });

  it('opens the score explanation from the header', async () => {
    await render(withAppData(<SleepScreen />));
    await fireEvent.press(screen.getByTestId('sleep-about'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
    expect(screen.getByTestId('sleep-level')).toBeTruthy();
  });
});

describe('Last night', () => {
  const span = last === undefined ? null : mainNightSpan(last);
  const onset = span?.onset ?? 0;
  const stage = (i: number, kind: 'wake' | 'light' | 'deep' | 'rem') => ({ t: onset + i * 30, stage: kind });

  it('shows the heart-rate minimum, time in stage with typical ranges and the night KPIs', async () => {
    const heartRateBetween = jest.fn(async () => [
      { t: onset, hr: 64 },
      { t: onset + 600, hr: 58 },
      { t: onset + 1200, hr: 61 },
    ]);
    const epochs = [stage(0, 'wake'), stage(1, 'wake'), stage(2, 'light'), stage(3, 'deep'), stage(4, 'wake'), stage(5, 'rem'), stage(6, 'light')];
    mockParams = { day: last?.day };
    await render(withAppData(<SleepScreen />, 'en', { heartRateBetween, sleepStagesBetween: async () => epochs }));
    await waitFor(() => expect(screen.getByTestId('hr-min')).toHaveTextContent('Min58bpm'));
    expect(screen.getByTestId('chart-sleep-hr')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('kpi-latency-value')).toHaveTextContent('1'));
    expect(screen.getByTestId('kpi-disturbances-value')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-restorative-value')).toBeTruthy();
    expect(screen.getByTestId('kpi-resp')).toBeTruthy();
    for (const kind of ['wake', 'light', 'deep', 'rem']) expect(screen.getByTestId(`time-in-stage-${kind}-typical`)).toBeTruthy();
    expect(screen.getByTestId('card-time-in-stage-note')).toHaveTextContent(/vary with age/);
  });

  it('flags a stage outside its typical range', async () => {
    if (last === undefined) throw new Error('no fixture day');
    const totals = { wake: 97 * 60, light: 252 * 60, deep: 70 * 60, rem: 89 * 60 };
    const day = { ...last, sleep: { ...last.sleep, stages: { algo: 'x', reason: null, coverage: 0.9, totals } } };
    mockParams = { day: last.day };
    await render(withAppData(<SleepScreen />, 'en', { days: [...days.slice(0, -1), day] }));
    expect(screen.getByTestId('time-in-stage-wake-flag')).toHaveTextContent('! above typical 0:00–0:50');
    expect(screen.queryByTestId('time-in-stage-deep-flag')).toBeNull();
    expect(screen.getByTestId('time-in-stage-wake')).toHaveTextContent('1:37');
  });

  it('says why latency is missing on a night without stages and opens the editor from the header', async () => {
    const thin = days.find((d) => d.sleep.stages?.reason === 'low-coverage');
    mockParams = { day: thin?.day };
    await render(withAppData(<SleepScreen />));
    expect(screen.getByTestId('kpi-latency-why')).toBeTruthy();
    expect(screen.getByTestId('time-in-stage-reason')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('link-edit-sleep'));
    expect(mockPush).toHaveBeenCalledWith(`/sleep/edit?day=${thin?.day}`);
  });
});

describe('Sleep regularity card', () => {
  const cardText = (): string => {
    const node = screen.getByTestId('card-regularity');
    const parts: string[] = [];
    const walk = (n: unknown): void => {
      if (typeof n === 'string') parts.push(n);
      else if (Array.isArray(n)) n.forEach(walk);
      else if (typeof n === 'object' && n !== null && 'children' in n) walk((n as { children: unknown }).children);
    };
    walk(node.children);
    return parts.join(' ');
  };

  it('the card shows the index', async () => {
    await render(withAppData(<SleepScreen />, 'en', { days: regularityDays({ lateNightH: { 12: 2 }, napAtH: { 10: 14 } }) }));
    expect(screen.getByTestId('regularity-value')).toHaveTextContent(/^\d+$/);
    expect(screen.getByTestId('regularity-summary')).toHaveTextContent(/^How alike your last 7 days were in sleep and wake timing, naps included\. The week before: 100\.$/);
    expect(screen.getByTestId('regularity-note')).toHaveTextContent("Monday's late night and Sunday's nap made the days less alike.");
    expect(screen.getAllByTestId(/^regularity-row-/)).toHaveLength(7);
    expect(screen.getByTestId('regularity-legend')).toHaveTextContent(/Asleep.*Awake.*No data/);
    expect(screen.queryByTestId('regularity-expected')).toBeNull();
  });

  it('the card shows a day without data as missing, not awake', async () => {
    await render(withAppData(<SleepScreen />, 'nl', { days: regularityDays({ missing: [10] }) }));
    expect(screen.getByTestId('regularity-value')).toHaveTextContent('100');
    expect(screen.getByTestId('regularity-note')).toHaveTextContent('Zondag heeft geen gegevens. Die dag telt niet mee en wordt niet als wakker geteld.');
    await fireEvent.press(screen.getByTestId('regularity-name'));
    expect(screen.getByTestId('regularity-sheet-now-sub')).toHaveTextContent('Op 100. Berekend uit 6 dagen, zondag niet meegeteld.');
  });

  it('the card shows the days still needed', async () => {
    await render(withAppData(<SleepScreen />, 'en', { days: regularityDays({ count: 4 }) }));
    expect(screen.getByTestId('regularity-needs')).toHaveTextContent('Needs 3 more days');
    expect(screen.getByTestId('regularity-needs-body')).toHaveTextContent('Sleep regularity compares each day with the next, so it needs 5 days compared in the last 7. You have 2.');
    await fireEvent.press(screen.getByTestId('regularity-name'));
    expect(screen.getByTestId('regularity-sheet-now-sub')).toHaveTextContent('2 of the 5 compared days it needs. Expected Sat 28 Nov.');
    expect(screen.getByTestId('regularity-sheet')).toHaveTextContent(/5 of the last 7 days compared.*A day without data takes up to two comparisons away\./);
    expect(screen.getByTestId('regularity-expected')).toHaveTextContent(/Expected Sat 28 Nov.*If you wear the band day and night until then\./);
    expect(screen.getByTestId('regularity-row-2026-11-19-none')).toBeTruthy();
    expect(screen.queryByTestId('regularity-value')).toBeNull();
  });

  it('opens its explain sheet with both weeks and the sources', async () => {
    await render(withAppData(<SleepScreen />, 'en', { days: regularityDays() }));
    await fireEvent.press(screen.getByTestId('regularity-name'));
    const sheet = screen.getByTestId('regularity-sheet');
    expect(sheet).toHaveTextContent(/The Sleep Regularity Index takes pairs of moments exactly 24 hours apart/);
    expect(screen.getByTestId('regularity-sheet-now')).toHaveTextContent('100');
    expect(screen.getByTestId('regularity-sheet-now-sub')).toHaveTextContent('Out of 100, 19 to 25 Nov');
    expect(screen.getByTestId('regularity-sheet-before')).toHaveTextContent('100');
    expect(screen.getByTestId('regularity-sheet-before-sub')).toHaveTextContent('12 to 18 Nov');
    expect(sheet).toHaveTextContent(/A study of about 60,000 people found a median of 81\./);
    expect(sheet).toHaveTextContent(/Left out, never counted as awake\./);
    expect(screen.getByTestId('regularity-sheet-basis')).toHaveTextContent('Based on: Phillips 2017; Windred 2024');
  });

  it('the card never calls a value good or bad', async () => {
    for (const week of [{}, { count: 4 }, { missing: [10] }, { lateNightH: { 12: 2 } }]) {
      for (const language of ['en', 'nl'] as const) {
        await render(withAppData(<SleepScreen />, language, { days: regularityDays(week) }));
        expect(cardText()).not.toMatch(/good|bad|poor|great|excellent|healthy|optimal|goed|slecht|gezond|uitstekend|optimaal/i);
      }
    }
  });
});

describe('Heart-rate dip and sleep bank', () => {
  const lastDay = (patch: (d: NonNullable<typeof last>) => NonNullable<typeof last>) => {
    if (last === undefined) throw new Error('no fixture day');
    return [...days.slice(0, -1), patch(last)];
  };

  it('last night shows the heart-rate dip with its explain sheet', async () => {
    const withDip = lastDay((d) => ({ ...d, sleep: { ...d.sleep, hrDip: { value: 21.4, reason: null, coverage: 1, algo: 'sleep.hr-dip@1' } } }));
    await render(withAppData(<SleepScreen />, 'en', { days: withDip }));
    await waitFor(() => expect(screen.getByTestId('hr-stat-dip')).toHaveTextContent('21%'));
    await fireEvent.press(screen.getByTestId('hr-stat-dip-name'));
    expect(screen.getByTestId('about-sheet')).toHaveTextContent(/How much lower your heart rate was asleep than awake/);
    expect(screen.getByTestId('about-basis')).toHaveTextContent(/Based on: Baka 2021$/);
  });

  it('a rise in heart rate stays a number without a label', async () => {
    const rise = lastDay((d) => ({ ...d, sleep: { ...d.sleep, hrDip: { value: -4.6, reason: null, coverage: 1, algo: 'sleep.hr-dip@1' } } }));
    await render(withAppData(<SleepScreen />, 'nl', { days: rise }));
    await waitFor(() => expect(screen.getByTestId('hr-stat-dip')).toHaveTextContent('−5%'));
  });

  it('says why the dip is missing', async () => {
    const thin = lastDay((d) => ({ ...d, sleep: { ...d.sleep, hrDip: { value: null, reason: 'low-coverage', coverage: null, algo: 'sleep.hr-dip@1' } } }));
    await render(withAppData(<SleepScreen />, 'en', { days: thin }));
    await waitFor(() => expect(screen.getByTestId('hr-stat-dip-why')).toBeTruthy());
  });

  it('the need screen shows the sleep bank', async () => {
    const banked = lastDay((d) => ({ ...d, sleep: { ...d.sleep, bank: { value: 12_292, reason: null, coverage: 1, algo: 'sleep.bank@1' } } }));
    await render(withAppData(<SleepNeedScreen />, 'en', { days: banked }));
    expect(screen.getByTestId('row-sleep-bank')).toHaveTextContent(/^Sleep bankLast 14 nights3 h 25 min$/);
    await fireEvent.press(screen.getByTestId('row-sleep-bank-name'));
    expect(screen.getByTestId('about-sheet')).toHaveTextContent(/does not change Sleep need or the Sleep score/);
    expect(screen.getByTestId('about-basis')).toHaveTextContent(/Based on: Kitamura 2016; Rajdev 2013$/);
  });

  it('says how many nights the bank still needs', async () => {
    const early = lastDay((d) => ({ ...d, sleep: { ...d.sleep, bank: { value: null, reason: 'needs-history', coverage: null, algo: 'sleep.bank@1' } } }));
    await render(withAppData(<SleepNeedScreen />, 'nl', { days: early }));
    expect(screen.getByTestId('row-sleep-bank')).toHaveTextContent(/^SlaapbankLaatste 14 nachtenNog niet$/);
    await fireEvent.press(screen.getByTestId('row-sleep-bank-why'));
    expect(screen.getByTestId('why-sheet')).toHaveTextContent(/Er zijn meer nachten nodig/);
    await render(withAppData(<SleepNeedScreen />, 'en', { days: early }));
    expect(screen.getByTestId('row-sleep-bank')).toHaveTextContent(/^Sleep bankLast 14 nightsNot yet$/);
  });
});

describe('Sleep need', () => {
  it('builds tonight\'s need from its parts with signed amounts', async () => {
    await render(withAppData(<SleepNeedScreen />));
    expect(screen.getByTestId('need-value')).toBeTruthy();
    expect(screen.getByTestId('need-bar')).toBeTruthy();
    expect(screen.getByTestId('need-part-baseline-value')).toHaveTextContent('7:44');
    expect(screen.getByTestId('need-part-load-value')).toHaveTextContent(/^\+\d:\d\d$/);
    expect(screen.getByTestId('need-part-debt-value')).toHaveTextContent(/^\+\d:\d\d$/);
    expect(screen.getByTestId('need-part-naps-value')).toHaveTextContent(/^−\d:\d\d$/);
    expect(screen.getByTestId('typical-need')).toBeTruthy();
    expect(screen.getByTestId('need-level')).toBeTruthy();
  });

  it("shows tonight's need with the debt after last night and today's Load", async () => {
    const lastNightNeedS = 7 * 3600 + 45 * 60;
    const asleepS = 7 * 3600 + 31 * 60;
    const debtS = 417;
    const today = days[days.length - 1];
    if (today === undefined) throw new Error('no fixture day');
    const derivedOf = (value: number) => ({ value, reason: null, coverage: 1, algo: 'test@1' });
    const shown = [
      ...days.slice(0, -1),
      {
        ...today,
        load: derivedOf(2.5),
        loadSoFar: null,
        sleep: { ...today.sleep, need: derivedOf(lastNightNeedS), debt: derivedOf(debtS), asleepS, periods: today.sleep.periods.filter((p) => !p.nap) },
      },
    ];
    const tonightS = sleepNeedMs({ debtMs: debtS * 1000, load: 2.5, napMs: 0 }) / 1000;
    await render(withAppData(<SleepNeedScreen />, 'en', { days: shown }));
    expect(screen.getByTestId('need-value')).toHaveTextContent(formatHm(tonightS));
    expect(formatHm(tonightS)).not.toBe('7:45');
    expect(screen.getByTestId('need-part-debt-value')).toHaveTextContent('+0:07');
    expect(screen.getByTestId('need-part-debt')).toHaveTextContent(/Part of last night's shortfall/);
    expect(screen.getByTestId('need-part-load')).toHaveTextContent(/^Load todayToday's Load so far, 12, adds this\+0:\d\d$/);
    expect(screen.getByTestId('need-part-naps')).toHaveTextContent(/None logged today/);
    expect(screen.getByTestId('debt')).toHaveTextContent(/7 min/);
    await render(withAppData(<SleepNeedScreen />, 'nl', { days: shown }));
    expect(screen.getByTestId('need-part-load')).toHaveTextContent(/^Belasting vandaagJe belasting van vandaag tot nu, 12, voegt dit toe\+0:\d\d$/);
    expect(screen.getByTestId('need-part-debt')).toHaveTextContent(/Een deel van het tekort van afgelopen nacht/);
    expect(screen.getByTestId('need-part-naps')).toHaveTextContent(/Vandaag geen dutjes/);
  });

  it.each(['en', 'nl'] as const)('shows the night of the day it was opened on in %s, not tonight', async (language) => {
    const at = days.length - 6;
    const past = days[at];
    const need = past?.sleep.need.value ?? null;
    const breakdown = needBreakdown(days, at);
    if (past === undefined || need === null || breakdown === null) throw new Error('no fixture night');
    mockParams = { day: past.day };
    await render(withAppData(<SleepNeedScreen />, language));
    const page = screen.getByTestId('sleep-need');
    expect(screen.getByTestId('need-title')).toHaveTextContent(translate(language, 'sleepNeed.forDay', { day: formatShortDay(past.day, language) }));
    expect(screen.getByTestId('need-value')).toHaveTextContent(formatHm(need));
    expect(screen.getByTestId('need-part-load-value')).toHaveTextContent(`+${formatHm(breakdown.loadS)}`);
    expect(screen.getByTestId('need-part-debt-value')).toHaveTextContent(`+${formatHm(breakdown.debtS)}`);
    expect(page).not.toHaveTextContent(/tonight|today|vannacht|vandaag|last night|afgelopen nacht/i);
  });

  it('lists a part the model cannot explain, so a past night adds up', async () => {
    const at = days.length - 6;
    const past = days[at];
    const breakdown = needBreakdown(days, at);
    if (past === undefined || breakdown === null) throw new Error('no fixture night');
    const need = { ...past.sleep.need, value: breakdown.baselineS + breakdown.debtS + breakdown.loadS - breakdown.napsS + 1_800 };
    mockParams = { day: past.day };
    await render(withAppData(<SleepNeedScreen />, 'en', { days: days.map((d, i) => (i === at ? { ...d, sleep: { ...d.sleep, need } } : d)) }));
    expect(screen.getByTestId('need-part-other-value')).toHaveTextContent('+0:30');
  });

  it('the Sleep need card of a past day opens that night', async () => {
    const past = days[days.length - 6];
    mockParams = { day: past?.day };
    await render(withAppData(<SleepScreen />));
    await fireEvent.press(screen.getByTestId('link-need'));
    expect(mockPush).toHaveBeenLastCalledWith(`/sleep/need?day=${past?.day}`);
  });

  it('after midnight and before sleep, shows tonight’s need and last night from the day before', async () => {
    const shown = tonightDays();
    const today = shown[shown.length - 1];
    if (today === undefined) throw new Error('no fixture day');
    const DAY = 86_400;
    const midnight = today.start - ((((today.start + today.tzOffsetS) % DAY) + DAY) % DAY) + DAY;
    const missing = { value: null, reason: 'no-sleep', coverage: null, algo: 'test@1' };
    const sliver = { ...today, start: midnight, end: midnight + 3600, loadSoFar: null, sleep: { ...today.sleep, need: missing, debt: missing, asleepS: null, periods: [] } };
    await render(withAppData(<SleepNeedScreen />, 'en', { days: [...shown, sliver] }));
    expect(screen.getByTestId('need-value')).toHaveTextContent(TONIGHT_HM);
    expect(screen.getByTestId('debt')).toHaveTextContent(/7 min/);
    const evening = { ...sliver, end: midnight + 20 * 3600 };
    await render(withAppData(<SleepNeedScreen />, 'en', { days: [...shown, evening] }));
    expect(screen.getByTestId('need-part-debt-value')).toHaveTextContent('+0:00');
    expect(screen.getByTestId('need-part-debt')).toHaveTextContent(/Last night was not recorded, so no debt is carried/);
    await render(withAppData(<SleepNeedScreen />, 'nl', { days: [...shown, evening] }));
    expect(screen.getByTestId('need-part-debt')).toHaveTextContent(/Afgelopen nacht is niet opgenomen, dus er gaat geen schuld mee/);
  });

  it('says the need waits for a recorded night when there is no sleep', async () => {
    const noSleep = days.map((d, i) => (i === days.length - 1 ? { ...d, sleep: { ...d.sleep, need: { ...d.sleep.need, value: null, reason: 'no-sleep' } } } : d));
    await render(withAppData(<SleepScreen />, 'en', { days: noSleep }));
    expect(screen.getByTestId('needed')).toHaveTextContent(/Known after a recorded night/);
    expect(screen.queryByText(/Needed.*No sleep recorded/)).toBeNull();
  });

  it('opens the explanation from the info button and says why a need is missing', async () => {
    await render(withAppData(<SleepNeedScreen />, 'en', { days: days.slice(0, 1) }));
    expect(screen.getByTestId('need-no-breakdown')).toHaveTextContent('Needs more nights first');
    await fireEvent.press(screen.getByTestId('need-info'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
  });
});

describe('Sleep trends', () => {
  it('opens on one week with four stat tiles and the bed and wake chart', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<SleepScreen />));
    expect(within(screen.getByTestId('range-segments')).getByRole('tab', { selected: true })).toHaveTextContent('Week');
    for (const id of ['consistency', 'efficiency', 'debt', 'restorative']) expect(screen.getByTestId(`stat-${id}`)).toBeTruthy();
    expect(screen.getByTestId('stat-restorative')).toHaveTextContent(/within 33–48|above 33–48|below 33–48/);
    expect(screen.getByTestId('card-bed-wake-window')).toHaveTextContent(/^\d\d:00 → \d\d:00$/);
    const window = rangeWindow(last?.day ?? '', 'week');
    const week = days.filter((d) => d.day >= window.from && d.day <= window.to);
    expect(week.length).toBeGreaterThan(0);
    for (const day of week) expect(screen.getByTestId(`card-bed-wake-bar-${day.day}`)).toBeTruthy();
    expect(screen.getByTestId('chart-asleep')).toBeTruthy();
  });

  it('groups six months into weekly bars', async () => {
    await render(withAppData(<SleepScreen />));
    await fireEvent.press(screen.getByTestId('range-6m'));
    expect(screen.getByText('Averages per week')).toBeTruthy();
    expect(screen.getByTestId('card-stages-trend')).toBeTruthy();
  });
});

describe('Haptic alarm', () => {
  const alarm = (patch: Partial<AlarmView> = {}): AlarmView => ({ plan: { ...DEFAULT_ALARM_PLAN, enabled: true, minutes: 6 * 60 + 50 }, armed: null, events: [], problem: null, smartAvailable: true, smartLog: [], ...patch });

  it('maps the alarm types and the smart window onto the smart wake modes', async () => {
    const save = jest.fn(async () => 'on-band' as const);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm(), alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-window-line')).toHaveTextContent('Buzzes at 06:50');
    await fireEvent.press(screen.getByTestId('alarm-type-goal'));
    expect(screen.getByTestId('alarm-window-line')).toHaveTextContent('Buzzes between 06:20 and 06:50');
    expect(screen.getByTestId('alarm-goal')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('alarm-type-window'));
    expect(screen.queryByTestId('alarm-goal')).toBeNull();
    await fireEvent.press(screen.getByText('15 min'));
    expect(screen.getByTestId('alarm-window-line')).toHaveTextContent('Buzzes between 06:35 and 06:50');
    await fireEvent.press(screen.getByText('Off'));
    expect(screen.getByTestId('alarm-type-exact').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByText('30 min'));
    expect(screen.getByTestId('alarm-type-goal').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('alarm-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ mode: 'goal', windowMin: 30 })));
  });

  it('sizes the seven repeat days to share the row instead of a fixed width', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm() }));
    for (const day of [0, 1, 2, 3, 4, 5, 6]) expect(screen.getByTestId(`alarm-day-${day}`)).toHaveStyle({ flex: 1, maxWidth: 44, aspectRatio: 1 });
  });

  it('saves the repeat days and keeps at least one on', async () => {
    const save = jest.fn(async () => 'on-band' as const);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...DEFAULT_ALARM_PLAN, enabled: true, days: [1, 6] } }), alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-day-1').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('alarm-day-0').props.accessibilityState.checked).toBe(false);
    await fireEvent.press(screen.getByTestId('alarm-day-6'));
    expect(screen.getByTestId('alarm-day-1').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('alarm-day-1'));
    await fireEvent.press(screen.getByTestId('alarm-day-0'));
    await fireEvent.press(screen.getByTestId('alarm-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ days: [0, 1] })));
  });

  it('skips only the next ring and undoes it, without touching the repeat days', async () => {
    const save = jest.fn(async (_plan: AlarmPlan) => 'on-band' as const);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...DEFAULT_ALARM_PLAN, enabled: true, minutes: 6 * 60 + 50, days: [1, 2, 3, 4, 5] } }), alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-skip-next')).toHaveTextContent(/^Skip only .*06:50$/);
    await fireEvent.press(screen.getByTestId('alarm-skip-next'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, days: [1, 2, 3, 4, 5], skip: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })));
    const skippedPlan = save.mock.calls[0]?.[0];
    expect(skippedPlan).toBeDefined();
    if (skippedPlan === undefined) return;
    save.mockClear();
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: skippedPlan }), alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-skipped')).toHaveTextContent(/^Skipped: .*06:50\. The other days ring as usual\.$/);
    expect(screen.queryByTestId('alarm-skip-next')).toBeNull();
    await fireEvent.press(screen.getByTestId('alarm-skip-undo'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ skip: null, days: [1, 2, 3, 4, 5] })));
  });

  it('gives only the next ring another time and puts the usual time back', async () => {
    const save = jest.fn(async (_plan: AlarmPlan) => 'on-band' as const);
    const tomorrow = (new Date().getDay() + 1) % 7;
    const plan: AlarmPlan = { ...DEFAULT_ALARM_PLAN, enabled: true, minutes: 12 * 60, days: [tomorrow] };
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan }), alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-one-day-change')).toHaveTextContent(/^Change only .*12:00$/);
    await fireEvent.press(screen.getByTestId('alarm-one-day-change'));
    await fireEvent.press(screen.getByTestId('alarm-one-day-hour-earlier'));
    await fireEvent.press(screen.getByTestId('alarm-one-day-earlier'));
    expect(screen.getByTestId('alarm-one-day-time')).toHaveTextContent('10:55');
    expect(screen.getByTestId('alarm-time')).toHaveTextContent('12:00');
    await fireEvent.press(screen.getByTestId('alarm-one-day-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...plan, oneDay: { date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), minutes: 655 } }));
    const changedPlan = save.mock.calls[0]?.[0];
    expect(changedPlan).toBeDefined();
    if (changedPlan === undefined) return;
    save.mockClear();
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: changedPlan }), alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-one-day')).toHaveTextContent(/10:55 instead of 12:00/);
    await fireEvent.press(screen.getByTestId('alarm-one-day-undo'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(plan));
  });

  it('keeps the next ring as it is while this morning’s alarm rang early', async () => {
    const now = new Date();
    const soon = new Date(now.getTime() + 20 * 60_000);
    if (soon.getDate() !== now.getDate()) return;
    const ring = Math.floor(new Date(soon.getFullYear(), soon.getMonth(), soon.getDate(), soon.getHours(), soon.getMinutes()).getTime() / 1000);
    const nowS = Math.floor(now.getTime() / 1000);
    const plan: AlarmPlan = { ...DEFAULT_ALARM_PLAN, enabled: true, mode: 'goal', minutes: soon.getHours() * 60 + soon.getMinutes() };
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan, armed: { wakeAt: ring + 86_400, armedAt: nowS, confirmed: true, rangEarlyAt: nowS - 60 } }) }));
    expect(screen.getByTestId('alarm-held')).toBeTruthy();
    expect(screen.getByTestId('alarm-one-day-change').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('alarm-skip-next').props.accessibilityState.disabled).toBe(true);
  });

  it('keeps a skip when other alarm settings are saved', async () => {
    const save = jest.fn(async () => 'on-band' as const);
    const skip = '2099-01-01';
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...DEFAULT_ALARM_PLAN, enabled: true, skip } }), alarmActions: { ...fixtureAlarmActions(), save } }));
    await fireEvent.press(screen.getByTestId('alarm-later'));
    await fireEvent.press(screen.getByTestId('alarm-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ skip })));
  });

  it('offers no skip while the alarm is off', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'nl', { alarm: alarm({ plan: DEFAULT_ALARM_PLAN }) }));
    expect(screen.queryByTestId('alarm-skip-next')).toBeNull();
    await render(withAppData(<HapticAlarmScreen />, 'nl', { alarm: alarm() }));
    expect(screen.getByTestId('alarm-skip-next')).toHaveTextContent(/^Alleen .*06:50 overslaan$/);
  });

  it('takes the planned wake time from the sleep planner', async () => {
    mockParams = { minutes: '405' };
    const save = jest.fn(async () => 'on-band' as const);
    await render(withAppData(<TonightScreen />, 'en', { alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-time')).toHaveTextContent('06:45');
    expect(screen.getByTestId('alarm-from-planner')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('alarm-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, minutes: 405 })));
  });

  it('says how the next alarm reaches the band', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm() }));
    expect(screen.getByTestId('alarm-rearm-note')).toBeTruthy();
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ smartAvailable: false, plan: { ...DEFAULT_ALARM_PLAN, enabled: true, days: [1, 2, 3, 4, 5] } }) }));
    expect(screen.getByTestId('alarm-rearm-warning')).toHaveTextContent(/before Monday/);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ smartAvailable: false }) }));
    expect(screen.queryByTestId('alarm-rearm-warning')).toBeNull();
  });

  it('ignores a damaged planner time', async () => {
    mockParams = { section: 'alarm', minutes: '9999' };
    await render(withAppData(<TonightScreen />));
    expect(screen.getByTestId('alarm-time')).toHaveTextContent('07:00');
    expect(screen.queryByTestId('alarm-from-planner')).toBeNull();
  });
});

describe('Sleep planner', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      now: FIXTURE_NOW,
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('offers three goals, stores the choice and scales the hours', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<SleepPlannerScreen />, 'en', { updateUserData }));
    expect(screen.getByTestId('goal-plan').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('goal-plan')).toHaveTextContent(/Add a sleep score goal to your Week review first/);
    expect(screen.getByTestId('goal-peak').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('goal-getBy')).toHaveTextContent(/70% of need · \d:\d\d/);
    const peakBed = screen.getByTestId('plan-bed').props.children;
    await fireEvent.press(screen.getByTestId('goal-getBy'));
    expect(updateUserData).toHaveBeenCalledWith({ sleepGoal: 'getBy' });
    expect(screen.getByTestId('plan-bed').props.children).not.toEqual(peakBed);
  });

  it('follows the sleep score goal of the weekly plan', async () => {
    await render(withAppData(<SleepPlannerScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, weeklyPlan: defaultPlan(null) } }));
    expect(screen.getByTestId('goal-plan').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('goal-plan')).toHaveTextContent(/Hit 80% sleep score at last night's consistency · \d+:\d\d/);
  });

  it('sets a wind-down reminder through the notifications', async () => {
    const updateUserData = jest.fn(async (patch: Partial<UserData>) => patch !== null);
    const requestNotificationPermission = jest.fn(async () => 'granted' as const);
    await render(withAppData(<SleepPlannerScreen />, 'en', { updateUserData, requestNotificationPermission }));
    await fireEvent.press(screen.getByTestId('planner-wind-down'));
    await waitFor(() => expect(screen.getByTestId('planner-wind-status')).toHaveTextContent(/^Reminder set for \d\d:\d\d, 30 minutes before bed by \d\d:\d\d\.$/));
    expect(requestNotificationPermission).toHaveBeenCalled();
    const windDown = updateUserData.mock.calls[0]?.[0].windDown ?? null;
    expect(windDown).not.toBeNull();
    const at = windDown?.at ?? 0;
    const bed = windDown?.bed ?? -1;
    expect(at).toBeGreaterThan(FIXTURE_NOW.getTime());
    const reminder = new Date(at);
    expect(((reminder.getHours() * 60 + reminder.getMinutes() + 30) % 1440)).toBe(bed);
  });

  it('says so when notifications are not allowed', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<SleepPlannerScreen />, 'en', { updateUserData, requestNotificationPermission: async () => 'denied' as const }));
    await fireEvent.press(screen.getByTestId('planner-wind-down'));
    await waitFor(() => expect(screen.getByTestId('planner-wind-problem')).toHaveTextContent(/^Notifications are not allowed/));
    expect(updateUserData).not.toHaveBeenCalled();
  });

  it('shows a set reminder with a cancel, and clears it when the goal changes', async () => {
    const updateUserData = jest.fn(async (patch: Partial<UserData>) => patch !== null);
    const windDown = { at: FIXTURE_NOW.getTime() + 8 * 3_600_000, bed: 22 * 60 + 55 };
    const userData = { ...defaultUserData(), onboardingDone: true, windDown };
    await render(withAppData(<SleepPlannerScreen />, 'en', { updateUserData, userData }));
    expect(screen.getByTestId('planner-wind-status')).toHaveTextContent(/before bed by 22:55\.$/);
    expect(screen.getByTestId('planner-wind-active')).toHaveTextContent(/quiet hours/);
    await fireEvent.press(screen.getByTestId('planner-wind-cancel'));
    await waitFor(() => expect(updateUserData).toHaveBeenCalledWith({ windDown: null }));
    updateUserData.mockClear();
    await render(withAppData(<SleepPlannerScreen />, 'en', { updateUserData, userData }));
    await fireEvent.press(screen.getByTestId('goal-getBy'));
    expect(updateUserData).toHaveBeenCalledWith({ sleepGoal: 'getBy', windDown: null });
  });

  it('ignores a reminder that has passed', async () => {
    await render(withAppData(<SleepPlannerScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, windDown: { at: FIXTURE_NOW.getTime() - 60_000, bed: 60 } } }));
    expect(screen.queryByTestId('planner-wind-active')).toBeNull();
  });

  const alarmView = (plan: Partial<AlarmPlan>): AlarmView => ({ plan: { ...DEFAULT_ALARM_PLAN, enabled: true, minutes: 6 * 60, ...plan }, armed: null, events: [], problem: null, smartAvailable: true, smartLog: [] });

  it('plans bedtime back from the alarm and says so', async () => {
    await render(withAppData(<SleepPlannerScreen />, 'en', { alarm: alarmView({}) }));
    expect(screen.getByTestId('plan-wake')).toHaveTextContent('06:00');
    expect(screen.getByTestId('plan-follows-alarm')).toHaveTextContent('Bedtime follows your alarm at 06:00.');
    expect(screen.getByTestId('plan-basis')).not.toHaveTextContent(/median wake time/);
    await fireEvent.press(screen.getByTestId('wake-later'));
    expect(screen.getByTestId('plan-wake')).toHaveTextContent('06:15');
  });

  it('uses the end of a smart-wake window', async () => {
    await render(withAppData(<SleepPlannerScreen />, 'en', { alarm: alarmView({ mode: 'window', windowMin: 30, minutes: 6 * 60 + 30 }) }));
    expect(screen.getByTestId('plan-wake')).toHaveTextContent('06:30');
  });

  it('keeps the usual wake time without an alarm for the coming morning', async () => {
    await render(withAppData(<SleepPlannerScreen />));
    const usual = screen.getByTestId('plan-wake').props.children;
    expect(screen.queryByTestId('plan-follows-alarm')).toBeNull();
    await render(withAppData(<SleepPlannerScreen />, 'en', { alarm: alarmView({ days: [(FIXTURE_NOW.getDay() + 3) % 7] }) }));
    expect(screen.queryByTestId('plan-follows-alarm')).toBeNull();
    expect(screen.getByTestId('plan-wake').props.children).toEqual(usual);
  });

  it('moves the bedtime on Today and the Sleep tab with the alarm', async () => {
    const index = days.length - 1;
    await render(withAppData(<SleepTonightCard days={days} index={index} />, 'en', { alarm: alarmView({}) }));
    expect(screen.getByTestId('planner-wake')).toHaveTextContent('Wake 06:00');
    const sixBed = String(screen.getByTestId('planner-bed').props.children);
    await render(withAppData(<SleepTonightCard days={days} index={index} />, 'en', { alarm: alarmView({ minutes: 7 * 60 }) }));
    expect(screen.getByTestId('planner-wake')).toHaveTextContent('Wake 07:00');
    expect(String(screen.getByTestId('planner-bed').props.children)).not.toEqual(sixBed);
    await render(withAppData(<TonightCard days={days} index={index} />, 'en', { alarm: alarmView({}) }));
    const todayBed = String(screen.getByTestId('tonight-bed').props.children);
    await render(withAppData(<TonightCard days={days} index={index} />, 'en', { alarm: alarmView({ minutes: 7 * 60 }) }));
    expect(String(screen.getByTestId('tonight-bed').props.children)).not.toEqual(todayBed);
  });

  it('says it in Dutch', async () => {
    await render(withAppData(<SleepPlannerScreen />, 'nl', { alarm: alarmView({}) }));
    expect(screen.getByTestId('plan-follows-alarm')).toHaveTextContent('Bedtijd volgt je alarm van 06:00.');
  });

  it('sends the planned wake time to the alarm', async () => {
    await render(withAppData(<SleepPlannerScreen />));
    await fireEvent.press(screen.getByTestId('planner-set-alarm'));
    expect(onAlarm).toHaveBeenCalledWith(expect.any(Number));
    expect(mockPush).not.toHaveBeenCalled();
  });
});

const TRIP: SavedJetLagPlan = {
  departureDate: '2026-03-10',
  departureMinutes: 600,
  homeZone: 'Europe/Brussels',
  destZone: 'Asia/Tokyo',
  preDays: null,
  bedMinutes: 23 * 60,
  wakeMinutes: 7 * 60,
  anchorSource: 'entered',
};

function localIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

describe('Jet lag plan', () => {
  it('shows the route, a shift chart, tips and the coach question for a saved trip', async () => {
    await render(withAppData(<JetLagScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, jetLagPlan: TRIP } }));
    expect(screen.getByTestId('jetlag-route-home')).toHaveTextContent('Brussels');
    expect(screen.getByTestId('jetlag-route-dest')).toHaveTextContent('Tokyo');
    expect(screen.getByTestId('jetlag-route-shift')).toHaveTextContent(/^\+8 h · /);
    expect(screen.getByTestId('jetlag-shift-plan')).toHaveTextContent(/8 days/);
    expect(screen.getAllByTestId('jetlag-shift--3-sleep').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('jetlag-shift--3-light').length).toBeGreaterThan(0);
    expect(screen.getByTestId('jetlag-tip-text')).toHaveTextContent(/^Go to bed 1 h earlier each night from Saturday\. On arrival, get outside between \d\d:\d\d and \d\d:\d\d\.$/);
    expect(screen.getByTestId('jetlag-chip-bed')).toHaveTextContent('Bedtime −1:00/night');
    await fireEvent.press(screen.getByTestId('jetlag-coach'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/coach', params: { ask: 'Adjust the plan for my flight time' } });
    expect(screen.getByTestId('jetlag-day--3')).toBeTruthy();
  });

  it('turns on shifting the alarm once the plan is saved', async () => {
    const updateUserData = jest.fn(async (patch: Partial<UserData>) => patch !== null);
    await render(withAppData(<JetLagScreen />, 'en', { updateUserData, userData: { ...defaultUserData(), onboardingDone: true, jetLagPlan: TRIP } }));
    await fireEvent(screen.getByTestId('jetlag-shift-alarm'), 'valueChange', true);
    expect(updateUserData).toHaveBeenCalledWith({ jetLagShiftAlarm: true });
  });

  it('asks to save a plan before the alarm can follow it', async () => {
    await render(withAppData(<JetLagScreen />));
    expect(screen.getByTestId('jetlag-route-empty')).toHaveTextContent('Plan a trip');
    expect(screen.getByText('Save the plan first to move the alarm with it')).toBeTruthy();
    expect(screen.getByTestId('jetlag-shift-alarm').props.disabled).toBe(true);
    expect(screen.queryByTestId('jetlag-shift-plan')).toBeNull();
  });

  it('tells the alarm screen when the plan moves the next alarm', async () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const trip: SavedJetLagPlan = { ...TRIP, departureDate: localIso(tomorrow), homeZone: 'Europe/Brussels', destZone: 'America/New_York' };
    const alarmView: AlarmView = { plan: { ...DEFAULT_ALARM_PLAN, enabled: true }, armed: null, events: [], problem: null, smartAvailable: true, smartLog: [] };
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarmView, userData: { ...defaultUserData(), onboardingDone: true, jetLagPlan: trip, jetLagShiftAlarm: true } }));
    expect(screen.getByTestId('alarm-jetlag')).toHaveTextContent(/^Your jet lag plan moves the next alarm to /);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarmView, userData: { ...defaultUserData(), onboardingDone: true, jetLagPlan: trip, jetLagShiftAlarm: false } }));
    expect(screen.queryByTestId('alarm-jetlag')).toBeNull();
  });
});
