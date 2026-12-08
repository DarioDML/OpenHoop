import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay, indexOfDay } from '@/data/dailyDerived';
import { visibleReadiness } from '@/data/derived';
import { useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { RANGE_KEYS, rangeWindow } from '@/data/viewRange';
import { termName } from '@/data/terms';
import { useT } from '@/i18n/useT';
import { Page } from '@/ui/daily/bits';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { RangeBar } from '@/ui/range/RangeBar';
import { useRangeParam } from '@/ui/range/useRangeParam';
import { ReadinessDayHero, ReadinessDayView, readinessTarget } from '@/ui/readiness/ReadinessDayView';
import { ReadinessRangeView } from '@/ui/readiness/ReadinessRangeView';
import { StateCard } from '@/ui/StateCard';
import { readinessBand, spacing, type Tint } from '@/ui/theme';
import { IconButton } from '@/ui/TopBar';
import { HiddenScoreCard, StealthReveal } from '@/ui/stealth/StealthReveal';
import { useHidden } from '@/ui/HiddenMark';

const READINESS_RANGES: ViewRangeOptions = { ranges: RANGE_KEYS, defaultRange: 'day' };

const BAND_TINT: Readonly<Record<'high' | 'medium' | 'low', Tint>> = { high: 'recoveryHigh', medium: 'recovery', low: 'recoveryLow' };

export default function ReadinessScreen() {
  return (
    <StealthReveal>
      <ReadinessScreenContent />
    </StealthReveal>
  );
}

function ReadinessScreenContent() {
  const { days } = useAppData();
  const { t, language } = useT();
  const explain = useExplain();
  const view = useViewRange(READINESS_RANGES);
  const range = useRangeParam(view.range, view.setRange, READINESS_RANGES.ranges);
  const index = indexOfDay(days, view.day);
  const day = days[index];
  const band = day === undefined ? null : readinessBand(visibleReadiness(day).value);
  const hidden = useHidden()('readiness');
  const tint: Tint = range !== 'day' || band === null || hidden ? 'recovery' : BAND_TINT[band];

  const about =
    day === undefined ? null : (
      <IconButton icon="info" label={t('explain.whatIs', { name: termName('readiness', t) })} onPress={() => explain.about(readinessTarget(day, index, language))} testID="readiness-about" />
    );

  return (
    <Page
      title={t('screen.readiness')}
      tint={tint}
      testID="recovery"
      right={about}
      hero={
        <View style={{ gap: spacing.lg }}>
          <RangeBar {...READINESS_RANGES} />
          {range === 'day' && day !== undefined ? <ReadinessDayHero days={days} index={index} /> : null}
        </View>
      }>
      {range !== 'day' && hidden ? (
        <HiddenScoreCard metric="readiness" />
      ) : range !== 'day' ? (
        <ReadinessRangeView days={days} window={rangeWindow(view.day, range, days[0]?.day ?? null)} range={range} />
      ) : day !== undefined ? (
        <ReadinessDayView days={days} index={index} onWeek={() => view.setRange('week')} />
      ) : (
        <StateCard
          icon="calendar"
          tone="neutral"
          title={t('daily.noDataTitle')}
          body={days.length === 0 ? t('empty.body') : t('readinessScreen.noDay', { day: formatLongDay(view.day, language) })}
          testID="readiness-none"
        />
      )}
    </Page>
  );
}
