import { toHex } from '@openhoop/protocol';
import type { Biometric, Packet } from '@openhoop/protocol';
import type { ConsoleRow, EventRow, PackEventRow, SampleRow } from './store/types';

export const WORN_MIN_SKIN_C = 15;

// An MG band (50.43.2.0) in its box read 5-12 C for hours, yet its wear detector said worn and it sent a heart rate. A
// wrist under a band stays near 20 C or above even outdoors in winter. Zero means the record has no skin temperature.
export function offSkin(record: Pick<Biometric, 'skinSensorC'>): boolean {
  const c = record.skinSensorC ?? 0;
  return c > 0 && c < WORN_MIN_SKIN_C;
}

// The band sends zero when it has no value for these two; a worn band never read zero.
function given(value: number | null | undefined): number | null {
  return value === null || value === undefined || value === 0 ? null : value;
}

export function eventRowFromPacket(deviceId: number, packet: Extract<Packet, { kind: 'event' }>): EventRow {
  return { deviceId, t: packet.unixS, event: packet.event, name: packet.eventName, payloadHex: toHex(packet.payload) };
}

export function consoleRowFromPacket(deviceId: number, packet: Extract<Packet, { kind: 'console' }>): ConsoleRow {
  return { deviceId, t: packet.unixS, sequence: packet.consoleSequence, text: packet.text };
}

export function packEventFromPacket(deviceId: number, packet: Packet): PackEventRow | null {
  if (packet.kind !== 'packEvent') return null;
  return { deviceId, t: packet.unixS, event: packet.event, name: packet.eventName, payloadHex: toHex(packet.payload) };
}

export function sampleFromPacket(deviceId: number, packet: Packet, chunkId: number | null = null): SampleRow | null {
  if (packet.kind !== 'record' || packet.record.type !== 'biometric') return null;
  const record = packet.record;
  const source = packet.packetType === 47 ? 'history' : 'live';
  if (offSkin(record)) {
    return { deviceId, t: packet.unixS, source, hr: null, rr: [], steps: null, skinTempC: null, spo2Raw: null, state: null, motionG: null, auxTempC: null, hrQuality: null, chunkId };
  }
  return {
    deviceId,
    t: packet.unixS,
    source,
    hr: record.heartRate > 0 ? record.heartRate : null,
    rr: record.rrMs,
    steps: record.stepCounter,
    skinTempC: record.skinTempC,
    spo2Raw: record.spo2Byte82,
    state: record.bandState,
    motionG: Number.isFinite(record.dynamicAccelG) ? record.dynamicAccelG : null,
    auxTempC: given(record.tempAux1C),
    hrQuality: given(record.hrQuality),
    chunkId,
  };
}
