import { isRecord, type Json } from '@/lib/json';

export const STEALTH_METRICS = ['readiness', 'load', 'sleepScore', 'stress'] as const;
export type StealthMetric = (typeof STEALTH_METRICS)[number];

export interface StealthMode {
  enabled: boolean;
  hidden: StealthMetric[];
}

export function defaultStealthMode(): StealthMode {
  return { enabled: false, hidden: [] };
}

function isStealthMetric(value: Json): value is StealthMetric {
  return typeof value === 'string' && (STEALTH_METRICS as readonly string[]).includes(value);
}

function inOrder(metrics: readonly StealthMetric[]): StealthMetric[] {
  return STEALTH_METRICS.filter((metric) => metrics.includes(metric));
}

export function parseStealthMode(value: Json | undefined): StealthMode {
  if (!isRecord(value)) return defaultStealthMode();
  const hidden = Array.isArray(value.hidden) ? inOrder(value.hidden.filter(isStealthMetric)) : [];
  return { enabled: value.enabled === true, hidden };
}

export function hiddenMetrics(mode: StealthMode): StealthMetric[] {
  return mode.enabled ? inOrder(mode.hidden) : [];
}

export function isHidden(mode: StealthMode, metric: StealthMetric): boolean {
  return mode.enabled && mode.hidden.includes(metric);
}

/** Turning stealth on with nothing picked hides every score, so the one tap does what it says. */
export function withStealthEnabled(mode: StealthMode, enabled: boolean): StealthMode {
  if (!enabled) return { ...mode, enabled: false };
  return { enabled: true, hidden: mode.hidden.length === 0 ? [...STEALTH_METRICS] : inOrder(mode.hidden) };
}

export function withMetricHidden(mode: StealthMode, metric: StealthMetric, hidden: boolean): StealthMode {
  const rest = mode.hidden.filter((item) => item !== metric);
  return { ...mode, hidden: inOrder(hidden ? [...rest, metric] : rest) };
}
