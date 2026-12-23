import { SET_ASIDE_HEART_RATE_REASON, WHO_WEEKLY_MINUTES } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { router, type Href } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { stepsForDay } from '@/data/activityDerived';
import { dayEntries, dayItems, dayStrength, dayTotals } from '@/data/activities';
import { useAppData } from '@/data/context';
import { sliceEndingAt } from '@/data/dailyDerived';
import { addDays, weekStart } from '@/data/derived';
import type { HeartRateStat } from '@/data/detailSheet';
import { activeMinutesOf } from '@/data/healthspanDerived';
import { zoneReference } from '@/data/profile';
import { entryOnDay, isHeartRateAside } from '@/data/setAside';
import { durationS, finishedSessions } from '@/data/strength';
import { termName } from '@/data/terms';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock, formatDuration, formatNumber, formatShortDay } from '@/lib/format';
import { formatLoad, LOAD_DISPLAY_MAX, toDisplayLoad, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { CaloriesTile } from '@/ui/activity/CaloriesCard';
import { entryHref } from '@/ui/activity/entries';
import { StatRow, StatTile } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { BarChart } from '@/ui/BarChart';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { Icon } from '@/ui/Icon';
import { LevelNote } from '@/ui/LevelNote';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { LoadEntryRow } from '@/ui/load/LoadEntryRow';
import { LoadRing } from '@/ui/load/LoadRing';
import { useHidden } from '@/ui/HiddenMark';
import { HiddenScoreCard } from '@/ui/stealth/StealthReveal';
import { LoadTrendCard } from '@/ui/load/LoadTrendCard';
import { ReadyCard } from '@/ui/load/ReadyCard';
import { RingTickLine } from '@/ui/ScoreRing';
import { RecoverySummaryCard } from '@/ui/load/RecoveryCard';
import { StepsTile } from '@/ui/load/StepsTile';
import { StrengthEntryRow } from '@/ui/load/StrengthEntryRow';
import { TargetPill } from '@/ui/load/TargetPill';
import type { LoadToday } from '@/ui/load/useLoadToday';
import { ZoneRows } from '@/ui/load/ZoneRows';
import { PARITY } from '@/ui/parity';
import { HeartRateAsideNote } from '@/ui/setAside/HeartRateAsideNote';
import { ActivityAsideRows, useSetAsideEntries } from '@/ui/setAside/SetAsideRows';
import { useSessionLoads } from '@/ui/strength/useSessionLoads';
import { spacing, useTheme } from '@/ui/theme';
import { displayedZones } from '@/ui/ZoneBar';
import { GuideTarget } from '@/ui/guide/GuideProvider';

function withDayParam(pathname: '/training/steps' | '/training/calories' | '/health/heart-rate', day: string | null): Href {
  return day === null ? pathname : { pathname, params: { day } };
}

export function DayHeader({ today, explainTarget }: { today: LoadToday; explainTarget: ExplainTarget }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const { device, days } = useAppData();
  const explain = useExplain();
  const hidden = useHidden()('load');
  const caption = today.live
    ? t('loadScreen.ring.live', { max: LOAD_DISPLAY_MAX })
    : today.soFar
      ? t('loadScreen.ring.soFar', { max: LOAD_DISPLAY_MAX })
      : t('loadScreen.ring.day', { max: LOAD_DISPLAY_MAX });
  const yesterday = today.index > 0 ? toDisplayLoadOrNull(days[today.index - 1]?.load.value ?? null) : null;
  return (
    <View style={{ alignItems: 'center', gap: spacing.sm }}>
      <GuideTarget id="training.load">
        <LoadRing testID="ring-load-detail" value={today.value} aim={today.aim} caption={caption} reason={today.reason} tick={yesterday} hidden={hidden} onExplain={() => explain.detail(explainTarget)} />
      </GuideTarget>
      <Pressable
        testID="load-name"
        accessibilityRole="button"
        accessibilityLabel={t('made.open', { name: termName('load', t) })}
        onPress={() => explain.detail(explainTarget)}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <AppText variant="cardTitle">{termName('load', t)}</AppText>
        <Icon name="chevronRight" size={16} color={colors.textMuted} />
      </Pressable>
      <AppText variant="label" soft style={{ textAlign: 'center', marginTop: -8 }}>
        {t('term.load.line')}
      </AppText>
      <GuideTarget id="training.target">
        <TargetPill view={today.view} hidden={today.targetsHidden} past={!today.isToday} marker onPress={() => router.push('/training/target')} testID="load-target-pill" />
      </GuideTarget>
      <RingTickLine value={yesterday} past={!today.isLatest} testID="load-tick" />
      {today.soFar && device.lastSyncAt !== null ? (
        <AppText variant="label" soft>
          {t('loadx.soFarCaption', { time: formatClock(device.lastSyncAt, today.day.tzOffsetS) })}
        </AppText>
      ) : null}
    </View>
  );
}

function weekActiveMinutes(days: readonly DayRecord[], day: string): number | null {
  const start = weekStart(day);
  const end = addDays(start, 6);
  let total: number | null = null;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const minutes = activeMinutesOf(days.find((record) => record.day === d) ?? null);
    if (minutes !== null) total = (total ?? 0) + minutes;
  }
  return total;
}

export function DayBody({ today, isLatest }: { today: LoadToday; isLatest: boolean }): ReactElement {
  const { days, userData, activities, healthConnect, strength, setAside, profile, observedMaxHr, algoChoices } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const { day, index } = today;
  const hides = useHidden();
  const loadHidden = hides('load');
  const pastDay = isLatest ? null : day.day;
  const reference = zoneReference(days, profile, day.start, observedMaxHr, algoChoices);
  const ageMax = reference.maxSource === 'age' ? Math.round(reference.max) : null;
  const recent = sliceEndingAt(days, 14, index);
  const zoneTotal = displayedZones(day.zoneSeconds).reduce((a, b) => a + b, 0);
  const steps = stepsForDay(day, healthConnect.state.steps);
  const fmt = (v: number, d = 0): string => formatNumber(v, d, language);
  const entries = dayEntries(days, day, activities);
  const strengthItems = dayStrength(strength.sessions, day.day);
  const daySessions = strength.sessions.filter((session) => session.day === day.day && session.endedAt !== null);
  const sessionLoads = useSessionLoads(daySessions);
  const items = dayItems(entries, strengthItems);
  const totals = dayTotals(entries, strengthItems);
  const hasAside = useSetAsideEntries().some((entry) => (entry.item.kind === 'activity' || entry.item.kind === 'workout') && entryOnDay(entry, day));
  const activeToday = activeMinutesOf(day);
  const activeWeek = weekActiveMinutes(days, day.day);
  const weekFrom = weekStart(day.day);
  const weekSessions = finishedSessions(strength.sessions).filter((session) => session.day >= weekFrom && session.day <= addDays(weekFrom, 6));
  const weekMinutes = Math.round(weekSessions.reduce((sum, session) => sum + durationS(session, session.endedAt ?? session.startedAt), 0) / 60);
  const hrValue = (value: number | null): string => (value === null ? t('loadx.noValue') : fmt(value));
  const hrUnit = (value: number | null): string | undefined => (value === null ? undefined : t('unit.bpm'));
  const hrTarget = (stat: HeartRateStat): ExplainTarget => {
    const value = day.heartRate[stat];
    const missing = isHeartRateAside(setAside, day.day, stat) ? SET_ASIDE_HEART_RATE_REASON : 'no-data';
    return { term: 'heartRate', index, part: { kind: 'heartRate', stat }, shown: { value: value === null ? null : fmt(value), unit: t('unit.bpm'), reason: value === null ? missing : null }, href: withDayParam('/health/heart-rate', pastDay) };
  };

  return (
    <>
      {loadHidden ? <HiddenScoreCard metric="load" /> : null}
      {loadHidden || hides('readiness') ? null : <ReadyCard today={today} />}

      <View style={{ gap: spacing.sm }}>
        <GuideTarget id={['training.activities', 'training.workouts']}>
          <CapHeader title={t('loadScreen.activities')} />
        </GuideTarget>
        {totals.count > 0 ? (
          <AppText variant="label" muted>
            {t('activity.totals', { count: totals.count, time: formatDuration(t, totals.seconds) })}
          </AppText>
        ) : null}
      </View>
      {items.length === 0 && !hasAside ? (
        <Card>
          <AppText variant="body" muted>
            {t('load.noWorkouts')}
          </AppText>
        </Card>
      ) : (
        items.map((item) => {
          if (item.kind === 'strength') {
            return <StrengthEntryRow key={item.key} item={item.session} load={sessionLoads.get(item.session.sessionId)} tzOffsetS={day.tzOffsetS} testID={`entry-${item.key}`} />;
          }
          const entry = item.entry;
          const workoutIndex = entry.id === null ? day.workouts.findIndex((w) => w.start === entry.detectedStart) : null;
          return <LoadEntryRow key={item.key} entry={entry} href={entryHref(entry, day.day, workoutIndex)} tzOffsetS={day.tzOffsetS} sameAs={item.sameAs} testID={`entry-${item.key}`} />;
        })
      )}
      <ActivityAsideRows day={day} />
      {totals.count > 0 ? (
        <AppText variant="caption" muted>
          {t('activity.dayLoadNote')}
        </AppText>
      ) : null}
      <Button label={t('loadx.addActivity')} variant="secondary" onPress={() => router.push('/activity/add')} testID="training-add-activity" />

      <GuideTarget id="training.zones">
        <Card testID="load-zones" style={{ gap: spacing.md }}>
          <View style={{ gap: 4 }}>
            <AppText variant="cardTitle" testID="load-zones-title">
              {t(today.isToday ? 'loadScreen.zones.title' : 'loadScreen.zones.titleDay')}
            </AppText>
            <AppText variant="label" muted>
              {t('loadScreen.zones.unit')}
            </AppText>
          </View>
          <ZoneRows zoneSeconds={day.zoneSeconds} index={index} testID="load-zone" />
          <AppText variant="caption" muted>
            {t('load.zonesTotal', { time: formatDuration(t, zoneTotal) })}
          </AppText>
        </Card>
      </GuideTarget>

      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <GuideTarget id="training.steps" style={{ flex: 1 }}>
          <StepsTile steps={steps} goal={userData.stepsGoal} href={withDayParam('/training/steps', pastDay)} index={index} />
        </GuideTarget>
        <CaloriesTile day={day} href={withDayParam('/training/calories', pastDay)} index={index} />
      </View>

      <View style={{ gap: spacing.sm }} testID="training-hr">
        <Pressable
          testID="training-hr-link"
          accessibilityRole="link"
          accessibilityLabel={termName('heartRate', t)}
          onPress={() => router.push(withDayParam('/health/heart-rate', pastDay))}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 1 }}>
            <AppText variant="cardTitle" style={{ flexShrink: 1 }}>
              {termName('heartRate', t)}
            </AppText>
            <Icon name="chevronRight" color={colors.textMuted} size={12} />
          </View>
          <AppText variant="caption" muted>
            {today.isToday ? t('training.hr.spanToday') : t('training.hr.spanDay')}
          </AppText>
        </Pressable>
        <StatRow>
          <StatTile label={t('loadx.hr.min')} value={hrValue(day.heartRate.min)} unit={hrUnit(day.heartRate.min)} unitBelow explain={hrTarget('min')} testID="hr-min" />
          <StatTile label={t('loadx.hr.max')} value={hrValue(day.heartRate.max)} unit={hrUnit(day.heartRate.max)} unitBelow explain={hrTarget('max')} testID="hr-max" />
          <StatTile label={t('loadx.hr.avg')} value={hrValue(day.heartRate.avg)} unit={hrUnit(day.heartRate.avg)} unitBelow explain={hrTarget('avg')} testID="hr-avg" />
        </StatRow>
        <HeartRateAsideNote index={index} fields={['min', 'max', 'avg']} testID="training-hr-aside" />
      </View>

      <ListGroup>
        <ListRow
          testID="training-active-minutes"
          icon={{ icon: 'pulse', color: colors.positive, background: colors.positiveSoft }}
          title={t('training.activeMinutes.title')}
          subtitle={
            activeToday === null
              ? t('training.activeMinutes.none')
              : t(today.isToday ? 'training.activeMinutes.sub' : 'training.activeMinutes.subDay', { today: fmt(activeToday), week: fmt(activeWeek ?? activeToday), low: WHO_WEEKLY_MINUTES.low, high: WHO_WEEKLY_MINUTES.high })
          }
          href="/health/body-age?sheet=pillar&id=activity"
        />
      </ListGroup>

      <RecoverySummaryCard days={days} index={index} activities={activities} />
      {loadHidden ? null : <LoadTrendCard days={days} index={index} today={isLatest} />}

      {loadHidden ? null : (
      <Card testID="load-history" style={{ gap: spacing.md }}>
        <AppText variant="cardTitle">
          {t('load.history')}
        </AppText>
        <BarChart
          data={recent.map((d) => toDisplayLoadOrNull(d.load.value))}
          max={LOAD_DISPLAY_MAX}
          formatTick={(v) => fmt(v)}
          startLabel={formatShortDay(recent[0]?.day ?? '', language)}
          endLabel={formatShortDay(recent[recent.length - 1]?.day ?? '', language)}
        />
      </Card>
      )}

      <ListGroup>
        <ListRow
          testID="training-strength"
          icon={{ icon: 'dumbbell', color: colors.accent, background: colors.accentSoft }}
          title={t('loadx.link.strength')}
          subtitle={
            weekSessions.length === 0
              ? t(today.isToday ? 'training.strength.none' : 'training.strength.noneDay')
              : today.isToday
                ? t(countKey(weekSessions.length, 'training.strength.sub.one', 'training.strength.sub.other'), { count: weekSessions.length, minutes: weekMinutes })
                : t(countKey(weekSessions.length, 'training.strength.subDay.one', 'training.strength.subDay.other'), { count: weekSessions.length, minutes: weekMinutes })
          }
          href="/strength"
        />
        <ListRow title={t('loadx.link.plan')} href="/week?range=week" icon={{ icon: 'target', color: colors.accent, background: colors.accentSoft }} testID="training-plan" />
      </ListGroup>

      <LevelNote level={PARITY.load} text={ageMax === null ? t('loadScreen.levelNote') : `${t('loadScreen.levelNote')} ${t('loadScreen.maxFromAge', { max: ageMax })}`} target={{ term: 'load', index, shown: null }} title={t('made.row.named', { name: termName('load', t) })} testID="load-level" />
    </>
  );
}

export function loadExplainTarget(today: LoadToday, language: 'en' | 'nl'): ExplainTarget {
  return { term: 'load', index: today.index, ...(today.value === null ? {} : { current: toDisplayLoad(today.value) }), shown: { value: today.value === null ? null : formatLoad(today.value, language), unit: null, reason: today.reason } };
}
