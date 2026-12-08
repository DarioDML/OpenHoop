import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';

import { useAppData } from '@/data/context';
import { addDays } from '@/data/derived';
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
import { useRangeParam } from '@/ui/range/useRangeParam';
import { Screen } from '@/ui/Screen';
import { spacing } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const RANGES: readonly RangeKey[] = ['day', 'week', 'month'];

function NoCalories({ text }: { text?: string }): ReactElement {
  const { t } = useT();
  return (
    <Card testID="calories-none">
      <AppText variant="body" muted>
        {text ?? t('training.calories.none')}
      </AppText>
    </Card>
  );
}

interface Slot {
  day: string;
  record: DayRecord | null;
}

function CaloriesRange({ slots }: { slots: readonly Slot[] }): ReactElement {
  const { userData, profile } = useAppData();
  const weightKg = useWeightKg();
  const { t, language, reason } = useT();
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const views = slots.map((slot) => (slot.record === null ? null : caloriesForDay(slot.record, userData, weightKg, profile)));
  const estimates = views.map((view) => view?.estimate ?? null);
  const known = estimates.filter((estimate) => estimate !== null);
  if (known.length === 0) {
    const firstReason = views.find((view) => view !== null)?.reason ?? null;
    return <NoCalories text={firstReason === null ? undefined : reason(firstReason)} />;
  }
  const average = (pick: (estimate: (typeof known)[number]) => number): number => known.reduce((sum, estimate) => sum + pick(estimate), 0) / known.length;
  const unit = t('calories.unit');
  return (
    <>
      <Card testID="calories-days" style={{ gap: spacing.md }}>
        <AppText variant="cardTitle">
          {t('training.calories.days')}
        </AppText>
        <BarChart
          data={estimates.map((estimate) => (estimate === null ? null : estimate.totalKcal))}
          formatTick={(v) => fmt(v)}
          startLabel={formatShortDay(slots[0]?.day ?? '', language)}
          endLabel={formatShortDay(slots[slots.length - 1]?.day ?? '', language)}
          scrubLabel={(i) => {
            const date = formatShortDay(slots[i]?.day ?? '', language);
            const estimate = estimates[i] ?? null;
            return estimate === null ? t('trends.scrubNone', { day: date }) : t('trends.scrubValue', { day: date, value: `${fmt(estimate.totalKcal)} ${unit}` });
          }}
        />
      </Card>
      <AppText variant="section">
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

function slotsIn(days: readonly DayRecord[], span: RangeWindow): Slot[] {
  const latest = days[days.length - 1]?.day ?? null;
  if (latest === null) return [];
  const end = span.to < latest ? span.to : latest;
  const out: Slot[] = [];
  for (let day = span.from; day <= end; day = addDays(day, 1)) out.push({ day, record: days.find((d) => d.day === day) ?? null });
  return out;
}

export default function CaloriesScreen() {
  const { days } = useAppData();
  const { t } = useT();
  const view = useViewRange({ ranges: RANGES, defaultRange: 'day' });
  const { day, window: span } = view;
  const range = useRangeParam(view.range, view.setRange, RANGES);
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
      {range !== 'day' ? <CaloriesRange slots={slotsIn(days, span)} /> : record === null ? <NoCalories /> : <CaloriesCard day={record} />}
    </Screen>
  );
}
