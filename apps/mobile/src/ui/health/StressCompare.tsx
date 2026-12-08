import type { DayRecord } from '@openhoop/core';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { mainNightSpan } from '@/data/dailyDerived';
import { weekStart } from '@/data/derived';
import { STRESS_COMPARE_DAYS, stressPairMeans, stressPairs, weeklyMeans } from '@/data/extraTrends';
import { SLEEP_STRESS_BUCKET_S, sleepStress } from '@/data/sleepDerived';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ChartLegend } from '@/ui/DualLineChart';
import { PairBarChart } from '@/ui/PairBarChart';
import { spacing, useTheme } from '@/ui/theme';

const NO_VALUES: ReadonlyMap<string, number | null> = new Map();

interface Loaded {
  key: string;
  values: ReadonlyMap<string, number | null>;
}

function useSleepStressByDay(span: readonly DayRecord[]): ReadonlyMap<string, number | null> {
  const { heartRateBetween } = useAppData();
  const [state, setState] = useState<Loaded | null>(null);
  const nights = useMemo(
    () =>
      span.flatMap((d) => {
        const night = mainNightSpan(d);
        return night === null ? [] : [{ day: d.day, onset: night.onset, offset: night.offset }];
      }),
    [span],
  );
  const key = nights.map((n) => `${n.day}:${n.onset}:${n.offset}`).join('|');

  useEffect(() => {
    if (nights.length === 0) return;
    let cancelled = false;
    Promise.all(nights.map((n) => heartRateBetween(n.onset, n.offset + 1, SLEEP_STRESS_BUCKET_S))).then(
      (points) => {
        if (!cancelled) setState({ key, values: new Map(nights.map((n, i) => [n.day, sleepStress(points[i] ?? [])?.pct ?? null])) });
      },
      () => {
        if (!cancelled) setState({ key, values: NO_VALUES });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [heartRateBetween, nights, key]);

  return state !== null && state.key === key ? state.values : NO_VALUES;
}

export function StressCompare({ days, index }: { days: readonly DayRecord[]; index: number }): ReactElement | null {
  const { t, language } = useT();
  const { colors } = useTheme();
  const span = useMemo(() => days.slice(Math.max(0, index - STRESS_COMPARE_DAYS + 1), index + 1), [days, index]);
  const sleepByDay = useSleepStressByDay(span);
  const pairs = stressPairs(span, sleepByDay);
  const daytime = pairs.map((p) => p.daytime);
  const sleep = pairs.map((p) => p.sleep);
  if (!daytime.some((v) => v !== null) && !sleep.some((v) => v !== null)) return null;
  const means = stressPairMeans(pairs);
  const pct = (v: number | null): string => (v === null ? '–' : `${formatNumber(v, 0, language)}%`);
  const daytimeColor = colors.levelC;
  const sleepColor = colors.metric.sleep;
  const dayKeys = pairs.map((p) => p.day);
  const weeksDay = weeklyMeans(dayKeys, daytime, weekStart);
  const weeksSleep = weeklyMeans(dayKeys, sleep, weekStart);
  const weekLabel = (i: number): string => {
    const week = weeksDay[i];
    return week ? formatShortDay(week.key, language) : '';
  };
  const takeaway = means.daytime === null || means.sleep === null ? null : t(means.daytime >= means.sleep ? 'stressCompare.takeawayDay' : 'stressCompare.takeawayNight');

  return (
    <Card testID="stress-compare" style={{ gap: spacing.md }}>
      <AppText variant="title">{t('stressCompare.title')}</AppText>
      <View style={{ flexDirection: 'row', gap: spacing.xl }} testID="stress-compare-headline">
        <View>
          <AppText variant="h2" numeric color={daytimeColor}>
            {pct(means.daytime)}
          </AppText>
          <AppText variant="label" muted>
            {t('stressCompare.daytime')}
          </AppText>
        </View>
        <View>
          <AppText variant="h2" numeric color={sleepColor}>
            {pct(means.sleep)}
          </AppText>
          <AppText variant="label" muted>
            {t('stressCompare.duringSleep')}
          </AppText>
        </View>
      </View>
      <AppText variant="body" muted>
        {t('stressCompare.subtitle', { count: pairs.length })}
      </AppText>
      <PairBarChart
        testID="stress-compare-chart"
        mode="group"
        accessibilityLabel={t('stressCompare.a11y', { count: pairs.length, daytime: pct(means.daytime), sleep: pct(means.sleep) })}
        bars={weeksDay.map((w, i) => ({ a: w.value, b: weeksSleep[i]?.value ?? null }))}
        colors={{ a: daytimeColor, b: sleepColor }}
        names={{ a: t('stressCompare.daytime'), b: t('stressCompare.duringSleep') }}
        max={25}
        formatTick={(v) => pct(v)}
        labels={weeksDay.map((_, i) => weekLabel(i))}
        tooltip={(i) => ({ title: t('stressCompare.weekOf', { day: weekLabel(i) }), a: pct(weeksDay[i]?.value ?? null), b: pct(weeksSleep[i]?.value ?? null) })}
      />
      <ChartLegend
        testID="stress-compare-legend"
        items={[
          { label: t('stressCompare.legendDaytime'), color: daytimeColor, series: daytime },
          { label: t('stressCompare.legendSleep'), color: sleepColor, series: sleep },
        ]}
      />
      {takeaway === null ? null : (
        <AppText variant="body" soft testID="stress-compare-takeaway">
          {takeaway}
        </AppText>
      )}
      <AppText variant="caption" muted>
        {t('stressCompare.note')}
      </AppText>
    </Card>
  );
}
