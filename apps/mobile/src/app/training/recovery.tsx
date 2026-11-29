import type { DayRecord } from '@openhoop/core';

import { useAppData } from '@/data/context';
import { termName } from '@/data/terms';
import type { RangeKey } from '@/data/viewRange';
import { useViewRange } from '@/data/ViewRangeProvider';
import { useT } from '@/i18n/useT';
import { CapHeader } from '@/ui/ListGroup';
import { RecoveryCard, RecoveryHistory } from '@/ui/load/RecoveryCard';
import { RangeBar } from '@/ui/range/RangeBar';
import { Screen } from '@/ui/Screen';
import { TopBar } from '@/ui/TopBar';

const RANGES: readonly RangeKey[] = ['day'];

function indexUpTo(days: readonly DayRecord[], day: string): number {
  for (let i = days.length - 1; i >= 0; i--) {
    const record = days[i];
    if (record !== undefined && record.day <= day) return i;
  }
  return -1;
}

export default function RecoveryScreen() {
  const { days, activities } = useAppData();
  const { t } = useT();
  const { day } = useViewRange({ ranges: RANGES, defaultRange: 'day' });
  const index = indexUpTo(days, day);

  return (
    <Screen
      tint="load"
      testID="recovery-screen"
      header={
        <>
          <TopBar title={termName('hrRecovery', t)} />
          <RangeBar ranges={RANGES} defaultRange="day" />
        </>
      }>
      <RecoveryCard days={days} index={index} activities={activities} />
      <CapHeader title={t('training.recovery.history')} />
      <RecoveryHistory days={days} index={index} activities={activities} />
    </Screen>
  );
}
