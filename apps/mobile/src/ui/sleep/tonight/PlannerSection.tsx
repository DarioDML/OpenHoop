import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { shiftMinutes } from '@/data/alarm';
import { formatHm, formatMinutes, typicalWake } from '@/data/dailyDerived';
import { alarmWakeOverrides } from '@/data/jetLag';
import { GET_BY_FRACTION, WIND_DOWN_LEAD_MIN, effectiveGoal, planScoreOf, plannerWake, tonightNeedS, tonightPlan, windDownAt } from '@/data/sleepDerived';
import { SLEEP_GOALS, type SleepGoal } from '@/data/userData';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatDuration } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, RadioRow } from '@/ui/controls';
import { Callout } from '@/ui/daily/bits';
import { AlarmCard } from '@/ui/daily/cards';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { spacing, useTheme } from '@/ui/theme';

const WAKE_STEP_MIN = 15;

type WindState = { kind: 'set'; at: number; bed: number } | { kind: 'denied' } | { kind: 'failed' } | { kind: 'past' } | null;

function clockOf(ms: number): string {
  const date = new Date(ms);
  return formatMinutes(date.getHours() * 60 + date.getMinutes());
}

export function PlannerSection({ onAlarm }: { onAlarm: (minutes: number | null) => void }) {
  const { days, userData, alarm, updateUserData, notificationPermission, requestNotificationPermission } = useAppData();
  const { t } = useT();
  const { colors } = useTheme();
  const planScore = planScoreOf(userData.weeklyPlan);
  const [goal, setGoal] = useState<SleepGoal>(() => effectiveGoal(userData.sleepGoal, planScore));
  const [shift, setShift] = useState<{ from: number; by: number } | null>(null);
  const [wind, setWind] = useState<WindState>(null);
  const [busy, setBusy] = useState(false);
  const { jetLagPlan, jetLagShiftAlarm } = userData;
  const overrides = useMemo(() => alarmWakeOverrides({ jetLagPlan, jetLagShiftAlarm }), [jetLagPlan, jetLagShiftAlarm]);
  const index = days.length - 1;
  const day = days[index];
  if (!day) {
    return (
      <Card testID="sleep-planner" style={{ gap: spacing.sm }}>
        <AppText variant="cardTitle">{t('sleepx.planner')}</AppText>
        <AppText variant="body" muted testID="planner-no-data">
          {t('empty.body')}
        </AppText>
      </Card>
    );
  }

  const need = tonightNeedS(days, index);
  const typical = typicalWake(days, index);
  const base = plannerWake(typical?.minutes ?? null, alarm.plan, new Date(), overrides);
  const wakeShift = shift !== null && base !== null && shift.from === base.minutes ? shift.by : 0;
  const wakeOverride = base === null ? null : shiftMinutes(base.minutes, wakeShift);
  const tonight = tonightPlan(days, index, goal, planScore, wakeOverride);
  const plan = tonight?.bed ?? null;
  const planned = tonightPlan(days, index, 'plan', planScore);
  const stored = userData.windDown !== null && userData.windDown.at > Date.now() ? userData.windDown : null;
  const reminder = wind?.kind === 'set' ? { at: wind.at, bed: wind.bed } : stored;

  const choose = (next: SleepGoal): void => {
    setGoal(next);
    setWind(null);
    void updateUserData(reminder === null ? { sleepGoal: next } : { sleepGoal: next, windDown: null });
  };

  const cancelReminder = async (): Promise<void> => {
    setBusy(true);
    try {
      setWind((await updateUserData({ windDown: null })) ? null : { kind: 'failed' });
    } finally {
      setBusy(false);
    }
  };

  const hint = (id: SleepGoal): string => {
    if (id === 'plan') {
      if (planScore === null) return t('planner.goal.planNone');
      if (planned === null || need === null) return t('planner.goal.noNeed');
      return t(planned.reachable ? 'planner.goal.planHint' : 'planner.goal.planOut', { score: planScore, need: formatHm(planned.targetS) });
    }
    if (need === null) return t('planner.goal.noNeed');
    return id === 'peak' ? t('planner.goal.peakHint', { need: formatHm(need) }) : t('planner.goal.getByHint', { need: formatHm(need * GET_BY_FRACTION) });
  };

  const remind = async (): Promise<void> => {
    if (plan === null || busy) return;
    const at = windDownAt(plan.bedMinutes, new Date());
    if (at === null) {
      setWind({ kind: 'past' });
      return;
    }
    setBusy(true);
    try {
      const permission = notificationPermission === 'granted' ? 'granted' : await requestNotificationPermission();
      if (permission !== 'granted') {
        setWind({ kind: 'denied' });
        return;
      }
      setWind((await updateUserData({ windDown: { at, bed: plan.bedMinutes } })) ? { kind: 'set', at, bed: plan.bedMinutes } : { kind: 'failed' });
    } finally {
      setBusy(false);
    }
  };

  const stepper = (label: string, delta: number, glyph: string) => (
    <Pressable
      testID={delta < 0 ? 'wake-earlier' : 'wake-later'}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={base === null}
      onPress={() => {
        if (base !== null) setShift({ from: base.minutes, by: wakeShift + delta });
      }}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', opacity: base === null ? 0.4 : 1 }}>
      <AppText variant="title">{glyph}</AppText>
    </Pressable>
  );

  const windText =
    wind === null || wind.kind === 'set'
      ? null
      : wind.kind === 'denied'
        ? t('planner.windDownDenied')
        : wind.kind === 'past'
          ? t('planner.windDownPast', { lead: WIND_DOWN_LEAD_MIN })
          : t('planner.windDownFailed');

  return (
    <View testID="sleep-planner" style={{ gap: spacing.md }}>
      <AppText variant="section" accessibilityRole="header">
        {t('sleepx.goalTonight')}
      </AppText>
      <View style={{ gap: 10 }} accessibilityRole="radiogroup">
        {SLEEP_GOALS.map((id) => (
          <RadioRow
            key={id}
            testID={`goal-${id}`}
            label={t(`planner.goal.${id}`)}
            subtitle={hint(id)}
            selected={goal === id}
            disabled={id === 'plan' && planScore === null}
            onSelect={() => choose(id)}
          />
        ))}
      </View>

      <Card testID="plan-result" style={{ gap: spacing.md }}>
        {plan ? (
          <>
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <View style={{ flex: 1, gap: 6 }}>
                <AppText variant="label" muted>
                  {t('sleepx.bedBy')}
                </AppText>
                <Num size={48} testID="plan-bed" adjustsFontSizeToFit>
                  {formatMinutes(plan.bedMinutes)}
                </Num>
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <AppText variant="label" muted>
                  {t('sleepx.wake')}
                </AppText>
                <Num size={48} testID="plan-wake" adjustsFontSizeToFit>
                  {formatMinutes(plan.wakeMinutes)}
                </Num>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm }}>
              {stepper(t('sleepx.wakeEarlier'), -WAKE_STEP_MIN, '−')}
              {stepper(t('sleepx.wakeLater'), WAKE_STEP_MIN, '+')}
            </View>
            {base?.fromAlarm ? (
              <AppText variant="label" muted testID="plan-follows-alarm">
                {t('planner.followsAlarm', { time: formatMinutes(base.minutes) })}
              </AppText>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
              <Icon name="info" color={colors.textMuted} size={16} />
              <AppText variant="label" muted style={{ flex: 1 }} testID="plan-basis">
                {t(base?.fromAlarm ? 'sleepx.plannerBasisAlarm' : countKey(plan.nights, 'sleepx.plannerBasisOne', 'sleepx.plannerBasis'), {
                  target: tonight === null ? '' : formatDuration(t, tonight.targetS),
                  awake: formatDuration(t, plan.awakeInBedS),
                  nights: plan.nights,
                })}
              </AppText>
            </View>
          </>
        ) : (
          <AppText variant="body" muted testID="plan-none">
            {need === null ? t('sleepx.plannerNoNeed') : t('sleepx.plannerNoWake')}
          </AppText>
        )}
      </Card>

      {plan ? (
        <>
          <Button label={t('alarm.save')} testID="planner-set-alarm" onPress={() => onAlarm(Math.round(plan.wakeMinutes) % 1440)} />
          <Button label={t('planner.windDown')} variant="soft" testID="planner-wind-down" disabled={busy} onPress={() => void remind()} />
        </>
      ) : null}
      {reminder !== null ? (
        <Card testID="planner-wind-active" style={{ gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name="bell" color={colors.positive} size={18} />
            <AppText variant="bodyStrong" style={{ flex: 1 }} testID="planner-wind-status" accessibilityLiveRegion="polite">
              {t('planner.windDownSet', { time: clockOf(reminder.at), lead: WIND_DOWN_LEAD_MIN, bed: formatMinutes(reminder.bed) })}
            </AppText>
          </View>
          <AppText variant="caption" muted>
            {t('planner.windDownQuiet')}
          </AppText>
          <Button label={t('planner.windDownCancel')} variant="tertiary" testID="planner-wind-cancel" disabled={busy} onPress={() => void cancelReminder()} />
        </Card>
      ) : null}
      {windText !== null ? (
        <AppText variant="label" color={colors.warning} testID="planner-wind-problem" accessibilityLiveRegion="polite">
          {windText}
        </AppText>
      ) : null}

      <View style={{ flexDirection: 'row' }}>
        <AlarmCard testID="planner-alarm" onPress={() => onAlarm(null)} />
      </View>
      <Callout title={t('sleepx.plannerNoteTitle')} body={t('sleepx.plannerNote')} />
    </View>
  );
}
