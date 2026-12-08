import type { DayRecord } from '@openhoop/core';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { mainNightSpan } from '@/data/dailyDerived';
import { STRESS_COMPARE_DAYS, stressPairMeans, stressPairs } from '@/data/extraTrends';
import { SLEEP_STRESS_BUCKET_S, sleepStress } from '@/data/sleepDerived';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ChartLegend, DualLineChart } from '@/ui/DualLineChart';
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
  const labels = pairs.map((p) => formatShortDay(p.day, language));
  const scrubLabel = (i: number): string => {
    const pair = pairs[i];
    return t('stressCompare.scrub', { day: pair ? formatShortDay(pair.day, language) : '', daytime: pct(pair?.daytime ?? null), sleep: pct(pair?.sleep ?? null) });
  };

  return (
    <Card testID="stress-compare" style={{ gap: spacing.md }}>
      <View style={{ gap: 2 }}>
        <AppText variant="cardTitle">{t('stressCompare.title')}</AppText>
        <AppText variant="label" muted>
          {t('stressCompare.subtitle', { count: pairs.length })}
        </AppText>
      </View>
      <DualLineChart
        testID="stress-compare-chart"
        accessibilityLabel={t('stressCompare.a11y', { count: pairs.length, daytime: pct(means.daytime), sleep: pct(means.sleep) })}
        primary={{ data: daytime, max: 100, color: daytimeColor, dots: true }}
        secondary={{ data: sleep, max: 100, color: sleepColor, dots: true }}
        labels={labels}
        scrubLabel={scrubLabel}
      />
      <ChartLegend
        testID="stress-compare-legend"
        items={[
          { label: t('stressCompare.legendDaytime', { value: pct(means.daytime) }), color: daytimeColor, series: daytime },
          { label: t('stressCompare.legendSleep', { value: pct(means.sleep) }), color: sleepColor, series: sleep },
        ]}
      />
      <AppText variant="caption" muted>
        {t('stressCompare.note')}
      </AppText>
    </Card>
  );
}
