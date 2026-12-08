import { cumulativeM, haversineM, SEGMENT_GAP_MS, type RoutePoint } from '@/data/route';
import {
  createRouteKalman,
  KALMAN_MIN_ACCURACY_M,
  KALMAN_Q_FOOT,
  KALMAN_Q_OTHER,
  kalmanMotionFor,
  measurementVariance,
  smoothRoute,
  stepRouteKalman,
} from '@/data/routeKalman';

const T0 = 1_800_000_000_000;
const LAT = 51.05;
const LON = 3.72;
const M_PER_DEG_LAT = haversineM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });

function point(i: number, northM: number, eastM = 0, over: Partial<RoutePoint> = {}): RoutePoint {
  const mPerDegLon = M_PER_DEG_LAT * Math.cos((LAT * Math.PI) / 180);
  return { tMs: T0 + i * 2000, lat: LAT + northM / M_PER_DEG_LAT, lon: LON + eastM / mPerDegLon, altM: 12, accuracyM: 8, segment: 0, ...over };
}

function zigzag(count: number, stepM: number, sideM: number): RoutePoint[] {
  return Array.from({ length: count }, (_, i) => point(i, i * stepM, i % 2 === 0 ? sideM : -sideM));
}

describe('route Kalman filter', () => {
  it('chooses process noise by activity type', () => {
    expect(kalmanMotionFor('running')).toBe('foot');
    expect(kalmanMotionFor('walking')).toBe('foot');
    expect(kalmanMotionFor('cycling')).toBe('other');
    expect(createRouteKalman('foot').q).toBe(KALMAN_Q_FOOT);
    expect(createRouteKalman('other').q).toBe(KALMAN_Q_OTHER);
    expect(KALMAN_Q_FOOT).toBeLessThan(KALMAN_Q_OTHER);
  });

  it('floors the measurement noise at 3 m and treats a missing accuracy as the worst accepted one', () => {
    expect(KALMAN_MIN_ACCURACY_M).toBe(3);
    expect(measurementVariance(1)).toBe(9);
    expect(measurementVariance(10)).toBe(100);
    expect(measurementVariance(null)).toBe(900);
    expect(measurementVariance(Number.NaN)).toBe(900);
    expect(measurementVariance(-1)).toBe(900);
  });

  it('passes the first fix through unchanged', () => {
    const first = point(0, 0);
    const step = stepRouteKalman(createRouteKalman('foot'), first);
    expect(step.point).toEqual(first);
    expect(step.point).not.toBe(first);
  });

  it('keeps time, altitude, accuracy and segment of every fix', () => {
    const raw = zigzag(20, 5, 6).map((p, i) => ({ ...p, altM: i === 3 ? null : 10 + i, accuracyM: 4 + (i % 3) }));
    const smooth = smoothRoute(raw, 'foot');
    expect(smooth).toHaveLength(raw.length);
    smooth.forEach((p, i) => {
      const r = raw[i];
      if (r === undefined) throw new Error('route');
      expect({ tMs: p.tMs, altM: p.altM, accuracyM: p.accuracyM, segment: p.segment }).toEqual({ tMs: r.tMs, altM: r.altM, accuracyM: r.accuracyM, segment: r.segment });
    });
  });

  it('removes sideways zigzag so the distance comes close to the true path', () => {
    const raw = zigzag(60, 5, 6);
    const rawM = cumulativeM(raw)[raw.length - 1] ?? 0;
    const smoothM = cumulativeM(smoothRoute(raw, 'foot'))[raw.length - 1] ?? 0;
    const trueM = 59 * 5;
    expect(rawM).toBeGreaterThan(trueM * 2);
    expect(Math.abs(smoothM - trueM)).toBeLessThan(Math.abs(rawM - trueM) / 4);
  });

  it('follows a clean straight line without losing distance', () => {
    const raw = Array.from({ length: 100 }, (_, i) => point(i, i * 6));
    const smooth = smoothRoute(raw, 'foot');
    const smoothM = cumulativeM(smooth)[smooth.length - 1] ?? 0;
    expect(smoothM).toBeGreaterThan(99 * 6 * 0.97);
    expect(smoothM).toBeLessThan(99 * 6 * 1.01);
    const last = smooth[smooth.length - 1];
    const lastRaw = raw[raw.length - 1];
    if (last === undefined || lastRaw === undefined) throw new Error('route');
    expect(haversineM(last, lastRaw)).toBeLessThan(1);
  });

  it('trusts accurate fixes more than rough ones', () => {
    const base = Array.from({ length: 10 }, (_, i) => point(i, i * 4));
    const jump = (accuracyM: number): number => {
      const smooth = smoothRoute([...base, point(10, 40, 20, { accuracyM })], 'foot');
      const last = smooth[smooth.length - 1];
      if (last === undefined) throw new Error('route');
      return haversineM(last, point(10, 40));
    };
    expect(jump(3)).toBeGreaterThan(jump(25));
  });

  it('starts over on a new segment and after a long gap', () => {
    const before = Array.from({ length: 10 }, (_, i) => point(i, i * 5));
    const resumed = point(10, 500, 300, { segment: 1 });
    const gap = point(10, 500, 300, { tMs: T0 + 9 * 2000 + SEGMENT_GAP_MS + 1 });
    for (const next of [resumed, gap]) {
      const smooth = smoothRoute([...before, next], 'foot');
      expect(smooth[smooth.length - 1]).toEqual(next);
    }
    const back = point(5, 25, 0, { tMs: T0 });
    const smooth = smoothRoute([...before, back], 'foot');
    expect(smooth[smooth.length - 1]).toEqual(back);
  });

  it('updates in place when two fixes share a time', () => {
    const a = point(0, 0);
    const b = point(0, 6);
    const smooth = smoothRoute([a, b], 'other');
    const last = smooth[1];
    if (last === undefined) throw new Error('route');
    expect(haversineM(a, last)).toBeGreaterThan(0);
    expect(haversineM(a, last)).toBeLessThan(6);
  });

  it('is deterministic and leaves its input alone', () => {
    const raw = zigzag(30, 5, 4);
    const copy = raw.map((p) => ({ ...p }));
    expect(smoothRoute(raw, 'foot')).toEqual(smoothRoute(raw, 'foot'));
    expect(raw).toEqual(copy);
    const state = createRouteKalman('foot');
    const first = stepRouteKalman(state, point(0, 0));
    stepRouteKalman(first.state, point(1, 5));
    expect(stepRouteKalman(first.state, point(1, 5))).toEqual(stepRouteKalman(first.state, point(1, 5)));
    expect(state.origin).toBeNull();
  });

  it('stays valid across the antimeridian', () => {
    const raw: RoutePoint[] = [
      { tMs: T0, lat: 10, lon: 179.99995, altM: null, accuracyM: 5, segment: 0 },
      { tMs: T0 + 2000, lat: 10, lon: -179.99995, altM: null, accuracyM: 5, segment: 0 },
      { tMs: T0 + 4000, lat: 10, lon: -179.99985, altM: null, accuracyM: 5, segment: 0 },
    ];
    const smooth = smoothRoute(raw, 'other');
    for (const p of smooth) expect(Math.abs(p.lon)).toBeLessThanOrEqual(180);
    const total = cumulativeM(smooth)[smooth.length - 1] ?? 0;
    expect(total).toBeLessThan(50);
  });
});
