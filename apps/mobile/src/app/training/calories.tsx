import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';

import { useAppData } from '@/data/context';
import { caloriesForDay } from '@/data/energyDerived';
import { termName } from '@/data/terms';
import { useWeightKg } from '@/data/useWeight';
import type { RangeKey, RangeWindow } from '@/data/viewRange';
import { useViewRange } from '@/data/ViewRangeProvider';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { CaloriesCard } from '@/ui/activity/CaloriesCard';
import { StatRow, StatTile } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { BarChart } from '@/ui/BarChart';
import { Card } from '@/ui/Card';
import { RangeBar } from '@/ui/range/RangeBar';
import { Screen } from '@/ui/Screen';
import { spacing } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const RANGES: readonly RangeKey[] = ['day', 'week', 'month'];

function NoCalories(): ReactElement {
  const { t } = useT();
  return (
    <Card testID="calories-none">
      <AppText variant="body" muted>
        {t('training.calories.none')}
      </AppText>
    </Card>
  );
}

function CaloriesRange({ shown }: { shown: readonly DayRecord[] }): ReactElement {
  const { userData, profile } = useAppData();
  const weightKg = useWeightKg();
  const { t, language } = useT();
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const estimates = shown.map((day) => caloriesForDay(day, userData, weightKg, profile).estimate);
  const known = estimates.filter((estimate) => estimate !== null);
  if (known.length === 0) return <NoCalories />;
  const average = (pick: (estimate: (typeof known)[number]) => number): number => known.reduce((sum, estimate) => sum + pick(estimate), 0) / known.length;
  const unit = t('calories.unit');
  return (
    <>
      <Card testID="calories-days" style={{ gap: spacing.md }}>
        <AppText variant="cap" muted>
          {t('training.calories.days')}
        </AppText>
        <BarChart
          data={estimates.map((estimate) => (estimate === null ? null : estimate.totalKcal))}
          formatTick={(v) => fmt(v)}
          startLabel={formatShortDay(shown[0]?.day ?? '', language)}
          endLabel={formatShortDay(shown[shown.length - 1]?.day ?? '', language)}
        />
      </Card>
      <AppText variant="cap" muted>
        {t('training.calories.average')}
      </AppText>
      <StatRow>
        <StatTile label={termName('calories', t)} value={fmt(average((e) => e.totalKcal))} unit={unit} testID="calories-avg-total" />
        <StatTile label={t('calories.resting')} value={fmt(average((e) => e.restingKcal))} unit={unit} testID="calories-avg-resting" />
        <StatTile label={t('calories.active')} value={fmt(average((e) => e.activeKcal))} unit={unit} testID="calories-avg-active" />
      </StatRow>
    </>
  );
}

function daysIn(days: readonly DayRecord[], span: RangeWindow): DayRecord[] {
  return days.filter((day) => day.day >= span.from && day.day <= span.to);
}

export default function CaloriesScreen() {
  const { days } = useAppData();
  const { t } = useT();
  const { day, range, window: span } = useViewRange({ ranges: RANGES, defaultRange: 'day' });
  const record = days.find((d) => d.day === day) ?? null;

  return (
    <Screen
      tint="load"
      testID="calories-screen"
      header={
        <>
          <TopBar title={termName('calories', t)} />
          <RangeBar ranges={RANGES} defaultRange="day" />
        </>
      }>
      {range !== 'day' ? <CaloriesRange shown={daysIn(days, span)} /> : record === null ? <NoCalories /> : <CaloriesCard day={record} />}
    </Screen>
  );
}
