import type { AlarmEvent } from '@openhoop/core';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { MONDAY_FIRST, WINDOW_CHOICES_MIN, confirmedAlarm, nextWakeAt, rangEarly, sameDays, shiftMinutes, toggleDay, type AlarmMode, type AlarmPlan } from '@/data/alarm';
import { GOAL_WINDOW_S, goalNeedS } from '@/data/smartWake';
import { smartWakeAudit } from '@/data/smartWakeLog';
import { useAppData } from '@/data/context';
import { formatHm, formatMinutes } from '@/data/dailyDerived';
import { tonightNeedS } from '@/data/sleepDerived';
import { jetLagWakeOverrides } from '@/data/jetLag';
import { countKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatClock, formatShortDay } from '@/lib/format';
import { isIos } from '@/lib/platform';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, RadioRow, Segmented } from '@/ui/controls';
import { Callout } from '@/ui/daily/bits';
import { fitsSideBySide, useLayout } from '@/ui/layout';
import { GuideTarget, useGuideSignal } from '@/ui/guide/GuideProvider';
import { ToggleRow } from '@/ui/manage/rows';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';

const STEP_MIN = 5;
const HOUR_MIN = 60;
const RING_WINDOW_S = 120;
const DAY_MIN = 1440;
const DAY_DOT_DP = 44;
const ACTION_MIN_DP = 184;

type WindowChoice = 'off' | `${number}`;

function clockAt(unixS: number): string {
  return formatClock(unixS, deviceTzOffsetS(new Date(unixS * 1000)));
}

function localDay(unixS: number): string {
  return unixToIsoDate(unixS, deviceTzOffsetS(new Date(unixS * 1000)));
}

export function wakeLabel(t: TFunction, language: 'nl' | 'en', unixS: number, nowS: number): string {
  const time = formatClock(unixS, deviceTzOffsetS(new Date(unixS * 1000)));
  const day = localDay(unixS);
  if (day === localDay(nowS)) return t('alarm.today', { time });
  if (day === localDay(nowS + 86_400)) return t('alarm.tomorrow', { time });
  return t('alarm.onDay', { day: formatShortDay(day, language), time });
}

export function lastRing(events: readonly AlarmEvent[]): { at: number; endedBy: AlarmEvent['endedBy'] } | null {
  const fired = events.find((event) => event.kind === 'fired' || event.kind === 'app-fired');
  if (fired === undefined) return null;
  const ended = events.find((event) => event.kind === 'haptics-ended' && event.t >= fired.t && event.t <= fired.t + RING_WINDOW_S);
  return { at: fired.t, endedBy: ended?.endedBy ?? null };
}

function samePlan(a: AlarmPlan, b: AlarmPlan): boolean {
  return a.enabled === b.enabled && a.minutes === b.minutes && a.mode === b.mode && a.windowMin === b.windowMin && sameDays(a.days, b.days);
}

export function plannerMinutes(raw: string | null): number | null {
  if (raw === null || !/^\d{1,4}$/.test(raw)) return null;
  const minutes = Number(raw);
  return minutes >= 0 && minutes < DAY_MIN ? minutes : null;
}

function weekdayName(day: number, language: 'nl' | 'en', style: 'long' | 'narrow'): string {
  const sunday = Date.UTC(2024, 0, 7);
  return new Date(sunday + day * 86_400_000).toLocaleDateString(language === 'nl' ? 'nl-NL' : 'en-GB', { weekday: style, timeZone: 'UTC' });
}

export function AlarmSection({ fromPlanner }: { fromPlanner: number | null }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const actionsStacked = !fitsSideBySide(useLayout(), 0, ACTION_MIN_DP, 2, spacing.md);
  const { alarm, alarmActions, device, days, userData } = useAppData();
  const [edit, setEdit] = useState<AlarmPlan | null>(() => (fromPlanner === null || (alarm.plan.enabled && alarm.plan.minutes === fromPlanner) ? null : { ...alarm.plan, enabled: true, minutes: fromPlanner }));
  const draft = edit ?? alarm.plan;
  const signal = useGuideSignal();
  const setDraft = (change: (plan: AlarmPlan) => AlarmPlan): void => {
    const next = change(draft);
    if (next.enabled && !draft.enabled) signal('alarm.enabled');
    if (next.minutes !== draft.minutes) signal('alarm.changed');
    setEdit(next);
  };
  const [saving, setSaving] = useState(false);
  const [ringing, setRinging] = useState(false);
  const nowS = Math.floor(Date.now() / 1000);
  const need = goalNeedS(tonightNeedS(days, days.length - 1), userData.sleepGoal);
  const shiftPlan = userData.jetLagShiftAlarm ? userData.jetLagPlan : null;
  const overrides = useMemo(() => (shiftPlan === null ? [] : jetLagWakeOverrides(shiftPlan)), [shiftPlan]);

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      await alarmActions.save(draft);
      setEdit(null);
      signal('alarm.saved');
    } finally {
      setSaving(false);
    }
  };
  const ring = async (): Promise<void> => {
    setRinging(true);
    try {
      await alarmActions.ring();
    } finally {
      setRinging(false);
    }
  };

  const armed = confirmedAlarm(alarm.armed, nowS);
  const early = rangEarly(alarm.armed, nowS);
  const status = armed !== null ? t('alarm.status.armed', { when: wakeLabel(t, language, armed.wakeAt, nowS) }) : t(alarm.plan.enabled ? 'alarm.status.pending' : 'alarm.status.off');
  const smartOk = alarm.smartAvailable;
  const audit = smartWakeAudit(alarm.smartLog);
  const mode: AlarmMode = smartOk ? draft.mode : 'exact';
  const startMin = mode === 'goal' ? GOAL_WINDOW_S / 60 : draft.windowMin;
  const time = formatMinutes(draft.minutes);
  const modeBody =
    mode === 'exact'
      ? t('sleepx.alarmExact')
      : t(mode === 'goal' ? 'alarm.smart.howGoal' : 'alarm.smart.howWindow', {
          start: formatMinutes(shiftMinutes(draft.minutes, -startMin)),
          time,
        });
  const windowLine = !draft.enabled
    ? t('alarmx.offLine')
    : mode === 'exact'
      ? t('alarmx.exactLine', { time })
      : t('alarmx.window', { start: formatMinutes(shiftMinutes(draft.minutes, -startMin)), end: time });
  const rang = lastRing(alarm.events);
  const busy = saving || device.connection === 'syncing' || device.connection === 'connecting';
  const windowValue: WindowChoice = mode === 'window' ? `${draft.windowMin}` : 'off';
  const nowDate = new Date(nowS * 1000);
  const plainWake = nextWakeAt(draft.minutes, nowDate, draft.days);
  const shiftedWake = overrides.length === 0 ? plainWake : nextWakeAt(draft.minutes, nowDate, draft.days, overrides);

  const setMode = (next: AlarmMode): void => setDraft((plan) => ({ ...plan, mode: next }));
  const setWindow = (value: WindowChoice): void =>
    setDraft((plan) => (value === 'off' ? { ...plan, mode: 'exact' } : { ...plan, mode: 'window', windowMin: Number(value) }));

  const stepper = (delta: number, glyph: string, testID: string, label: string) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => setDraft((plan) => ({ ...plan, minutes: shiftMinutes(plan.minutes, delta) }))}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <AppText variant="title">{glyph}</AppText>
    </Pressable>
  );

  return (
    <View testID="sleep-alarm" style={{ gap: spacing.md }}>
        <GuideTarget id="alarm.time" style={{ alignItems: 'center', gap: spacing.sm, opacity: draft.enabled ? 1 : 0.6 }}>
          <Num size={96} testID="alarm-time" adjustsFontSizeToFit>
            {time}
          </Num>
          <AppText variant="body" color={colors.levelC} testID="alarm-window-line">
            {windowLine}
          </AppText>
          <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs }}>
            {stepper(-HOUR_MIN, '«', 'alarm-hour-earlier', t('alarm.hourEarlier'))}
            {stepper(-STEP_MIN, '−', 'alarm-earlier', t('alarm.earlier'))}
            {stepper(STEP_MIN, '+', 'alarm-later', t('alarm.later'))}
            {stepper(HOUR_MIN, '»', 'alarm-hour-later', t('alarm.hourLater'))}
          </View>
        </GuideTarget>
      {edit !== null && fromPlanner !== null && edit.minutes === fromPlanner ? (
        <AppText variant="label" muted testID="alarm-from-planner">
          {t('alarmx.fromPlanner')}
        </AppText>
      ) : null}

      {draft.enabled && shiftedWake !== plainWake ? (
        <AppText variant="label" color={colors.levelC} testID="alarm-jetlag">
          {t('alarmx.jetLagMoves', { when: wakeLabel(t, language, shiftedWake, nowS) })}
        </AppText>
      ) : null}

      <GuideTarget id="alarm.enabled">
      <Card style={{ paddingVertical: spacing.xs }}>
        <ToggleRow title={t('alarm.enabled')} subtitle={t('sleepx.alarmIntro')} value={draft.enabled} onChange={(enabled) => setDraft((plan) => ({ ...plan, enabled }))} testID="alarm-enabled" />
      </Card>
      </GuideTarget>

      <AppText variant="section" accessibilityRole="header" style={{ marginTop: spacing.sm }}>
        {t('alarmx.type')}
      </AppText>
      <View style={{ gap: 10 }} accessibilityRole="radiogroup">
        <RadioRow label={t('alarmx.exact')} subtitle={t('alarmx.exactHint', { time })} selected={mode === 'exact'} onSelect={() => setMode('exact')} testID="alarm-type-exact" />
        {smartOk ? (
          <>
            <RadioRow
              label={t('alarmx.goal')}
              subtitle={need === null ? t('alarmx.goalHintNoNeed') : t('alarmx.goalHint', { need: formatHm(need) })}
              selected={mode === 'goal'}
              onSelect={() => setMode('goal')}
              testID="alarm-type-goal"
            />
            <RadioRow label={t('alarmx.green')} subtitle={t('alarmx.greenHint')} selected={mode === 'window'} onSelect={() => setMode('window')} testID="alarm-type-window" />
          </>
        ) : null}
      </View>

      {smartOk ? (
        <View style={{ gap: 10, marginTop: spacing.sm }}>
          <AppText variant="section" accessibilityRole="header">
            {t('alarmx.smartWindow')}
          </AppText>
          {mode === 'goal' ? (
            <AppText variant="label" muted testID="alarm-goal-window">
              {t('alarmx.goalWindow')}
            </AppText>
          ) : (
            <Segmented<WindowChoice>
              value={windowValue}
              onChange={setWindow}
              options={[{ value: 'off', label: t('alarmx.off') }, ...WINDOW_CHOICES_MIN.map((minutes) => ({ value: `${minutes}` as const, label: t('alarm.window.minutes', { minutes }) }))]}
              testID="alarm-window"
            />
          )}
        </View>
      ) : null}

      <AppText variant="label" muted testID="alarm-mode-body">
        {modeBody}
      </AppText>

      <View style={{ gap: 10, marginTop: spacing.sm }}>
        <AppText variant="section" accessibilityRole="header">
          {t('alarmx.repeat')}
        </AppText>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }} testID="alarm-days">
          {MONDAY_FIRST.map((day) => {
            const on = draft.days.includes(day);
            const only = on && draft.days.length === 1;
            return (
              <Pressable
                key={day}
                testID={`alarm-day-${day}`}
                accessibilityRole="checkbox"
                accessibilityLabel={weekdayName(day, language, 'long')}
                accessibilityState={{ checked: on, disabled: only }}
                disabled={only}
                onPress={() => setDraft((plan) => ({ ...plan, days: toggleDay(plan.days, day) }))}
                hitSlop={{ top: 4, bottom: 4 }}
                style={{ flex: 1, maxWidth: DAY_DOT_DP, aspectRatio: 1, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.purple : colors.surfaceAlt }}>
                <AppText variant="bodyStrong" maxFontSizeMultiplier={1.2} color={on ? colors.primaryOn : colors.textMuted}>
                  {weekdayName(day, language, 'narrow').toUpperCase()}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <AppText variant="caption" muted>
          {t('alarmx.repeatHint')}
        </AppText>
        {smartOk ? (
          <AppText variant="caption" muted testID="alarm-rearm-note">
            {t('alarmx.rearmNote')}
          </AppText>
        ) : draft.days.length < 7 ? (
          <AppText variant="label" color={colors.warning} testID="alarm-rearm-warning">
            {t('alarmx.rearmWarning')}
          </AppText>
        ) : null}
      </View>

      <View style={{ flexDirection: actionsStacked ? 'column' : 'row', gap: spacing.md, marginTop: spacing.sm }} testID="alarm-actions">
        <Button
          label={ringing ? t('alarm.ringing') : t('alarmx.testVibration')}
          variant="soft"
          icon="load"
          onPress={() => void ring()}
          disabled={busy || ringing}
          testID="alarm-test"
          style={actionsStacked ? undefined : { flex: 1.6 }}
        />
        <GuideTarget id="alarm.save" style={actionsStacked ? undefined : { flex: 1 }}>
          <Button label={saving ? t('alarm.saving') : t('common.save')} onPress={() => void save()} disabled={busy || samePlan(draft, alarm.plan)} testID="alarm-save" />
        </GuideTarget>
      </View>

      <Card testID="alarm-status" style={{ gap: 6 }}>
        <AppText variant="label" muted>
          {t('alarm.status.title')}
        </AppText>
        <AppText variant="bodyStrong" testID="alarm-status-text">
          {status}
        </AppText>
        {early !== null ? (
          <AppText variant="label" muted testID="alarm-rang-early">
            {t('alarm.status.rangEarly', { time: clockAt(early) })}
          </AppText>
        ) : null}
        {alarm.problem !== null ? (
          <AppText variant="label" color={colors.warning} testID="alarm-problem">
            {t(alarm.problem.key, alarm.problem.params)}
          </AppText>
        ) : null}
        {rang !== null ? (
          <AppText variant="label" muted testID="alarm-last">
            {t(rang.endedBy === 'stopped' ? 'alarm.lastStopped' : rang.endedBy === 'expired' ? 'alarm.lastExpired' : 'alarm.last', {
              when: wakeLabel(t, language, Math.round(rang.at / 60) * 60, nowS),
            })}
          </AppText>
        ) : null}
      </Card>

      <View style={{ gap: spacing.sm }} testID="alarm-smart">
        <AppText variant="bodyStrong">{t('alarm.smartTitle')}</AppText>
        <AppText variant="label" muted>
          {smartOk ? t(isIos() ? 'alarm.smart.needsIos' : 'alarm.smart.needs') : t(isIos() ? 'alarm.smart.unavailableIos' : 'alarm.smart.unavailable')}
        </AppText>
        {smartOk && audit.judged > 0 ? (
          <AppText variant="label" muted testID="alarm-audit">
            {t(countKey(audit.judged, 'alarmx.auditOne', 'alarmx.audit'), { judged: audit.judged, deep: audit.inDeep })}
          </AppText>
        ) : null}
      </View>

      {draft.enabled && mode !== 'exact' && alarm.batteryOptimised === true ? (
        <Card tone="warning" testID="alarm-battery" style={{ gap: spacing.sm }}>
          <AppText variant="bodyStrong">{t('alarm.battery.title')}</AppText>
          <AppText variant="label" muted>
            {t('alarm.battery.body')}
          </AppText>
          {alarmActions.openBatterySettings === undefined ? null : (
            <Button
              label={t('alarm.battery.open')}
              variant="secondary"
              compact
              onPress={() => void alarmActions.openBatterySettings?.()}
              testID="alarm-battery-open"
              style={{ alignSelf: 'flex-start' }}
            />
          )}
        </Card>
      ) : null}

      <Callout title={t('alarm.howTitle')} body={t('alarm.howBody')} />
    </View>
  );
}
