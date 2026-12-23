import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { DEFAULT_ALARM_PLAN, type AlarmPlan } from '@/data/alarm';
import type { AlarmView } from '@/data/types';
import { allTranslations } from '@/i18n';

import { fixtureAlarmActions, withAppData } from './support/appData';
import { LAST_NIGHT_HM, TONIGHT_HM, tonightDays } from './support/tonightDays';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { AlarmSection } from '@/ui/sleep/tonight/AlarmSection';
import { PlannerSection } from '@/ui/sleep/tonight/PlannerSection';

const HapticAlarmScreen = () => <AlarmSection fromPlanner={null} />;
const SleepPlannerScreen = () => <PlannerSection onAlarm={() => undefined} />;

const PLAN: AlarmPlan = { ...DEFAULT_ALARM_PLAN, enabled: true, minutes: 6 * 60 + 45 };

function inHours(hours: number): number {
  return Math.floor(Date.now() / 1000) + hours * 3600;
}

function alarm(patch: Partial<AlarmView>): AlarmView {
  return { plan: DEFAULT_ALARM_PLAN, armed: null, events: [], problem: null, smartAvailable: true, smartLog: [], ...patch };
}

describe('Haptic alarm', () => {
  it('saves a new time only after a change', async () => {
    const save = jest.fn(async () => 'on-band' as const);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-save').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText('07:00')).toBeTruthy();
    await fireEvent(screen.getByTestId('alarm-enabled'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('alarm-earlier'));
    await fireEvent.press(screen.getByTestId('alarm-earlier'));
    expect(screen.getByText('06:50')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('alarm-hour-earlier'));
    await fireEvent.press(screen.getByTestId('alarm-hour-later'));
    await fireEvent.press(screen.getByTestId('alarm-hour-later'));
    expect(screen.getByText('07:50')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('alarm-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...DEFAULT_ALARM_PLAN, enabled: true, minutes: 7 * 60 + 50 }));
  });

  it.each([
    ['on-band', true],
    ['pending', false],
  ] as const)('shows a check only when the band took the alarm (%s)', async (outcome, checked) => {
    const save = jest.fn(async () => outcome);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarmActions: { ...fixtureAlarmActions(), save } }));
    expect(screen.getByTestId('alarm-save-reason')).toHaveTextContent('Nothing to save yet.');
    await fireEvent(screen.getByTestId('alarm-enabled'), 'valueChange', true);
    expect(screen.queryByTestId('alarm-save-reason')).toBeNull();
    await fireEvent.press(screen.getByTestId('alarm-save'));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(screen.queryAllByText('Saved')).toHaveLength(checked ? 1 : 0);
  });

  it('says when the alarm is on the band and when it is not yet', async () => {
    const wakeAt = inHours(30);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: PLAN, armed: { wakeAt, armedAt: inHours(-1), confirmed: true, rangEarlyAt: null } }) }));
    expect(screen.getByTestId('alarm-status-text').props.children).toMatch(/^Rings /);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: PLAN, armed: { wakeAt: inHours(-2), armedAt: inHours(-20), confirmed: true, rangEarlyAt: null } }) }));
    expect(screen.getByTestId('alarm-status-text').props.children).toMatch(/^Not on the band yet/);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: PLAN, armed: { wakeAt, armedAt: inHours(-1), confirmed: false, rangEarlyAt: null } }) }));
    expect(screen.getByTestId('alarm-status-text').props.children).toMatch(/^Not on the band yet/);
  });

  it('shows the problem and how the last alarm ended', async () => {
    const rang = inHours(-3);
    await render(
      withAppData(<HapticAlarmScreen />, 'en', {
        alarm: alarm({
          plan: PLAN,
          problem: { key: 'alarm.problem.rejected', params: { status: 'invalid-alarm-time' } },
          events: [
            { t: rang + 20, kind: 'haptics-ended', endedBy: 'stopped' },
            { t: rang, kind: 'fired', endedBy: null },
          ],
        }),
      }),
    );
    expect(screen.getByTestId('alarm-problem').props.children).toBe('The band refused the alarm (invalid-alarm-time).');
    expect(screen.getByTestId('alarm-last').props.children).toMatch(/stopped early with a double tap$/);
  });

  it('does not count a haptics test as an alarm ring', async () => {
    const buzz = inHours(-1);
    await render(
      withAppData(<HapticAlarmScreen />, 'en', {
        alarm: alarm({ plan: PLAN, events: [{ t: buzz + 2, kind: 'haptics-ended', endedBy: 'expired' }, { t: buzz, kind: 'haptics-fired', endedBy: null }] }),
      }),
    );
    expect(screen.queryByTestId('alarm-last')).toBeNull();
  });

  it('tests the alarm buzz', async () => {
    const ring = jest.fn(async () => true);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarmActions: { ...fixtureAlarmActions(), ring } }));
    await fireEvent.press(screen.getByTestId('alarm-test'));
    expect(ring).toHaveBeenCalled();
    expect(screen.queryByTestId('not-built-alarm')).toBeNull();
  });

  it('saves the Readiness alarm with its window and explains when checks start', async () => {
    const save = jest.fn(async () => 'on-band' as const);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarmActions: { ...fixtureAlarmActions(), save }, alarm: alarm({ plan: PLAN }) }));
    await fireEvent.press(screen.getByText('When Readiness looks high'));
    await fireEvent.press(screen.getByText('45 min'));
    expect(screen.getByTestId('alarm-mode-body').props.children).toMatch(/^From 06:00 the phone connects.*Readiness/);
    await fireEvent.press(screen.getByTestId('alarm-save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...PLAN, mode: 'window', windowMin: 45 }));
  });

  it('runs smart wake in the chosen window', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...PLAN, mode: 'goal', windowMin: 45 } }) }));
    expect(screen.getByTestId('alarm-mode-body').props.children).toMatch(/^From 06:00 .*sleep goal/);
    expect(screen.getByTestId('alarm-window-line')).toHaveTextContent('Buzzes between 06:00 and 06:45');
  });

  it('picks the sleep goal for smart wake and shows what each tier asks for', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<HapticAlarmScreen />, 'en', { days: tonightDays(), alarm: alarm({ plan: { ...PLAN, mode: 'goal' } }), updateUserData }));
    expect(screen.getByTestId('alarm-tier-peak').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('alarm-tier-peak-value').props.children).toBe(TONIGHT_HM);
    expect(screen.getByText('About 85 %')).toBeTruthy();
    expect(screen.getByTestId('alarm-goal-note').props.children).toBe(`Tonight your sleep need is ${TONIGHT_HM}. If you reach the goal before 06:15, smart wake waits for the window. If you don’t reach it, you still wake at 06:45.`);
    await fireEvent.press(screen.getByTestId('alarm-tier-getBy'));
    expect(updateUserData).toHaveBeenCalledWith({ sleepGoal: 'getBy' });
    await fireEvent.press(screen.getByTestId('alarm-tier-peak'));
    expect(updateUserData).toHaveBeenCalledWith({ sleepGoal: 'peak' });
  });

  it('says when there is no sleep need yet for the goal', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'nl', { days: [], alarm: alarm({ plan: { ...PLAN, mode: 'goal' } }) }));
    expect(screen.queryByTestId('alarm-tier-peak-value')).toBeNull();
    expect(screen.getByTestId('alarm-goal-note').props.children).toMatch(/^Er is nog geen slaapbehoefte voor vannacht/);
    expect(screen.getByText('Als Readiness hoog lijkt')).toBeTruthy();
  });

  it('offers only the exact time where smart wake cannot run', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...PLAN, mode: 'window' }, smartAvailable: false }) }));
    expect(screen.queryByText('Window')).toBeNull();
    expect(screen.queryByText('When Readiness looks high')).toBeNull();
    expect(screen.getByText(/only the exact time works/)).toBeTruthy();
  });

  it('says when a smart wake already rang', async () => {
    const wakeAt = inHours(1);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: PLAN, armed: { wakeAt, armedAt: inHours(-8), confirmed: true, rangEarlyAt: inHours(-0.5) } }) }));
    expect(screen.getByTestId('alarm-status-text').props.children).toMatch(/^Rings /);
    expect(screen.getByTestId('alarm-rang-early').props.children).toMatch(/^Rang early at \d\d:\d\d$/);
  });

  it('the alarm screen shows the audit row', async () => {
    const at = inHours(-30);
    const smartLog = [
      { rangAt: at, epochT: at - 40, reason: 'light' as const, live: 'light' as const, morning: 'deep' as const },
      { rangAt: at + 86_400, epochT: at + 86_360, reason: 'light' as const, live: 'light' as const, morning: 'light' as const },
      { rangAt: at + 90_000, epochT: at + 89_960, reason: 'awake' as const, live: 'wake' as const, morning: null },
    ];
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...PLAN, mode: 'window' }, smartLog }) }));
    expect(screen.getByTestId('alarm-audit').props.children).toBe('Checked the next morning: 2 smart rings, 1 in deep sleep by then');
    await render(withAppData(<HapticAlarmScreen />, 'nl', { alarm: alarm({ plan: { ...PLAN, mode: 'window' }, smartLog: smartLog.slice(0, 1) }) }));
    expect(screen.getByTestId('alarm-audit').props.children).toBe('De volgende ochtend nagekeken: 1 slim wekmoment, waarvan 1 toen in diepe slaap');
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...PLAN, mode: 'window' }, smartLog: smartLog.slice(2) }) }));
    expect(screen.queryByTestId('alarm-audit')).toBeNull();
  });

  it('no smart-wake copy promises less grogginess or light sleep', () => {
    const smartKey = /^(alarm\.smart\.|alarm\.battery\.|alarmx\.(readiness|deep|tier|smart|audit|goal)|sleepx\.alarm)/;
    for (const language of ['en', 'nl'] as const) {
      const entries = Object.entries(allTranslations[language]).filter(([key]) => smartKey.test(key));
      expect(entries.length).toBeGreaterThan(8);
      for (const [key, value] of entries) expect([key, value]).not.toEqual([key, expect.stringMatching(/groggy|\bsuf|light sleep|light-sleep|light moment|lichte slaap|licht moment|fris wakker|refreshed/i)]);
    }
    expect(allTranslations.en['alarmx.deepHint']).toMatch(/tries to avoid waking you from deep sleep/);
    expect(allTranslations.nl['alarmx.deepHint']).toMatch(/probeert je niet uit diepe slaap te wekken/);
  });

  it('the goal alarm and the planner use tonight’s need, not last night’s', async () => {
    expect(TONIGHT_HM).not.toBe(LAST_NIGHT_HM);
    await render(withAppData(<HapticAlarmScreen />, 'en', { days: tonightDays(), alarm: alarm({ plan: PLAN }) }));
    await render(withAppData(<HapticAlarmScreen />, 'en', { days: tonightDays(), alarm: alarm({ plan: { ...PLAN, mode: 'goal' } }) }));
    expect(screen.getByTestId('alarm-tier-peak-value').props.children).toBe(TONIGHT_HM);
    await render(withAppData(<SleepPlannerScreen />, 'en', { days: tonightDays(), alarm: alarm({ plan: PLAN }) }));
    expect(screen.getByTestId('goal-peak')).toHaveTextContent(new RegExp(`100% of need · ${TONIGHT_HM}$`));
  });

  it('shows the planned time on the planner card', async () => {
    await render(withAppData(<SleepPlannerScreen />, 'en', { alarm: alarm({ plan: PLAN }) }));
    expect(screen.getByTestId('planner-alarm-time').props.children).toBe('06:45');
    expect(screen.getByTestId('planner-alarm-state').props.children).toBe('Not on the band yet');
  });
});

describe('Haptic alarm battery notice', () => {
  const SMART: AlarmPlan = { ...PLAN, mode: 'window', windowMin: 30 };

  it('asks to lift battery optimisation while smart wake is on', async () => {
    const openBatterySettings = jest.fn(() => true);
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: SMART, batteryOptimised: true }), alarmActions: { ...fixtureAlarmActions(), openBatterySettings } }));
    expect(screen.getByTestId('alarm-battery')).toBeTruthy();
    expect(screen.getByText('Battery saving may delay the wake checks')).toBeTruthy();
    expect(screen.getByText('Android can put OpenHoop to sleep overnight. Then the band may buzz late in the window, or only at 06:45.')).toBeTruthy();
    expect(screen.getByText('Pick Unrestricted for OpenHoop, then come back.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('alarm-battery-open'));
    expect(openBatterySettings).toHaveBeenCalledTimes(1);
  });

  it('shows nothing when the phone leaves the app alone, cannot tell, or the alarm is exact', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: SMART, batteryOptimised: false }) }));
    expect(screen.queryByTestId('alarm-battery')).toBeNull();
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: SMART, batteryOptimised: null }) }));
    expect(screen.queryByTestId('alarm-battery')).toBeNull();
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: PLAN, batteryOptimised: true }) }));
    expect(screen.queryByTestId('alarm-battery')).toBeNull();
    await render(withAppData(<HapticAlarmScreen />, 'en', { alarm: alarm({ plan: { ...SMART, enabled: false }, batteryOptimised: true }) }));
    expect(screen.queryByTestId('alarm-battery')).toBeNull();
  });

  it('reads in Dutch', async () => {
    await render(withAppData(<HapticAlarmScreen />, 'nl', { alarm: alarm({ plan: SMART, batteryOptimised: true }) }));
    expect(screen.getByText('Batterijbesparing kan de wekcontroles vertragen')).toBeTruthy();
  });
});
