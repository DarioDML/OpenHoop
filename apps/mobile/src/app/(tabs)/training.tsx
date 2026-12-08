import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay, indexOfDay } from '@/data/dailyDerived';
import { termName } from '@/data/terms';
import { rangeWindow } from '@/data/viewRange';
import { useViewRange } from '@/data/ViewRangeProvider';
import { useT } from '@/i18n/useT';
import { AppHeader, HeaderButton } from '@/ui/AppHeader';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { useLoadToday } from '@/ui/load/useLoadToday';
import { RangeBar } from '@/ui/range/RangeBar';
import { useRangeParam } from '@/ui/range/useRangeParam';
import { Screen } from '@/ui/Screen';
import { spacing } from '@/ui/theme';
import { DayBody, DayHeader, loadExplainTarget } from '@/ui/training/DayView';
import { TrendsView } from '@/ui/training/TrendsView';
import { WeekView } from '@/ui/training/WeekView';
import { StealthReveal } from '@/ui/stealth/StealthReveal';

export default function TrainingScreen() {
  return (
    <StealthReveal>
      <TrainingScreenContent />
    </StealthReveal>
  );
}

function TrainingScreenContent() {
  const { days } = useAppData();
  const { t, language } = useT();
  const explain = useExplain();
  const { day, range: chosen, isLatest, setRange } = useViewRange();
  const range = useRangeParam(chosen, setRange);
  const index = indexOfDay(days, day);
  const today = useLoadToday(index === -1 ? days.length : index);
  const span = rangeWindow(day, range, days[0]?.day ?? null);
  const target = today === null ? null : loadExplainTarget(today, language);

  const header = (
    <>
      <AppHeader
        title={t('tabs.training')}
        search
        right={target === null ? undefined : <HeaderButton icon="info" label={t('explain.whatIs', { name: termName('load', t) })} onPress={() => explain.about(target)} testID="load-about" />}
      />
      <RangeBar />
      {range === 'day' && today !== null && target !== null ? <DayHeader today={today} explainTarget={target} /> : null}
    </>
  );

  return (
    <Screen tint="load" withTabBar header={header} testID="training">
      {range === 'week' ? (
        <WeekView start={span.from} />
      ) : range !== 'day' ? (
        <TrendsView span={span} />
      ) : days.length === 0 ? (
        <Card testID="training-empty">
          <AppText variant="title">{t('empty.title')}</AppText>
          <AppText variant="body" muted>
            {t('empty.body')}
          </AppText>
        </Card>
      ) : today === null ? (
        <View style={{ gap: spacing.md }}>
          <Card testID="training-day-none">
            <AppText variant="body" muted>
              {t('training.day.none', { day: formatLongDay(day, language) })}
            </AppText>
          </Card>
        </View>
      ) : (
        <DayBody today={today} isLatest={isLatest} />
      )}
    </Screen>
  );
}
