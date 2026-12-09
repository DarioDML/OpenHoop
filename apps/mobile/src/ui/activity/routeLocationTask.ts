import { Accuracy, ActivityType, hasStartedLocationUpdatesAsync, startLocationUpdatesAsync, stopLocationUpdatesAsync, type LocationObject } from 'expo-location';
import { defineTask, isTaskDefined } from 'expo-task-manager';

export const ROUTE_LOCATION_TASK = 'openhoop-route-location';

export interface RouteNotice {
  title: string;
  body: string;
}

export interface RouteListener {
  onLocations: (locations: readonly LocationObject[]) => void;
  onError: () => void;
}

let listener: RouteListener | null = null;

function isLocationObject(value: unknown): value is LocationObject {
  if (typeof value !== 'object' || value === null) return false;
  const { coords, timestamp } = value as { coords?: unknown; timestamp?: unknown };
  return typeof timestamp === 'number' && typeof coords === 'object' && coords !== null;
}

export function locationsFrom(data: unknown): LocationObject[] {
  if (typeof data !== 'object' || data === null) return [];
  const { locations } = data as { locations?: unknown };
  if (!Array.isArray(locations)) return [];
  return locations.filter(isLocationObject).sort((a, b) => a.timestamp - b.timestamp);
}

async function stopQuietly(onlyOrphaned: boolean): Promise<void> {
  try {
    if (!(await hasStartedLocationUpdatesAsync(ROUTE_LOCATION_TASK))) return;
    if (onlyOrphaned && listener !== null) return;
    await stopLocationUpdatesAsync(ROUTE_LOCATION_TASK);
  } catch {
    return;
  }
}

export function stopOrphanedRouteUpdates(): Promise<void> {
  return stopQuietly(true);
}

export function handleRouteTask(data: unknown, error: unknown): void {
  const current = listener;
  if (current === null) {
    void stopQuietly(true);
    return;
  }
  if (error !== null && error !== undefined) {
    current.onError();
    return;
  }
  const locations = locationsFrom(data);
  if (locations.length > 0) current.onLocations(locations);
}

if (!isTaskDefined(ROUTE_LOCATION_TASK)) {
  defineTask(ROUTE_LOCATION_TASK, async ({ data, error }) => {
    handleRouteTask(data, error);
  });
}

export async function startRouteUpdates(next: RouteListener, notice: RouteNotice): Promise<void> {
  listener = next;
  try {
    await startLocationUpdatesAsync(ROUTE_LOCATION_TASK, {
      accuracy: Accuracy.High,
      timeInterval: 2_000,
      distanceInterval: 2,
      activityType: ActivityType.Fitness,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: notice.title, notificationBody: notice.body, killServiceOnDestroy: true },
    });
  } catch (e) {
    if (listener === next) listener = null;
    throw e;
  }
}

export async function stopRouteUpdates(): Promise<void> {
  listener = null;
  await stopQuietly(false);
}
