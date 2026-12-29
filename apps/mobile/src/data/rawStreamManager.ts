import type { LiveImuSecond, LiveOpticalSecond, Session, StreamKind } from '@openhoop/core';
import { RawStreamError, StreamCollector, isLiveSignal, startBandRecording, stopBandRecording, switchStreams } from '@openhoop/core/raw-streams';
import { Command } from '@openhoop/protocol';
import type { Packet } from '@openhoop/protocol';

import { EMPTY_IMU_TAIL, IDLE_RAW_LIVE, appendImuTail, opticalChannels } from './rawLive';
import type { RawLiveState } from './rawLive';
import { FailSafe, STREAM_CAPS_MS, StreamOwners, onBackground, parseFlags, planReconcile, serializeFlags } from './rawStreamPolicy';
import type { StreamOwner } from './rawStreamPolicy';

export const DEV_STREAM_SECONDS = 600;
export const BAND_RECORDING_MS = 10_800_000;
const WALKING_CHECK_MS = 1_000;
const WALKING_RETRY_MS = 5_000;
const WALKING_LONGEST_RETRY_MS = 60_000;

const KINDS: readonly StreamKind[] = ['imu', 'optical'];

export class StreamBusyError extends Error {
  constructor() {
    super('an ECG reading or a sync is running');
    this.name = 'StreamBusyError';
  }
}

export interface StreamConnection {
  session: Session;
  deviceId: number;
}

export interface StreamHost {
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  current(): StreamConnection | null;
  connect(): Promise<StreamConnection>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  busy(): { ecg: boolean; syncing: boolean };
  /** Runs inside the exclusive queue, after the streams were switched. */
  matchLinkSpeed(): Promise<void>;
  storeImu(deviceId: number, second: LiveImuSecond): void;
  publish(state: RawLiveState): void;
  report(error: unknown): void;
  now(): number;
}

export function streamFlagsKey(deviceId: number): string {
  return `raw.cleanup.${deviceId}`;
}

function keepLast<T>(list: readonly T[], item: T, limit: number): T[] {
  const next = [...list, item];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** A session the band already runs can be seconds from its end, so it is stopped and started again. */
async function startFreshRecording(session: Session): Promise<void> {
  if (!(await startBandRecording(session, BAND_RECORDING_MS)).alreadyRunning) return;
  await stopBandRecording(session);
  if ((await startBandRecording(session, BAND_RECORDING_MS)).alreadyRunning) throw new RawStreamError(Command.START_RAW_DATA);
}

export class RawStreamManager {
  private readonly owners = new StreamOwners();
  private readonly failSafe = new FailSafe();
  private readonly mayBeOn = new Set<StreamKind>();
  private readonly confirmed = new Set<StreamKind>();
  private bandWanted = false;
  private bandConfirmed = false;
  private bandMayBeOn = false;
  private collector: { session: Session; collector: StreamCollector } | null = null;
  private devImu: LiveImuSecond[] = [];
  private walkingListener: ((second: LiveImuSecond) => void) | null = null;
  private devOptical: LiveOpticalSecond[] = [];
  private state: RawLiveState = IDLE_RAW_LIVE;

  constructor(private readonly host: StreamHost) {}

  live(): RawLiveState {
    return this.state;
  }

  imuSeconds(): readonly LiveImuSecond[] {
    return this.devImu;
  }

  /**
   * Hands live motion to the Walking screen; nothing is stored. Asks again when the band is busy, refuses or goes quiet.
   * `prepare` runs before every request.
   */
  watchWalking(listener: (second: LiveImuSecond) => void, prepare: () => Promise<void> = async () => undefined): () => void {
    const beganAt = this.host.now();
    let quietSince = beganAt;
    let pauseMs = WALKING_RETRY_MS;
    let asking = false;
    let told = false;
    const receive = (second: LiveImuSecond): void => {
      quietSince = this.host.now();
      pauseMs = WALKING_RETRY_MS;
      listener(second);
    };
    const report = (error: unknown): void => {
      if (told || error instanceof StreamBusyError) return;
      told = true;
      this.host.report(error);
    };
    const ask = async (): Promise<void> => {
      asking = true;
      try {
        await prepare();
        if (this.walkingListener !== receive) return;
        // Only claim and start. A stream another owner already holds is left as it is, so a refusal here never drops that owner.
        await this.start('walking', ['imu'], report);
      } catch (error) {
        report(error);
      } finally {
        quietSince = this.host.now();
        asking = false;
      }
    };
    this.walkingListener = receive;
    void ask();
    const timer = setInterval(() => {
      const now = this.host.now();
      if (asking || now - quietSince < pauseMs || now - beganAt >= STREAM_CAPS_MS.walking) return;
      pauseMs = Math.min(pauseMs * 2, WALKING_LONGEST_RETRY_MS);
      void ask();
    }, WALKING_CHECK_MS);
    return () => {
      clearInterval(timer);
      if (this.walkingListener !== receive) return;
      this.walkingListener = null;
      void this.stop('walking');
    };
  }

  opticalSeconds(): readonly LiveOpticalSecond[] {
    return this.devOptical;
  }

  active(): StreamKind[] {
    return this.owners.active();
  }

  hasOwner(owner: StreamOwner): boolean {
    return this.owners.has(owner);
  }

  bandRequested(): boolean {
    return this.bandWanted;
  }

  async start(owner: StreamOwner, kinds: readonly StreamKind[], report: (error: unknown) => void = this.host.report): Promise<boolean> {
    const busy = this.host.busy();
    if (busy.ecg || (owner !== 'workout' && busy.syncing)) {
      report(new StreamBusyError());
      return false;
    }
    const newly = this.owners.claim(owner, kinds, this.host.now());
    if (owner === 'developer') {
      if (newly.includes('imu')) this.devImu = [];
      if (newly.includes('optical')) this.devOptical = [];
    }
    this.publishOwners();
    try {
      await this.queue(report);
    } catch (error) {
      this.owners.releaseKinds(owner, newly);
      this.publishOwners();
      report(error);
      return false;
    }
    return kinds.every((kind) => this.confirmed.has(kind) && this.owners.kindsOf(owner).includes(kind));
  }

  async stop(owner: StreamOwner, kinds?: readonly StreamKind[]): Promise<void> {
    if (kinds === undefined) {
      this.clearLive(this.owners.release(owner));
    } else {
      const before = this.owners.active();
      this.owners.releaseKinds(owner, kinds);
      const after = this.owners.active();
      this.clearLive(before.filter((kind) => !after.includes(kind)));
    }
    await this.settle();
  }

  async setBandRecording(on: boolean): Promise<boolean> {
    this.bandWanted = on;
    if (!on) this.bandConfirmed = false;
    await this.settle();
    if (on && !this.bandConfirmed) {
      this.bandWanted = false;
      if (this.bandMayBeOn) await this.settle();
      return false;
    }
    return on ? true : !this.bandMayBeOn;
  }

  async reassert(owner: StreamOwner, report: (error: unknown) => void = this.host.report): Promise<boolean> {
    const kinds = this.owners.kindsOf(owner);
    if (kinds.length === 0) return false;
    for (const kind of kinds) this.confirmed.delete(kind);
    try {
      await this.queue(report);
    } catch {
      return false;
    }
    return kinds.every((kind) => this.confirmed.has(kind));
  }

  async background(): Promise<void> {
    this.clearLive(onBackground(this.owners));
    await this.settle();
  }

  async releaseAll(): Promise<void> {
    this.walkingListener = null;
    this.owners.releaseAll();
    this.bandWanted = false;
    this.bandConfirmed = false;
    this.clearLive(KINDS);
    await this.settle();
  }

  async checkCaps(): Promise<void> {
    for (const owner of this.owners.expired(this.host.now())) await this.stop(owner);
  }

  async attach(conn: StreamConnection): Promise<void> {
    this.confirmed.clear();
    const flags = parseFlags(await this.host.getSetting(streamFlagsKey(conn.deviceId)));
    for (const kind of KINDS) if (flags[kind]) this.mayBeOn.add(kind);
    if (flags.band) this.bandMayBeOn = true;
    this.collect(conn);
    await this.reconcileWith(conn);
  }

  detach(): void {
    this.collector?.collector.close();
    this.collector = null;
  }

  onPacket(session: Session, packet: Packet): void {
    if (!isLiveSignal(packet) || packet.kind !== 'record') return;
    const kind: StreamKind = packet.layout === 21 ? 'imu' : 'optical';
    const busy = this.host.busy();
    if (!this.failSafe.shouldStop(this.host.now(), { owned: this.owners.active().includes(kind), ecg: busy.ecg, syncing: busy.syncing })) return;
    this.mayBeOn.add(kind);
    const conn = this.host.current();
    if (conn === null || conn.session !== session) return;
    void this.queue().catch(() => undefined);
  }

  private async settle(): Promise<void> {
    try {
      await this.queue();
    } catch (error) {
      this.host.report(error);
    }
  }

  private queue(report: (error: unknown) => void = this.host.report): Promise<void> {
    return this.host.exclusive(async () => {
      let conn = this.host.current();
      if (conn === null || !conn.session.isConnected) {
        if (this.owners.active().length === 0 && !this.bandWanted) return;
        conn = await this.host.connect();
      }
      await this.reconcileWith(conn, report);
      await this.host.matchLinkSpeed();
    });
  }

  private plan(): ReturnType<typeof planReconcile> {
    return planReconcile({
      target: this.owners.active(),
      confirmed: [...this.confirmed],
      mayBeOn: [...this.mayBeOn],
      bandWanted: this.bandWanted,
      bandConfirmed: this.bandConfirmed,
      bandMayBeOn: this.bandMayBeOn,
    });
  }

  private async reconcileWith(conn: StreamConnection, report: (error: unknown) => void = this.host.report): Promise<void> {
    const session = conn.session;
    for (const kind of this.plan().off) {
      if (!session.isConnected) break;
      this.failSafe.noteStop(this.host.now());
      try {
        await switchStreams(session, [kind], false);
        this.markOff(kind);
      } catch (error) {
        if (!(error instanceof RawStreamError)) break;
        this.markOff(kind);
      }
    }
    if (this.plan().stopBand && session.isConnected) {
      try {
        await stopBandRecording(session);
        this.bandMayBeOn = false;
      } catch (error) {
        if (error instanceof RawStreamError) this.bandMayBeOn = false;
      }
    }
    for (const kind of this.plan().on) {
      if (!session.isConnected) break;
      this.mayBeOn.add(kind);
      await this.saveFlags(conn.deviceId);
      try {
        await switchStreams(session, [kind], true);
        this.confirmed.add(kind);
      } catch (error) {
        if (!(error instanceof RawStreamError)) break;
        this.owners.dropKind(kind);
        this.mayBeOn.delete(kind);
        this.clearLive([kind]);
        report(error);
      }
    }
    if (this.plan().startBand && session.isConnected) {
      this.bandMayBeOn = true;
      await this.saveFlags(conn.deviceId);
      try {
        await startFreshRecording(session);
        this.bandConfirmed = true;
      } catch (error) {
        if (error instanceof RawStreamError) {
          this.bandWanted = false;
          this.bandMayBeOn = false;
          this.host.report(error);
        }
      }
    }
    await this.saveFlags(conn.deviceId);
    this.publishOwners();
  }

  private markOff(kind: StreamKind): void {
    this.mayBeOn.delete(kind);
    this.confirmed.delete(kind);
  }

  private async saveFlags(deviceId: number): Promise<void> {
    await this.host.setSetting(streamFlagsKey(deviceId), serializeFlags({ imu: this.mayBeOn.has('imu'), optical: this.mayBeOn.has('optical'), band: this.bandMayBeOn }));
  }

  private collect(conn: StreamConnection): void {
    if (this.collector?.session === conn.session) return;
    this.detach();
    const collector = new StreamCollector(conn.session);
    collector.onImu((second) => this.takeImu(conn, collector, second));
    collector.onOptical((second) => this.takeOptical(collector, second));
    this.collector = { session: conn.session, collector };
  }

  private takeImu(conn: StreamConnection, collector: StreamCollector, second: LiveImuSecond): void {
    if (!this.owners.active().includes('imu')) return;
    if (this.owners.has('developer')) this.devImu = keepLast(this.devImu, second, DEV_STREAM_SECONDS);
    if (this.owners.kindsOf('workout').includes('imu')) this.host.storeImu(conn.deviceId, second);
    if (this.owners.has('walking')) this.walkingListener?.(second);
    const previous = this.state.imu;
    this.update({ imu: { rateHz: collector.measuredRate('imu'), seconds: (previous?.seconds ?? 0) + 1, tail: appendImuTail(previous?.tail ?? EMPTY_IMU_TAIL, second) } });
  }

  private takeOptical(collector: StreamCollector, second: LiveOpticalSecond): void {
    if (!this.owners.active().includes('optical')) return;
    if (this.owners.has('developer')) this.devOptical = keepLast(this.devOptical, second, DEV_STREAM_SECONDS);
    const previous = this.state.optical;
    this.update({ optical: { rateHz: collector.measuredRate('optical'), seconds: (previous?.seconds ?? 0) + 1, channels: opticalChannels(previous?.channels ?? [], second) } });
  }

  private clearLive(kinds: readonly StreamKind[]): void {
    this.update({
      owners: { developer: this.owners.kindsOf('developer'), workout: this.owners.kindsOf('workout') },
      imu: kinds.includes('imu') ? null : this.state.imu,
      optical: kinds.includes('optical') ? null : this.state.optical,
    });
  }

  private publishOwners(): void {
    this.update({ owners: { developer: this.owners.kindsOf('developer'), workout: this.owners.kindsOf('workout') } });
  }

  private update(change: Partial<RawLiveState>): void {
    this.state = { ...this.state, ...change };
    this.host.publish(this.state);
  }
}
