import { Redirect, useLocalSearchParams } from 'expo-router';

export type RedirectTarget = '/band' | '/health/metrics' | '/readiness' | '/training' | '/you' | '/you/edit' | '/you/achievements' | '/you/accuracy' | '/you/data';

interface Props {
  to: RedirectTarget;
  extra?: Readonly<Record<string, string>>;
}

export function RedirectWithParams({ to, extra }: Props) {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  return <Redirect href={{ pathname: to, params: extra === undefined ? params : { ...params, ...extra } }} />;
}
