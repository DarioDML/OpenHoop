import type { UserData } from '@/data/userData';
import { NETWORK_FEATURES, featureEnabled, type NetworkPrefs } from '@/net/features';

type OfferPatch = Pick<UserData, 'network' | 'notifications' | 'updateOffer'>;

function withUpdates(network: NetworkPrefs): NetworkPrefs {
  const features = { ...network.features };
  if (!network.enabled) for (const feature of NETWORK_FEATURES) features[feature] = false;
  return { enabled: true, features: { ...features, updates: true } };
}

export function acceptOffer(data: Pick<UserData, 'network' | 'notifications'>): OfferPatch {
  const prefs = data.notifications;
  const notifications = prefs.enabled
    ? { ...prefs, appUpdates: true }
    : { ...prefs, morningDigest: false, syncProblems: false, goals: false, coachCheckins: false, lowBattery: false, appUpdates: true };
  return { network: withUpdates(data.network), notifications, updateOffer: 'yes' };
}

export function showOffer(data: Pick<UserData, 'onboardingDone' | 'updateOffer' | 'network'>): boolean {
  return data.onboardingDone && data.updateOffer === 'unasked' && !featureEnabled(data.network, 'updates');
}
