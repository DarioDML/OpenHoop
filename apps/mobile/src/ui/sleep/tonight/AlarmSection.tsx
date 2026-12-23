import type { AlarmEvent } from '@openhoop/core';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { MONDAY_FIRST, WINDOW_CHOICES_MIN, activeOneDay, activeSkip, canStillRing, confirmedAlarm, heldUntil, nextRing, nextWakeAt, oneDayFor, rangEarly, sameDays, shiftMinutes, skipNext, toggleDay, wakeAtOn, withOneDayTime, type AlarmMode, type AlarmPlan, type OneDayTime } from '@/data/alarm';
import { SLEEP_GOAL_FRACTION } from '@/data/smartWake';
import { smartWakeAudit } from '@/data/smartWakeLog';
import { useAppData } from '@/data/context';
import { formatHm, formatMinutes } from '@/data/dailyDerived';
import { tonightNeedS } from '@/data/sleepDerived';
import { alarmWakeOverrides } from '@/data/jetLag';
import type { SleepGoal } from '@/data/userData';
import { countKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatClock, formatShortDay } from '@/lib/format';
import { isIos } from '@/lib/platform';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, RadioRow, Segmented, Toggle } from '@/ui/controls';
import { Callout } from '@/ui/daily/bits';
import { fitsSideBySide, useLayout } from '@/ui/layout';
import { GuideTarget, useGuideSignal } from '@/ui/guide/GuideProvider';
import { NoteBox } from '@/ui/manage/NoteBox';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';
import { useButtonAction } from '@/ui/useButtonAction';

const STEP_MIN = 5;
const HOUR_MIN = 60;
const RING_WINDOW_S = 120;
const DAY_MIN = 1440;
const DAY_DOT_DP = 44;
const ACTION_MIN_DP = 184;

type WindowChoice = 'off' | `${number}`;

const GOAL_TIERS: readonly SleepGoal[] = ['peak', 'plan', 'getBy'];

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
  const { alarm, alarmActions, device, days, userData, updateUserData } = useAppData();
  const [edit, setEdit] = useState<AlarmPlan | null>(() => (fromPlanner === null || (alarm.plan.enabled && alarm.plan.minutes === fromPlanner) ? null : { ...alarm.plan, enabled: true, minutes: fromPlanner }));
  const draft = edit ?? alarm.plan;
  const signal = useGuideSignal();
  const setDraft = (change: (plan: AlarmPlan) => AlarmPlan): void => {
    const next = change(draft);
    if (next.enabled && !draft.enabled) signal('alarm.enabled');
    if (next.minutes !== draft.minutes) signal('alarm.changed');
    setEdit(next);
  };
  const [oneDay, setOneDay] = useState<OneDayTime | null>(null);
  const [saving, setSaving] = useState(false);
  const [ringing, setRinging] = useState(false);
  const nowS = Math.floor(Date.now() / 1000);
  const need = tonightNeedS(days, days.length - 1);
  const goalTier: SleepGoal = userData.sleepGoal ?? 'peak';
  const { jetLagPlan, jetLagShiftAlarm } = userData;
  const overrides = useMemo(() => alarmWakeOverrides({ jetLagPlan, jetLagShiftAlarm }), [jetLagPlan, jetLagShiftAlarm]);

  const save = useButtonAction(async () => {
    const outcome = await alarmActions.save({ ...draft, skip: alarm.plan.skip, oneDay: oneDayFor(alarm.plan.oneDay, draft.days) });
    setEdit(null);
    signal('alarm.saved');
    return outcome === 'on-band';
  });
  const savePlan = async (plan: AlarmPlan): Promise<void> => {
    setSaving(true);
    try {
      await alarmActions.save(plan);
      setOneDay(null);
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
  const time = formatMinutes(draft.minutes);
  const windowFrom = formatMinutes(shiftMinutes(draft.minutes, -draft.windowMin));
  const modeBody =
    mode === 'exact'
      ? t('sleepx.alarmExact')
      : t(mode === 'goal' ? 'alarm.smart.howGoal' : 'alarm.smart.howWindow', { start: windowFrom, time });
  const windowLine = !draft.enabled
    ? t('alarmx.offLine')
    : mode === 'exact'
      ? t('alarmx.exactLine', { time })
      : t('alarmx.window', { start: windowFrom, end: time });
  const rang = lastRing(alarm.events);
  const bandBusy = device.connection === 'syncing' || device.connection === 'connecting';
  const busy = saving || save.busy || bandBusy;
  const unchanged = samePlan(draft, alarm.plan);
  const windowValue: WindowChoice = mode === 'exact' ? 'off' : `${draft.windowMin}`;
  const nowDate = new Date(nowS * 1000);
  const plainWake = nextWakeAt(draft.minutes, nowDate, draft.days);
  const shiftedWake = overrides.length === 0 ? plainWake : nextWakeAt(draft.minutes, nowDate, draft.days, overrides);
  const skipped = alarm.plan.enabled ? activeSkip(alarm.plan, nowDate, overrides) : null;
  const upcoming = alarm.plan.enabled && skipped === null ? nextRing(alarm.plan, nowDate, overrides, alarm.armed).wakeAt : null;
  const changed = alarm.plan.enabled ? activeOneDay(alarm.plan, nowDate, overrides) : null;
  const held = alarm.plan.enabled ? heldUntil(alarm.plan, nowDate, overrides, alarm.armed) : null;
  const fixed = busy || held !== null;
  const oneDayOk = oneDay !== null && canStillRing(wakeAtOn(oneDay.date, oneDay.minutes), nowDate);

  const setMode = (next: AlarmMode): void => setDraft((plan) => ({ ...plan, mode: next }));
  const setWindow = (value: WindowChoice): void =>
    setDraft((plan) => (value === 'off' ? { ...plan, mode: 'exact' } : { ...plan, mode: plan.mode === 'exact' ? 'goal' : plan.mode, windowMin: Number(value) }));
  const chooseTier = (tier: SleepGoal): void => {
    if (tier !== userData.sleepGoal) void updateUserData({ sleepGoal: tier });
  };
  const batteryNotice = draft.enabled && mode !== 'exact' && alarm.batteryOptimised === true;

  const stepTime = (delta: number): void => setDraft((plan) => ({ ...plan, minutes: shiftMinutes(plan.minutes, delta) }));
  const stepOneDay = (delta: number): void => setOneDay((day) => (day === null ? null : { ...day, minutes: Math.min(DAY_MIN - STEP_MIN, Math.max(0, day.minutes + delta)) }));
  const stepper = (delta: number, glyph: string, testID: string, label: string, step: (delta: number) => void) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => step(delta)}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <AppText variant="title">{glyph}</AppText>
    </Pressable>
  );

  return (
    <View testID="sleep-alarm" style={{ gap: spacing.md }}>
      <GuideTarget id="alarm.enabled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 }}>
          <AppText variant="title" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
            {t('alarm.enabled')}
          </AppText>
          <Toggle value={draft.enabled} onChange={(enabled) => setDraft((plan) => ({ ...plan, enabled }))} label={t('alarm.enabled')} testID="alarm-enabled" />
        </View>
      </GuideTarget>

      <GuideTarget id="alarm.time" style={{ alignItems: 'center', gap: spacing.sm, opacity: draft.enabled ? 1 : 0.6 }}>
        <Num size={88} testID="alarm-time" adjustsFontSizeToFit>
          {time}
        </Num>
        <AppText variant="body" color={colors.levelC} testID="alarm-window-line" style={{ textAlign: 'center' }}>
          {windowLine}
        </AppText>
        <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs }}>
          {stepper(-HOUR_MIN, '«', 'alarm-hour-earlier', t('alarm.hourEarlier'), stepTime)}
          {stepper(-STEP_MIN, '−', 'alarm-earlier', t('alarm.earlier'), stepTime)}
          {stepper(STEP_MIN, '+', 'alarm-later', t('alarm.later'), stepTime)}
          {stepper(HOUR_MIN, '»', 'alarm-hour-later', t('alarm.hourLater'), stepTime)}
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

      <AppText variant="label" muted accessibilityRole="header" style={{ marginTop: spacing.sm, fontWeight: '600' }}>
        {t('alarmx.type')}
      </AppText>
      <View style={{ gap: 10 }} accessibilityRole="radiogroup">
        <RadioRow label={t('alarmx.exact')} subtitle={t('alarmx.exactHint', { time })} selected={mode === 'exact'} onSelect={() => setMode('exact')} testID="alarm-type-exact" />
        {smartOk ? (
          <>
            <RadioRow label={t('alarmx.goal')} subtitle={t('alarmx.goalHint', { time })} selected={mode === 'goal'} onSelect={() => setMode('goal')} testID="alarm-type-goal" />
            <RadioRow label={t('alarmx.readiness')} subtitle={t('alarmx.readinessHint')} selected={mode === 'window'} onSelect={() => setMode('window')} testID="alarm-type-window" />
          </>
        ) : null}
      </View>

      {mode === 'goal' ? (
        <View style={{ gap: 10, marginTop: spacing.sm }} testID="alarm-goal">
          <AppText variant="label" muted accessibilityRole="header" style={{ fontWeight: '600' }}>
            {t('alarmx.goalTitle')}
          </AppText>
          <View style={{ gap: 10 }} accessibilityRole="radiogroup">
            {GOAL_TIERS.map((tier) => (
              <RadioRow
                key={tier}
                label={t(`alarmx.tier.${tier}`)}
                subtitle={t(`alarmx.tier.${tier}Hint`)}
                value={need === null ? undefined : formatHm(need * SLEEP_GOAL_FRACTION[tier])}
                selected={goalTier === tier}
                onSelect={() => chooseTier(tier)}
                testID={`alarm-tier-${tier}`}
              />
            ))}
          </View>
          <AppText variant="label" muted testID="alarm-goal-note">
            {need === null ? t('alarmx.goalNoteNoNeed', { time }) : t('alarmx.goalNote', { need: formatHm(need), start: windowFrom, time })}
          </AppText>
        </View>
      ) : null}

      {batteryNotice ? (
        <NoteBox icon="alert" tone="warning" title={t('alarm.battery.title')} body={t('alarm.battery.body', { time })} testID="alarm-battery">
          {alarmActions.openBatterySettings === undefined ? null : (
            <Button
              label={t('alarm.battery.open')}
              icon="link"
              compact
              onPress={() => void alarmActions.openBatterySettings?.()}
              testID="alarm-battery-open"
              style={{ alignSelf: 'flex-start', marginTop: spacing.xs }}
            />
          )}
          <AppText variant="label" color={colors.textSoft}>
            {t('alarm.battery.after')}
          </AppText>
        </NoteBox>
      ) : null}

      {smartOk ? (
        <View style={{ gap: 10, marginTop: spacing.sm }}>
          <AppText variant="label" muted accessibilityRole="header" style={{ fontWeight: '600' }}>
            {t('alarmx.smartWindow')}
          </AppText>
          <Segmented<WindowChoice>
            value={windowValue}
            onChange={setWindow}
            options={[{ value: 'off', label: t('alarmx.off') }, ...WINDOW_CHOICES_MIN.map((minutes) => ({ value: `${minutes}` as const, label: t('alarm.window.minutes', { minutes }) }))]}
            testID="alarm-window"
          />
        </View>
      ) : null}

      <AppText variant="label" muted testID="alarm-mode-body">
        {modeBody}
      </AppText>

      <View style={{ gap: 10, marginTop: spacing.sm }}>
        <AppText variant="label" muted accessibilityRole="header" style={{ fontWeight: '600' }}>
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

      <View style={{ flexDirection: actionsStacked ? 'column' : 'row', alignItems: actionsStacked ? 'stretch' : 'flex-start', gap: spacing.md, marginTop: spacing.sm }} testID="alarm-actions">
        <Button
          label={ringing ? t('alarm.ringing') : t('alarmx.testVibration')}
          variant="soft"
          icon="bolt"
          onPress={() => void ring()}
          disabled={busy || ringing}
          testID="alarm-test"
          style={actionsStacked ? undefined : { flex: 1 }}
        />
        <GuideTarget id="alarm.save" style={actionsStacked ? undefined : { flex: 1 }}>
          <Button
            label={save.busy ? t('alarm.saving') : t('common.save')}
            onPress={() => void save.run()}
            busy={save.busy}
            done={save.done}
            disabled={busy || unchanged}
            reason={unchanged ? t('alarm.saveNoChange') : bandBusy ? t('alarm.saveBandBusy') : null}
            testID="alarm-save"
          />
        </GuideTarget>
      </View>

      <Card testID="alarm-status" style={{ gap: 6 }}>
        <AppText variant="label" muted>
          {t('alarm.status.title')}
        </AppText>
        <AppText variant="bodyStrong" testID="alarm-status-text">
          {status}
        </AppText>
        {changed !== null ? (
          <>
            <AppText variant="label" muted testID="alarm-one-day">
              {t('alarmx.oneDayActive', { when: wakeLabel(t, language, changed.wakeAt, nowS), usual: formatMinutes(changed.usual) })}
            </AppText>
            {armed !== null && armed.wakeAt !== changed.wakeAt && localDay(armed.wakeAt) === localDay(changed.wakeAt) ? (
              <AppText variant="label" color={colors.warning} testID="alarm-one-day-pending">
                {t('alarmx.oneDayPending', { when: wakeLabel(t, language, armed.wakeAt, nowS) })}
              </AppText>
            ) : null}
            <Button
              label={t('alarmx.oneDayUndo', { usual: formatMinutes(changed.usual) })}
              variant="tertiary"
              compact
              disabled={fixed}
              onPress={() => void savePlan({ ...alarm.plan, oneDay: null })}
              testID="alarm-one-day-undo"
              style={{ alignSelf: 'flex-start' }}
            />
          </>
        ) : null}
        {skipped !== null ? (
          <>
            <AppText variant="label" muted testID="alarm-skipped">
              {t('alarmx.skipped', { when: wakeLabel(t, language, skipped, nowS) })}
            </AppText>
            {armed !== null && armed.wakeAt === skipped ? (
              <AppText variant="label" color={colors.warning} testID="alarm-skip-pending">
                {t('alarmx.skipPending')}
              </AppText>
            ) : null}
            <Button label={t('alarmx.skipUndo')} variant="tertiary" compact disabled={fixed} onPress={() => void savePlan({ ...alarm.plan, skip: null })} testID="alarm-skip-undo" style={{ alignSelf: 'flex-start' }} />
          </>
        ) : oneDay !== null ? (
          <View style={{ gap: spacing.sm }} testID="alarm-one-day-edit">
            <AppText variant="label" muted>
              {t('alarmx.oneDayHint', { day: formatShortDay(oneDay.date, language) })}
            </AppText>
            <Num size={44} testID="alarm-one-day-time" adjustsFontSizeToFit style={{ textAlign: 'center' }}>
              {formatMinutes(oneDay.minutes)}
            </Num>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.md }}>
              {stepper(-HOUR_MIN, '«', 'alarm-one-day-hour-earlier', t('alarm.hourEarlier'), stepOneDay)}
              {stepper(-STEP_MIN, '−', 'alarm-one-day-earlier', t('alarm.earlier'), stepOneDay)}
              {stepper(STEP_MIN, '+', 'alarm-one-day-later', t('alarm.later'), stepOneDay)}
              {stepper(HOUR_MIN, '»', 'alarm-one-day-hour-later', t('alarm.hourLater'), stepOneDay)}
            </View>
            {oneDayOk ? null : (
              <AppText variant="label" color={colors.warning} testID="alarm-one-day-past">
                {t('alarmx.oneDayPast')}
              </AppText>
            )}
            <Button
              label={t('alarmx.oneDaySave', { time: formatMinutes(oneDay.minutes) })}
              compact
              disabled={fixed || !oneDayOk}
              onPress={() => void savePlan(withOneDayTime(alarm.plan, oneDay.date, oneDay.minutes, overrides))}
              testID="alarm-one-day-save"
            />
            <Button label={t('common.cancel')} variant="tertiary" compact onPress={() => setOneDay(null)} testID="alarm-one-day-cancel" />
          </View>
        ) : upcoming !== null ? (
          <>
            <Button
              label={t('alarmx.oneDayChange', { when: wakeLabel(t, language, upcoming, nowS) })}
              variant="tertiary"
              compact
              disabled={fixed}
              onPress={() => setOneDay({ date: localDay(upcoming), minutes: nextRing(alarm.plan, nowDate, overrides, alarm.armed).minutes })}
              testID="alarm-one-day-change"
              style={{ alignSelf: 'flex-start' }}
            />
            <Button
              label={t('alarmx.skipNext', { when: wakeLabel(t, language, upcoming, nowS) })}
              variant="tertiary"
              compact
              disabled={fixed}
              onPress={() => void savePlan(skipNext(alarm.plan, nowDate, overrides, alarm.armed))}
              testID="alarm-skip-next"
              style={{ alignSelf: 'flex-start' }}
            />
            <AppText variant="caption" muted>
              {t('alarmx.skipHint')}
            </AppText>
          </>
        ) : null}
        {held !== null ? (
          <AppText variant="label" muted testID="alarm-held">
            {t('alarmx.held', { time: clockAt(held) })}
          </AppText>
        ) : null}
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

      <AppText variant="label" muted testID="alarm-intro">
        {t('sleepx.alarmIntro')}
      </AppText>
      <Callout title={t('alarm.howTitle')} body={t('alarm.howBody')} />
    </View>
  );
}
