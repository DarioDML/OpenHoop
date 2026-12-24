import type { Packet } from '@openhoop/protocol';

/** Live records can arrive at any moment and are never sent again, so they say nothing about a chunk. */
export function isHistoryRecord(packet: Packet): packet is Extract<Packet, { kind: 'record' }> {
  return packet.kind === 'record' && packet.packetType === 47;
}

/**
 * The records of a chunk that arrived damaged, kept for the length of the connection.
 * The band sends the same chunk again, so a repeat that lacks one of them was ended too early,
 * by a late copy of the damaged one's HISTORY_END. Acknowledging that would trim unread data.
 */
export class DamagedChunk {
  private token: string | null = null;
  private records = new Set<number>();

  note(token: Uint8Array | undefined, recordIndexes: readonly number[]): void {
    if (token === undefined) return;
    if (this.token !== token.join()) {
      this.token = token.join();
      this.records = new Set();
    }
    for (const index of recordIndexes) this.records.add(index);
  }

  hasMoreThan(token: Uint8Array | undefined, recordIndexes: readonly number[]): boolean {
    if (token === undefined || this.token !== token.join()) return false;
    const received = new Set(recordIndexes);
    return [...this.records].some((index) => !received.has(index));
  }
}
