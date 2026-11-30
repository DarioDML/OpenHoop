import { Redirect, router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback } from 'react';

import { isTabHref } from '@/lib/openTab';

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

function RedirectToTab({ href }: { href: Href }): null {
  useFocusEffect(useCallback(() => router.dismissTo(href), [href]));
  return null;
}

export function RedirectWithParams({ to, extra, omit = [] }: Props) {
  const kept = useKeptParams(omit);
  const href: Href = { pathname: to, params: extra === undefined ? kept : { ...kept, ...extra } };
  return isTabHref(href) ? <RedirectToTab href={href} /> : <Redirect href={href} />;
}
