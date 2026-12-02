import {
  TRANSFER_LIMIT_MS,
  afterOutcome,
  backgroundSkip,
  nextTryAt,
  type BackgroundOutcome,
  type BackgroundSyncState,
  type ReachProblem,
  type RunResult,
  type SyncFacts,
} from './policy';

export interface BackgroundHost {
  enabled(): boolean;
  /** Null when the database could not be opened. */
  facts(): SyncFacts | null;
  reach(bleId: string): Promise<ReachProblem | null>;
  /** 'busy' when something took the band before this sync had its turn. */
  sync(abort: AbortSignal): Promise<{ result: RunResult | 'busy'; samples: number }>;
  /** Waits for what follows a sync: widgets, notifications and the health export. */
  settle(): Promise<void>;
  state(): BackgroundSyncState;
  save(state: BackgroundSyncState): Promise<void>;
  /** Android is told, so it does not start the app before then. */
  notBefore(atS: number | null): void;
  onStop(stop: () => void): () => void;
  nowS(): number;
}

/** One background run from start to end. It never throws: there is nobody to tell. */
export class BackgroundSyncRunner {
  private current: Promise<BackgroundOutcome> | null = null;

  constructor(private readonly host: BackgroundHost) {}

  run(): Promise<BackgroundOutcome> {
    this.current ??= this.once().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async once(): Promise<BackgroundOutcome> {
    const outcome = await this.attempt().catch((): BackgroundOutcome => ({ kind: 'ran', result: 'failed' }));
    if (this.host.facts() === null) return outcome;
    const next = afterOutcome(this.host.state(), outcome, this.host.nowS());
    await this.host.save(next).catch(() => undefined);
    this.host.notBefore(nextTryAt(next));
    return outcome;
  }

  private async attempt(): Promise<BackgroundOutcome> {
    const facts = this.host.facts();
    if (facts === null) return { kind: 'skipped', reason: 'storage' };
    const reason = backgroundSkip(this.host.enabled(), facts, this.host.state());
    if (reason !== null) return { kind: 'skipped', reason };
    const problem = facts.bleId === null ? null : await this.host.reach(facts.bleId);
    if (problem !== null) return { kind: 'skipped', reason: problem };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TRANSFER_LIMIT_MS);
    const stopListening = this.host.onStop(() => abort.abort());
    try {
      const { result } = await this.host.sync(abort.signal);
      if (result === 'busy') return { kind: 'skipped', reason: 'busy' };
      await this.host.settle().catch(() => undefined);
      return { kind: 'ran', result };
    } finally {
      clearTimeout(timer);
      stopListening();
    }
  }
}
