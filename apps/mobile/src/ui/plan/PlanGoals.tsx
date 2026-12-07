import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import type { DayRecord } from '@openhoop/core';

import { LOAD_DAY_MIN, mergeSteps } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { defaultPlan, planAdvice, planWeek, type GoalProgress, type GoalState, type WeeklyPlan } from '@/data/weeklyPlan';
import { countKey, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatNumber } from '@/lib/format';
import { displayLoadThreshold } from '@/lib/loadDisplay';

import { AppText } from '../AppText';
import { Card, CardHeader } from '../Card';
import { Chip } from '../Chip';
import { CoachAsk } from '../CoachAsk';
import { Button } from '../controls';
import { Num } from '../Num';
import { StateCard } from '../StateCard';
import { spacing, useTheme, type ColorTokens } from '../theme';
import { GoalDots } from './GoalDots';
import { formatDayRange, weekProgressText } from './goals';

const STATE_KEY: Record<GoalState, TranslationKey> = {
  met: 'plan.state.met',
  onTrack: 'plan.state.onTrack',
  behind: 'plan.state.behind',
};

const STATE_TONE = { met: 'positive', onTrack: 'info', behind: 'warning' } as const;

function goalColor(colors: ColorTokens, g: GoalProgress): string {
  return g.goal === 'sleepScore' ? colors.purple : colors.metric.loadBright;
}

function stepsPerDay(g: GoalProgress, remaining: number): number {
  return Math.ceil(g.left / (remaining + 1) / 100) * 100;
}

function countText(t: TFunction, g: GoalProgress, plan: WeeklyPlan, fmt: (v: number) => string): string {
  if (g.goal === 'loadDays') return t('plan.count.days', { done: g.done, target: g.target });
  if (g.goal === 'sleepScore') return t('plan.count.nights', { done: g.done, target: g.target });
  if (g.goal === 'strength') return t('plan.count.minutes', { done: g.done, target: g.target });
  return t('plan.count.steps', { done: fmt(g.measured === 0 ? 0 : g.done / g.measured), target: fmt(plan.steps) });
}

function leftText(t: TFunction, g: GoalProgress, remaining: number, fmt: (v: number) => string, closed: boolean): string {
  if (g.state === 'met') return t('plan.done');
  if (g.state === 'behind') return t(closed ? 'plan.state.missed' : 'plan.state.behind');
  if (g.goal === 'loadDays') return g.left === 1 ? t('plan.short.days.one') : t('plan.short.days.other', { count: g.left });
  if (g.goal === 'sleepScore') return g.left === 1 ? t('plan.short.nights.one') : t('plan.short.nights.other', { count: g.left });
  if (g.goal === 'strength') return t('plan.short.minutes', { minutes: g.left });
  return t('plan.short.steps', { steps: fmt(stepsPerDay(g, remaining)) });
}

function detailText(t: TFunction, g: GoalProgress, plan: WeeklyPlan): string {
  if (g.goal === 'loadDays') return t('plan.goal.loadDetail', { threshold: displayLoadThreshold(LOAD_DAY_MIN) });
  if (g.goal === 'sleepScore') return t('plan.detail.sleepScore', { min: plan.sleepScoreMin, measured: g.measured });
  if (g.goal === 'strength') return t('plan.detail.strength');
  return t('plan.detail.steps');
}

interface Props {
  days: readonly DayRecord[];
  today: string;
  thisWeek: boolean;
}

export function PlanGoals({ days, today, thisWeek }: Props): ReactElement {
  const { userData, strength, activities, healthConnect, updateUserData } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const plan = userData.weeklyPlan;
  const now = new Date();
  const week = planWeek(plan ?? { ...defaultPlan(userData.stepsGoal), goals: [] }, {
    days,
    sessions: strength.sessions,
    activities,
    steps: mergeSteps(days, healthConnect.state.steps),
    logs: userData,
    today,
    nowS: Math.floor(now.getTime() / 1000),
    tzOffsetS: deviceTzOffsetS(now),
    closed: !thisWeek,
  });
  const fmt = (value: number): string => formatNumber(value, 0, language);
  const latest = days[days.length - 1] ?? null;
  const advice = plan === null || !thisWeek ? [] : planAdvice(plan, week, latest, userData);
  const hasGoals = plan !== null && plan.goals.length > 0;

  return (
    <View style={{ gap: spacing.md }} testID="plan-goals">
      <View style={{ gap: spacing.sm }}>
        <AppText variant="label" soft testID="plan-week-range">
          {t('plan.weekRange', { week: week.isoWeek, range: formatDayRange(week.start, week.end, language) })}
        </AppText>
        {hasGoals ? (
          <>
            <Num size={64} testID="plan-summary">
              {t('plan.summary', { count: thisWeek ? week.onTrack : week.met, total: week.goals.length })}
            </Num>
            <AppText variant="label" soft testID="plan-summary-label">
              {thisWeek ? t('plan.summaryLabel') : t('plan.summaryLabelDone')}
            </AppText>
          </>
        ) : null}
        <AppText variant="label" soft testID="plan-days">
          {thisWeek ? weekProgressText(t, week.elapsed, week.remaining) : t('plan.weekDone')}
        </AppText>
      </View>
      {plan === null ? (
        <Card testID="plan-empty">
          <AppText variant="cardTitle">{t('plan.none.title')}</AppText>
          <AppText variant="body" muted>
            {t('plan.none.body')}
          </AppText>
          <Button label={t('plan.none.cta')} onPress={() => router.push('/week/setup')} testID="plan-cta" />
        </Card>
      ) : !hasGoals ? (
        <Card testID="plan-no-goals">
          <AppText variant="cardTitle">{t('plan.noGoals.title')}</AppText>
          <AppText variant="body" muted>
            {t('plan.noGoals.body')}
          </AppText>
          <Button label={t('plan.edit')} onPress={() => router.push('/week/setup')} testID="plan-cta" />
        </Card>
      ) : (
        <>
          {plan.sleepScoreNotice && plan.goals.includes('sleepScore') ? (
            <StateCard
              icon="info"
              tone="info"
              title={t('plan.notice.sleepTitle')}
              body={t(countKey(plan.sleepNights, 'plan.notice.sleepBodyOne', 'plan.notice.sleepBody'), { min: plan.sleepScoreMin, count: plan.sleepNights })}
              actionLabel={t('plan.notice.dismiss')}
              onAction={() => void updateUserData({ weeklyPlan: { ...plan, sleepScoreNotice: false } })}
              testID="plan-sleep-notice"
            />
          ) : null}
          <Card style={{ gap: 0, paddingVertical: spacing.xs }}>
            {week.goals.map((g, index) => {
              const color = goalColor(colors, g);
              const count = countText(t, g, plan, fmt);
              return (
                <View
                  key={g.goal}
                  testID={`plan-goal-${g.goal}`}
                  style={[{ gap: 10, paddingVertical: 14 }, index < week.goals.length - 1 ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 }}>
                      <AppText variant="name">{t(`plan.cap.${g.goal}`)}</AppText>
                      <Chip small tone={STATE_TONE[g.state]} label={t(!thisWeek && g.state === 'behind' ? 'plan.state.missed' : STATE_KEY[g.state])} testID={`plan-state-${g.goal}`} />
                    </View>
                    <AppText variant="label" muted numeric testID={`plan-count-${g.goal}`}>
                      {count}
                    </AppText>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
                    <GoalDots dots={g.dots} color={color} label={`${t(`plan.goal.${g.goal}.title`)}: ${count}`} testID={`plan-dots-${g.goal}`} />
                    <AppText variant="label" color={colors.textSoft} style={{ flexShrink: 1, textAlign: 'right' }} testID={`plan-left-${g.goal}`}>
                      {leftText(t, g, week.remaining, fmt, !thisWeek)}
                    </AppText>
                  </View>
                  <AppText variant="caption" muted>
                    {detailText(t, g, plan)}
                  </AppText>
                </View>
              );
            })}
          </Card>
          {thisWeek ? (
            <>
              <Card testID="plan-left">
                <CardHeader title={t('plan.whatsLeft')} />
                {advice.map((line, i) => (
                  <AppText key={`${line.key}-${i}`} variant="body" color={colors.textSoft}>
                    {t(line.key, { ...line.params, ...Object.fromEntries(Object.entries(line.labels ?? {}).map(([name, key]) => [name, t(key)])) })}
                  </AppText>
                ))}
              </Card>
              <CoachAsk question={t('plan.coach.rearrange')} testID="plan-coach" />
            </>
          ) : null}
        </>
      )}
    </View>
  );
}
