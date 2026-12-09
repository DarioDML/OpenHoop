import { requestForegroundPermissionsAsync, type LocationObject } from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import type { ActivityType } from '@/data/activityDerived';
import { checkFix, haversineM, maxSpeedFor, MAX_ROUTE_POINTS, MAX_SEGMENTS, toPoint, type Fix, type RoutePoint } from '@/data/route';
import { createRouteKalman, kalmanMotionFor, stepRouteKalman, type RouteKalmanState } from '@/data/routeKalman';

import { startRouteUpdates, stopRouteUpdates, type RouteNotice } from './routeLocationTask';

export type GpsState = 'idle' | 'asking' | 'denied' | 'approximate' | 'unavailable' | 'recording' | 'stopped';

export interface RouteProgress {
  count: number;
  distanceM: number;
  rejected: number;
  accuracyM: number | null;
  version: number;
}

const EMPTY: RouteProgress = { count: 0, distanceM: 0, rejected: 0, accuracyM: null, version: 0 };

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function toFix(location: LocationObject): Fix | null {
  const { coords, timestamp } = location;
  if (typeof timestamp !== 'number' || typeof coords.latitude !== 'number' || typeof coords.longitude !== 'number') return null;
  return { tMs: timestamp, lat: coords.latitude, lon: coords.longitude, altM: finiteOrNull(coords.altitude), accuracyM: finiteOrNull(coords.accuracy) };
}

export function useRouteRecorder(type: ActivityType) {
  const [state, setState] = useState<GpsState>('idle');
  const [progress, setProgress] = useState<RouteProgress>(EMPTY);
  const points = useRef<RoutePoint[]>([]);
  const smoothed = useRef<RoutePoint[]>([]);
  const kalman = useRef<RouteKalmanState>(createRouteKalman(kalmanMotionFor(type)));
  const segment = useRef(0);
  const paused = useRef(false);
  const active = useRef(false);
  const mounted = useRef(true);
  const maxSpeed = maxSpeedFor(type);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (active.current) {
        active.current = false;
        void stopRouteUpdates();
      }
    };
  }, []);

  const onLocation = (location: LocationObject): void => {
    if (paused.current || !mounted.current) return;
    setState((current) => (current === 'unavailable' ? 'recording' : current));
    const fix = toFix(location);
    const list = points.current;
    const last = list[list.length - 1] ?? null;
    const verdict = fix === null ? 'invalid' : checkFix(last, fix, maxSpeed, segment.current, last === null ? Date.now() : undefined);
    if (fix !== null && verdict === 'ok' && list.length < MAX_ROUTE_POINTS) {
      const point = toPoint(last, fix, segment.current);
      segment.current = point.segment;
      list.push(point);
      const filtered = stepRouteKalman(kalman.current, point);
      kalman.current = filtered.state;
      const shown = smoothed.current;
      const previous = shown[shown.length - 1];
      shown.push(filtered.point);
      const step = previous !== undefined && previous.segment === filtered.point.segment ? haversineM(previous, filtered.point) : 0;
      setProgress((p) => ({ count: list.length, distanceM: p.distanceM + step, rejected: p.rejected, accuracyM: fix.accuracyM, version: p.version + 1 }));
    } else if (verdict !== 'still' && verdict !== 'ok') {
      setProgress((p) => ({ ...p, rejected: p.rejected + 1, accuracyM: fix?.accuracyM ?? p.accuracyM }));
    }
  };

  const onLocations = (locations: readonly LocationObject[]): void => {
    for (const location of locations) onLocation(location);
  };

  const onError = (): void => {
    if (mounted.current) setState('unavailable');
  };

  const start = async (notice: RouteNotice): Promise<boolean> => {
    if (active.current) return false;
    setState('asking');
    try {
      const permission = await requestForegroundPermissionsAsync();
      if (!mounted.current) return false;
      if (!permission.granted) {
        setState('denied');
        return false;
      }
      if (permission.android?.accuracy === 'coarse' || permission.ios?.accuracy === 'reduced') {
        setState('approximate');
        return false;
      }
      await startRouteUpdates({ onLocations, onError }, notice);
      if (!mounted.current) {
        void stopRouteUpdates();
        return false;
      }
      active.current = true;
      setState('recording');
      return true;
    } catch {
      if (mounted.current) setState('unavailable');
      return false;
    }
  };

  const pause = (): void => {
    paused.current = true;
  };

  const resume = (): void => {
    paused.current = false;
    segment.current = Math.min(segment.current + 1, MAX_SEGMENTS);
  };

  const stop = (): RoutePoint[] => {
    if (active.current) {
      active.current = false;
      void stopRouteUpdates();
    }
    if (mounted.current) setState('stopped');
    return [...points.current];
  };

  return { state, progress, smoothedPoints: smoothed.current, start, pause, resume, stop };
}
