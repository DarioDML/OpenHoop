import { describe, expect, it } from 'vitest';
import { RECORD_LENGTHS, Reassembler, concat, decodeFrame, decodeValidatedFrame, encodeUnknownRecord, parseHeartRateMeasurement, toHex, wrapFrame } from '@openhoop/protocol';
import { eventRowFromPacket, sampleFromPacket, signalsFromPacket } from '@openhoop/core';
import { DAMAGE_KINDS, SPLITTERS, SeededRandom, buildScenario, damage, garbage, scenarioFrames, split } from '../src/testing/index';
import { forEachSeed, fuzzSeeds, fuzzTimeout } from './fuzz';

const FILE = 'packages/sim/test/reassemblyFuzz.test.ts';
const MAX_FRAME = 4_096;
const FLUSH = new Uint8Array(MAX_FRAME + 8);

const scenarioFramesPool: Uint8Array[] = [];
for (const frame of scenarioFrames({ ...buildScenario('bandOffGap', 3), nowS: buildScenario('bandOffGap', 3).startS + 4_000 }, 10)) scenarioFramesPool.push(frame);

function randomFrame(random: SeededRandom): Uint8Array {
  if (random.chance(0.2)) return wrapFrame(random.bytes(random.int(1, 1_500)));
  return scenarioFramesPool[random.int(0, scenarioFramesPool.length - 1)] ?? wrapFrame(Uint8Array.of(1));
}

function hexes(frames: readonly Uint8Array[]): string[] {
  return frames.map(toHex);
}

function run(reassembler: Reassembler, pieces: readonly Uint8Array[]): Uint8Array[] {
  return pieces.flatMap((piece) => reassembler.feed(piece));
}

describe('frame reassembly under damage', () => {
  it('returns every intact frame, in order, and nothing else', async () => {
    await forEachSeed('returns every intact frame', FILE, fuzzSeeds(400), (seed) => {
      const random = new SeededRandom(seed);
      const intact: Uint8Array[] = [];
      const stream: Uint8Array[] = [];
      for (let i = random.int(3, 30); i > 0; i--) {
        if (random.chance(0.15)) stream.push(garbage(random));
        const frame = randomFrame(random);
        if (random.chance(0.25)) {
          stream.push(damage(frame, random.pick(DAMAGE_KINDS), random));
        } else {
          intact.push(frame);
          stream.push(frame);
          if (random.chance(0.1)) {
            intact.push(frame);
            stream.push(frame);
          }
        }
      }
      const bytes = concat(...stream);
      const reassembler = new Reassembler();
      const out = run(reassembler, split(bytes, random.pick(SPLITTERS), random));
      // Zeros after the last frame settle a claimed length that would otherwise wait for more.
      out.push(...reassembler.feed(FLUSH));
      expect(hexes(out)).toEqual(hexes(intact));
      const passed = intact.reduce((sum, f) => sum + f.length, 0);
      expect(reassembler.discardedBytes).toBe(bytes.length + FLUSH.length - passed);
    });
  }, fuzzTimeout(60_000));

  it('gives the same frames however the notifications are cut', async () => {
    await forEachSeed('gives the same frames however', FILE, fuzzSeeds(60), (seed) => {
      const random = new SeededRandom(seed);
      const bytes = concat(...Array.from({ length: random.int(2, 12) }, () => (random.chance(0.2) ? garbage(random) : randomFrame(random))), FLUSH);
      const whole = hexes(new Reassembler().feed(bytes));
      for (const how of SPLITTERS) expect(hexes(run(new Reassembler(), split(bytes, how, random)))).toEqual(whole);
    });
  }, fuzzTimeout(60_000));

  it('delivers an intact frame as soon as its last byte arrives when only the header of the one before is damaged', async () => {
    await forEachSeed('delivers an intact frame as soon', FILE, fuzzSeeds(200), (seed) => {
      const random = new SeededRandom(seed);
      const broken = damage(randomFrame(random), random.pick(['length', 'headerCrc'] as const), random);
      const next = randomFrame(random);
      expect(hexes(run(new Reassembler(), split(concat(broken, next), random.pick(SPLITTERS), random)))).toEqual([toHex(next)]);
    });
  }, fuzzTimeout(60_000));

  it('keeps no more than one frame of unfinished bytes', async () => {
    await forEachSeed('keeps no more than one frame', FILE, fuzzSeeds(20), (seed) => {
      const random = new SeededRandom(seed);
      const reassembler = new Reassembler();
      let fed = 0;
      let passed = 0;
      for (let i = 0; i < 400; i++) {
        const piece = random.chance(0.1) ? new Uint8Array(0) : garbage(random, 600);
        fed += piece.length;
        for (const frame of reassembler.feed(piece)) passed += frame.length;
        expect(fed - passed - reassembler.discardedBytes).toBeLessThanOrEqual(MAX_FRAME);
      }
    });
  }, fuzzTimeout(60_000));
});

function assertNumbers(value: unknown, path: string): void {
  if (typeof value === 'number' && Number.isNaN(value)) throw new Error(`${path} is NaN`);
  if (value instanceof Uint8Array || value === null || typeof value !== 'object') return;
  for (const [key, inner] of Object.entries(value)) assertNumbers(inner, `${path}.${key}`);
}

const PACKET_TYPES = [35, 36, 40, 43, 47, 48, 49, 50, 54] as const;
const OTHER_LENGTH = 64;

describe('decoder on valid frames with invented content', () => {
  it('never throws, whatever a frame with good checksums holds', async () => {
    await forEachSeed('never throws', FILE, fuzzSeeds(3_000), (seed) => {
      const random = new SeededRandom(seed);
      const body = random.bytes(random.chance(0.3) ? random.int(1, 24) : random.int(1, 400));
      body[0] = random.chance(0.9) ? random.pick(PACKET_TYPES) : body[0] ?? 0;
      const frame = wrapFrame(body);
      const packet = decodeFrame(frame);
      expect(decodeValidatedFrame(frame)).toEqual(packet);
      sampleFromPacket(1, packet);
      signalsFromPacket(1, packet);
      if (packet.kind === 'event') eventRowFromPacket(1, packet);
    });
  }, fuzzTimeout(60_000));

  it('reads records of every length and layout without throwing', async () => {
    await forEachSeed('reads records of every', FILE, fuzzSeeds(600), (seed) => {
      const random = new SeededRandom(seed);
      const layout = random.int(14, 28);
      const length = random.chance(0.9) ? (RECORD_LENGTHS.get(layout) ?? OTHER_LENGTH) : OTHER_LENGTH;
      const shell = encodeUnknownRecord({ layout, recordIndex: random.u32(), unixS: random.u32(), length });
      const body = shell.slice(8, shell.length - 4);
      body.set(random.bytes(body.length - 13), 13);
      const packet = decodeFrame(wrapFrame(body));
      expect(packet.kind).toBe('record');
      signalsFromPacket(1, packet);
    });
  }, fuzzTimeout(60_000));

  it('reads a heart rate notification of any length and flags', async () => {
    await forEachSeed('reads a heart rate notification', FILE, fuzzSeeds(1_000), (seed) => {
      const random = new SeededRandom(seed);
      const reading = parseHeartRateMeasurement(random.bytes(random.int(0, 24)));
      assertNumbers(reading, 'reading');
      expect(reading.heartRate).toBeGreaterThanOrEqual(0);
      expect(reading.rrMs.every((rr) => rr >= 0 && rr <= 0xffff)).toBe(true);
    });
  }, fuzzTimeout(60_000));
});
