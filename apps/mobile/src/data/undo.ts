import { AccessibilityInfo } from 'react-native';

import { DELETE_UNDO_MS } from './activities';
import type { UndoOffer } from './types';

/** Android lets people ask for more time to act on messages like this one. */
export async function undoWindowMs(): Promise<number> {
  try {
    return Math.max(DELETE_UNDO_MS, await AccessibilityInfo.getRecommendedTimeoutMillis(DELETE_UNDO_MS));
  } catch {
    return DELETE_UNDO_MS;
  }
}

interface Step extends UndoOffer {
  restore: () => Promise<unknown>;
}

/** The deletions that can still be taken back; the last one goes first. */
export class UndoStack {
  private steps: Step[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly publish: (offer: UndoOffer | null) => void) {}

  offer(kind: UndoOffer['kind'], restore: () => Promise<unknown>, windowMs: number): void {
    this.steps.push({ kind, until: Date.now() + windowMs, restore });
    this.settle();
  }

  async undo(): Promise<void> {
    const step = this.steps.pop();
    this.settle();
    await step?.restore();
  }

  clear(): void {
    this.steps = [];
    this.settle();
  }

  private settle(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const now = Date.now();
    this.steps = this.steps.filter((step) => step.until > now);
    const top = this.steps.at(-1);
    this.publish(top === undefined ? null : { kind: top.kind, until: top.until });
    if (top !== undefined) this.timer = setTimeout(() => this.settle(), top.until - now);
  }
}
