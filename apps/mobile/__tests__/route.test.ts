import {
  checkFix,
  cumulativeM,
  distanceMarkers,
  elevationGainM,
  filterFixes,
  formatPace,
  haversineM,
  markerStepM,
  MAX_FIX_AGE_MS,
  MAX_SPEED_DT_S,
  maxSpeedFor,
  MIN_DISPLAY_SPEED_MPS,
  rollingPaceSecondsPerKm,
  rollingSpeedMps,
  ROLLING_SPEED_WINDOW_MS,
  paceComparison,
  paceSecondsPerKm,
  routeStats,
  speedComparison,
  SEGMENT_GAP_MS,
  speedKmh,
  splits,
  toPoint,
  usesPace,
  visibleRoute,
  type Fix,
  type RoutePoint,
} from '@/data/route';
import { defaultUserData, parseUserData, serializeUserData } from '@/data/userData';

const T0 = 1_800_000_000_000;
const LAT = 51.05;
const LON = 3.72;
const M_PER_DEG_LAT = haversineM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });

function fix(i: number, over: Partial<Fix> = {}): Fix {
  return { tMs: T0 + i * 2000, lat: LAT + (i * 5) / M_PER_DEG_LAT, lon: LON, altM: null, accuracyM: 5, ...over };
}

function line(count: number, stepM: number, stepMs: number, over: (i: number) => Partial<RoutePoint> = () => ({})): RoutePoint[] {
  return Array.from({ length: count }, (_, i) => ({
    tMs: T0 + i * stepMs,
    lat: LAT + (i * stepM) / M_PER_DEG_LAT,
    lon: LON,
    altM: null,
    accuracyM: 5,
    segment: 0,
    ...over(i),
  }));
}

describe('route distance', () => {
  it('uses the haversine distance on a sphere', () => {
    expect(M_PER_DEG_LAT).toBeCloseTo(111_195, -1);
    expect(haversineM({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111_195, -1);
    expect(haversineM({ lat: 60, lon: 0 }, { lat: 60, lon: 1 })).toBeCloseTo(55_597, -1);
    expect(haversineM({ lat: 50.85, lon: 4.35 }, { lat: 51.05, lon: 3.72 })).toBeCloseTo(49_200, -3);
    expect(haversineM({ lat: LAT, lon: LON }, { lat: LAT, lon: LON })).toBe(0);
  });

  it('adds distance within a segment and not across a gap', () => {
    const points = line(11, 100, 30_000, (i) => ({ segment: i < 6 ? 0 : 1 }));
    const cum = cumulativeM(points);
    expect(cum[5]).toBeCloseTo(500, 3);
    expect(cum[6]).toBeCloseTo(500, 3);
    expect(cum[10]).toBeCloseTo(900, 3);
    expect(routeStats(points)).toMatchObject({ segments: 2, elevationGainM: null });
    expect(routeStats(points).distanceM).toBeCloseTo(900, 3);
    expect(routeStats([]).distanceM).toBe(0);
  });
});

describe('pace and speed', () => {
  it('uses the active time and needs 100 m', () => {
    expect(paceSecondsPerKm(5000, 1500)).toBe(300);
    expect(formatPace(300)).toBe('5:00');
    expect(formatPace(332.4)).toBe('5:32');
    expect(speedKmh(20_000, 3600)).toBe(20);
    expect(paceSecondsPerKm(99, 60)).toBeNull();
    expect(speedKmh(5000, 0)).toBeNull();
  });

  it('shows pace for foot activities and speed otherwise', () => {
    expect(usesPace('running')).toBe(true);
    expect(usesPace('hiking')).toBe(true);
    expect(usesPace('cycling')).toBe(false);
    expect(maxSpeedFor('walking')).toBeLessThan(maxSpeedFor('cycling'));
  });
});

describe('rolling speed and pace', () => {
  it('averages the last ten seconds of the newest segment', () => {
    const points = line(30, 4, 2000);
    expect(ROLLING_SPEED_WINDOW_MS).toBe(10_000);
    expect(rollingSpeedMps(points)).toBeCloseTo(2, 6);
    expect(rollingPaceSecondsPerKm(points)).toBeCloseTo(500, 3);
  });

  it('follows a change of speed within the window instead of the whole route', () => {
    const slow = line(20, 2, 2000);
    const lastSlow = slow[slow.length - 1];
    if (lastSlow === undefined) throw new Error('route');
    const fast = Array.from({ length: 10 }, (_, i) => ({ ...lastSlow, tMs: lastSlow.tMs + (i + 1) * 2000, lat: lastSlow.lat + ((i + 1) * 8) / M_PER_DEG_LAT }));
    expect(rollingSpeedMps([...slow, ...fast])).toBeCloseTo(4, 6);
  });

  it('caps each step at three seconds so a late fix cannot hide speed', () => {
    expect(MAX_SPEED_DT_S).toBe(3);
    const points = line(3, 30, 6000);
    expect(rollingSpeedMps(points)).toBeCloseTo(10, 6);
  });

  it('ignores earlier segments', () => {
    const points = line(10, 10, 2000, (i) => ({ segment: i < 8 ? 0 : 1 }));
    expect(rollingSpeedMps(points)).toBeCloseTo(5, 6);
    expect(rollingSpeedMps(line(6, 10, 2000, (i) => ({ segment: i })))).toBeNull();
  });

  it('returns nothing when standing still, empty or when the last fix is too old', () => {
    expect(rollingSpeedMps([])).toBeNull();
    expect(rollingSpeedMps(line(1, 10, 2000))).toBeNull();
    expect(MIN_DISPLAY_SPEED_MPS).toBe(0.3);
    expect(rollingSpeedMps(line(10, 0.4, 2000))).toBeNull();
    expect(rollingPaceSecondsPerKm(line(10, 0.4, 2000))).toBeNull();
    const points = line(10, 10, 2000);
    const last = points[points.length - 1];
    if (last === undefined) throw new Error('route');
    expect(rollingSpeedMps(points, last.tMs + 4000)).toBeCloseTo(5, 6);
    expect(rollingSpeedMps(points, last.tMs + ROLLING_SPEED_WINDOW_MS + 1)).toBeNull();
    expect(rollingSpeedMps(points, last.tMs - 60_000)).toBeCloseTo(5, 6);
  });

  it('skips pairs without a time step', () => {
    const points = line(4, 10, 2000);
    const last = points[points.length - 1];
    if (last === undefined) throw new Error('route');
    expect(rollingSpeedMps([...points, { ...last }])).toBeCloseTo(5, 6);
  });
});

describe('bad fixes', () => {
  it('drops invalid, inaccurate, stale and impossible fixes', () => {
    const last = toPoint(null, fix(0), 0);
    const max = maxSpeedFor('running');
    expect(checkFix(null, fix(0), max, 0)).toBe('ok');
    expect(checkFix(null, fix(0, { lat: Number.NaN }), max, 0)).toBe('invalid');
    expect(checkFix(null, fix(0, { lat: 0, lon: 0 }), max, 0)).toBe('invalid');
    expect(checkFix(null, fix(0, { lat: 95 }), max, 0)).toBe('invalid');
    expect(checkFix(null, fix(0, { accuracyM: 31 }), max, 0)).toBe('inaccurate');
    expect(checkFix(null, fix(0, { accuracyM: null }), max, 0)).toBe('inaccurate');
    expect(checkFix(last, fix(0), max, 0)).toBe('stale');
    expect(checkFix(last, fix(1, { lat: LAT + 100 / M_PER_DEG_LAT }), max, 0)).toBe('too-fast');
    expect(checkFix(last, fix(1, { lat: LAT + 0.5 / M_PER_DEG_LAT }), max, 0)).toBe('still');
    expect(checkFix(last, fix(1), max, 0)).toBe('ok');
  });

  it('rejects fixes older or newer than the freshness limit when the clock is given', () => {
    const max = maxSpeedFor('running');
    const f = fix(0);
    expect(MAX_FIX_AGE_MS).toBe(10_000);
    expect(checkFix(null, f, max, 0, T0 + MAX_FIX_AGE_MS)).toBe('ok');
    expect(checkFix(null, f, max, 0, T0 + MAX_FIX_AGE_MS + 1)).toBe('stale');
    expect(checkFix(null, f, max, 0, T0 - MAX_FIX_AGE_MS - 1)).toBe('stale');
    expect(checkFix(null, f, max, 0)).toBe('ok');
    expect(checkFix(null, f, max, 0, Number.NaN)).toBe('ok');
    expect(checkFix(null, fix(0, { accuracyM: 80 }), max, 0, T0 + 60_000)).toBe('inaccurate');
  });

  it('allows a jump after a pause or a long gap and starts a new segment', () => {
    const last = toPoint(null, fix(0), 0);
    const far = fix(1, { lat: LAT + 0.01 });
    expect(checkFix(last, far, 12, 1)).toBe('ok');
    const late = fix(0, { tMs: T0 + SEGMENT_GAP_MS + 1, lat: LAT + 0.01 });
    expect(checkFix(last, late, 12, 0)).toBe('ok');
    expect(toPoint(last, late, 0).segment).toBe(1);
    expect(toPoint(last, fix(1), 0).segment).toBe(0);
  });

  it('filters a recorded stream and counts what it skipped', () => {
    const fixes = [fix(0), fix(1, { accuracyM: 80 }), fix(2), fix(3, { lat: LAT + 0.02 }), fix(4), fix(5, { tMs: T0 })];
    const { points, rejected } = filterFixes(fixes, maxSpeedFor('running'));
    expect(points.map((p) => p.tMs)).toEqual([T0, T0 + 4000, T0 + 8000]);
    expect(rejected).toBe(3);
  });
});

describe('elevation gain', () => {
  it('ignores noise below 3 m and counts real climbs', () => {
    const noisy = line(6, 10, 2000, (i) => ({ altM: [10, 12, 10, 11, 9, 11][i] ?? null }));
    expect(elevationGainM(noisy)).toBe(0);
    const climb = line(6, 10, 2000, (i) => ({ altM: [10, 14, 18, 15, 11, 20][i] ?? null }));
    expect(elevationGainM(climb)).toBe(17);
  });

  it('does not count a climb across a segment break', () => {
    const points = line(4, 10, 2000, (i) => ({ altM: [10, 10, 50, 50][i] ?? null, segment: i < 2 ? 0 : 1 }));
    expect(elevationGainM(points)).toBe(0);
  });

  it('needs altitude on most points', () => {
    expect(elevationGainM(line(6, 10, 2000))).toBeNull();
    expect(elevationGainM(line(6, 10, 2000, (i) => ({ altM: i === 0 ? 5 : null })))).toBeNull();
  });
});

describe('markers, splits and hidden zones', () => {
  it('places a marker at every step with its moving time', () => {
    const points = line(31, 100, 30_000);
    const markers = distanceMarkers(points, 1000);
    expect(markers.map((m) => m.distanceM)).toEqual([1000, 2000, 3000]);
    expect(markers[0]?.movingS).toBeCloseTo(300, 3);
    expect(markers[0]?.lat).toBeCloseTo(LAT + 1000 / M_PER_DEG_LAT, 6);
    expect(splits(markers).map((s) => Math.round(s.durationS))).toEqual([300, 300, 300]);
    expect(markerStepM(800)).toBe(500);
    expect(markerStepM(5000)).toBe(1000);
    expect(markerStepM(21_000)).toBe(5000);
  });

  it('leaves paused time out of a split', () => {
    const points = line(12, 100, 30_000, (i) => (i >= 6 ? { segment: 1, tMs: T0 + i * 30_000 + 600_000 } : {}));
    const [first] = splits(distanceMarkers(points, 1000));
    expect(first?.durationS).toBeCloseTo(300, 3);
  });

  it('hides everything within 200 m of the start and the end, and the markers there', () => {
    const points = line(21, 100, 30_000);
    const full = visibleRoute(points, 0, 0, 500);
    expect(full?.points).toHaveLength(21);
    expect(full?.trimmed).toBe(false);
    const hidden = visibleRoute(points, 200, 200, 500);
    expect(hidden?.trimmed).toBe(true);
    expect(hidden?.points[0]?.lat).toBeCloseTo(LAT + 200 / M_PER_DEG_LAT, 9);
    expect(hidden?.points[hidden.points.length - 1]?.lat).toBeCloseTo(LAT + 1800 / M_PER_DEG_LAT, 9);
    expect(hidden?.markers.map((m) => m.distanceM)).toEqual([500, 1000, 1500]);
    expect(visibleRoute(points, 200, 0, 500)?.points).toHaveLength(19);
  });

  it('also hides where a loop passes the start again, and breaks the line there', () => {
    const out = line(11, 100, 30_000);
    const east = out.map((p, i) => ({ ...p, tMs: T0 + (11 + i) * 30_000, lat: LAT + ((10 - i) * 100) / M_PER_DEG_LAT, lon: LON + 0.008 }));
    const back = line(6, 100, 30_000, (i) => ({ tMs: T0 + (22 + i) * 30_000, lat: LAT + 50 / M_PER_DEG_LAT, lon: LON + 0.006 - i * 0.0012 }));
    const loop = [...out, ...east, ...back, ...line(10, 100, 30_000, (i) => ({ tMs: T0 + (28 + i) * 30_000, lat: LAT - (i + 3) * 100 / M_PER_DEG_LAT }))];
    const shown = visibleRoute(loop, 200, 200, 500);
    const start = loop[0];
    const end = loop[loop.length - 1];
    if (start === undefined || end === undefined || shown === null) throw new Error('route');
    expect(shown.points.every((p) => haversineM(start, p) >= 200 && haversineM(end, p) >= 200)).toBe(true);
    expect(new Set(shown.points.map((p) => p.segment)).size).toBeGreaterThan(1);
    expect(shown.markers.every((m) => haversineM(start, m) >= 200 && haversineM(end, m) >= 200)).toBe(true);
  });

  it('shows nothing when the route is shorter than both hidden zones', () => {
    expect(visibleRoute(line(4, 100, 30_000), 200, 200, 500)).toBeNull();
    expect(visibleRoute(line(1, 100, 30_000), 0, 0, 500)).toBeNull();
  });
});

describe('hidden route ends setting', () => {
  it('is on by default and only accepts a boolean', () => {
    expect(defaultUserData().hideRouteEnds).toBe(true);
    expect(parseUserData(null).hideRouteEnds).toBe(true);
    expect(parseUserData(JSON.stringify({ hideRouteEnds: 'no' })).hideRouteEnds).toBe(true);
    expect(parseUserData(serializeUserData({ ...defaultUserData(), hideRouteEnds: false })).hideRouteEnds).toBe(false);
  });
});

describe('live pace and speed against the average', () => {
  it('says how many seconds per unit the current pace is faster or slower', () => {
    expect(paceComparison(300, 330, 1000)).toEqual({ kind: 'faster', amount: 30 });
    expect(paceComparison(340, 330, 1000)).toEqual({ kind: 'slower', amount: 10 });
    expect(paceComparison(300, 310, 1609.344)).toEqual({ kind: 'faster', amount: 16 });
    expect(paceComparison(330.3, 330, 1000)).toEqual({ kind: 'same' });
  });

  it('says how much faster or slower the current speed is, in the shown unit', () => {
    expect(speedComparison(24, 20, 1000)).toEqual({ kind: 'faster', amount: 4 });
    expect(speedComparison(18.5, 20, 1000)).toEqual({ kind: 'slower', amount: 1.5 });
    expect(speedComparison(20, 10, 1609.344)).toEqual({ kind: 'faster', amount: 6.2 });
    expect(speedComparison(20.02, 20, 1000)).toEqual({ kind: 'same' });
  });
});
