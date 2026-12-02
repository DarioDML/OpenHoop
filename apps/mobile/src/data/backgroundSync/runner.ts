import {
  RUN_LIMIT_MS,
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
  /** The run ran out of time while the sync or what follows it still went on: the band link must go now. */
  overran(): Promise<void>;
  nowS(): number;
}

const LATE = Symbol('late');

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
    const timers: ReturnType<typeof setTimeout>[] = [setTimeout(() => abort.abort(), TRANSFER_LIMIT_MS)];
    let end: () => void = () => undefined;
    const deadline = new Promise<typeof LATE>((resolve) => {
      end = () => resolve(LATE);
      timers.push(setTimeout(end, RUN_LIMIT_MS));
    });
    const stopListening = this.host.onStop(() => {
      abort.abort();
      end();
    });
    try {
      const synced = await Promise.race([this.host.sync(abort.signal), deadline]);
      if (synced === LATE) {
        await this.host.overran().catch(() => undefined);
        return { kind: 'ran', result: 'cut-short' };
      }
      if (synced.result === 'busy') return { kind: 'skipped', reason: 'busy' };
      const settled = await Promise.race([this.host.settle().catch(() => undefined), deadline]);
      if (settled === LATE) await this.host.overran().catch(() => undefined);
      return { kind: 'ran', result: synced.result };
    } finally {
      for (const timer of timers) clearTimeout(timer);
      stopListening();
    }
  }
}
