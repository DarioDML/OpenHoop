import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { mergeSteps, stepsStats, type StepsDay } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { addDays } from '@/data/derived';
import type { RangeKey } from '@/data/viewRange';
import { useViewRange } from '@/data/ViewRangeProvider';
import { compactThousands, HOUR_TICK, hourAxis, hourlyStepBars, type HourBar } from '@/data/loadDerived';
import { termName } from '@/data/terms';
import { clampTarget, TARGET_LIMITS } from '@/data/weeklyPlan';
import { useT } from '@/i18n/useT';
import { appNameList } from '@/lib/appNames';
import { formatNumber, formatShortDay } from '@/lib/format';
import { StatRow, StatTile } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { BarChart } from '@/ui/BarChart';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { LevelLine, LevelNote } from '@/ui/LevelNote';
import { Num } from '@/ui/Num';
import { PARITY } from '@/ui/parity';
import { TargetStepper } from '@/ui/plan/TargetStepper';
import { weekdayShort } from '@/ui/readiness/format';
import { RangeBar } from '@/ui/range/RangeBar';
import { Ring } from '@/ui/Ring';
import { Screen } from '@/ui/Screen';
import { spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';
import { ValueBars } from '@/ui/ValueBars';

const RANGES: readonly RangeKey[] = ['week', 'month'];

function HealthConnectSource({ entry }: { entry: StepsDay }) {
  const { t } = useT();
  const apps = appNameList(entry.origins);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
      <AppText variant="caption" muted style={{ flexShrink: 1 }} testID="steps-today-source">
        {apps.length === 0 ? t('steps.fromHealthConnect') : t('steps.fromHealthConnectApp', { app: apps.join(', ') })}
      </AppText>
    </View>
  );
}

function HourChart({ bars }: { bars: readonly HourBar[] }) {
  const { t, language } = useT();
  const slots = hourAxis(bars);
  return (
    <>
      <ValueBars
        testID="steps-by-hour"
        fill
        gap={slots.length > 12 ? 2 : 4}
        showValues={false}
        height={110}
        barWidth={24}
        bars={slots.map((slot) => ({
          key: slot.key,
          value: slot.steps,
          blank: slot.blank,
          label: slot.hour % HOUR_TICK === 0 ? String(slot.hour) : '',
          a11yLabel: t('stepsScreen.hourA11y', { hour: slot.hour }),
          display: slot.steps === null ? undefined : formatNumber(slot.steps, 0, language),
        }))}
      />
      {bars.some((bar) => bar.steps === null) ? (
        <AppText variant="caption" muted>
          {t('stepsScreen.byHourGap')}
        </AppText>
      ) : null}
    </>
  );
}

function GoalRow({ goal }: { goal: number | null }): ReactElement {
  const { updateUserData } = useAppData();
  const { t, language } = useT();
  if (goal === null) {
    return (
      <Card testID="steps-goal-row">
        <AppText variant="body" muted>
          {t('steps.noGoal')}
        </AppText>
        <Button label={t('steps.setGoal')} variant="secondary" onPress={() => router.push('/you/edit')} testID="steps-set-goal" />
      </Card>
    );
  }
  const limits = TARGET_LIMITS.steps;
  return (
    <TargetStepper
      label={t('profile.stepsGoal')}
      hint={t('training.steps.goalHint')}
      value={goal}
      min={limits.min}
      max={limits.max}
      step={limits.step}
      format={(value) => formatNumber(value, 0, language)}
      onChange={(value) => {
        void updateUserData({ stepsGoal: clampTarget('steps', value) });
      }}
      testID="steps-goal"
    />
  );
}

function windowDays(from: string, to: string, latest: string, merged: readonly StepsDay[]): StepsDay[] {
  const out: StepsDay[] = [];
  const end = to < latest ? to : latest;
  for (let day = from; day <= end; day = addDays(day, 1)) out.push(merged.find((entry) => entry.day === day) ?? { day, steps: null, source: null, origins: [] });
  return out;
}

export default function StepsScreen() {
  const { days, userData, healthConnect } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const nowS = useExplain().nowS();
  const { day, range, window: span } = useViewRange({ ranges: RANGES, defaultRange: 'week' });
  const merged = mergeSteps(days, healthConnect.state.steps);
  const latest = merged[merged.length - 1]?.day ?? day;
  const today: StepsDay = merged.find((entry) => entry.day === day) ?? { day, steps: null, source: null, origins: [] };

  const goal = userData.stepsGoal;
  const shown = windowDays(span.from, span.to, latest, merged);
  const stats = stepsStats(shown, goal);
  const fromHc = shown.filter((entry) => entry.source === 'healthConnect').length;
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const record = days.find((d) => d.day === today.day) ?? null;
  const hours = today.source === 'band' && record !== null ? hourlyStepBars(record, nowS) : null;
  const hourNote =
    today.source === 'healthConnect'
      ? t('stepsScreen.byHourHc')
      : today.steps === null || (hours !== null && hours.length === 0)
        ? t('stepsScreen.byHourEmpty')
        : hours === null
          ? t('stepsScreen.byHourPending')
          : null;
  const goalLine =
    today.steps === null || goal === null
      ? null
      : today.steps >= goal
        ? t('stepsScreen.goalReached', { percent: Math.round((today.steps / goal) * 100), goal: fmt(goal) })
        : t('stepsScreen.goalLine', { percent: Math.round((today.steps / goal) * 100), goal: fmt(goal), left: fmt(goal - today.steps) });

  return (
    <Screen
      tint="load"
      testID="steps-screen"
      header={
        <>
          <TopBar title={termName('steps', t)} />
          <RangeBar ranges={RANGES} defaultRange="week" />
          <View style={{ alignItems: 'center', gap: 14 }}>
            <Ring size={200} strokeWidth={10} fraction={today.steps === null || goal === null ? null : today.steps / goal} color={colors.accent} testID="steps-ring">
              {today.steps === null ? (
                <AppText variant="label" muted style={{ textAlign: 'center', paddingHorizontal: spacing.xl }} testID="steps-today-none">
                  {t('steps.none')}
                </AppText>
              ) : (
                <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: spacing.md }}>
                  <Num size={64} adjustsFontSizeToFit testID="steps-today">
                    {fmt(today.steps)}
                  </Num>
                  <AppText variant="label" muted>
                    {t('stepsScreen.today')}
                  </AppText>
                </View>
              )}
            </Ring>
            {goalLine !== null ? (
              <AppText variant="label" soft style={{ textAlign: 'center', fontWeight: '400' }} testID="steps-goal-line">
                {goalLine}
              </AppText>
            ) : null}
            {today.source === 'healthConnect' ? <HealthConnectSource entry={today} /> : null}
          </View>
        </>
      }>
      <GoalRow goal={goal} />

      <Card testID="steps-hour-card" style={{ gap: spacing.md }}>
        <AppText variant="cardTitle">
          {t('stepsScreen.byHour')}
        </AppText>
        {hourNote !== null || hours === null ? (
          <AppText variant="label" muted testID="steps-hour-note">
            {hourNote ?? t('stepsScreen.byHourPending')}
          </AppText>
        ) : (
          <HourChart bars={hours} />
        )}
      </Card>

      {today.source === 'band' && record?.cadence ? (
        <Card testID="steps-cadence" style={{ gap: spacing.md }}>
          <MetricName target={{ term: 'cadence', index: days.indexOf(record), shown: null }} variant="cardTitle" testID="steps-cadence-name" />
          <StatRow>
            <StatTile label={t('cadence.brisk')} value={fmt(record.cadence.briskMin)} unit={t('cadence.minutes')} testID="steps-cadence-brisk" />
            <StatTile label={t('cadence.vigorous')} value={fmt(record.cadence.vigorousMin)} unit={t('cadence.minutes')} testID="steps-cadence-vigorous" />
          </StatRow>
          <AppText variant="caption" muted testID="steps-cadence-measured">
            {t('cadence.measured', { count: fmt(record.cadence.measuredMin) })}
          </AppText>
        </Card>
      ) : null}

      {record?.moving ? (
        <Card testID="steps-moving" style={{ gap: spacing.md }}>
          <MetricName
            target={{ term: 'movingMinutes', index: days.indexOf(record), shown: { value: fmt(record.moving.minutes), unit: t('cadence.minutes'), reason: null } }}
            variant="cardTitle"
            testID="steps-moving-name"
          />
          <Num size={40} unit={t('cadence.minutes')} testID="steps-moving-minutes">
            {fmt(record.moving.minutes)}
          </Num>
          <AppText variant="caption" muted testID="steps-moving-measured">
            {t('moving.measured', { count: fmt(record.moving.measuredMin) })}
          </AppText>
        </Card>
      ) : null}

      <Card testID="steps-days-card" style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <AppText variant="cardTitle" testID="steps-days-title">
            {range === 'week' ? t('training.steps.week') : t('training.steps.month')}
          </AppText>
          {stats.average !== null ? (
            <AppText variant="label" muted testID="steps-avg-short">
              {t('stepsScreen.avgShort', { value: formatNumber(compactThousands(stats.average), 1, language) })}
            </AppText>
          ) : null}
        </View>
        {range === 'week' ? (
          <>
            <ValueBars
              testID="steps-week"
              fill
              height={110}
              barWidth={24}
              highlight={shown.findIndex((entry) => entry.day === day)}
              bars={shown.map((entry) => ({
                key: entry.day,
                value: entry.steps,
                label: weekdayShort(entry.day, language),
                a11yLabel: formatShortDay(entry.day, language),
                display: entry.steps === null ? undefined : formatNumber(compactThousands(entry.steps), 1, language),
              }))}
            />
            <AppText variant="caption" muted>
              {t('stepsScreen.thousands')}
            </AppText>
          </>
        ) : (
          <BarChart
            data={shown.map((entry) => entry.steps)}
            formatTick={(v) => fmt(v)}
            startLabel={formatShortDay(shown[0]?.day ?? '', language)}
            endLabel={formatShortDay(shown[shown.length - 1]?.day ?? '', language)}
            scrubLabel={(i) => {
              const date = formatShortDay(shown[i]?.day ?? '', language);
              const steps = shown[i]?.steps ?? null;
              return steps === null ? t('trends.scrubNone', { day: date }) : t('trends.scrubValue', { day: date, value: fmt(steps) });
            }}
          />
        )}
        {fromHc > 0 ? (
          <LevelLine level="D" text={t('steps.hcDays', { count: fromHc })} testID="steps-hc-days" />
        ) : null}
      </Card>

      <StatRow>
        <StatTile label={t('steps.average')} value={stats.average === null ? t('loadx.noValue') : fmt(stats.average)} testID="steps-average" />
        <StatTile label={t('steps.best')} value={stats.best === null ? t('loadx.noValue') : fmt(stats.best.steps)} testID="steps-best" />
      </StatRow>
      {stats.goalDays !== null ? (
        <AppText variant="label" muted testID="steps-goal-days">
          {t('steps.goalDays', { count: stats.goalDays, total: stats.daysWithData })}
        </AppText>
      ) : null}

      <LevelNote level={PARITY.steps} text={t('stepsScreen.levelNote')} target={{ term: 'steps', index: record === null ? days.length - 1 : days.indexOf(record), shown: null }} title={t('made.row.one')} testID="steps-level" />
    </Screen>
  );
}
