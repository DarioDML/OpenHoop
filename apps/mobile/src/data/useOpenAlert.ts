import type { AlertKind } from '@/lib/notificationPlan';
import { targetOf } from '@/lib/notificationTargets';
import { openTab } from '@/lib/openTab';

import { useSetViewDay, useViewBounds } from './ViewRangeProvider';

const CURRENT_PERIOD: readonly AlertKind[] = ['goal', 'stepsGoal'];

/** Opens the page an alert is about; an alert about the current period never opens on a day viewed earlier. */
export function useOpenAlert(): (kind: AlertKind) => void {
  const setViewDay = useSetViewDay();
  const { latest } = useViewBounds();
  return (kind) => {
    if (CURRENT_PERIOD.includes(kind)) setViewDay(latest);
    openTab(targetOf(kind));
  };
}
