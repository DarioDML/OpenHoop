import type { GuideTargetId } from './guides';

export interface TargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type MeasureTarget = () => Promise<TargetRect | null>;

export interface TargetRegistry {
  /** Registers a control and returns the function that takes it away again. */
  register(id: GuideTargetId, measure: MeasureTarget): () => void;
  has(id: GuideTargetId): boolean;
  /** Null when the control is not on screen, has no size, or could not be measured. */
  measure(id: GuideTargetId): Promise<TargetRect | null>;
  /** Told when a control appears or goes away. */
  subscribe(listener: (id: GuideTargetId) => void): () => void;
}

interface Registration {
  measure: MeasureTarget;
}

function usable(rect: TargetRect | null): TargetRect | null {
  if (rect === null) return null;
  const finite = [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite);
  return finite && rect.width > 0 && rect.height > 0 ? rect : null;
}

export function createTargetRegistry(): TargetRegistry {
  const registered = new Map<GuideTargetId, Registration[]>();
  const listeners = new Set<(id: GuideTargetId) => void>();
  const changed = (id: GuideTargetId): void => listeners.forEach((listener) => listener(id));

  return {
    register(id, measure) {
      const registration: Registration = { measure };
      registered.set(id, [...(registered.get(id) ?? []), registration]);
      changed(id);
      return () => {
        const left = (registered.get(id) ?? []).filter((other) => other !== registration);
        if (left.length === (registered.get(id) ?? []).length) return;
        if (left.length === 0) registered.delete(id);
        else registered.set(id, left);
        changed(id);
      };
    },
    has: (id) => registered.has(id),
    async measure(id) {
      const newest = registered.get(id)?.at(-1);
      if (newest === undefined) return null;
      try {
        const rect = usable(await newest.measure());
        return registered.get(id)?.at(-1) === newest ? rect : null;
      } catch {
        return null;
      }
    },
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

/** How far the page has to scroll for a control to lie inside the part of the window that is free. 0 when it already does. */
export function scrollNeeded(rect: TargetRect, { top, bottom }: Viewport): number {
  const room = bottom - top;
  if (rect.y >= top && rect.y + rect.height <= bottom) return 0;
  if (rect.height >= room || rect.y < top) return rect.y - top;
  return rect.y + rect.height - bottom;
}
