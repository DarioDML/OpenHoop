import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { enoughForReport, periodWindows } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { useViewBounds, useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { useT } from '@/i18n/useT';
import { AppHeader, HeaderButton } from '@/ui/AppHeader';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { MonthlyReportBody } from '@/ui/plan/MonthlyReport';
import { PlanGoals } from '@/ui/plan/PlanGoals';
import { WeeklyReportBody } from '@/ui/plan/WeeklyReport';
import { RangeBar } from '@/ui/range/RangeBar';
import { Screen } from '@/ui/Screen';
import { StateCard } from '@/ui/StateCard';
import { spacing, useTheme } from '@/ui/theme';

const WEEK_RANGES: ViewRangeOptions = { ranges: ['week', 'month'], defaultRange: 'week' };

export default function WeekReviewScreen() {
  const { days, userData } = useAppData();
  const { t } = useT();
  const { colors } = useTheme();
  const { range, window } = useViewRange(WEEK_RANGES);
  const { latest } = useViewBounds();
  const [sharing, setSharing] = useState(false);
  const end = window.to < latest ? window.to : latest;
  const scoped = days.filter((d) => d.day <= end);
  const thisWeek = window.to >= latest;
  const isWeek = range === 'week';
  const shareable = scoped.length > 0 && enoughForReport(periodWindows(scoped, isWeek ? 7 : 30).current);
  const plan = userData.weeklyPlan;

  const right = (
    <>
      {plan !== null ? <HeaderButton icon="edit" label={t('plan.edit')} onPress={() => router.push('/week/setup')} testID="week-edit" /> : null}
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
          <PlanGoals days={scoped} today={end} thisWeek={thisWeek} />
          <WeeklyReportBody days={scoped} thisWeek={thisWeek} sharing={sharing} onCloseShare={() => setSharing(false)} />
          <ListGroup>
            <ListRow title={t('plan.link.week')} href="/load/week" icon={{ icon: 'calendar', color: colors.accent, background: colors.accentSoft }} testID="plan-link-week" />
          </ListGroup>
        </>
      ) : (
        <MonthlyReportBody days={scoped} sharing={sharing} onCloseShare={() => setSharing(false)} />
      )}
    </Screen>
  );
}
