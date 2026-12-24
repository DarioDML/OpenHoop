import { DEFAULT_CALIBRATION } from '@openhoop/analytics';
import type { Calibration, Interval, Night, Profile } from '@openhoop/analytics';
import type { AlgoChoices } from '../algoChoices';
import { SLOTS, activeVersions } from '../candidates/index';
import type { ActiveVersions, Slots } from '../candidates/index';
import { latestBelievableS } from '../clockDrift';
import type { MergedSleepPeriod } from '../sleepEdits';
import type { SleepEdit } from '../store/types';
import type { TzTimeline } from '../tzTimeline';
import { SampleBlocks } from './blocks';
import type { WearChange } from './wear';

export type MainNight = Night<MergedSleepPeriod>;

export interface EngineSettings {
  deviceId: number;
  profile: Profile;
  /** The offset the wearer's phone had, and from when. The engine never looks a time zone up. */
  zones: TzTimeline;
  calibration?: Calibration;
  choices?: AlgoChoices;
  slots?: Slots;
}

export interface EngineReadings {
  /** Time of the first reading. */
  first: number;
  /** Time of the newest reading. This is the engine's "now": a day that reaches it is still running. */
  last: number;
  edits: readonly SleepEdit[];
  wear: readonly WearChange[];
  activities: readonly Interval[];
  /** Raw chunks that were stored while the band's clock was off. */
  skewedChunks: ReadonlySet<number>;
}

export interface EngineContext extends EngineReadings {
  deviceId: number;
  profile: Profile;
  zones: TzTimeline;
  calibration: Calibration;
  slots: Slots;
  versions: ActiveVersions;
  blocks: SampleBlocks;
  mains: Map<number, MainNight | null>;
}

/** A sleep the wearer typed in can end after the newest reading. Nothing counts that is dated after the phone's time. */
export function newestTime(lastSampleT: number, edits: readonly SleepEdit[], nowS?: number): number {
  const newest = edits.reduce((latest, e) => Math.max(latest, e.offset - 1), lastSampleT);
  return Math.min(newest, (nowS === undefined ? null : latestBelievableS(nowS)) ?? newest);
}

export function engineContext(settings: EngineSettings, readings: EngineReadings): EngineContext {
  const slots = settings.slots ?? SLOTS;
  return {
    ...readings,
    deviceId: settings.deviceId,
    profile: settings.profile,
    zones: settings.zones,
    calibration: settings.calibration ?? DEFAULT_CALIBRATION,
    slots,
    versions: activeVersions(slots, settings.choices ?? {}),
    blocks: new SampleBlocks(readings.first, readings.last),
    mains: new Map(),
  };
}
