import { SET_ASIDE_HEART_RATE_REASON } from '@openhoop/analytics';
import type { DayRecord, HrSignalBucket, SetAsideHeartRate } from '@openhoop/core';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { countedWorkouts } from '@/data/countedWorkouts';
import { indexOfDay } from '@/data/dailyDerived';
import { baselineAt } from '@/data/derived';
import { latestHeartRateDayIndex } from '@/data/healthDerived';
import { HR_TABS, bucketSpo2, clearShare, hrStats, pointsIn, restingSeries, tabWindows, windowSpan, type HrStats, type HrTab, type HrWindow } from '@/data/heartRateView';
import { slotted, type MotionPoint } from '@/data/nightSeries';
import { heartRateAside, isHeartRateAside } from '@/data/setAside';
import type { HeartRatePoint, Spo2Point } from '@/data/types';
import { useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { termName } from '@/data/terms';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock, formatNumber, formatShortDay } from '@/lib/format';
import { AppText, WordFitText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Pill } from '@/ui/Chip';
import { HealthPage } from '@/ui/health/HealthPage';
import { HeartRateChart, type ChartBand } from '@/ui/health/HeartRateChart';
import { Icon } from '@/ui/Icon';
import { LineChart } from '@/ui/LineChart';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { Num } from '@/ui/Num';
import { pastDayOf, withDay } from '@/ui/daily/useDayParam';
import { MetricName } from '@/ui/explain/MetricName';
import { HeartRateAsideNote } from '@/ui/setAside/HeartRateAsideNote';
import { Sparkline } from '@/ui/Sparkline';
import { useLiveHeartRate } from '@/ui/health/useLiveHeartRate';
import { radius, spacing, useTheme } from '@/ui/theme';

const SPO2_CLAMP = { max: 100 } as const;

const BUCKET_S = 300;

const PERCENT = { low: 0, high: 100 } as const;

const DAY_ONLY: ViewRangeOptions = { ranges: ['day'], defaultRange: 'day' };

const TAB_LABEL: Readonly<Record<HrTab, TranslationKey>> = {
  '24h': 'health.hr.tab.24h',
  sleep: 'health.hr.tab.sleep',
  workouts: 'health.hr.tab.workouts',
  resting: 'health.hr.tab.resting',
};

interface StatProps {
  label: string;
  value: number | null;
  testID: string;
}

function Stat({ label, value, testID }: StatProps) {
  const { language, t } = useT();
  const { colors } = useTheme();
  return (
    <Card style={{ flex: 1, gap: 4, paddingHorizontal: spacing.md }}>
      <WordFitText variant="name" numberOfLines={2}>
        {label}
      </WordFitText>
      {value === null ? (
        <AppText variant="bodyStrong" muted>
          {t('reason.no-data')}
        </AppText>
      ) : (
        <Num size={32} unit={t('unit.bpm')} unitSize={13} unitColor={colors.textMuted} testID={testID} adjustsFontSizeToFit>
          {formatNumber(value, 0, language)}
        </Num>
      )}
    </Card>
  );
}

function Stats({ stats }: { stats: ShownStats | null }) {
  const { t } = useT();
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      <Stat label={t('health.hr.min')} value={stats?.min ?? null} testID="hr-min" />
      <Stat label={t('health.hr.max')} value={stats?.max ?? null} testID="hr-max" />
      <Stat label={t('health.hr.avg')} value={stats?.avg ?? null} testID="hr-avg" />
    </View>
  );
}

type ShownStats = Record<keyof HrStats, number | null>;

function dayStats(day: DayRecord | undefined, aside: readonly SetAsideHeartRate[]): ShownStats | null {
  const hr = day?.heartRate;
  if (hr === undefined || (hr.avg === null && aside.length === 0)) return null;
  const left = (field: 'min' | 'max'): number | null => (aside.some((item) => item.field === field) ? null : (hr[field] ?? hr.avg));
  return { min: left('min'), max: left('max'), avg: hr.avg };
}

function Spo2Card({ day, index, points }: { day: DayRecord; index: number; points: readonly Spo2Point[] | null }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { days } = useAppData();
  const night = windowSpan(tabWindows(day, 'sleep'));
  const baseline = baselineAt(days, index, 'spo2');
  const data = night === null || points === null ? [] : bucketSpo2(points, night.from, night.to);
  return (
    <Card testID="hr-spo2">
      <AppText variant="cardTitle">
        {t('health.hr.spo2Title')}
      </AppText>
      {night === null ? (
        <AppText variant="label" muted testID="hr-spo2-empty">
          {t('health.hr.spo2NoSleep')}
        </AppText>
      ) : (
        <>
          <LineChart
            testID="hr-spo2-chart"
            clamp={SPO2_CLAMP}
            data={data}
            color={colors.zones[1]}
            band={baseline === null ? null : { low: baseline.low, high: baseline.high }}
            formatTick={(v) => formatNumber(v, 0, language)}
            emptyLabel={t('health.hr.spo2None')}
            startLabel={formatClock(night.from, day.tzOffsetS)}
            endLabel={formatClock(night.to, day.tzOffsetS)}
            minSpan={4}
          />
          <AppText variant="caption" muted>
            {baseline === null ? t('health.hr.spo2NoRange') : t('health.hr.spo2Range', { low: formatNumber(baseline.low, 0, language), high: formatNumber(baseline.high, 0, language) })}
          </AppText>
        </>
      )}
    </Card>
  );
}

function LiveHero() {
  const { t } = useT();
  const { colors } = useTheme();
  const live = useLiveHeartRate();
  if (!live.active || live.current === null) return null;
  return (
    <View style={{ gap: spacing.sm }} testID="hr-live">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.negative }} />
        <AppText variant="cardTitle" color={colors.positive}>
          {t('hr.live.title')}
        </AppText>
      </View>
      <Num size={64} unit={t('unit.bpm')} unitSize={24} unitColor={colors.textMuted} testID="hr-live-value">
        {Math.round(live.current)}
      </Num>
      <Sparkline data={live.series} color={colors.negative} height={40} baseline endDot accessibilityLabel={t('health.vitals.liveChart')} testID="hr-live-chart" />
    </View>
  );
}

function AwakeCard({ day, index }: { day: DayRecord | undefined; index: number }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { setAside } = useAppData();
  const awake = day?.heartRate.awakeAvg ?? null;
  const missing = isHeartRateAside(setAside, day?.day, 'awakeAvg') ? SET_ASIDE_HEART_RATE_REASON : 'low-coverage';
  return (
    <Card testID="hr-awake" style={{ gap: 4 }}>
      <MetricName
        target={{ term: 'awakeHr', index, shown: { value: awake === null ? null : formatNumber(awake, 0, language), unit: t('unit.bpm'), reason: awake === null ? missing : null }, href: null }}
        label={termName('awakeHr', t)}
        variant="cardTitle"
        testID="hr-awake-name"
      />
      {awake === null ? (
        <AppText variant="bodyStrong" muted>
          {t('hr.awake.none')}
        </AppText>
      ) : (
        <Num size={32} unit={t('unit.bpm')} unitSize={13} unitColor={colors.textMuted} testID="hr-awake-value">
          {formatNumber(awake, 0, language)}
        </Num>
      )}
      <AppText variant="caption" muted>
        {t('hr.awake.note')}
      </AppText>
    </Card>
  );
}

function MotionTrace({ points, span }: { points: readonly MotionPoint[] | null; span: { from: number; to: number } }) {
  const { t } = useT();
  const { colors } = useTheme();
  if (points === null) return null;
  const data = slotted(
    points.map((p) => ({ t: p.t, value: p.g })),
    span.from,
    span.to,
    BUCKET_S,
  );
  const measured = data.filter((v) => v !== null).length;
  return (
    <View style={{ gap: 4 }} testID="hr-motion">
      <AppText variant="name">
        {t('hr.motion.title')}
      </AppText>
      {measured < 2 ? (
        <AppText variant="caption" muted testID="hr-motion-none">
          {t('hr.motion.none')}
        </AppText>
      ) : (
        <Sparkline data={data} color={colors.textSoft} height={28} accessibilityLabel={t('hr.motion.label')} testID="hr-motion-trace" />
      )}
    </View>
  );
}

function SignalTrace({ buckets, span }: { buckets: readonly HrSignalBucket[] | null; span: { from: number; to: number } }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  if (buckets === null) return null;
  const share = clearShare(buckets);
  const data = slotted(
    buckets.map((b) => ({ t: b.t, value: (100 * b.clearS) / b.knownS })),
    span.from,
    span.to,
    BUCKET_S,
  );
  return (
    <View style={{ gap: 4 }} testID="hr-signal">
      <AppText variant="name">
        {t('hr.signal.title')}
      </AppText>
      {share === null ? (
        <AppText variant="caption" muted testID="hr-signal-none">
          {t('hr.signal.none')}
        </AppText>
      ) : (
        <>
          {data.filter((v) => v !== null).length < 2 ? null : (
            <Sparkline data={data} range={PERCENT} color={colors.textSoft} height={28} accessibilityLabel={t('hr.signal.label')} testID="hr-signal-trace" />
          )}
          <AppText variant="caption" muted testID="hr-signal-share">
            {t('hr.signal.share', { percent: formatNumber(share, 0, language) })}
          </AppText>
        </>
      )}
    </View>
  );
}

function Legend() {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colors.stage.light }} />
        <AppText variant="caption" muted>
          {t('health.hr.legendSleep')}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colors.metric.load }} />
        <AppText variant="caption" muted>
          {t('health.hr.legendWorkout')}
        </AppText>
      </View>
    </View>
  );
}

export default function HeartRateScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { days, heartRateBetween, spo2Between, motionSeries, heartRateSignal, activities, setAside } = useAppData();
  const view = useViewRange(DAY_ONLY);
  const [steppedTo, setSteppedTo] = useState<string | null>(null);
  const viewIndex = indexOfDay(days, view.day);
  const keepsDay = viewIndex >= 0 && (steppedTo === view.day || days[viewIndex]?.heartRate.avg != null || heartRateAside(setAside, view.day).length > 0);
  const index = keepsDay ? viewIndex : latestHeartRateDayIndex(days);
  const [tab, setTab] = useState<HrTab>('24h');
  const [dayData, setDayData] = useState<{
    dayStart: number;
    points: HeartRatePoint[];
    motion: { start: number; points: MotionPoint[] } | null;
  }>({ dayStart: -1, points: [], motion: null });
  const [signal, setSignal] = useState<{ dayStart: number; tab: HrTab; buckets: HrSignalBucket[] } | null>(null);
  const [spo2, setSpo2] = useState<Spo2Point[] | null>(null);
  const day = days[index];
  const workouts = day === undefined ? [] : countedWorkouts(day.workouts, activities);
  const wantsSpo2 = tab === '24h' || tab === 'sleep';

  useEffect(() => {
    if (!day) {
      setDayData({ dayStart: -1, points: [], motion: null });
      return;
    }
    let cancelled = false;
    void Promise.all([
      heartRateBetween(day.start, day.end, BUCKET_S).catch((): HeartRatePoint[] => []),
      motionSeries(day.start, day.end).catch((): MotionPoint[] => []),
    ]).then(([points, motionPoints]) => {
      if (cancelled) return;
      setDayData({
        dayStart: day.start,
        points,
        motion: { start: day.start, points: motionPoints },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [day, heartRateBetween, motionSeries]);

  useEffect(() => {
    if (!day || tab === 'resting') return;
    let cancelled = false;
    void Promise.all(tabWindows(day, tab).map((w) => heartRateSignal(w.from, w.to).catch((): HrSignalBucket[] => []))).then((parts) => {
      if (!cancelled) setSignal({ dayStart: day.start, tab, buckets: parts.flat() });
    });
    return () => {
      cancelled = true;
    };
  }, [day, tab, heartRateSignal]);

  useEffect(() => {
    const night = day ? windowSpan(tabWindows(day, 'sleep')) : null;
    if (!wantsSpo2 || night === null) {
      setSpo2(null);
      return;
    }
    let cancelled = false;
    spo2Between(night.from, night.to)
      .then((result) => {
        if (!cancelled) setSpo2(result);
      })
      .catch(() => {
        if (!cancelled) setSpo2([]);
      });
    return () => {
      cancelled = true;
    };
  }, [day, wantsSpo2, spo2Between]);

  const points = day && dayData.dayStart === day.start ? dayData.points : [];
  const motion = dayData.motion;

  const bands: ChartBand[] = day
    ? [
        ...day.sleep.periods.map((p): ChartBand => ({ from: p.onset, to: p.offset, kind: 'sleep' })),
        ...workouts.map((w): ChartBand => ({ from: w.start, to: w.end, kind: 'workout' })),
      ]
    : [];
  const fellBack = !keepsDay && day !== undefined && day.day !== view.day;
  const step = (to: number): void => {
    const next = days[to];
    if (next === undefined) return;
    setSteppedTo(next.day);
    view.setDay(next.day);
  };
  const hasPrev = index > 0;
  const hasNext = index < days.length - 1;
  const windows: HrWindow[] = day && tab !== 'resting' ? tabWindows(day, tab) : [];
  const span = tab === '24h' && day ? { from: day.start, to: day.end } : windowSpan(windows);
  const shown = tab === '24h' ? points : pointsIn(points, windows);
  const stats = tab === '24h' ? dayStats(day, heartRateAside(setAside, day?.day)) : hrStats(shown);
  const scrubLabel = (point: HeartRatePoint): string =>
    t('health.hr.scrub', { time: formatClock(point.t, day?.tzOffsetS ?? 0), bpm: formatNumber(point.hr, 0, language) });
  const resting = day ? restingSeries(days, index) : [];

  return (
    <HealthPage
      title={t('health.hr.title')}
      testID="health-heart-rate"
      hero={
        <View style={{ gap: spacing.md }}>
          <LiveHero />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} accessibilityRole="tablist" testID="hr-tabs">
            {HR_TABS.map((id) => (
              <Pill key={id} label={t(TAB_LABEL[id])} selected={tab === id} onPress={() => setTab(id)} role="tab" testID={`hr-tab-${id}`} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('health.hr.prevDay')}
              disabled={!hasPrev}
              onPress={() => step(index - 1)}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: hasPrev ? 1 : 0.3 }}
              testID="hr-prev">
              <Icon name="back" color={colors.text} />
            </Pressable>
            <AppText variant="bodyStrong" testID="hr-day">
              {day ? formatShortDay(day.day, language) : '–'}
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('health.hr.nextDay')}
              disabled={!hasNext}
              onPress={() => step(index + 1)}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: hasNext ? 1 : 0.3 }}
              testID="hr-next">
              <Icon name="chevronRight" color={colors.text} />
            </Pressable>
          </View>
          {fellBack ? (
            <AppText variant="label" muted testID="hr-fallback">
              {t('health.hr.fallback', { day: formatShortDay(view.day, language), shown: formatShortDay(day.day, language) })}
            </AppText>
          ) : null}
        </View>
      }>
      {tab === 'resting' ? (
        <>
          <Card testID="hr-resting">
            <AppText variant="cardTitle">
              {termName('restingHr', t)}
            </AppText>
            {day?.restingHr.value !== null && day?.restingHr.value !== undefined ? (
              <Num size={52} unit={t('unit.bpm')} unitSize={18} unitColor={colors.textMuted} testID="hr-resting-value">
                {formatNumber(day.restingHr.value, 0, language)}
              </Num>
            ) : (
              <AppText variant="bodyStrong" muted testID="hr-resting-missing">
                {t(isHeartRateAside(setAside, day?.day, 'resting') ? 'reason.implausible-heart-rate' : 'health.hr.restingNone')}
              </AppText>
            )}
            <AppText variant="label" muted>
              {t('term.restingHr.short')}
            </AppText>
            <LineChart
              testID="hr-resting-chart"
              data={resting}
              color={colors.negative}
              formatTick={(v) => formatNumber(v, 0, language)}
              emptyLabel={t('health.hr.restingNone')}
              startLabel={t('health.hr.restingDays', { count: resting.length })}
              minSpan={4}
            />
          </Card>
          <HeartRateAsideNote index={index} fields={['resting']} testID="hr-resting-aside" />
          <ListGroup>
            <ListRow testID="hr-resting-detail" title={t('health.hr.restingDetail')} href={withDay('/health/vital/resting-heart-rate', pastDayOf(days, index))} />
          </ListGroup>
        </>
      ) : (
        <>
          <Stats stats={stats} />
          {tab === '24h' ? <HeartRateAsideNote index={index} fields={['min', 'max', 'avg', 'awakeAvg']} testID="hr-aside" /> : null}
          <AwakeCard day={day} index={index} />
          <Card>
            <AppText variant="cardTitle" testID="hr-window">
              {day && span ? t('health.hr.window', { day: formatShortDay(day.day, language), from: formatClock(span.from, day.tzOffsetS), to: formatClock(span.to, day.tzOffsetS) }) : t('health.hr.title')}
            </AppText>
            {span === null ? (
              <AppText variant="label" muted testID="hr-tab-empty">
                {t(tab === 'sleep' ? 'health.hr.noSleep' : 'health.hr.noWorkouts')}
              </AppText>
            ) : (
              <HeartRateChart
                testID="hr-chart"
                points={shown}
                startS={span.from}
                endS={span.to}
                tzOffsetS={day?.tzOffsetS ?? 0}
                bands={tab === '24h' ? bands : []}
                bucketS={BUCKET_S}
                emptyLabel={t('health.hr.noData')}
                scrubLabel={scrubLabel}
                area
              />
            )}
            {span !== null && day ? <MotionTrace points={motion !== null && motion.start === day.start ? motion.points : null} span={span} /> : null}
            {span !== null && day ? <SignalTrace buckets={signal !== null && signal.dayStart === day.start && signal.tab === tab ? signal.buckets : null} span={span} /> : null}
          </Card>
          {tab === '24h' ? <Legend /> : null}
          {tab === 'workouts' && day && workouts.length > 0 ? (
            <ListGroup>
              {workouts.map((w) => (
                <ListRow
                  key={w.start}
                  testID={`hr-workout-${w.start}`}
                  title={w.label ?? t('health.hr.workout')}
                  subtitle={`${formatClock(w.start, day.tzOffsetS)} – ${formatClock(w.end, day.tzOffsetS)}`}
                  value={t('health.hr.workoutHr', { avg: formatNumber(w.avgHr, 0, language), max: formatNumber(w.maxHr, 0, language) })}
                />
              ))}
            </ListGroup>
          ) : null}
          {wantsSpo2 && day ? <Spo2Card day={day} index={index} points={spo2} /> : null}
        </>
      )}
      <AppText variant="body" muted testID="hr-scrub-note">
        {t('health.hr.scrubNote')}
      </AppText>
    </HealthPage>
  );
}
