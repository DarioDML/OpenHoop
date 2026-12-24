import type { Packet } from '@openhoop/protocol';

/** Live records can arrive at any moment and are never sent again, so they say nothing about a chunk. */
export function isHistoryRecord(packet: Packet): packet is Extract<Packet, { kind: 'record' }> {
  return packet.kind === 'record' && packet.packetType === 47;
}

const RECORD_NUMBERS = 2 ** 32;

/** Tells records apart. The layout is part of it because each kind of record may have a numbering of its own. */
export function recordKey(packet: Extract<Packet, { kind: 'record' }>): number {
  return packet.layout * RECORD_NUMBERS + packet.recordIndex;
}

/**
 * The records of a chunk that arrived damaged, kept for the length of the connection.
 * The band sends the same chunk again, so a repeat that lacks one of them was ended too early,
 * by a late copy of the damaged one's HISTORY_END. Acknowledging that would trim unread data.
 */
export class DamagedChunk {
  private token: string | null = null;
  private records = new Set<number>();

  note(token: Uint8Array | undefined, recordKeys: readonly number[]): void {
    if (token === undefined) return;
    if (this.token !== token.join()) {
      this.token = token.join();
      this.records = new Set();
    }
    for (const key of recordKeys) this.records.add(key);
  }

  hasMoreThan(token: Uint8Array | undefined, recordKeys: readonly number[]): boolean {
    if (token === undefined || this.token !== token.join()) return false;
    const received = new Set(recordKeys);
    return [...this.records].some((key) => !received.has(key));
  }
}
