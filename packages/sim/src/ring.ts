import { encodeBatteryEvent, encodeBiometric, encodeConsole, encodeMetadata } from '@openhoop/protocol';
import { simulateSecond } from './physiology';
import type { SimSecond } from './physiology';

export const PAGE_RECORDS = 14;
export const DEFAULT_PAGES_PER_CHUNK = 40;
export const RING_PAGES = 131072;
const EVENT_PERIOD_S = 1800;

export function batteryPercentAt(bandS: number): number {
  const phase = (bandS / 3600) % 72;
  return Math.round(25 + 70 * (1 - phase / 72));
}

export function hasEventsAt(unixS: number): boolean {
  return unixS % EVENT_PERIOD_S === 0;
}

export function eventFrames(unixS: number): Uint8Array[] {
  const soc = batteryPercentAt(unixS);
  return [
    encodeBatteryEvent({ unixS, socPercent: soc, millivolts: Math.round(3300 + soc * 9) }),
    encodeConsole({ consoleSequence: (unixS / EVENT_PERIOD_S) & 0xff, unixS, text: `sync ok batt=${soc}` }),
  ];
}

/** What the band has to say about each second; null means it recorded nothing. */
export interface Timeline {
  second: (seed: number, unixS: number) => SimSecond | null;
  frames: (unixS: number) => Uint8Array[];
}

export const DEFAULT_TIMELINE: Timeline = {
  second: simulateSecond,
  frames: (unixS) => (hasEventsAt(unixS) ? eventFrames(unixS) : []),
};

/** Records from `firstRec` on, one a second, of which the first is from `startS`. */
interface ClockRun {
  firstRec: number;
  startS: number;
}

export class HistoryRing {
  trimAbs = 0;
  private run: ClockRun;
  private readonly earlierRuns: ClockRun[] = [];

  constructor(
    readonly seed: number,
    readonly startS: number,
    readonly timeline: Timeline = DEFAULT_TIMELINE,
  ) {
    this.run = { firstRec: 0, startS };
  }

  get clockWasSet(): boolean {
    return this.earlierRuns.length > 0;
  }

  /** Records that are stored keep the time they were stored with, as on a real band; only new ones get the new time. */
  setClock(fromS: number, toS: number): void {
    this.earlierRuns.push(this.run);
    this.run = { firstRec: this.recordsAt(fromS), startS: Math.floor(toS) + 1 };
  }

  private recordsAt(bandNowS: number): number {
    return this.run.firstRec + Math.max(0, Math.floor(bandNowS) - this.run.startS + 1);
  }

  private timeOf(rec: number): number {
    const run = rec >= this.run.firstRec ? this.run : (this.earlierRuns.findLast((earlier) => rec >= earlier.firstRec) ?? this.run);
    return run.startS + rec - run.firstRec;
  }

  writeAbs(bandNowS: number): number {
    return Math.floor(this.recordsAt(bandNowS) / PAGE_RECORDS);
  }

  oldestAbs(bandNowS: number): number {
    return Math.max(0, this.writeAbs(bandNowS) - RING_PAGES);
  }

  clampTrim(bandNowS: number): number {
    this.trimAbs = Math.min(Math.max(this.trimAbs, this.oldestAbs(bandNowS)), this.writeAbs(bandNowS));
    return this.trimAbs;
  }

  timeOfPage(abs: number): number {
    return this.timeOf(abs * PAGE_RECORDS);
  }

  token(abs: number): Uint8Array {
    const out = new Uint8Array(8);
    const view = new DataView(out.buffer);
    view.setUint32(0, abs % RING_PAGES, true);
    view.setUint32(4, Math.floor(abs / RING_PAGES), true);
    return out;
  }

  chunkFrames(fromAbs: number, toAbs: number): Uint8Array[] {
    const first = fromAbs * PAGE_RECORDS;
    const last = toAbs * PAGE_RECORDS - 1;
    const frames: Uint8Array[] = [];
    frames.push(encodeMetadata({ meta: 'HISTORY_START', unixS: this.timeOf(first) }));
    for (let rec = first; rec <= last; rec++) {
      const unixS = this.timeOf(rec);
      const s = this.timeline.second(this.seed, unixS);
      if (s !== null) {
        frames.push(
          encodeBiometric({
            recordIndex: rec,
            unixS,
            heartRate: s.heartRate,
            rrMs: s.rrMs,
            stepCounter: s.stepCounter,
            dynamicAccelG: s.dynamicAccelG,
            skinTempC: s.skinTempC,
            tempAux1C: s.auxTempC,
            hrQuality: s.hrQuality,
            spo2Byte82: s.spo2Byte82,
            bandState: s.bandState,
          }),
        );
      }
      frames.push(...this.timeline.frames(unixS));
    }
    frames.push(
      encodeMetadata({ meta: 'HISTORY_END', unixS: this.timeOf(last), endToken: this.token(toAbs) }),
    );
    return frames;
  }
}
