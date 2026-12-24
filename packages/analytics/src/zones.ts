import { noItem } from './guards';

export type ZoneSeconds = [number, number, number, number, number, number];

export const ZONE_EDGES_PERCENT = [40, 60, 70, 80, 90] as const;

/** Lowest heart rate (bpm) of zones 1 to 5. */
export type ZoneFloors = readonly [number, number, number, number, number];

export const ZONE_FLOOR_MIN_BPM = 40;
export const ZONE_FLOOR_MAX_BPM = 230;

export function hrrZoneFloors(rest: number, max: number): ZoneFloors {
  const reserve = max - rest;
  const at = (percent: number): number => rest + (percent / 100) * reserve;
  const [z1, z2, z3, z4, z5] = ZONE_EDGES_PERCENT;
  return [at(z1), at(z2), at(z3), at(z4), at(z5)];
}

export function isZoneFloors(value: readonly number[] | null | undefined): value is ZoneFloors {
  if (value === null || value === undefined || value.length !== 5) return false;
  for (let i = 0; i < value.length; i++) {
    const v = value[i];
    if (v === undefined || !Number.isFinite(v) || v < ZONE_FLOOR_MIN_BPM || v > ZONE_FLOOR_MAX_BPM) return false;
    const previous = value[i - 1];
    if (previous !== undefined && v <= previous) return false;
  }
  return true;
}

export function zoneIndex(h: number, rest: number, max: number, floors: ZoneFloors | null = null): number {
  const edges: readonly number[] = floors ?? ZONE_EDGES_PERCENT;
  const x = floors !== null ? h : ((h - rest) / (max - rest)) * 100;
  let z = 0;
  for (let i = 0; i < edges.length; i++) if (x >= (edges[i] ?? Number.NaN)) z++;
  return z;
}

export function zoneSeconds(hr: (number | null)[], rest: number, max: number, floors: ZoneFloors | null = null): ZoneSeconds {
  const z: ZoneSeconds = [0, 0, 0, 0, 0, 0];
  const n = hr.length;
  if (floors !== null) {
    const f0 = floors[0];
    const f1 = floors[1];
    const f2 = floors[2];
    const f3 = floors[3];
    const f4 = floors[4];
    const monotonic = f0 <= f1 && f1 <= f2 && f2 <= f3 && f3 <= f4;
    for (let i = 0; i < n; i++) {
      const h = hr[i];
      if (h === null || h === undefined || !Number.isFinite(h)) continue;
      let idx = 0;
      if (monotonic) {
        if (h >= f0) {
          idx = 1;
          if (h >= f1) {
            idx = 2;
            if (h >= f2) {
              idx = 3;
              if (h >= f3) {
                idx = 4;
                if (h >= f4) idx = 5;
              }
            }
          }
        }
      } else {
        idx = zoneIndex(h, rest, max, floors);
      }
      const seconds = z[idx];
      if (seconds === undefined) throw noItem(idx, z.length);
      z[idx] = seconds + 1;
    }
    return z;
  }
  const reserve = max - rest;
  for (let i = 0; i < n; i++) {
    const h = hr[i];
    if (h === null || h === undefined || !Number.isFinite(h)) continue;
    const x = ((h - rest) / reserve) * 100;
    let idx = 0;
    if (x >= 40) {
      idx = 1;
      if (x >= 60) {
        idx = 2;
        if (x >= 70) {
          idx = 3;
          if (x >= 80) {
            idx = 4;
            if (x >= 90) idx = 5;
          }
        }
      }
    }
    const seconds = z[idx];
    if (seconds === undefined) throw noItem(idx, z.length);
    z[idx] = seconds + 1;
  }
  return z;
}
