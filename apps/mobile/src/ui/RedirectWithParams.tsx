import { Redirect, useLocalSearchParams } from 'expo-router';

export type RedirectTarget =
  | '/'
  | '/band'
  | '/band/battery-pack'
  | '/band/configuration'
  | '/band/diagnostics'
  | '/band/raw'
  | '/brief'
  | '/find'
  | '/health'
  | '/health/body-age'
  | '/journal'
  | '/notifications'
  | '/readiness'
  | '/sleep'
  | '/sleep/tonight'
  | '/training'
  | '/training/steps'
  | '/training/target'
  | '/week'
  | '/week/setup'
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

export function useKeptParams(omit: readonly string[] = []): Record<string, string | string[]> {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  return omit.length === 0 ? params : Object.fromEntries(Object.entries(params).filter(([key]) => !omit.includes(key)));
}

export function RedirectWithParams({ to, extra, omit = [] }: Props) {
  const kept = useKeptParams(omit);
  return <Redirect href={{ pathname: to, params: extra === undefined ? kept : { ...kept, ...extra } }} />;
}
