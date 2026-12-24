import type { RawPrune } from '@openhoop/core';

import type { RawRetentionDays, UserData } from './userData';

const DAY_S = 86_400;

export type PruneRaw = (deviceId: number, beforeS: number) => Promise<unknown>;

export function retentionCutoff(days: RawRetentionDays | null, nowS: number): number | null {
  return days === null ? null : nowS - days * DAY_S;
}

export async function applyRawRetention(prune: PruneRaw, deviceId: number | null, days: RawRetentionDays | null, nowS: number): Promise<boolean> {
  const cutoff = retentionCutoff(days, nowS);
  if (deviceId === null || cutoff === null) return false;
  await prune(deviceId, cutoff);
  return true;
}

/** A long backlog goes in steps with the queue free in between, so it holds up neither a sync nor the screen. */
export class RawPruneRun {
  private current: RawPrune | null = null;

  constructor(private readonly exclusive: (task: () => Promise<void>) => Promise<void>) {}

  /** Call it from the exclusive queue: the first step is done when this resolves, the others follow on that queue. */
  async start(prune: RawPrune): Promise<void> {
    this.current = prune;
    await this.step(prune);
  }

  stop(): void {
    this.current = null;
  }

  private async step(prune: RawPrune): Promise<void> {
    if (this.current !== prune) return;
    if (await prune.step()) {
      this.stop();
      return;
    }
    // A later step that fails is tried again, and reported, by the prune after the next sync.
    void this.exclusive(() => this.step(prune)).catch(() => undefined);
  }
}

export function retentionChanged(patch: Partial<UserData>): boolean {
  return patch.rawRetentionDays !== undefined;
}
