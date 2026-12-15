import type { TranslationKey } from '@/i18n';
import { NETWORK_FEATURES, featureEnabled, type NetworkFeature, type NetworkPrefs } from '@/net/features';

const NOTHING_ALLOWED = { coach: false, maps: false, labs: false, strava: false, updates: false };

export function allowOnline(prefs: NetworkPrefs, feature: NetworkFeature): NetworkPrefs {
  if (!prefs.enabled) return { enabled: true, features: { ...NOTHING_ALLOWED, [feature]: true } };
  return { enabled: true, features: { ...prefs.features, [feature]: true } };
}

export function localOnlyPrefs(on: boolean): NetworkPrefs {
  return { enabled: !on, features: { ...NOTHING_ALLOWED } };
}

export function stopOnline(prefs: NetworkPrefs, feature: NetworkFeature): NetworkPrefs {
  return { enabled: prefs.enabled, features: { ...prefs.features, [feature]: false } };
}

export function featureFromParam(value: string | string[] | undefined): NetworkFeature | null {
  if (typeof value !== 'string') return null;
  return NETWORK_FEATURES.find((feature) => feature === value) ?? null;
}

export function othersStayOff(prefs: NetworkPrefs, feature: NetworkFeature): boolean {
  return !prefs.enabled || NETWORK_FEATURES.every((other) => other === feature || !featureEnabled(prefs, other));
}

interface FeatureText {
  title: TranslationKey;
  row: TranslationKey;
  out: TranslationKey;
  outShort: TranslationKey;
  where: TranslationKey;
  only: TranslationKey;
  allow: TranslationKey;
  stop: TranslationKey;
  blocked: TranslationKey;
}

export const FEATURE_TEXT: Readonly<Record<NetworkFeature, FeatureText>> = {
  coach: {
    title: 'youPrivacy.coach.title',
    row: 'youPrivacy.coach.row',
    out: 'youPrivacy.coach.out',
    outShort: 'youPrivacy.coach.outShort',
    where: 'youPrivacy.coach.where',
    only: 'youPrivacy.coach.only',
    allow: 'youPrivacy.coach.allow',
    stop: 'youPrivacy.coach.stop',
    blocked: 'youPrivacy.coach.blocked',
  },
  maps: {
    title: 'youPrivacy.maps.title',
    row: 'youPrivacy.maps.row',
    out: 'youPrivacy.maps.out',
    outShort: 'youPrivacy.maps.out',
    where: 'youPrivacy.maps.where',
    only: 'youPrivacy.maps.only',
    allow: 'youPrivacy.maps.allow',
    stop: 'youPrivacy.maps.stop',
    blocked: 'youPrivacy.maps.blocked',
  },
  labs: {
    title: 'youPrivacy.labs.title',
    row: 'youPrivacy.labs.row',
    out: 'youPrivacy.labs.out',
    outShort: 'youPrivacy.labs.out',
    where: 'youPrivacy.labs.where',
    only: 'youPrivacy.labs.only',
    allow: 'youPrivacy.labs.allow',
    stop: 'youPrivacy.labs.stop',
    blocked: 'youPrivacy.labs.blocked',
  },
  strava: {
    title: 'youPrivacy.strava.title',
    row: 'youPrivacy.strava.row',
    out: 'youPrivacy.strava.out',
    outShort: 'youPrivacy.strava.outShort',
    where: 'youPrivacy.strava.where',
    only: 'youPrivacy.strava.only',
    allow: 'youPrivacy.strava.allow',
    stop: 'youPrivacy.strava.stop',
    blocked: 'youPrivacy.strava.blocked',
  },
  updates: {
    title: 'youPrivacy.updates.title',
    row: 'youPrivacy.updates.row',
    out: 'youPrivacy.updates.out',
    outShort: 'youPrivacy.updates.out',
    where: 'youPrivacy.updates.where',
    only: 'youPrivacy.updates.only',
    allow: 'youPrivacy.updates.allow',
    stop: 'youPrivacy.updates.stop',
    blocked: 'youPrivacy.updates.blocked',
  },
};
