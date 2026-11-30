import type { DayRecord, SleepPeriodRecord } from '@openhoop/core';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatHm, formatLongDay, formatMinutes, mainNightSpan, mainPeriod, sliceEndingAt } from '@/data/dailyDerived';
import { baselineAt } from '@/data/derived';
import {
  SLEEP_STRESS_BUCKET_S,
  effectiveGoal,
  fallAsleepS,
  needBreakdown,
  nightEvents,
  planScoreOf,
  restorativePct,
  sleepContributors,
  sleepStress,
  tonightPlan,
  weakestContributor,
  type Contributor,
  type ContributorId,
} from '@/data/sleepDerived';
import { termName, type TermId } from '@/data/terms';
import type { Language, ParityLevel } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatClock, formatDuration, formatNumber, formatShortDay } from '@/lib/format';
import { formatTemperature, formatTemperatureDelta, temperatureIn, temperatureRangeIn, temperatureUnit, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { BarChart } from '@/ui/BarChart';
import { Card, CardHeader } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { CoachAsk } from '@/ui/CoachAsk';
import { Button } from '@/ui/controls';
import { alarmValue } from '@/ui/daily/cards';
import { Divider, StatRow, useRangeChip } from '@/ui/daily/bits';
import { pastDayOf, withDay } from '@/ui/daily/useDayParam';
import { FlagNotice } from '@/ui/FlagNotice';
import type { IconName } from '@/ui/Icon';
import { LevelNote } from '@/ui/LevelNote';
import { MetricTile } from '@/ui/MetricTile';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { Num } from '@/ui/Num';
import { ParityBadge } from '@/ui/ParityBadge';
import { PARITY } from '@/ui/parity';
import { ScoreRing } from '@/ui/ScoreRing';
import { SleepTimeline } from '@/ui/SleepTimeline';
import { StageCard } from '@/ui/StageCard';
import { radius, spacing, useTheme } from '@/ui/theme';

import { ContributorRow } from './ContributorRow';
import { NeedBar, NeedLegend } from './NeedBar';
import { NightHeartRateCard } from './NightHeartRateCard';
import { needReasonKey } from './needReason';
import { RegularityCard } from './RegularityCard';
import { StageLegend, TimeInStage } from './TimeInStage';
import { useNightHeartRate } from './useNightHeartRate';
import { useNightStages, type NightStages } from './useNightStages';

const CONTRIBUTOR_UI: Readonly<Record<ContributorId, { icon: IconName; term: TermId; level?: ParityLevel; testID: string }>> = {
  hoursVsNeed: { icon: 'clock', term: 'hoursVsNeed', level: PARITY.sleep, testID: 'contrib-hours' },
  consistency: { icon: 'calendar', term: 'consistency', level: PARITY.consistency, testID: 'contrib-consistency' },
  efficiency: { icon: 'trends', term: 'efficiency', level: PARITY.sleep, testID: 'contrib-efficiency' },
  sleepStress: { icon: 'pulse', term: 'sleepStress', testID: 'contrib-stress' },
};

interface DayProps {
  days: readonly DayRecord[];
  index: number;
  day: DayRecord;
}

function edited(day: DayRecord): boolean {
  return day.sleep.periods.some((p) => !p.nap && p.source === 'edited');
}

function HeroPill({ label, value, testID }: { label: string; value: string; testID: string }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ height: 36, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <AppText variant="label" muted>
        {label}
      </AppText>
      <Num size={20} testID={testID}>
        {value}
      </Num>
    </View>
  );
}

export function sleepScoreTarget(day: DayRecord, index: number, t: TFunction, language: Language): ExplainTarget {
  const { value, reason } = day.sleep.score;
  return { term: 'sleepScore', index, shown: { value: value === null ? null : formatNumber(value, 0, language), unit: t('unit.percent'), reason } };
}

export function SleepDayHero({ day, index }: { day: DayRecord; index: number }): ReactElement {
  const { t, language, reason } = useT();
  const { detail } = useExplain();
  const { colors } = useTheme();
  const { sleep } = day;
  const night = mainNightSpan(day);
  const need = sleep.need.value;
  return (
    <View style={{ alignItems: 'center', gap: 20 }} testID="sleep-hero">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
        <AppText variant="label" color={colors.levelC} numeric testID="night-span">
          {formatLongDay(day.day, language)}
          {night ? ` · ${formatClock(night.onset, day.tzOffsetS)} – ${formatClock(night.offset, day.tzOffsetS)}` : ''}
        </AppText>
        {edited(day) ? <Chip label={t('sleepx.sourceEdited')} tone="info" small testID="night-edited" /> : null}
      </View>
      <ScoreRing
        testID="ring-sleep-score"
        label={termName('sleepScore', t)}
        value={sleep.score.value}
        max={100}
        level={PARITY.sleepScore}
        reason={sleep.score.reason}
        color={colors.metric.sleep}
        size={200}
        strokeWidth={10}
        numberSize={88}
        unitSize={40}
        sublabelSize={12}
        unit="%"
        sublabel={termName('sleepScore', t)}
        showLabel={false}
        onExplain={() => detail(sleepScoreTarget(day, index, t, language))}
      />
      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
        <HeroPill label={t('sleepx.slept')} value={sleep.asleepS === null ? reason('no-sleep') : formatHm(sleep.asleepS)} testID="slept" />
        <HeroPill label={t('sleepx.needed')} value={need === null ? t(needReasonKey(sleep.need.reason)) : formatHm(need)} testID="needed" />
      </View>
    </View>
  );
}

function Milestones({ period, tzOffsetS }: { period: SleepPeriodRecord; tzOffsetS: number }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const steps: { key: string; label: TranslationKey; at: number }[] = [
    { key: 'in-bed', label: 'sleepDay.inBed', at: Math.min(period.onset, period.bedOnset ?? period.onset) },
    { key: 'asleep', label: 'sleepDay.asleep', at: period.onset },
    { key: 'woke', label: 'sleepDay.woke', at: period.offset },
    { key: 'out-of-bed', label: 'sleepDay.outOfBed', at: Math.max(period.offset, period.bedOffset ?? period.offset) },
  ];
  return (
    <View testID="night-milestones" style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
      {steps.map((step, i) => (
        <View key={step.key} style={{ flexBasis: '25%', flexGrow: 1, minWidth: 72, gap: 2 }} testID={`milestone-${step.key}`}>
          <AppText variant="capSmall" muted numberOfLines={2}>
            {`${i > 0 ? '→ ' : ''}${t(step.label)}`}
          </AppText>
          <AppText variant="bodyStrong" numeric>
            {formatClock(step.at, tzOffsetS)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function NapSources({ day }: { day: DayRecord }): ReactElement | null {
  const { t } = useT();
  const marked = day.sleep.periods.filter((p) => p.nap && (p.source === 'manual' || p.source === 'edited'));
  if (marked.length === 0) return null;
  return (
    <View testID="nap-sources" style={{ gap: 2 }}>
      {marked.map((nap) => (
        <AppText key={nap.onset} variant="caption" muted numeric>
          {`${t('sleep.nap')} ${formatClock(nap.onset, day.tzOffsetS)}–${formatClock(nap.offset, day.tzOffsetS)} · ${t(nap.source === 'manual' ? 'sleepx.sourceManual' : 'sleepx.sourceEdited')}`}
        </AppText>
      ))}
    </View>
  );
}

function NightTotals({ day, index }: { day: DayRecord; index: number }): ReactElement {
  const { t } = useT();
  const rows: { term: 'asleep' | 'inBed'; value: number | null; testID: string }[] = [
    { term: 'asleep', value: day.sleep.asleepS, testID: 'night-asleep' },
    { term: 'inBed', value: day.sleep.inBedS, testID: 'night-in-bed' },
  ];
  return (
    <View>
      {rows.map((row, i) => {
        const shown = row.value === null ? null : formatDuration(t, row.value);
        return (
          <View key={row.testID}>
            {i > 0 ? <Divider /> : null}
            <StatRow
              label={termName(row.term, t)}
              value={shown ?? ''}
              right={
                <View testID={`${row.testID}-level`}>
                  <ParityBadge level={PARITY.sleep} />
                </View>
              }
              explain={{ term: row.term, index, shown: { value: shown, unit: '', reason: 'no-sleep' } }}
              testID={row.testID}
            />
          </View>
        );
      })}
    </View>
  );
}

function YourNight({ day, index }: { day: DayRecord; index: number }): ReactElement {
  const { t } = useT();
  const main = mainPeriod(day);
  return (
    <Card testID="card-timeline" style={{ gap: spacing.md }}>
      <CardHeader title={t('sleep.timeline')} />
      {day.sleep.periods.length > 0 ? (
        <>
          <SleepTimeline periods={day.sleep.periods} tzOffsetS={day.tzOffsetS} />
          {main !== null ? <Milestones period={main} tzOffsetS={day.tzOffsetS} /> : null}
          <NapSources day={day} />
        </>
      ) : (
        <AppText variant="body" muted testID="timeline-none">
          {t('sleep.noPeriods')}
        </AppText>
      )}
      <NightTotals day={day} index={index} />
    </Card>
  );
}

function Stages({ day, index, stages }: { day: DayRecord; index: number; stages: NightStages }): ReactElement {
  const { t, reason } = useT();
  const { detail } = useExplain();
  const night = mainNightSpan(day);
  const totals = day.sleep.stages?.totals ?? null;
  return (
    <>
      <StageCard
        stages={day.sleep.stages}
        hypnogram={night ? { epochs: stages.epochs, from: night.onset, to: night.offset + 1, tzOffsetS: day.tzOffsetS } : undefined}
        edited={edited(day)}
        split={false}
        laneLabels={false}
        legend={<StageLegend testID="stage-legend" />}
      />
      {totals !== null ? (
        <TimeInStage totals={totals} index={index} inBedS={day.sleep.inBedS} />
      ) : (
        <Card testID="card-time-in-stage" style={{ gap: spacing.sm }}>
          <AppText variant="cap" muted accessibilityRole="header">
            {t('lastNight.timeInStage')}
          </AppText>
          <Pressable
            accessibilityRole="button"
            onPress={() => detail({ term: 'stages', index, shown: { value: null, unit: null, reason: day.sleep.stages?.reason ?? 'no-sleep' } })}
            testID="time-in-stage-why"
            style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
            <AppText variant="body" muted testID="time-in-stage-reason">
              {day.sleep.stages === undefined ? t('stage.notComputed') : reason(day.sleep.stages.reason)}
            </AppText>
          </Pressable>
        </Card>
      )}
      <NightKpis day={day} epochs={stages} />
    </>
  );
}

function NightKpis({ day, epochs }: { day: DayRecord; epochs: NightStages }): ReactElement {
  const { t } = useT();
  const { days } = useAppData();
  const rangeChip = useRangeChip();
  const index = days.findIndex((d) => d.day === day.day);
  const pastDay = pastDayOf(days, index);
  const night = mainNightSpan(day);
  const totals = day.sleep.stages?.totals ?? null;
  const coverage = day.respiratoryRate.coverage;
  const events = night !== null && epochs.epochs.length > 0 ? nightEvents(epochs.epochs, night.onset) : null;
  const latencyS = fallAsleepS(day.sleep.periods) ?? events?.latencyS ?? null;
  const stageReason = epochs.staged ? (epochs.loaded ? 'missing-signal' : null) : (day.sleep.stages?.reason ?? 'no-sleep');
  const resp = day.respiratoryRate.value;
  const tile = { style: { flexBasis: '47%', flexGrow: 1 }, size: 36 } as const;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }} testID="night-kpis">
      <MetricTile
        {...tile}
        testID="kpi-restorative"
        explain={{ term: 'restorative', index }}
        label={termName('restorative', t)}
        value={restorativePct(totals)}
        reason={day.sleep.stages?.reason ?? 'no-sleep'}
        unit="%"
        caption={t('lastNight.restorativeHint')}
        level={PARITY.stages}
      />
      <MetricTile
        {...tile}
        testID="kpi-latency"
        explain={{ term: 'latency', index }}
        label={termName('latency', t)}
        value={latencyS === null ? null : Math.round(latencyS / 60)}
        reason={stageReason}
        unit={t('lastNight.minUnit')}
        caption={t('lastNight.latencyHint')}
        level={PARITY.stages}
      />
      <MetricTile
        {...tile}
        testID="kpi-disturbances"
        explain={{ term: 'disturbances', index }}
        label={termName('disturbances', t)}
        value={events === null ? null : events.disturbances}
        reason={stageReason}
        caption={t('lastNight.disturbancesHint')}
        level={PARITY.stages}
      />
      <MetricTile
        {...tile}
        testID="kpi-resp"
        explain={{ term: 'respiratoryRate', index }}
        label={termName('respiratoryRate', t)}
        value={resp}
        reason={day.respiratoryRate.reason}
        unit={t('unit.perMin')}
        decimals={1}
        chip={rangeChip(resp, index < 0 ? null : baselineAt(days, index, 'respiratoryRate'), 1)}
        caption={coverage === null ? undefined : t('sleep.coverage', { pct: Math.round(coverage * 100) })}
        href={withDay('/health/vital/respiratory-rate', pastDay)}
        level={PARITY.respiratoryRate}
      />
    </View>
  );
}

function SleepNeedCard({ days, index, day }: DayProps): ReactElement {
  const { t } = useT();
  const need = day.sleep.need.value;
  const breakdown = needBreakdown(days, index);
  const debt = day.sleep.debt.value;
  const { detail } = useExplain();
  const pastDay = pastDayOf(days, index);
  const href = withDay('/sleep/need', pastDay);
  const target: ExplainTarget = { term: 'sleepNeed', index, shown: { value: need === null ? null : formatHm(need), unit: null, reason: day.sleep.need.reason }, href };
  return (
    <Card href={href} testID="link-need" accessibilityLabel={pastDay === null ? t('sleepHome.needTitle') : termName('sleepNeed', t)} style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 }}>
          <View style={{ flexShrink: 1 }}>
            <MetricName target={target} label={termName('sleepNeed', t)} variant="cardTitle" muted={false} testID="need-name" />
          </View>
          <View testID="need-level">
            <ParityBadge level={PARITY.sleepNeed} />
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => detail(target)}
          testID={need === null ? 'need-total-why' : 'need-total-open'}
          style={({ pressed }) => ({ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end', flexShrink: 1, opacity: pressed ? 0.7 : 1 })}>
          {need === null ? (
            <AppText variant="label" muted testID="need-total-reason">
              {t(needReasonKey(day.sleep.need.reason))}
            </AppText>
          ) : (
            <Num size={28} testID="need-total">
              {formatHm(need)}
            </Num>
          )}
        </Pressable>
      </View>
      {breakdown !== null ? (
        <>
          <NeedBar breakdown={breakdown} testID="need-bar" />
          <NeedLegend breakdown={breakdown} testID="need-legend" />
        </>
      ) : null}
      <StatRow
        label={termName('sleepDebt', t)}
        value={debt === null ? '' : formatHm(debt)}
        explain={{ term: 'sleepDebt', index, shown: { value: debt === null ? null : formatHm(debt), unit: '', reason: day.sleep.debt.reason } }}
        testID="need-debt"
      />
    </Card>
  );
}

function WeekAsleep({ days, index, day }: DayProps): ReactElement {
  const { t, language } = useT();
  const week = sliceEndingAt(days, 7, index);
  return (
    <Card style={{ gap: spacing.md }} testID="card-week-asleep">
      <CardHeader title={t('sleepx.sevenDays')} />
      <BarChart
        testID="chart-week-asleep"
        data={week.map((d) => (d.sleep.asleepS === null ? null : d.sleep.asleepS / 3600))}
        formatTick={(v) => `${formatNumber(v, 0, language)} h`}
        startLabel={week[0] ? formatShortDay(week[0].day, language) : undefined}
        endLabel={formatShortDay(day.day, language)}
      />
    </Card>
  );
}

function NightVitals({ days, index, day }: DayProps): ReactElement {
  const { t, language } = useT();
  const units = useUnits();
  const rangeChip = useRangeChip();
  const pastDay = pastDayOf(days, index);
  const coverage = (value: number | null): string | null => (value === null ? null : t('sleep.coverage', { pct: Math.round(value * 100) }));
  const caption = (...parts: (string | null)[]): string | undefined => {
    const shown = parts.filter((part): part is string => part !== null);
    return shown.length === 0 ? undefined : shown.join(' · ');
  };
  const chip = (value: number | null, key: 'hrv' | 'restingHr' | 'spo2' | 'skinTemp', decimals: number, testID: string): ReactElement | undefined => {
    const baseline = baselineAt(days, index, key);
    const inUnits = key === 'skinTemp' && value !== null;
    const shown = inUnits
      ? rangeChip(temperatureIn(value, units), baseline === null ? null : temperatureRangeIn(baseline, units), decimals)
      : rangeChip(value, baseline, decimals);
    return shown === null ? undefined : <Chip label={shown.label} tone={shown.tone} small testID={testID} />;
  };
  const temp = day.skinTempC.value;
  const change = day.skinTempDeviationC.value;
  const tempText = temp === null ? null : `${formatTemperature(temp, units, language).value} ${temperatureUnit(units)}`;
  const changeText = change === null ? null : `${formatTemperatureDelta(change, units, language, 2).value} ${temperatureUnit(units)}`;
  const rows = [
    {
      testID: 'vital-hrv',
      term: 'hrv' as const,
      label: termName('hrv', t),
      value: day.hrv.value === null ? null : `${formatNumber(day.hrv.value, 0, language)} ${t('unit.ms')}`,
      reason: day.hrv.reason,
      caption: caption(coverage(day.hrv.coverage)),
      chip: chip(day.hrv.value, 'hrv', 0, 'vital-hrv-chip'),
      level: PARITY.hrv,
      href: withDay('/health/vital/hrv', pastDay),
    },
    {
      testID: 'vital-rhr',
      term: 'restingHr' as const,
      label: termName('restingHr', t),
      value: day.restingHr.value === null ? null : `${formatNumber(day.restingHr.value, 0, language)} ${t('unit.bpm')}`,
      reason: day.restingHr.reason,
      caption: caption(coverage(day.restingHr.coverage)),
      chip: chip(day.restingHr.value, 'restingHr', 0, 'vital-rhr-chip'),
      level: PARITY.restingHr,
      href: withDay('/health/vital/resting-heart-rate', pastDay),
    },
    {
      testID: 'vital-spo2',
      term: 'spo2' as const,
      label: termName('spo2', t),
      value: day.spo2.value === null ? null : `${formatNumber(day.spo2.value, 1, language)} ${t('unit.percent')}`,
      reason: day.spo2.reason,
      caption: caption(coverage(day.spo2.coverage)),
      chip: chip(day.spo2.value, 'spo2', 1, 'vital-spo2-chip'),
      level: PARITY.spo2,
      href: withDay('/health/vital/blood-oxygen', pastDay),
    },
    {
      testID: 'vital-skin-temp',
      term: 'skinTemp' as const,
      label: termName('skinTemp', t),
      value: tempText,
      reason: day.skinTempC.reason,
      caption: caption(coverage(day.skinTempC.coverage)),
      chip: chip(temp, 'skinTemp', 1, 'vital-skin-temp-chip'),
      level: PARITY.skinTemp,
      href: withDay('/health/vital/skin-temperature', pastDay),
    },
    {
      testID: 'vital-skin-temp-change',
      term: 'skinTempChange' as const,
      label: termName('skinTempChange', t, true),
      value: changeText,
      reason: day.skinTempDeviationC.reason,
      caption: caption(coverage(day.skinTempDeviationC.coverage)),
      chip: undefined,
      level: PARITY.skinTemp,
      href: undefined,
    },
  ];
  return (
    <Card testID="card-night-vitals" style={{ gap: 0 }}>
      <CardHeader title={t('sleepDay.nightVitals')} />
      {rows.map((row, i) => (
        <View key={row.testID}>
          {i > 0 ? <Divider /> : null}
          <StatRow
            label={row.label}
            value={row.value ?? ''}
            caption={row.caption}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {row.chip}
                <View testID={`${row.testID}-level`}>
                  <ParityBadge level={row.level} />
                </View>
              </View>
            }
            href={row.href}
            explain={{ term: row.term, index, shown: { value: row.value, unit: '', reason: row.reason } }}
            testID={row.testID}
          />
        </View>
      ))}
    </Card>
  );
}

export function SleepTonightCard({ days, index }: Omit<DayProps, 'day'>): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData, alarm } = useAppData();
  const planScore = planScoreOf(userData.weeklyPlan);
  const goal = effectiveGoal(userData.sleepGoal, planScore);
  const bed = tonightPlan(days, index, goal, planScore)?.bed ?? null;
  const shown = alarmValue(alarm, Math.floor(Date.now() / 1000));
  return (
    <Card testID="card-planner" style={{ gap: 14 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('tonight.title')} onPress={() => router.push('/sleep/tonight')} testID="planner-open" style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
          <AppText variant="cardTitle">{`${t('tonight.title')} ›`}</AppText>
          <AppText variant="capSmall" color={colors.purple} testID="planner-goal" style={{ flexShrink: 1, textAlign: 'right' }}>
            {t(`planner.goal.${goal}`)}
          </AppText>
        </View>
        {bed ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <View style={{ gap: 6 }}>
              <AppText variant="capSmall" muted>
                {t('sleepx.bedBy')}
              </AppText>
              <Num size={40} testID="planner-bed">
                {formatMinutes(bed.bedMinutes)}
              </Num>
            </View>
            <View style={{ gap: 6, alignItems: 'flex-end' }}>
              <AppText variant="capSmall" muted>
                {t('sleepx.wake')}
              </AppText>
              <Num size={40} testID="planner-wake">
                {formatMinutes(bed.wakeMinutes)}
              </Num>
            </View>
          </View>
        ) : (
          <AppText variant="body" muted testID="planner-none">
            {t('sleepx.plannerNone')}
          </AppText>
        )}
        <AppText variant="label" muted testID="planner-alarm-line">
          {shown.time === null ? t('sleepDay.alarmOff') : t('sleepDay.alarmLine', { time: shown.time, mode: t(`alarm.mode.${alarm.plan.mode}`) })}
        </AppText>
      </Pressable>
      {bed ? <Button label={t('alarm.save')} testID="planner-set-alarm" onPress={() => router.push(`/sleep/tonight?section=alarm&minutes=${Math.round(bed.wakeMinutes) % 1440}`)} /> : null}
    </Card>
  );
}

export function SleepEditRow({ day }: { day: string }): ReactElement {
  const { t } = useT();
  return (
    <Card style={{ gap: 0, paddingVertical: spacing.xs }} testID="card-edit-sleep">
      <StatRow label={t('lastNight.edit')} caption={t('sleepDay.editHint')} value="" href={`/sleep/edit?day=${day}`} testID="link-edit-sleep" />
    </Card>
  );
}

export function SleepDayView({ days, index, day }: DayProps): ReactElement {
  const { t } = useT();
  const night = mainNightSpan(day);
  const heart = useNightHeartRate(night, SLEEP_STRESS_BUCKET_S);
  const stages = useNightStages(day);
  const stress = night === null ? null : sleepStress(heart.points);
  const contributors = sleepContributors(day, stress?.pct ?? null, night === null ? 'no-sleep' : 'low-coverage');
  const weakest = weakestContributor(contributors);
  const shownPct = (c: Contributor) => ({ value: c.value === null ? null : String(c.value), unit: t('unit.percent'), reason: c.reason });
  const question = (): string => {
    if (weakest === null || weakest.status === null) return t('sleepHome.ask.none');
    if (weakest.status === 'optimal') return t('sleepHome.ask.allGood');
    return t(`sleepHome.ask.${weakest.id}`, { status: t(`sleepHome.statusLower.${weakest.status}`) });
  };

  return (
    <>
      <FlagNotice flags={day.flags} />

      <AppText variant="capLarge" muted accessibilityRole="header">
        {t('sleepx.contributors')}
      </AppText>
      <Card testID="card-contributors" style={{ gap: 0, paddingVertical: spacing.xs }}>
        {contributors.map((c, i) => {
          const ui = CONTRIBUTOR_UI[c.id];
          return (
            <ContributorRow
              key={c.id}
              icon={ui.icon}
              label={termName(ui.term, t)}
              target={{ term: ui.term, index, shown: shownPct(c) }}
              level={ui.level}
              value={c.value}
              status={c.status}
              pending={c.id === 'sleepStress' && night !== null && !heart.loaded}
              last={i === contributors.length - 1}
              testID={ui.testID}
            />
          );
        })}
      </Card>

      <YourNight day={day} index={index} />
      <Stages day={day} index={index} stages={stages} />
      <NightHeartRateCard day={day} heart={heart} stages={stages} />
      <SleepNeedCard days={days} index={index} day={day} />
      <WeekAsleep days={days} index={index} day={day} />
      <RegularityCard days={days} index={index} />
      <NightVitals days={days} index={index} day={day} />
      <SleepTonightCard days={days} index={index} />
      <SleepEditRow day={day.day} />
      <CoachAsk question={question()} testID="sleep-coach" />
      <LevelNote level={PARITY.sleepScore} text={t('sleepHome.level')} testID="sleep-level" />
      <LevelNote level={PARITY.stages} text={t('lastNight.level')} testID="last-night-level" />
    </>
  );
}
