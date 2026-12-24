import type { BondResult, DiscoveredDevice, GattService, Transport } from '@openhoop/core';
import { GATT, fromHex, toHex } from '@openhoop/protocol';

const CHANNELS = { cmd: GATT.cmdFromStrap, event: GATT.eventsFromStrap, data: GATT.dataFromStrap } as const;
export type TapeChannel = keyof typeof CHANNELS;

export type TapeEntry =
  | { kind: 'tx'; data: Uint8Array }
  /** A command whose write failed. */
  | { kind: 'fail'; data: Uint8Array }
  | { kind: 'rx'; channel: TapeChannel; data: Uint8Array }
  | { kind: 'drop' };

export class TapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TapeError';
  }
}

function channelOf(characteristic: string): TapeChannel | null {
  if (characteristic === CHANNELS.cmd) return 'cmd';
  if (characteristic === CHANNELS.event) return 'event';
  return characteristic === CHANNELS.data ? 'data' : null;
}

/** One line per notification, command or lost link, so a recording can be read, cut and kept as text. */
export function tapeToText(tape: readonly TapeEntry[]): string {
  return tape.map((e) => (e.kind === 'drop' ? 'drop' : e.kind !== 'rx' ? `${e.kind} ${toHex(e.data)}` : `rx ${e.channel} ${toHex(e.data)}`)).join('\n');
}

export function tapeFromText(text: string): TapeEntry[] {
  const out: TapeEntry[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.trim() === '') return;
    if (line === 'drop') {
      out.push({ kind: 'drop' });
      return;
    }
    const match = /^(?:tx|(fail)|rx (cmd|event|data)) ((?:[0-9a-f]{2})*)$/.exec(line);
    if (match === null) throw new TapeError(`line ${i + 1} is not a tape line`);
    const channel = match[2];
    const data = fromHex(match[3] ?? '');
    if (channel === 'cmd' || channel === 'event' || channel === 'data') out.push({ kind: 'rx', channel, data });
    else out.push({ kind: match[1] === 'fail' ? 'fail' : 'tx', data });
  });
  return out;
}

/** Passes everything through and writes down what went over the link. */
export function recordTape(inner: Transport, tape: TapeEntry[]): Transport {
  inner.onDisconnect(() => tape.push({ kind: 'drop' }));
  return {
    scan: (timeoutMs) => inner.scan(timeoutMs),
    connect: (id) => inner.connect(id),
    disconnect: () => inner.disconnect(),
    services: () => inner.services(),
    read: (service, characteristic) => inner.read(service, characteristic),
    bond: () => inner.bond(),
    onDisconnect: (callback) => inner.onDisconnect(callback),
    write: async (service, characteristic, data) => {
      const entry: TapeEntry = { kind: 'tx', data: data.slice() };
      tape.push(entry);
      try {
        await inner.write(service, characteristic, data);
      } catch (error) {
        tape[tape.indexOf(entry)] = { kind: 'fail', data: entry.data };
        throw error;
      }
    },
    subscribe: (service, characteristic, onData) => {
      const channel = channelOf(characteristic);
      return inner.subscribe(service, characteristic, (data) => {
        if (channel !== null) tape.push({ kind: 'rx', channel, data: data.slice() });
        onData(data);
      });
    },
  };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Plays a recording back: each command must be the one that was recorded, and brings what the band sent after it. */
export class TapeTransport implements Transport {
  private at = 0;
  private connected = false;
  private readonly listeners = new Map<string, (data: Uint8Array) => void>();
  private readonly disconnectCallbacks = new Set<() => void>();

  constructor(
    private readonly tape: readonly TapeEntry[],
    private readonly touch: () => void = () => undefined,
  ) {}

  get finished(): boolean {
    return this.at >= this.tape.length;
  }

  async scan(_timeoutMs: number): Promise<DiscoveredDevice[]> {
    return [{ id: 'tape', name: 'WHOOP TAPE', rssi: null }];
  }

  async connect(_id: string): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    if (!this.connected) return;
    if (this.tape[this.at]?.kind === 'drop') this.at += 1;
    this.drop();
  }

  async services(): Promise<GattService[]> {
    return [];
  }

  async read(_service: string, characteristic: string): Promise<Uint8Array> {
    throw new TapeError(`a tape holds no reads (${characteristic})`);
  }

  async bond(): Promise<BondResult> {
    return 'already-bonded';
  }

  onDisconnect(callback: () => void): () => void {
    this.disconnectCallbacks.add(callback);
    return () => {
      this.disconnectCallbacks.delete(callback);
    };
  }

  async subscribe(_service: string, characteristic: string, onData: (data: Uint8Array) => void): Promise<() => Promise<void>> {
    this.listeners.set(characteristic, onData);
    return async () => {
      this.listeners.delete(characteristic);
    };
  }

  async write(_service: string, _characteristic: string, data: Uint8Array): Promise<void> {
    const entry = this.tape[this.at];
    if (!this.connected && entry?.kind !== 'fail') throw new TapeError('not connected');
    if (entry?.kind !== 'tx' && entry?.kind !== 'fail') throw new TapeError(`entry ${this.at} is ${entry?.kind ?? 'the end of the tape'}, but a command was sent`);
    if (!sameBytes(entry.data, data)) throw new TapeError(`command ${toHex(data)} is not the recorded ${toHex(entry.data)}`);
    this.at += 1;
    this.touch();
    queueMicrotask(() => this.play());
    if (entry.kind === 'fail') throw new TapeError(`command ${toHex(data)} failed in the recording`);
  }

  private play(): void {
    for (;;) {
      const entry = this.tape[this.at];
      if (entry === undefined || entry.kind === 'tx' || entry.kind === 'fail' || !this.connected) return;
      this.at += 1;
      this.touch();
      if (entry.kind === 'rx') this.listeners.get(CHANNELS[entry.channel])?.(entry.data);
      else this.drop();
    }
  }

  private drop(): void {
    this.connected = false;
    this.listeners.clear();
    for (const callback of [...this.disconnectCallbacks]) callback();
  }
}
