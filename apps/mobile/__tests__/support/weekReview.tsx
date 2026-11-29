import { useEffect } from 'react';

import WeekReviewScreen from '@/app/week/index';
import { useViewRange } from '@/data/ViewRangeProvider';

export function MonthReviewScreen() {
  const { setRange } = useViewRange({ ranges: ['week', 'month'], defaultRange: 'week' });
  useEffect(() => setRange('month'), [setRange]);
  return <WeekReviewScreen />;
}
