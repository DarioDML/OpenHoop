import type { Transport } from '@openhoop/core';
import { PACKET_LOG_CAPACITY, PacketLog, RECORDING_LIMIT, describeCommandFrame, describePacket, loggedTransport } from '@/ble/packetLog';
import { rawSessionCsv, rawSessionName } from '@/data/rawSessions';

const COMMAND_FRAME = Uint8Array.from([0xaa, 0, 0, 0, 0, 0, 0, 0, 35, 7, 3, 1]);

describe('packet log', () => {
  it('keeps nothing while nobody watches, then a bounded ring while watched', () => {
    const log = new PacketLog();
    log.record('rx', 'ignored', Uint8Array.of(1));
    expect(log.getState().entries).toEqual([]);
    const stop = log.watch();
    for (let i = 0; i < PACKET_LOG_CAPACITY + 5; i += 1) log.record('rx', `p${i}`, Uint8Array.of(i % 256), 1_000 + i);
    expect(log.getState().entries).toHaveLength(PACKET_LOG_CAPACITY);
    expect(log.getState().entries[0]?.summary).toBe('p5');
    stop();
    expect(log.getState().entries).toEqual([]);
    expect(log.getState().watching).toBe(false);
  });

  it('records a session even after the screen closes and returns every packet once', () => {
    const log = new PacketLog();
    const stop = log.watch();
    log.startRecording(500);
    log.record('tx', 'CMD A', Uint8Array.of(1, 2), 600);
    stop();
    log.record('rx', 'ACK A', Uint8Array.of(3), 700);
    expect(log.getState().recording).toEqual({ startedAt: 500, count: 2, full: false });
    const recorded = log.stopRecording();
    expect(recorded?.startedAt).toBe(500);
    expect(recorded?.entries.map((entry) => [entry.direction, entry.summary, entry.hex])).toEqual([
      ['tx', 'CMD A', '0102'],
      ['rx', 'ACK A', '03'],
    ]);
    expect(log.stopRecording()).toBeNull();
    log.record('rx', 'late', Uint8Array.of(1));
    expect(log.getState().entries).toEqual([]);
  });

  it('marks a recording as full at the limit and keeps the packets it holds', () => {
    const log = new PacketLog();
    log.startRecording(1);
    for (let i = 0; i < RECORDING_LIMIT + 3; i += 1) log.record('rx', 'p', Uint8Array.of(1), i);
    expect(log.getState().recording).toMatchObject({ count: RECORDING_LIMIT, full: true });
    expect(log.stopRecording()?.entries).toHaveLength(RECORDING_LIMIT);
  });

  it('describes command frames and decoded packets', () => {
    expect(describeCommandFrame(COMMAND_FRAME)).toMatch(/^CMD .+ seq=7$/);
    expect(describeCommandFrame(Uint8Array.of(1, 2))).toBe('write');
    expect(describePacket({ kind: 'realtimeHr', unixS: 1, heartRate: 66, rrMs: [904, 912] })).toBe('HR hr=66 rr=[904,912]');
    expect(describePacket({ kind: 'unknown', packetType: 99 })).toBe('type 99');
  });

  it('logs writes and other notifications through a transport wrapper', async () => {
    const log = new PacketLog();
    const stop = log.watch();
    let deliver: (data: Uint8Array) => void = () => undefined;
    const inner: Transport = {
      scan: async () => [],
      connect: async () => undefined,
      disconnect: async () => undefined,
      services: async () => [],
      read: async () => new Uint8Array(0),
      write: jest.fn(async () => undefined),
      subscribe: async (_service, _characteristic, onData) => {
        deliver = onData;
        return async () => undefined;
      },
      bond: async () => 'unsupported',
      onDisconnect: () => () => undefined,
    };
    const wrapped = loggedTransport(inner, log);
    await wrapped.write('svc', 'chr', COMMAND_FRAME);
    expect(inner.write).toHaveBeenCalledWith('svc', 'chr', COMMAND_FRAME);
    const received: Uint8Array[] = [];
    await wrapped.subscribe('0000180d-0000-1000-8000-00805f9b34fb', '00002a37-0000-1000-8000-00805f9b34fb', (data) => received.push(data));
    deliver(Uint8Array.of(0, 66));
    expect(received).toHaveLength(1);
    expect(log.getState().entries.map((entry) => entry.direction)).toEqual(['tx', 'rx']);
    stop();
  });

  it('writes a raw session as CSV with a dated name', () => {
    expect(rawSessionName(new Date(2026, 10, 25, 7, 55, 2))).toBe('raw-session-20261125-075502.csv');
    const csv = rawSessionCsv([{ id: 1, at: 5, direction: 'rx', summary: 'LOG a,b', hex: '0a', length: 1 }]);
    expect(csv).toBe('at_ms,direction,length,summary,hex\r\n5,rx,1,"LOG a,b",0a\r\n');
  });
});
