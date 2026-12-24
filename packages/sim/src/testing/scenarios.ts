import { encodeEvent } from '@openhoop/protocol';
import type { SimSecond } from '../physiology';
import { DEFAULT_TIMELINE, HistoryRing } from '../ring';
import type { Timeline } from '../ring';
import { SimBand } from '../simBand';
import type { SimOptions } from '../simBand';
import { SeededRandom } from './random';

export const SCENARIO_NAMES = ['fullNight', 'fragmentedNight', 'strainSession', 'bandOffGap', 'bulkCatchUp'] as const;
export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export interface Span {
  from: number;
  to: number;
}

export interface Scenario {
  name: ScenarioName;
  seed: number;
  startS: number;
  nowS: number;
  timeline: Timeline;
  wakeWindows: readonly Span[];
  workout: Span | null;
  bandOff: Span | null;
}

const TZ_S = 3_600;
const DAY_S = 86_400;
const HOUR_S = 3_600;
const MINUTE_S = 60;
const FIRST_MIDNIGHT = Date.UTC(2027, 0, 12) / 1000 - TZ_S;
const WRIST_ON = 9;
const WRIST_OFF = 10;
const WHOLE_FRAME_MTU = 4_099;

function local(day: number, hours: number): number {
  return FIRST_MIDNIGHT + day * DAY_S + Math.round(hours * HOUR_S);
}

function within(span: Span, unixS: number): boolean {
  return unixS >= span.from && unixS < span.to;
}

function awake(second: SimSecond, unixS: number): SimSecond {
  const wobble = unixS % 7;
  return { ...second, heartRate: 68 + wobble, rrMs: [], bandState: 'WAKE', dynamicAccelG: 0.2 + wobble / 50, spo2Byte82: 0 };
}

function wakeWindows(random: SeededRandom): Span[] {
  const count = random.int(3, 5);
  const slotH = 5 / count;
  return Array.from({ length: count }, (_, k) => {
    const from = local(1, 0.75 + k * slotH) + random.int(0, 20 * MINUTE_S);
    return { from, to: from + random.int(8, 25) * MINUTE_S };
  });
}

function training(second: SimSecond, span: Span, unixS: number): SimSecond {
  const into = unixS - span.from;
  const ramp = Math.min(1, into / 300, (span.to - unixS) / 180);
  const hard = Math.floor(into / 180) % 2 === 1;
  const target = (hard ? 176 : 146) + (unixS % 5);
  const heartRate = Math.round(second.heartRate + (target - second.heartRate) * Math.max(0, ramp));
  return { ...second, heartRate, rrMs: [], bandState: 'WAKE', dynamicAccelG: (hard ? 1.1 : 0.75) + (unixS % 11) / 100, spo2Byte82: 0, hrQuality: 170 + (unixS % 30) };
}

function overlay(change: (second: SimSecond, unixS: number) => SimSecond | null, extra: (unixS: number) => Uint8Array[] = () => []): Timeline {
  return {
    second: (seed, unixS) => {
      const base = DEFAULT_TIMELINE.second(seed, unixS);
      return base === null ? null : change(base, unixS);
    },
    frames: (unixS) => [...DEFAULT_TIMELINE.frames(unixS), ...extra(unixS)],
  };
}

/** An invented stretch of wear. The same name and seed always give the same bytes. */
export function buildScenario(name: ScenarioName, seed: number): Scenario {
  const random = new SeededRandom(seed).fork(SCENARIO_NAMES.indexOf(name) + 1);
  const base = { name, seed, timeline: DEFAULT_TIMELINE, wakeWindows: [], workout: null, bandOff: null };
  switch (name) {
    case 'fullNight':
      return { ...base, startS: local(0, 21), nowS: local(1, 9) };
    case 'fragmentedNight': {
      const windows = wakeWindows(random);
      const timeline = overlay((second, unixS) => (windows.some((w) => within(w, unixS)) ? awake(second, unixS) : second));
      return { ...base, startS: local(0, 21), nowS: local(1, 9), timeline, wakeWindows: windows };
    }
    case 'strainSession': {
      const from = local(0, 16) + random.int(0, 30 * MINUTE_S);
      const workout = { from, to: from + random.int(60, 90) * MINUTE_S };
      const timeline = overlay((second, unixS) => (within(workout, unixS) ? training(second, workout, unixS) : second));
      return { ...base, startS: local(0, 6), nowS: local(0, 21), timeline, workout };
    }
    case 'bandOffGap': {
      const from = local(0, 12) + random.int(0, HOUR_S);
      const bandOff = { from, to: from + random.int(90, 150) * MINUTE_S };
      const timeline = overlay(
        (second, unixS) => (within(bandOff, unixS) ? null : second),
        (unixS) => {
          if (unixS === bandOff.from) return [encodeEvent({ event: WRIST_OFF, unixS })];
          return unixS === bandOff.to ? [encodeEvent({ event: WRIST_ON, unixS })] : [];
        },
      );
      return { ...base, startS: local(0, 10), nowS: local(0, 18), timeline, bandOff };
    }
    case 'bulkCatchUp':
      return { ...base, startS: local(0, 6), nowS: local(2, 8) };
  }
}

/** Every history frame of the scenario in band order, chunk markers included. */
export function* scenarioFrames(scenario: Scenario, pagesPerChunk = 40): Generator<Uint8Array> {
  const ring = new HistoryRing(scenario.seed, scenario.startS, scenario.timeline);
  const pages = ring.writeAbs(scenario.nowS);
  for (let from = 0; from < pages; from += pagesPerChunk) yield* ring.chunkFrames(from, Math.min(pages, from + pagesPerChunk));
}

/** A band holding the scenario as unread history. It sends each frame in one notification; ChaosTransport cuts them up. */
export function scenarioBand(scenario: Scenario, now: () => number, overrides: Partial<SimOptions> = {}): SimBand {
  const seconds = scenario.nowS - scenario.startS + 1;
  return new SimBand({
    seed: scenario.seed,
    now,
    historyDays: (seconds + 0.5) / DAY_S,
    mtu: WHOLE_FRAME_MTU,
    wireLogCap: 0,
    timeline: scenario.timeline,
    ...overrides,
  });
}
