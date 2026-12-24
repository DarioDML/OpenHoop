import type { BondResult, Clock, DiscoveredDevice, GattService, Transport } from '@openhoop/core';
import { GATT, concat, encodeBiometric, encodeEvent, toHex } from '@openhoop/protocol';
import { DAMAGE_KINDS, damage, garbage, split, strangeFrame } from './mutate';
import type { DamageKind, Splitter } from './mutate';
import type { SeededRandom } from './random';

/** Chances per frame, except where noted. */
export interface ChaosPlan {
  damage: Readonly<Record<DamageKind, number>>;
  duplicate: number;
  /** A copy that turns up a few frames later, but never after the link has been silent: Bluetooth keeps notifications in order. */
  lateDuplicate: number;
  /** A history record that comes a few records late, so its timestamp is out of order. */
  reorder: number;
  garbage: number;
  emptyNotification: number;
  /** Joins the frame with the ones after it into one notification. */
  coalesce: number;
  splitter: Splitter;
  /** A frame with good checksums and invented contents, on the history channel. */
  strange: number;
  /** A valid event of the band's own on the events channel. */
  spontaneousEvent: number;
  /** Per command. */
  loseWrite: number;
  /** Per command. */
  failWrite: number;
  /** Drops the link once this many frames were passed on. */
  cutAfterFrames: number | null;
  /** What happens to single frames of the history channel, counted from 0. */
  faults?: ReadonlyMap<number, FrameFault>;
}

/**
 * `repeat` sends a second copy after so many more frames, however long that takes. `early` lets a marker overtake the frames
 * right before it, in the same moment. `live` puts a live record in front of the frame.
 *
 * Nobody can notice a record that never arrives, or one that comes long after the end of its chunk. So `lose` only takes
 * a record that this connection brought before, and `delay` only moves markers.
 */
export type FrameFault =
  | { kind: 'damage' }
  | { kind: 'repeat'; after: number }
  | { kind: 'early'; before: number }
  | { kind: 'lose' }
  | { kind: 'delay'; after: number }
  | { kind: 'live'; unixS: number };

export const CALM: ChaosPlan = {
  damage: { truncate: 0, flipBits: 0, headerCrc: 0, bodyCrc: 0, length: 0 },
  duplicate: 0,
  lateDuplicate: 0,
  reorder: 0,
  garbage: 0,
  emptyNotification: 0,
  coalesce: 0,
  splitter: 'whole',
  strange: 0,
  spontaneousEvent: 0,
  loseWrite: 0,
  failWrite: 0,
  cutAfterFrames: null,
};

export class InjectedWriteError extends Error {
  constructor() {
    super('injected write failure');
    this.name = 'InjectedWriteError';
  }
}

export interface ChaosStats {
  frames: number;
  damaged: number;
  duplicated: number;
  reordered: number;
  strange: number;
  garbage: number;
  empty: number;
  coalesced: number;
  notifications: number;
  lostWrites: number;
  failedWrites: number;
  cuts: number;
}

export interface ChaosHooks {
  /** Runs before a command goes to the band; a rejection keeps it from being sent. */
  beforeWrite?: (frame: Uint8Array) => Promise<void>;
  /** Every intact frame that enters the link, also the strange ones. */
  onSourceFrame?: (frame: Uint8Array) => void;
}

const CHANNELS: readonly string[] = [GATT.cmdFromStrap, GATT.eventsFromStrap, GATT.dataFromStrap];
export const SPONTANEOUS_EVENT = 14;
const FLUSH_MS = 1;
const LATE_COPY_LIFE_MS = 1_000;
const TYPE_OFFSET = 8;
const RECORD_TYPE = 47;
const MAX_RECORDS_LATE = 5;
const LIVE_RECORD_TYPE = 43;
const OVERTAKEN_MS = 100;

/** Sits between a band that sends one whole frame per notification and the code under test, and spoils the link. */
export class ChaosTransport implements Transport {
  readonly stats: ChaosStats = { frames: 0, damaged: 0, duplicated: 0, reordered: 0, strange: 0, garbage: 0, empty: 0, coalesced: 0, notifications: 0, lostWrites: 0, failedWrites: 0, cuts: 0 };
  /** What listeners threw. A real Bluetooth stack would report these as uncaught. */
  readonly listenerErrors: unknown[] = [];
  private plan: ChaosPlan = CALM;
  private framesLeft: number | null = null;
  private held = new Map<string, Uint8Array[]>();
  private late: { channel: string; frame: Uint8Array; after: number; expiresMs: number }[] = [];
  private overdue: { frame: Uint8Array; after: number } | null = null;
  private readonly listeners = new Map<string, Set<(data: Uint8Array) => void>>();
  private readonly upstream = new Map<string, Promise<() => Promise<void>>>();
  private cancelFlush: (() => void) | null = null;
  private spontaneous = 0;
  private historyFrames = 0;
  private overtaken: Uint8Array[] = [];
  private brought = new Set<string>();

  constructor(
    private readonly inner: Transport,
    private readonly random: SeededRandom,
    private readonly clock: Clock & { touch(): void },
    private readonly hooks: ChaosHooks = {},
  ) {
    inner.onDisconnect(() => {
      this.held.clear();
      this.late = [];
      this.overdue = null;
      this.overtaken = [];
      this.brought.clear();
      this.listeners.clear();
      this.upstream.clear();
      this.cancelFlush?.();
      this.cancelFlush = null;
    });
  }

  use(plan: ChaosPlan): void {
    this.plan = plan;
    this.framesLeft = plan.cutAfterFrames;
    this.historyFrames = 0;
  }

  scan(timeoutMs: number): Promise<DiscoveredDevice[]> {
    return this.inner.scan(timeoutMs);
  }

  connect(id: string): Promise<void> {
    return this.inner.connect(id);
  }

  disconnect(): Promise<void> {
    return this.inner.disconnect();
  }

  services(): Promise<GattService[]> {
    return this.inner.services();
  }

  read(service: string, characteristic: string): Promise<Uint8Array> {
    return this.inner.read(service, characteristic);
  }

  bond(): Promise<BondResult> {
    return this.inner.bond();
  }

  onDisconnect(callback: () => void): () => void {
    return this.inner.onDisconnect(callback);
  }

  async write(service: string, characteristic: string, data: Uint8Array): Promise<void> {
    this.clock.touch();
    if (this.random.chance(this.plan.failWrite)) {
      this.stats.failedWrites += 1;
      throw new InjectedWriteError();
    }
    if (this.hooks.beforeWrite !== undefined) await this.hooks.beforeWrite(data);
    if (this.random.chance(this.plan.loseWrite)) {
      this.stats.lostWrites += 1;
      return;
    }
    await this.inner.write(service, characteristic, data);
  }

  async subscribe(service: string, characteristic: string, onData: (data: Uint8Array) => void): Promise<() => Promise<void>> {
    if (!CHANNELS.includes(characteristic)) return this.inner.subscribe(service, characteristic, onData);
    const set = this.listeners.get(characteristic) ?? new Set();
    this.listeners.set(characteristic, set);
    set.add(onData);
    const upstream = this.upstream.get(characteristic) ?? this.inner.subscribe(service, characteristic, (frame) => this.onFrame(characteristic, frame));
    this.upstream.set(characteristic, upstream);
    const leave = (): boolean => {
      if (!set.delete(onData) || set.size > 0 || this.upstream.get(characteristic) !== upstream) return false;
      return this.upstream.delete(characteristic);
    };
    try {
      await upstream;
    } catch (error) {
      leave();
      throw error;
    }
    return async () => {
      if (leave()) await (await upstream)();
    };
  }

  private onFrame(channel: string, frame: Uint8Array): void {
    this.clock.touch();
    this.stats.frames += 1;
    this.hooks.onSourceFrame?.(frame);
    if (channel !== GATT.dataFromStrap) {
      this.relay(channel, frame);
      return;
    }
    if (this.plan.strange > 0 && this.random.chance(this.plan.strange)) {
      const strange = strangeFrame(this.random);
      this.stats.strange += 1;
      this.hooks.onSourceFrame?.(strange);
      this.relay(channel, strange);
    }
    const isRecord = frame[TYPE_OFFSET] === RECORD_TYPE;
    if (this.plan.faults !== undefined) {
      this.sendWithFault(this.plan.faults, channel, frame, isRecord);
      return;
    }
    const { overdue } = this;
    if (overdue !== null) {
      overdue.after -= 1;
      if (isRecord) this.relay(channel, frame);
      if (!isRecord || overdue.after === 0) {
        this.overdue = null;
        this.relay(channel, overdue.frame);
      }
      if (!isRecord) this.relay(channel, frame);
    } else if (isRecord && this.plan.reorder > 0 && this.random.chance(this.plan.reorder)) {
      this.stats.reordered += 1;
      this.overdue = { frame, after: this.random.int(1, MAX_RECORDS_LATE) };
    } else {
      this.relay(channel, frame);
    }
  }

  private sendWithFault(faults: ReadonlyMap<number, FrameFault>, channel: string, frame: Uint8Array, isRecord: boolean): void {
    const at = this.historyFrames;
    this.historyFrames += 1;
    if (isRecord && [...faults].some(([marker, fault]) => fault.kind === 'early' && at < marker && at >= marker - fault.before)) {
      this.overtaken.push(frame);
      this.clock.schedule(OVERTAKEN_MS, () => this.passOvertaken(channel));
      return;
    }
    const fault = faults.get(at);
    const known = toHex(frame);
    if (fault?.kind === 'damage') {
      this.stats.damaged += 1;
      this.relay(channel, damage(frame, 'bodyCrc', this.random));
    } else if (fault?.kind === 'delay' && !isRecord) {
      this.late.push({ channel, frame, after: fault.after, expiresMs: Number.POSITIVE_INFINITY });
    } else if (fault?.kind !== 'lose' || (isRecord && !this.brought.has(known))) {
      if (fault?.kind === 'live') this.relay(channel, encodeBiometric({ packetType: LIVE_RECORD_TYPE, recordIndex: at, unixS: fault.unixS, heartRate: 60 }));
      this.brought.add(known);
      this.relay(channel, frame);
      if (fault?.kind === 'repeat') {
        this.stats.duplicated += 1;
        this.late.push({ channel, frame, after: fault.after, expiresMs: Number.POSITIVE_INFINITY });
      }
    }
    this.passOvertaken(channel);
  }

  private passOvertaken(channel: string): void {
    for (const frame of this.overtaken.splice(0)) {
      this.brought.add(toHex(frame));
      this.relay(channel, frame);
    }
  }

  private relay(channel: string, frame: Uint8Array): void {
    const { plan, random } = this;
    if (random.chance(plan.spontaneousEvent)) this.sendSpontaneous();

    const parts: Uint8Array[] = [];
    if (random.chance(plan.garbage)) {
      this.stats.garbage += 1;
      parts.push(garbage(random));
    }
    const kind = DAMAGE_KINDS.find((k) => random.chance(plan.damage[k]));
    if (kind !== undefined) this.stats.damaged += 1;
    parts.push(kind === undefined ? frame : damage(frame, kind, random));
    if (random.chance(plan.duplicate)) {
      this.stats.duplicated += 1;
      parts.push(frame);
    }
    this.late = this.late.filter((copy) => copy.expiresMs > this.clock.now());
    for (const copy of this.late) {
      copy.after -= 1;
      if (copy.after === 0) {
        if (copy.channel === channel) parts.push(copy.frame);
        else this.pass(copy.channel, [copy.frame]);
      }
    }
    this.late = this.late.filter((copy) => copy.after > 0);
    // Only now, so that it does not come together with its own frame.
    if (random.chance(plan.lateDuplicate)) {
      this.stats.duplicated += 1;
      this.late.push({ channel, frame, after: random.int(1, 6), expiresMs: this.clock.now() + LATE_COPY_LIFE_MS });
    }

    const held = this.held.get(channel) ?? [];
    held.push(...parts);
    if (random.chance(plan.coalesce)) {
      this.stats.coalesced += 1;
      this.held.set(channel, held);
      this.cancelFlush ??= this.clock.schedule(FLUSH_MS, () => this.flush());
    } else {
      this.held.delete(channel);
      this.pass(channel, held);
    }
    if (this.framesLeft !== null) {
      this.framesLeft -= 1;
      if (this.framesLeft <= 0) {
        this.framesLeft = null;
        this.stats.cuts += 1;
        void this.inner.disconnect();
      }
    }
  }

  private flush(): void {
    this.cancelFlush = null;
    const held = [...this.held];
    this.held.clear();
    for (const [channel, parts] of held) this.pass(channel, parts);
  }

  private pass(channel: string, parts: Uint8Array[]): void {
    if (this.random.chance(this.plan.emptyNotification)) {
      this.stats.empty += 1;
      this.notify(channel, new Uint8Array(0));
    }
    for (const piece of split(concat(...parts), this.plan.splitter, this.random)) this.notify(channel, piece);
  }

  private sendSpontaneous(): void {
    this.spontaneous += 1;
    const payload = Uint8Array.of(this.spontaneous & 0xff, (this.spontaneous >> 8) & 0xff);
    this.notify(GATT.eventsFromStrap, encodeEvent({ event: SPONTANEOUS_EVENT, unixS: Math.floor(this.clock.now() / 1000), payload }));
  }

  private notify(channel: string, data: Uint8Array): void {
    this.stats.notifications += 1;
    for (const listener of [...(this.listeners.get(channel) ?? [])]) {
      try {
        listener(data);
      } catch (error) {
        this.listenerErrors.push(error);
      }
    }
  }
}
