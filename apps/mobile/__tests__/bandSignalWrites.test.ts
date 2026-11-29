import type { DiscoveredDevice, Transport } from '@openhoop/core';

import { SignalMemory, signalKey, type SignalSettings } from '@/data/bandSignal';

const NOW_S = 1_795_700_000;

class MemorySettings implements SignalSettings {
  readonly values = new Map<string, string>();

  async getSetting(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
}

class StubTransport implements Pick<Transport, 'scan' | 'readRssi'> {
  connectRssi: (number | null)[] = [];
  reads = 0;

  constructor(private readonly found: DiscoveredDevice[]) {}

  async scan(): Promise<DiscoveredDevice[]> {
    return this.found;
  }

  async readRssi(): Promise<number | null> {
    this.reads += 1;
    return this.connectRssi.shift() ?? null;
  }
}

function stored(settings: MemorySettings, bleId: string): unknown {
  const raw = settings.values.get(signalKey(bleId));
  return raw === undefined ? undefined : JSON.parse(raw);
}

describe('signal strength write path', () => {
  let now = NOW_S;
  beforeEach(() => {
    now = NOW_S;
  });

  it('keeps the scanned signal of each band and stores it when that band is paired', async () => {
    const transport = new StubTransport([
      { id: 'AA', name: 'Band A', rssi: -58 },
      { id: 'BB', name: 'Band B', rssi: null },
    ]);
    const settings = new MemorySettings();
    const memory = new SignalMemory(() => now);
    memory.noteScan(await transport.scan());

    await memory.atPairing(settings, 'BB');
    expect(stored(settings, 'BB')).toBeUndefined();
    expect(memory.current()).toBeNull();

    await memory.atPairing(settings, 'AA');
    expect(stored(settings, 'AA')).toEqual({ rssi: -58, at: NOW_S, source: 'pairing' });
    expect(memory.current()).toEqual({ rssi: -58, at: NOW_S, source: 'pairing' });
  });

  it('reads the signal again on every connection and keeps the last good value when a read fails', async () => {
    const transport = new StubTransport([{ id: 'AA', name: 'Band A', rssi: -58 }]);
    const settings = new MemorySettings();
    const memory = new SignalMemory(() => now);
    memory.noteScan(await transport.scan());
    await memory.atPairing(settings, 'AA');

    transport.connectRssi = [null, -66, -71];
    now = NOW_S + 60;
    await memory.atConnection(settings, 'AA', transport);
    expect(stored(settings, 'AA')).toEqual({ rssi: -58, at: NOW_S, source: 'pairing' });

    now = NOW_S + 3_600;
    await memory.atConnection(settings, 'AA', transport);
    expect(stored(settings, 'AA')).toEqual({ rssi: -66, at: NOW_S + 3_600, source: 'connection' });

    now = NOW_S + 7_200;
    await memory.atConnection(settings, 'AA', transport);
    expect(memory.current()).toEqual({ rssi: -71, at: NOW_S + 7_200, source: 'connection' });
    expect(transport.reads).toBe(3);
  });

  it('stores nothing for an impossible reading, a failed read or a transport without one', async () => {
    const settings = new MemorySettings();
    const memory = new SignalMemory(() => now);
    memory.noteScan([{ id: 'AA', name: null, rssi: 7 }]);
    await memory.atPairing(settings, 'AA');
    await memory.atConnection(settings, 'AA', { readRssi: async () => Number.NaN });
    await memory.atConnection(settings, 'AA', { readRssi: () => Promise.reject(new Error('gone')) });
    await memory.atConnection(settings, 'AA', {});
    expect(settings.values.size).toBe(0);
    expect(memory.current()).toBeNull();
  });

  it('loads the stored signal of the active band and forgets everything when cleared', async () => {
    const settings = new MemorySettings();
    await settings.setSetting(signalKey('AA'), JSON.stringify({ rssi: -61, at: NOW_S - 120, source: 'connection' }));
    const memory = new SignalMemory(() => now);
    await memory.load(settings, 'AA');
    expect(memory.current()).toEqual({ rssi: -61, at: NOW_S - 120, source: 'connection' });
    await memory.load(settings, null);
    expect(memory.current()).toBeNull();

    memory.noteScan([{ id: 'AA', name: null, rssi: -50 }]);
    memory.clear();
    await memory.atPairing(settings, 'AA');
    expect(stored(settings, 'AA')).toEqual({ rssi: -61, at: NOW_S - 120, source: 'connection' });
  });
});
