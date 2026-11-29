import { Redirect, useLocalSearchParams } from 'expo-router';

export type RedirectTarget = '/band' | '/health/metrics' | '/readiness' | '/training' | '/you';

export function RedirectWithParams({ to }: { to: RedirectTarget }) {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  return <Redirect href={{ pathname: to, params }} />;
}
