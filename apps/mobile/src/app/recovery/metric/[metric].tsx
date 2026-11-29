import { Redirect, useLocalSearchParams } from 'expo-router';

import { singleParam } from '@/data/dailyDerived';
import { isMetricSlug, VITAL_OF_METRIC } from '@/ui/daily/metrics';
import { RedirectWithParams, useKeptParams } from '@/ui/RedirectWithParams';

export default function MetricRedirect() {
  const params = useLocalSearchParams<{ metric?: string | string[] }>();
  const kept = useKeptParams(['metric']);
  const slug = singleParam(params.metric);
  if (!isMetricSlug(slug)) return <RedirectWithParams to="/health" omit={['metric']} />;
  return <Redirect href={{ pathname: '/health/vital/[vital]', params: { ...kept, vital: VITAL_OF_METRIC[slug] } }} />;
}
