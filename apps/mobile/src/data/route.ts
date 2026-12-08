import type { RoutePoint } from '@openhoop/core';

import type { LatLon } from '@/lib/mercator';
import { unitLengthM } from '@/lib/units';

import type { Units } from './types';

import type { ActivityType } from './activityDerived';

export type { RoutePoint } from '@openhoop/core';

export const MAX_ROUTE_POINTS = 50_000;
export const MAX_SEGMENTS = 1_000;
export const MAX_ACCURACY_M = 30;
export const SEGMENT_GAP_MS = 60_000;
export const MIN_STEP_M = 1;
export const HIDDEN_ZONE_M = 200;
export const MIN_PACE_DISTANCE_M = 100;
export const ELEVATION_THRESHOLD_M = 3;
export const MAX_FIX_AGE_MS = 10_000;
export const ROLLING_SPEED_WINDOW_MS = 10_000;
export const MAX_SPEED_DT_S = 3;
export const MIN_DISPLAY_SPEED_MPS = 0.3;
const EARTH_RADIUS_M = 6_371_008.8;
const FOOT_MAX_MPS = 12;
const OTHER_MAX_MPS = 30;
const FOOT_TYPES: ReadonlySet<ActivityType> = new Set(['running', 'walking', 'hiking']);

export interface Fix {
  tMs: number;
  lat: number;
  lon: number;
  altM: number | null;
  accuracyM: number | null;
}

export type FixVerdict = 'ok' | 'invalid' | 'inaccurate' | 'stale' | 'too-fast' | 'still';

export function haversineM(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function maxSpeedFor(type: ActivityType): number {
  return FOOT_TYPES.has(type) ? FOOT_MAX_MPS : OTHER_MAX_MPS;
}

export function usesPace(type: ActivityType): boolean {
  return FOOT_TYPES.has(type);
}

export function gpsByDefault(type: ActivityType): boolean {
  return FOOT_TYPES.has(type) || type === 'cycling';
}

function validFix(fix: Fix): boolean {
  return (
    Number.isFinite(fix.tMs) &&
    fix.tMs >= 0 &&
    Number.isFinite(fix.lat) &&
    Number.isFinite(fix.lon) &&
    Math.abs(fix.lat) <= 90 &&
    Math.abs(fix.lon) <= 180 &&
    !(fix.lat === 0 && fix.lon === 0)
  );
}

export function checkFix(last: RoutePoint | null, fix: Fix, maxSpeedMps: number, segment: number, nowMs?: number): FixVerdict {
  if (!validFix(fix)) return 'invalid';
  if (fix.accuracyM === null || !Number.isFinite(fix.accuracyM) || fix.accuracyM < 0 || fix.accuracyM > MAX_ACCURACY_M) return 'inaccurate';
  if (nowMs !== undefined && Number.isFinite(nowMs) && Math.abs(fix.tMs - nowMs) > MAX_FIX_AGE_MS) return 'stale';
  if (last === null) return 'ok';
  if (fix.tMs <= last.tMs) return 'stale';
  if (last.segment !== segment || fix.tMs - last.tMs > SEGMENT_GAP_MS) return 'ok';
  const step = haversineM(last, fix);
  if (step / ((fix.tMs - last.tMs) / 1000) > maxSpeedMps) return 'too-fast';
  if (step < MIN_STEP_M) return 'still';
  return 'ok';
}

function cleanAltitude(altM: number | null): number | null {
  return altM !== null && Number.isFinite(altM) && altM >= -500 && altM <= 9_000 ? altM : null;
}

export function toPoint(last: RoutePoint | null, fix: Fix, segment: number): RoutePoint {
  const gap = last !== null && last.segment === segment && fix.tMs - last.tMs > SEGMENT_GAP_MS;
  return {
    tMs: Math.round(fix.tMs),
    lat: fix.lat,
    lon: fix.lon,
    altM: cleanAltitude(fix.altM),
    accuracyM: fix.accuracyM,
    segment: gap ? Math.min(segment + 1, MAX_SEGMENTS) : segment,
  };
}

export function filterFixes(fixes: readonly Fix[], maxSpeedMps: number): { points: RoutePoint[]; rejected: number } {
  const points: RoutePoint[] = [];
  let rejected = 0;
  for (const fix of fixes) {
    const last = points[points.length - 1] ?? null;
    const segment = last?.segment ?? 0;
    if (checkFix(last, fix, maxSpeedMps, segment) === 'ok') points.push(toPoint(last, fix, segment));
    else rejected++;
  }
  return { points, rejected };
}

export function cumulativeM(points: readonly RoutePoint[]): number[] {
  const out: number[] = [];
  let total = 0;
  points.forEach((p, i) => {
    const prev = points[i - 1];
    if (prev !== undefined && prev.segment === p.segment) total += haversineM(prev, p);
    out.push(total);
  });
  return out;
}

export function movingSeconds(points: readonly RoutePoint[]): number[] {
  const out: number[] = [];
  let total = 0;
  points.forEach((p, i) => {
    const prev = points[i - 1];
    if (prev !== undefined && prev.segment === p.segment) total += (p.tMs - prev.tMs) / 1000;
    out.push(total);
  });
  return out;
}

export function elevationGainM(points: readonly RoutePoint[]): number | null {
  const withAlt = points.filter((p) => p.altM !== null);
  if (withAlt.length < 2 || withAlt.length * 2 < points.length) return null;
  let gain = 0;
  let ref: number | null = null;
  let segment = -1;
  for (const p of withAlt) {
    const alt = p.altM;
    if (alt === null) continue;
    if (ref === null || p.segment !== segment) {
      ref = alt;
      segment = p.segment;
      continue;
    }
    if (alt - ref >= ELEVATION_THRESHOLD_M) {
      gain += alt - ref;
      ref = alt;
    } else if (ref - alt >= ELEVATION_THRESHOLD_M) {
      ref = alt;
    }
  }
  return gain;
}

export interface RouteStats {
  distanceM: number;
  elevationGainM: number | null;
  segments: number;
}

export function routeStats(points: readonly RoutePoint[]): RouteStats {
  const cum = cumulativeM(points);
  return {
    distanceM: cum[cum.length - 1] ?? 0,
    elevationGainM: elevationGainM(points),
    segments: new Set(points.map((p) => p.segment)).size,
  };
}

export function paceSecondsPerKm(distanceM: number, activeS: number): number | null {
  if (distanceM < MIN_PACE_DISTANCE_M || activeS <= 0) return null;
  return activeS / (distanceM / 1000);
}

export function speedKmh(distanceM: number, activeS: number): number | null {
  if (distanceM < MIN_PACE_DISTANCE_M || activeS <= 0) return null;
  return distanceM / 1000 / (activeS / 3600);
}

export function rollingSpeedMps(points: readonly RoutePoint[], nowMs?: number): number | null {
  const last = points[points.length - 1];
  if (last === undefined) return null;
  const ref = nowMs !== undefined && Number.isFinite(nowMs) ? Math.max(nowMs, last.tMs) : last.tMs;
  const from = ref - ROLLING_SPEED_WINDOW_MS;
  let dist = 0;
  let dt = 0;
  for (let i = points.length - 1; i > 0; i--) {
    const curr = points[i];
    const prev = points[i - 1];
    if (curr === undefined || prev === undefined) break;
    if (prev.segment !== last.segment || curr.segment !== last.segment || prev.tMs < from) break;
    const stepS = (curr.tMs - prev.tMs) / 1000;
    if (stepS <= 0) continue;
    dist += haversineM(prev, curr);
    dt += Math.min(MAX_SPEED_DT_S, stepS);
  }
  if (dt <= 0) return null;
  const speed = dist / dt;
  return speed < MIN_DISPLAY_SPEED_MPS ? null : speed;
}

export function rollingPaceSecondsPerKm(points: readonly RoutePoint[], nowMs?: number): number | null {
  const speed = rollingSpeedMps(points, nowMs);
  return speed === null ? null : 1000 / speed;
}

export function formatPace(secondsPerKm: number): string {
  const total = Math.round(secondsPerKm);
  return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`;
}

export interface RouteMarker extends LatLon {
  distanceM: number;
  movingS: number;
}

export function markerStepM(totalM: number, units: Units = 'metric'): number {
  const unit = unitLengthM(units);
  const total = totalM / unit;
  if (total >= 40) return 10 * unit;
  if (total >= 15) return 5 * unit;
  if (total >= 1.5) return unit;
  return unit / 2;
}

export function distanceMarkers(points: readonly RoutePoint[], stepM: number): RouteMarker[] {
  if (stepM <= 0) return [];
  const cum = cumulativeM(points);
  const moving = movingSeconds(points);
  const out: RouteMarker[] = [];
  let next = stepM;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const da = cum[i - 1];
    const db = cum[i];
    const ta = moving[i - 1];
    const tb = moving[i];
    if (a === undefined || b === undefined || da === undefined || db === undefined || ta === undefined || tb === undefined) continue;
    while (db >= next && db > da) {
      const f = (next - da) / (db - da);
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, distanceM: next, movingS: ta + (tb - ta) * f });
      next += stepM;
    }
  }
  return out;
}

export interface VisibleRoute {
  points: RoutePoint[];
  markers: RouteMarker[];
  trimmed: boolean;
}

export function visibleRoute(points: readonly RoutePoint[], hideStartM: number, hideEndM: number, stepM: number): VisibleRoute | null {
  const markers = distanceMarkers(points, stepM);
  if (hideStartM <= 0 && hideEndM <= 0) return points.length >= 2 ? { points: [...points], markers, trimmed: false } : null;
  const kept = hideAroundEnds(points, hideStartM, hideEndM);
  if (kept.length < 2) return null;
  return { points: kept, markers: markers.filter((m) => !nearEnds(points, m, hideStartM, hideEndM)), trimmed: true };
}

function nearEnds(points: readonly RoutePoint[], at: LatLon, startRadiusM: number, endRadiusM: number): boolean {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) return false;
  return (startRadiusM > 0 && haversineM(first, at) < startRadiusM) || (endRadiusM > 0 && haversineM(last, at) < endRadiusM);
}

export function hideAroundEnds(points: readonly RoutePoint[], startRadiusM: number, endRadiusM: number = startRadiusM): RoutePoint[] {
  if (startRadiusM <= 0 && endRadiusM <= 0) return [...points];
  const out: RoutePoint[] = [];
  let segment = 0;
  let gap = false;
  let previous: number | null = null;
  for (const p of points) {
    if (nearEnds(points, p, startRadiusM, endRadiusM)) {
      gap = true;
      continue;
    }
    if (out.length > 0 && (gap || p.segment !== previous)) segment++;
    gap = false;
    previous = p.segment;
    out.push({ ...p, segment });
  }
  return out;
}

export interface Split {
  index: number;
  distanceM: number;
  durationS: number;
}

export function splits(markers: readonly RouteMarker[]): Split[] {
  return markers.map((m, i) => ({ index: i + 1, distanceM: m.distanceM, durationS: m.movingS - (markers[i - 1]?.movingS ?? 0) }));
}

export function routeSplits(points: readonly RoutePoint[], units: Units): Split[] {
  return splits(distanceMarkers(points, unitLengthM(units)));
}

export function latestSplits(all: readonly Split[], count: number): Split[] {
  return all.slice(Math.max(0, all.length - count)).reverse();
}

export type GpsSignal = 0 | 1 | 2 | 3;

export const GOOD_ACCURACY_M = 10;
export const FAIR_ACCURACY_M = 20;

export function gpsSignal(recording: boolean, accuracyM: number | null): GpsSignal {
  if (!recording || accuracyM === null || !Number.isFinite(accuracyM) || accuracyM < 0) return 0;
  if (accuracyM <= GOOD_ACCURACY_M) return 3;
  if (accuracyM <= FAIR_ACCURACY_M) return 2;
  if (accuracyM <= MAX_ACCURACY_M) return 1;
  return 0;
}

export type LiveComparison = { kind: 'same' } | { kind: 'faster' | 'slower'; amount: number };

export function paceComparison(currentSecondsPerKm: number, averageSecondsPerKm: number, unitLengthMeters: number): LiveComparison {
  const diff = Math.round(((averageSecondsPerKm - currentSecondsPerKm) * unitLengthMeters) / 1000);
  if (!Number.isFinite(diff) || diff === 0) return { kind: 'same' };
  return { kind: diff > 0 ? 'faster' : 'slower', amount: Math.abs(diff) };
}

export function speedComparison(currentKmh: number, averageKmh: number, unitLengthMeters: number): LiveComparison {
  const diff = Math.round(((currentKmh - averageKmh) * 10_000) / unitLengthMeters) / 10;
  if (!Number.isFinite(diff) || diff === 0) return { kind: 'same' };
  return { kind: diff > 0 ? 'faster' : 'slower', amount: Math.abs(diff) };
}
