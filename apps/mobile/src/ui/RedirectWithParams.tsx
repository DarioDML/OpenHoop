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
  | '/band/readings'
  | '/band/states'
  | '/brief'
  | '/coach/access'
  | '/coach/settings'
  | '/find'
  | '/health'
  | '/health/body-age'
  | '/help'
  | '/help/about'
  | '/help/answers'
  | '/help/levels'
  | '/help/report'
  | '/help/support'
  | '/help/tours'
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
  | '/you/accuracy'
  | '/you/achievements'
  | '/you/backup'
  | '/you/connections'
  | '/you/data'
  | '/you/developer'
  | '/you/display'
  | '/you/edit'
  | '/you/export'
  | '/you/health-store'
  | '/you/not-yet'
  | '/you/notifications'
  | '/you/privacy'
  | '/you/progress';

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
