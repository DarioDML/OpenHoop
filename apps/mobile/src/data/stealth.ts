import { isOneOf } from '@openhoop/protocol/guards';

import { isRecord, type Json } from '@/lib/json';

export const STEALTH_METRICS = ['readiness', 'load', 'sleepScore', 'stress'] as const;
export type StealthMetric = (typeof STEALTH_METRICS)[number];

export interface StealthMode {
  enabled: boolean;
  hidden: StealthMetric[];
  changedAt: number;
}

export interface NativeStealth {
  enabled: boolean;
  changedAt: number;
  hidden: string;
}

export interface StealthSync {
  app: StealthMode | null;
  native: NativeStealth | null;
}

export function defaultStealthMode(): StealthMode {
  return { enabled: false, hidden: [], changedAt: 0 };
}

function isStealthMetric(value: Json): value is StealthMetric {
  return isOneOf(STEALTH_METRICS, value);
}

function inOrder(metrics: readonly StealthMetric[]): StealthMetric[] {
  return STEALTH_METRICS.filter((metric) => metrics.includes(metric));
}

function timeOrZero(value: Json | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function parseStealthMode(value: Json | undefined): StealthMode {
  if (!isRecord(value)) return defaultStealthMode();
  const hidden = Array.isArray(value.hidden) ? inOrder(value.hidden.filter(isStealthMetric)) : [];
  return { enabled: value.enabled === true, hidden, changedAt: timeOrZero(value.changedAt) };
}

export function hiddenMetrics(mode: StealthMode): StealthMetric[] {
  return mode.enabled ? inOrder(mode.hidden) : [];
}

export function isHidden(mode: StealthMode, metric: StealthMetric): boolean {
  return mode.enabled && mode.hidden.includes(metric);
}

/** Turning stealth on with nothing picked picks every score, so the one tap does what it says. */
export function withStealthEnabled(mode: StealthMode, enabled: boolean, at: number): StealthMode {
  if (!enabled) return { ...mode, enabled: false, changedAt: at };
  return { enabled: true, hidden: mode.hidden.length === 0 ? [...STEALTH_METRICS] : inOrder(mode.hidden), changedAt: at };
}

export function withMetricHidden(mode: StealthMode, metric: StealthMetric, hidden: boolean, at: number): StealthMode {
  const rest = mode.hidden.filter((item) => item !== metric);
  return { ...mode, hidden: inOrder(hidden ? [...rest, metric] : rest), changedAt: at };
}

const NONE_PICKED = 'none';

/** An explicit empty pick is stored as "none"; an empty string means the app never wrote one. */
export function encodeHidden(metrics: readonly StealthMetric[]): string {
  return metrics.length === 0 ? NONE_PICKED : inOrder(metrics).join(',');
}

export function decodeHidden(raw: string): StealthMetric[] {
  return inOrder(raw.split(',').filter(isStealthMetric));
}

export function parseNativeStealth(value: Json | undefined): NativeStealth | null {
  if (!isRecord(value) || typeof value.enabled !== 'boolean' || typeof value.hidden !== 'string') return null;
  if (typeof value.changedAt !== 'number' || !Number.isFinite(value.changedAt) || value.changedAt < 0) return null;
  return { enabled: value.enabled, changedAt: value.changedAt, hidden: value.hidden };
}

/** What a home-screen widget should hide when the switch was flipped outside the app. */
export function nativeHiddenMetrics(native: NativeStealth | null): StealthMetric[] {
  if (native === null || !native.enabled) return [];
  return native.hidden === '' ? [...STEALTH_METRICS] : decodeHidden(native.hidden);
}

function toNative(mode: StealthMode): NativeStealth {
  return { enabled: mode.enabled, changedAt: mode.changedAt, hidden: encodeHidden(mode.hidden) };
}

function sameNative(a: NativeStealth, b: NativeStealth): boolean {
  return a.enabled === b.enabled && a.changedAt === b.changedAt && a.hidden === b.hidden;
}

/** The newer side wins: a quick-settings tile or icon shortcut flips only the native copy. */
export function reconcileStealth(app: StealthMode, native: NativeStealth | null): StealthSync {
  const pushed = toNative(app);
  if (native === null) return { app: null, native: pushed };
  if (native.changedAt > app.changedAt) {
    const next = withStealthEnabled(app, native.enabled, native.changedAt);
    const mirrored = toNative(next);
    return { app: next, native: sameNative(mirrored, native) ? null : mirrored };
  }
  return { app: null, native: sameNative(pushed, native) ? null : pushed };
}
