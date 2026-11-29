import { Redirect, useLocalSearchParams } from 'expo-router';

export type RedirectTarget =
  | '/band'
  | '/band/battery-pack'
  | '/band/configuration'
  | '/band/diagnostics'
  | '/band/raw'
  | '/health'
  | '/health/body-age'
  | '/health/metrics'
  | '/health/vital/[vital]'
  | '/readiness'
  | '/sleep'
  | '/sleep/tonight'
  | '/training'
  | '/you'
  | '/you/edit'
  | '/you/achievements'
  | '/you/accuracy'
  | '/you/data';

interface Props {
  to: RedirectTarget;
  extra?: Readonly<Record<string, string>>;
  omit?: readonly string[];
}

export function RedirectWithParams({ to, extra, omit = [] }: Props) {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const kept = omit.length === 0 ? params : Object.fromEntries(Object.entries(params).filter(([key]) => !omit.includes(key)));
  return <Redirect href={{ pathname: to, params: extra === undefined ? kept : { ...kept, ...extra } }} />;
}
