import { isStravaCallback } from '@/strava/redirect';

/** Parameters with which the app's own screens start, adopt or restore a recording. */
const OWN_PARAMS: ReadonlySet<string> = new Set(['start', 'live', 'restore']);

function paramName(pair: string): string {
  return decodeURIComponent((pair.split('=')[0] ?? '').replace(/\+/g, ' '));
}

/** Any website or app can open a link, so a link may show a screen but never start one. The app's own navigation does not pass through here. */
function withoutOwnParams(path: string): string {
  const [, base, query, fragment] = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/s.exec(path) ?? [];
  if (base === undefined || query === undefined) return path;
  const kept = query.split('&').filter((pair) => !OWN_PARAMS.has(paramName(pair)));
  return `${base}${kept.length === 0 ? '' : `?${kept.join('&')}`}${fragment ?? ''}`;
}

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return isStravaCallback(path) ? '/strava-callback' : withoutOwnParams(path);
  } catch {
    return '/';
  }
}
