import type { ActivityType } from './activityDerived';
import { MAX_ACCURACY_M, SEGMENT_GAP_MS, usesPace, type RoutePoint } from './route';

export const KALMAN_MIN_ACCURACY_M = 3;
export const KALMAN_Q_FOOT = 0.5;
export const KALMAN_Q_OTHER = 2;
const INITIAL_SPEED_VARIANCE = 100;
const EARTH_RADIUS_M = 6_371_008.8;
const M_PER_DEG = (EARTH_RADIUS_M * Math.PI) / 180;
const MIN_COS_LAT = 0.01;

export type KalmanMotion = 'foot' | 'other';

interface Axis {
  p: number;
  v: number;
  pp: number;
  pv: number;
  vv: number;
}

interface Origin {
  lat: number;
  lon: number;
  cosLat: number;
}

export interface RouteKalmanState {
  q: number;
  origin: Origin | null;
  segment: number;
  tMs: number;
  x: Axis;
  y: Axis;
}

export interface RouteKalmanStep {
  state: RouteKalmanState;
  point: RoutePoint;
}

const ZERO_AXIS: Axis = { p: 0, v: 0, pp: 0, pv: 0, vv: 0 };

export function kalmanMotionFor(type: ActivityType): KalmanMotion {
  return usesPace(type) ? 'foot' : 'other';
}

export function createRouteKalman(motion: KalmanMotion): RouteKalmanState {
  return { q: motion === 'foot' ? KALMAN_Q_FOOT : KALMAN_Q_OTHER, origin: null, segment: 0, tMs: 0, x: ZERO_AXIS, y: ZERO_AXIS };
}

export function measurementVariance(accuracyM: number | null): number {
  const sigma = accuracyM !== null && Number.isFinite(accuracyM) && accuracyM >= 0 ? accuracyM : MAX_ACCURACY_M;
  return Math.max(KALMAN_MIN_ACCURACY_M, sigma) ** 2;
}

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function toLocal(origin: Origin, point: RoutePoint): { x: number; y: number } {
  return { x: wrapLon(point.lon - origin.lon) * M_PER_DEG * origin.cosLat, y: (point.lat - origin.lat) * M_PER_DEG };
}

function predict(a: Axis, dtS: number, q: number): Axis {
  return {
    p: a.p + a.v * dtS,
    v: a.v,
    pp: a.pp + 2 * dtS * a.pv + dtS * dtS * a.vv + (q * dtS ** 3) / 3,
    pv: a.pv + dtS * a.vv + (q * dtS ** 2) / 2,
    vv: a.vv + q * dtS,
  };
}

function update(a: Axis, z: number, r: number): Axis {
  const s = a.pp + r;
  const kp = a.pp / s;
  const kv = a.pv / s;
  const innovation = z - a.p;
  return {
    p: a.p + kp * innovation,
    v: a.v + kv * innovation,
    pp: (1 - kp) * a.pp,
    pv: (1 - kp) * a.pv,
    vv: a.vv - kv * a.pv,
  };
}

function reset(state: RouteKalmanState, point: RoutePoint, r: number): RouteKalmanStep {
  const origin: Origin = { lat: point.lat, lon: point.lon, cosLat: Math.max(MIN_COS_LAT, Math.cos((point.lat * Math.PI) / 180)) };
  const axis: Axis = { p: 0, v: 0, pp: r, pv: 0, vv: INITIAL_SPEED_VARIANCE };
  return { state: { q: state.q, origin, segment: point.segment, tMs: point.tMs, x: axis, y: axis }, point: { ...point } };
}

export function stepRouteKalman(state: RouteKalmanState, point: RoutePoint): RouteKalmanStep {
  const r = measurementVariance(point.accuracyM);
  const { origin } = state;
  const dtMs = point.tMs - state.tMs;
  if (origin === null || point.segment !== state.segment || dtMs < 0 || dtMs > SEGMENT_GAP_MS) return reset(state, point, r);
  const dtS = dtMs / 1000;
  const z = toLocal(origin, point);
  const x = update(dtS > 0 ? predict(state.x, dtS, state.q) : state.x, z.x, r);
  const y = update(dtS > 0 ? predict(state.y, dtS, state.q) : state.y, z.y, r);
  const lat = Math.max(-90, Math.min(90, origin.lat + y.p / M_PER_DEG));
  const lon = wrapLon(origin.lon + x.p / (M_PER_DEG * origin.cosLat));
  return { state: { q: state.q, origin, segment: point.segment, tMs: point.tMs, x, y }, point: { ...point, lat, lon } };
}

export function smoothRoute(points: readonly RoutePoint[], motion: KalmanMotion): RoutePoint[] {
  let state = createRouteKalman(motion);
  return points.map((p) => {
    const step = stepRouteKalman(state, p);
    state = step.state;
    return step.point;
  });
}
