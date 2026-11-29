import { Redirect, useLocalSearchParams } from 'expo-router';

export function RedirectWithParams({ to }: { to: string }) {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  return <Redirect href={{ pathname: to, params }} />;
}
