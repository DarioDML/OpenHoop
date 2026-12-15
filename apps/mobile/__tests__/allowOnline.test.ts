import { defaultNetworkPrefs, featureEnabled, NETWORK_FEATURES, type NetworkPrefs } from '@/net/features';
import { allowOnline, featureFromParam, localOnlyPrefs, othersStayOff, stopOnline } from '@/ui/privacy/allowOnline';

function prefs(enabled: boolean, on: readonly string[]): NetworkPrefs {
  const base = defaultNetworkPrefs();
  return { enabled, features: { ...base.features, ...Object.fromEntries(on.map((feature) => [feature, true])) } };
}

describe('allowOnline', () => {
  it('switches the network on with only the chosen feature when it was off', () => {
    const next = allowOnline(prefs(false, []), 'maps');
    expect(next).toEqual(prefs(true, ['maps']));
  });

  it('does not bring back features that were on before the network was switched off', () => {
    const next = allowOnline(prefs(false, ['coach', 'strava', 'updates']), 'maps');
    expect(next.enabled).toBe(true);
    for (const feature of NETWORK_FEATURES) expect(featureEnabled(next, feature)).toBe(feature === 'maps');
  });

  it('adds just the chosen feature when the network is already on', () => {
    const next = allowOnline(prefs(true, ['coach']), 'strava');
    expect(next).toEqual(prefs(true, ['coach', 'strava']));
  });

  it('leaves the input untouched', () => {
    const before = prefs(true, ['coach']);
    allowOnline(before, 'maps');
    expect(before).toEqual(prefs(true, ['coach']));
  });
});

describe('localOnlyPrefs', () => {
  it('brings no earlier feature back when the network is switched on again', () => {
    const before: NetworkPrefs = { enabled: false, features: { coach: true, maps: false, labs: false, strava: true, updates: false } };
    const after = localOnlyPrefs(false);
    expect(after.enabled).toBe(true);
    expect(NETWORK_FEATURES.filter((feature) => featureEnabled(after, feature))).toEqual([]);
    expect(allowOnline(after, 'maps').features).toEqual({ ...before.features, coach: false, strava: false, maps: true });
  });

  it('switches everything off when local-only goes on', () => {
    expect(localOnlyPrefs(true)).toEqual({ enabled: false, features: { coach: false, maps: false, labs: false, strava: false, updates: false } });
  });
});

describe('stopOnline', () => {
  it('turns off only the chosen feature and keeps the network switch as it was', () => {
    expect(stopOnline(prefs(true, ['coach', 'maps']), 'coach')).toEqual(prefs(true, ['maps']));
    expect(stopOnline(prefs(false, ['coach']), 'coach')).toEqual(prefs(false, []));
  });
});

describe('othersStayOff', () => {
  it('is true when the network is off or no other feature is allowed', () => {
    expect(othersStayOff(prefs(false, ['coach']), 'maps')).toBe(true);
    expect(othersStayOff(prefs(true, ['maps']), 'maps')).toBe(true);
    expect(othersStayOff(prefs(true, ['coach']), 'maps')).toBe(false);
  });
});

describe('featureFromParam', () => {
  it('accepts the five features and nothing else', () => {
    for (const feature of NETWORK_FEATURES) expect(featureFromParam(feature)).toBe(feature);
    expect(featureFromParam('camera')).toBeNull();
    expect(featureFromParam(undefined)).toBeNull();
    expect(featureFromParam(['maps'])).toBeNull();
  });
});
