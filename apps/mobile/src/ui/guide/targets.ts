import type { GuidePath, GuideTargetId } from './guides';
import type { TourTargetId } from './tours';

/** A control a live guide or a tour can point at. */
export type TargetId = GuideTargetId | TourTargetId;

export interface TargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type MeasureTarget = () => Promise<TargetRect | null>;

export interface TargetRegistry {
  /** Registers a control and returns the function that takes it away again. */
  register(id: TargetId, measure: MeasureTarget): () => void;
  has(id: TargetId): boolean;
  /** Null when the control is not on screen, has no size, or could not be measured. */
  measure(id: TargetId): Promise<TargetRect | null>;
  /** A screen with its own day switcher says which day it is on; the function it gets back ends that. */
  showDay(path: GuidePath, day: string): () => void;
  dayOn(path: GuidePath): string | null;
  /** Told when a control appears or goes away, or a screen changes its day. */
  subscribe(listener: () => void): () => void;
}

interface Entry<T> {
  value: T;
}

function usable(rect: TargetRect | null): TargetRect | null {
  if (rect === null) return null;
  const finite = [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite);
  return finite && rect.width > 0 && rect.height > 0 ? rect : null;
}

/** Several screens can hold the same key; the newest one counts until it goes away. */
function newestFirst<K, T>(changed: () => void): { add(key: K, value: T): () => void; newest(key: K): Entry<T> | undefined } {
  const held = new Map<K, Entry<T>[]>();
  return {
    add(key, value) {
      const entry: Entry<T> = { value };
      held.set(key, [...(held.get(key) ?? []), entry]);
      changed();
      return () => {
        const before = held.get(key) ?? [];
        const left = before.filter((other) => other !== entry);
        if (left.length === before.length) return;
        if (left.length === 0) held.delete(key);
        else held.set(key, left);
        changed();
      };
    },
    newest: (key) => held.get(key)?.at(-1),
  };
}

export function createTargetRegistry(): TargetRegistry {
  const listeners = new Set<() => void>();
  const changed = (): void => listeners.forEach((listener) => listener());
  const targets = newestFirst<TargetId, MeasureTarget>(changed);
  const days = newestFirst<GuidePath, string>(changed);

  return {
    register: targets.add,
    has: (id) => targets.newest(id) !== undefined,
    async measure(id) {
      const newest = targets.newest(id);
      if (newest === undefined) return null;
      try {
        const rect = usable(await newest.value());
        return targets.newest(id) === newest ? rect : null;
      } catch {
        return null;
      }
    },
    showDay: days.add,
    dayOn: (path) => days.newest(path)?.value ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface Viewport {
  top: number;
  bottom: number;
}

/**
 * The top edge of the tour card: beside the control when the card fits there, otherwise pinned to the bottom of the
 * room so its buttons never slide under the status bar or the gesture bar.
 */
export function cardTop(rect: TargetRect | null, card: number, room: Viewport, gap: number): number {
  const lowest = Math.max(room.top, room.bottom - card);
  if (rect === null) return Math.round(Math.max(room.top, Math.min(lowest, room.top + (room.bottom - room.top - card) / 3)));
  const below = rect.y + rect.height + gap;
  const above = rect.y - gap - card;
  const fitsBelow = below >= room.top && below + card <= room.bottom;
  const fitsAbove = above >= room.top && above + card <= room.bottom;
  const preferBelow = rect.y + rect.height / 2 < (room.top + room.bottom) / 2;
  if (fitsBelow && (preferBelow || !fitsAbove)) return below;
  if (fitsAbove) return above;
  return lowest;
}

/** How far the page has to scroll for a control to lie inside the part of the window that is free. 0 when it already does. */
export function scrollNeeded(rect: TargetRect, { top, bottom }: Viewport): number {
  const room = bottom - top;
  if (rect.y >= top && rect.y + rect.height <= bottom) return 0;
  if (rect.height >= room || rect.y < top) return rect.y - top;
  return rect.y + rect.height - bottom;
}
