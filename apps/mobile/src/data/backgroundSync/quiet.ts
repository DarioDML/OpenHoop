import type { SyncStop } from '@openhoop/core';

import type { TranslationKey } from '@/i18n';

import type { BackgroundTrigger } from './log';
import type { RunResult } from './policy';

export type QuietTrigger = 'opened' | BackgroundTrigger;

/** A sync nobody asked for: it shows no progress and no error, and gives way to whatever the wearer starts. */
export class QuietRun {
  private readonly controller = new AbortController();
  private silent = true;
  private running = false;
  result: RunResult | 'busy' = 'failed';
  samples = 0;

  constructor(
    readonly trigger: QuietTrigger,
    parent: AbortSignal | null = null,
  ) {
    if (parent === null) return;
    if (parent.aborted) this.controller.abort();
    else parent.addEventListener('abort', () => this.controller.abort());
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get isSilent(): boolean {
    return this.silent;
  }

  get hidesProgress(): boolean {
    return this.silent && this.running;
  }

  begin(): void {
    this.running = true;
  }

  abort(): void {
    this.controller.abort();
  }

  /** The wearer asked for a sync while this one ran, so from here on it is theirs. */
  show(): void {
    this.silent = false;
  }
}

const OUT_OF_REACH = new Set<TranslationKey>([
  'error.bandNotFound',
  'error.connectFailed',
  'error.disconnected',
  'error.timeout',
  'error.bluetoothOff',
  'error.bluetoothUnavailable',
]);

export function resultOfStop(stop: SyncStop): RunResult {
  return stop === 'abort' ? 'cut-short' : 'done';
}

/** A link that dropped after data came in is a run cut short: the next one goes on from there. */
export function resultOfFailure(key: TranslationKey, savedSamples: number): RunResult {
  if (!OUT_OF_REACH.has(key)) return 'failed';
  return savedSamples > 0 ? 'cut-short' : 'out-of-reach';
}
