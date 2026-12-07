import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { enoughForReport, periodWindows } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { useViewBounds, useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { rangeWindow, type RangeKey } from '@/data/viewRange';
import { useT } from '@/i18n/useT';
import { AppHeader, HeaderButton } from '@/ui/AppHeader';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { EventSection } from '@/ui/plan/EventSection';
import { MonthlyReportBody } from '@/ui/plan/MonthlyReport';
import { PlanGoals } from '@/ui/plan/PlanGoals';
import { WeeklyReportBody } from '@/ui/plan/WeeklyReport';
import { RangeBar } from '@/ui/range/RangeBar';
import { useRangeParam } from '@/ui/range/useRangeParam';
import { Screen } from '@/ui/Screen';
import { StateCard } from '@/ui/StateCard';
import { spacing, useTheme } from '@/ui/theme';

const WEEK_RANGE_KEYS: readonly RangeKey[] = ['week', 'month'];
const WEEK_RANGES: ViewRangeOptions = { ranges: WEEK_RANGE_KEYS, defaultRange: 'week' };

export default function WeekReviewScreen() {
  const { days, userData } = useAppData();
  const { t } = useT();
  const { colors } = useTheme();
  const view = useViewRange(WEEK_RANGES);
  const range = useRangeParam(view.range, view.setRange, WEEK_RANGE_KEYS);
  const { latest } = useViewBounds();
  const [sharing, setSharing] = useState(false);
  const window = rangeWindow(view.day, range);
  const end = window.to < latest ? window.to : latest;
  const scoped = days.filter((d) => d.day <= end);
  const thisWeek = window.to >= latest;
  const isWeek = range === 'week';
  const shareable = scoped.length > 0 && enoughForReport(periodWindows(scoped, isWeek ? 7 : 30).current);
  const plan = userData.weeklyPlan;

  const right = (
    <>
      {isWeek && plan !== null ? <HeaderButton icon="edit" label={t('plan.edit')} onPress={() => router.push('/week/setup')} testID="week-edit" /> : null}
      {shareable ? <HeaderButton icon="share" label={t('plan.share.title')} onPress={() => setSharing(true)} testID="week-share" /> : null}
    </>
  );

  return (
    <Screen
      tint="home"
      testID="week-review"
      header={
        <View style={{ gap: spacing.lg }}>
          <AppHeader title={t('plan.thisWeek')} back right={right} />
          <RangeBar {...WEEK_RANGES} />
        </View>
      }>
      {days.length === 0 ? <StateCard icon="calendar" tone="neutral" title={t('empty.title')} body={t('empty.body')} testID="week-none" /> : null}
      {isWeek ? (
        <>
          <EventSection />
          <CapHeader title={t('plan.section.plan')} />
          <PlanGoals days={scoped} today={end} thisWeek={thisWeek} />
          <WeeklyReportBody days={scoped} today={end} thisWeek={thisWeek} sharing={sharing} onCloseShare={() => setSharing(false)} />
          <ListGroup>
            <ListRow title={t('plan.link.week')} href="/training?range=week" icon={{ icon: 'calendar', color: colors.accent, background: colors.accentSoft }} testID="plan-link-week" />
          </ListGroup>
        </>
      ) : (
        <MonthlyReportBody days={scoped} current={thisWeek} sharing={sharing} onCloseShare={() => setSharing(false)} />
      )}
    </Screen>
  );
}
