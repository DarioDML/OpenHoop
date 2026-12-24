import type { Packet } from '@openhoop/protocol';
import type { Store } from './store/types';

type Settings = Pick<Store, 'getSetting' | 'setSetting'>;

/** A longer step means that the band started counting somewhere else, not that so many records were lost. */
const LONGEST_GAP = 3_600;

class Steps {
  missing = 0;

  constructor(private last: number | null = null) {}

  add(index: number): void {
    const step = this.last === null ? 1 : index - this.last;
    if (step > 1 && step <= LONGEST_GAP) this.missing += step - 1;
    this.last = index;
  }

  next(): Steps {
    return new Steps(this.last);
  }
}

/**
 * Counts the records that the band numbered but that never arrived. It is not known whether every kind of record has a
 * numbering of its own, so both ways of counting run and the lower one is reported.
 */
export class RecordGaps {
  constructor(
    private readonly all = new Steps(),
    private readonly byLayout = new Map<number, Steps>(),
  ) {}

  add(packet: Extract<Packet, { kind: 'record' }>): void {
    this.all.add(packet.recordIndex);
    const own = this.byLayout.get(packet.layout) ?? new Steps();
    own.add(packet.recordIndex);
    this.byLayout.set(packet.layout, own);
  }

  /** A count for the chunk after this one, which also sees records missing between the two. */
  next(): RecordGaps {
    return new RecordGaps(this.all.next(), new Map([...this.byLayout].map(([layout, steps]) => [layout, steps.next()])));
  }

  get missing(): number {
    const own = [...this.byLayout.values()].reduce((sum, steps) => sum + steps.missing, 0);
    return Math.min(this.all.missing, own);
  }
}

const missingKey = (deviceId: number): string => `sync.missingRecords.${deviceId}`;

export async function saveMissingRecords(settings: Settings, deviceId: number, count: number): Promise<void> {
  await settings.setSetting(missingKey(deviceId), String(count));
}

export async function loadMissingRecords(settings: Settings, deviceId: number): Promise<number | null> {
  const text = await settings.getSetting(missingKey(deviceId));
  const count = text === null || text === '' ? Number.NaN : Number(text);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}
