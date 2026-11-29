import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay, indexOfDay, singleParam } from '@/data/dailyDerived';
import { useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { RANGE_KEYS, type RangeKey } from '@/data/viewRange';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { HeaderButton } from '@/ui/AppHeader';
import { Page } from '@/ui/daily/bits';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { RangeBar } from '@/ui/range/RangeBar';
import { SleepDayHero, SleepDayView, SleepEditRow, SleepTonightCard } from '@/ui/sleep/SleepDayView';
import { SleepRangeView } from '@/ui/sleep/SleepRangeView';
import { StateCard } from '@/ui/StateCard';
import { spacing } from '@/ui/theme';

const SLEEP_RANGES: ViewRangeOptions = { ranges: RANGE_KEYS, defaultRange: 'day' };

function isRangeKey(value: string | null): value is RangeKey {
  return value !== null && (RANGE_KEYS as readonly string[]).includes(value);
}

function useRangeParam(setRange: (range: RangeKey) => void): void {
  const params = useLocalSearchParams<{ range?: string | string[] }>();
  const requested = singleParam(params.range);
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (requested === null) {
      applied.current = null;
      return;
    }
    if (requested === applied.current) return;
    applied.current = requested;
    if (isRangeKey(requested)) setRange(requested);
    router.setParams({ range: undefined });
  }, [requested, setRange]);
}

export default function SleepScreen() {
  const { days } = useAppData();
  const { t, language } = useT();
  const explain = useExplain();
  const view = useViewRange(SLEEP_RANGES);
  useRangeParam(view.setRange);
  const index = indexOfDay(days, view.day);
  const day = days[index];
  const isDay = view.range === 'day';

  const about =
    day === undefined ? null : (
      <HeaderButton
        icon="info"
        label={t('sleepHome.about')}
        testID="sleep-about"
        onPress={() =>
          explain.about({
            term: 'sleepScore',
            index,
            shown: { value: day.sleep.score.value === null ? null : formatNumber(day.sleep.score.value, 0, language), unit: t('unit.percent'), reason: day.sleep.score.reason },
          })
        }
      />
    );

  return (
    <Page
      title={t('tabs.sleep')}
      tint="sleep"
      testID="sleep"
      tabRoot
      right={about}
      hero={
        <View style={{ gap: spacing.lg }}>
          <RangeBar {...SLEEP_RANGES} />
          {isDay && day !== undefined ? <SleepDayHero day={day} /> : null}
        </View>
      }>
      {!isDay ? (
        <SleepRangeView days={days} window={view.window} range={view.range} />
      ) : day !== undefined ? (
        <SleepDayView days={days} index={index} day={day} />
      ) : (
        <>
          <StateCard
            icon="moon"
            tone="neutral"
            title={t('daily.noDataTitle')}
            body={days.length === 0 ? t('empty.body') : t('sleepDay.noNight', { day: formatLongDay(view.day, language) })}
            testID="sleep-day-none"
          />
          <SleepTonightCard days={days} index={days.length - 1} />
          <SleepEditRow day={view.day} />
        </>
      )}
    </Page>
  );
}
