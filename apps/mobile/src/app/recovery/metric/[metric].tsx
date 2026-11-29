import { useLocalSearchParams } from 'expo-router';

import { singleParam } from '@/data/dailyDerived';
import { isMetricSlug, VITAL_OF_METRIC } from '@/ui/daily/metrics';
import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function MetricRedirect() {
  const params = useLocalSearchParams<{ metric?: string | string[] }>();
  const slug = singleParam(params.metric);
  if (!isMetricSlug(slug)) return <RedirectWithParams to="/health" omit={['metric']} />;
  return <RedirectWithParams to="/health/vital/[vital]" omit={['metric']} extra={{ vital: VITAL_OF_METRIC[slug] }} />;
}
