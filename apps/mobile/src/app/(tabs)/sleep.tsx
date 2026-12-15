import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay, indexOfDay } from '@/data/dailyDerived';
import { useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { RANGE_KEYS, rangeWindow } from '@/data/viewRange';
import { useT } from '@/i18n/useT';
import { HeaderButton } from '@/ui/AppHeader';
import { Page } from '@/ui/daily/bits';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { GuideTarget } from '@/ui/guide/GuideProvider';
import { RangeBar } from '@/ui/range/RangeBar';
import { useRangeParam } from '@/ui/range/useRangeParam';
import { SleepDayHero, SleepDayView, SleepEditRow, SleepTonightCard, sleepScoreTarget } from '@/ui/sleep/SleepDayView';
import { SleepRangeView } from '@/ui/sleep/SleepRangeView';
import { StateCard } from '@/ui/StateCard';
import { spacing } from '@/ui/theme';
import { StealthReveal } from '@/ui/stealth/StealthReveal';

const SLEEP_RANGES: ViewRangeOptions = { ranges: RANGE_KEYS, defaultRange: 'day' };

export default function SleepScreen() {
  return (
    <StealthReveal>
      <SleepScreenContent />
    </StealthReveal>
  );
}

function SleepScreenContent() {
  const { days } = useAppData();
  const { t, language } = useT();
  const explain = useExplain();
  const view = useViewRange(SLEEP_RANGES);
  const range = useRangeParam(view.range, view.setRange);
  const index = indexOfDay(days, view.day);
  const day = days[index];
  const isDay = range === 'day';

  const about =
    day === undefined ? null : (
      <HeaderButton
        icon="info"
        label={t('sleepHome.about')}
        testID="sleep-about"
        onPress={() =>
          explain.about(sleepScoreTarget(day, index, t, language))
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
          <GuideTarget id="night.tonight">
            <SleepTonightCard days={days} index={days.length - 1} />
          </GuideTarget>
          <RangeBar {...SLEEP_RANGES} />
          {isDay && day !== undefined ? <SleepDayHero day={day} index={index} /> : null}
        </View>
      }>
      {!isDay ? (
        <SleepRangeView days={days} window={rangeWindow(view.day, range, days[0]?.day ?? null)} range={range} />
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
          <SleepEditRow day={view.day} />
        </>
      )}
    </Page>
  );
}
