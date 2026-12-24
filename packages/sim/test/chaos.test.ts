import { describe, expect, it } from 'vitest';
import type { Transport } from '@openhoop/core';
import { GATT, encodeBiometric, toHex } from '@openhoop/protocol';
import { itemAt } from '@openhoop/protocol/guards';
import { CALM, ChaosTransport, SeededRandom, SimClock } from '../src/testing/index';

const NOW_S = 1_800_000_000;
const frames = Array.from({ length: 12 }, (_, i) => encodeBiometric({ recordIndex: i, unixS: NOW_S + i, heartRate: 60 }));

/** A link that passes on what the test tells it to. */
class Source implements Transport {
  readonly listeners = new Set<(data: Uint8Array) => void>();
  private readonly dropped = new Set<() => void>();

  scan = (): Promise<never[]> => Promise.resolve([]);
  connect = (): Promise<void> => Promise.resolve();
  services = (): Promise<never[]> => Promise.resolve([]);
  read = (): Promise<Uint8Array> => Promise.resolve(new Uint8Array(0));
  write = (): Promise<void> => Promise.resolve();
  bond = (): Promise<'already-bonded'> => Promise.resolve('already-bonded');

  disconnect(): Promise<void> {
    this.listeners.clear();
    for (const callback of this.dropped) callback();
    return Promise.resolve();
  }

  onDisconnect(callback: () => void): () => void {
    this.dropped.add(callback);
    return () => this.dropped.delete(callback);
  }

  subscribe(_service: string, _characteristic: string, onData: (data: Uint8Array) => void): Promise<() => Promise<void>> {
    this.listeners.add(onData);
    return Promise.resolve(() => {
      this.listeners.delete(onData);
      return Promise.resolve();
    });
  }

  send(frame: Uint8Array): void {
    for (const listener of [...this.listeners]) listener(frame);
  }
}

function link(seed = 1): { source: Source; chaos: ChaosTransport } {
  const source = new Source();
  return { source, chaos: new ChaosTransport(source, new SeededRandom(seed), new SimClock(NOW_S * 1000)) };
}

const listen = (chaos: ChaosTransport, into: string[]): Promise<() => Promise<void>> => chaos.subscribe('service', GATT.dataFromStrap, (data) => into.push(toHex(data)));
const [first, second, third] = frames.map(toHex);

describe('the link that spoils frames', () => {
  it('gives each of two listeners every frame once', async () => {
    const { source, chaos } = link();
    const [a, b]: [string[], string[]] = [[], []];
    const [stopA, stopB] = await Promise.all([listen(chaos, a), listen(chaos, b)]);
    source.send(itemAt(frames, 0));
    await stopA();
    source.send(itemAt(frames, 1));
    expect({ a, b }).toEqual({ a: [first], b: [first, second] });
    expect(source.listeners.size).toBe(1);
    await stopB();
    expect(source.listeners.size).toBe(0);
  });

  it('listens again after the link was lost, and a late goodbye of an old listener changes nothing', async () => {
    const { source, chaos } = link();
    const [a, b]: [string[], string[]] = [[], []];
    const stopA = await listen(chaos, a);
    await source.disconnect();
    await listen(chaos, b);
    await stopA();
    source.send(itemAt(frames, 2));
    expect({ a, b }).toEqual({ a: [], b: [third] });
  });

  it('never sends a late copy together with its own frame, but one to six frames later', async () => {
    const distances = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const { source, chaos } = link(seed);
      const got: string[] = [];
      await listen(chaos, got);
      chaos.use({ ...CALM, lateDuplicate: 1 });
      source.send(itemAt(frames, 0));
      expect(got).toEqual([first]);
      chaos.use(CALM);
      for (const [i, frame] of frames.slice(1).entries()) {
        source.send(frame);
        if (got.at(-1)?.endsWith(first ?? '') === true) distances.add(i + 1);
      }
    }
    expect([...distances].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
