import { schema } from './schema';

export const GATT = {
  service: schema.gatt.service,
  cmdToStrap: schema.gatt.cmd_to_strap,
  cmdFromStrap: schema.gatt.cmd_from_strap,
  eventsFromStrap: schema.gatt.events_from_strap,
  dataFromStrap: schema.gatt.data_from_strap,
  heartRateService: '0000180d-0000-1000-8000-00805f9b34fb',
  heartRateMeasurement: schema.gatt.standard_heart_rate_measurement,
  deviceInformationService: '0000180a-0000-1000-8000-00805f9b34fb',
  firmwareRevision: '00002a26-0000-1000-8000-00805f9b34fb',
  serialNumber: '00002a25-0000-1000-8000-00805f9b34fb',
  modelNumber: '00002a24-0000-1000-8000-00805f9b34fb',
  batteryService: '0000180f-0000-1000-8000-00805f9b34fb',
  batteryLevel: '00002a19-0000-1000-8000-00805f9b34fb',
} as const;

/** The service of the WHOOP 4.0, as two public descriptions give it (docs/provenance.md). OpenHoop only uses it to say that the band is not supported yet. */
export const WHOOP4_SERVICE = '61080001-8d6d-82b8-614a-1c8cb0f8dcc6';

/** '5.0' also stands for the MG, which has the same service. Takes UUIDs in the long form. */
export type BandGeneration = '4.0' | '5.0';

/** Names say nothing about the generation: every band's name starts with WHOOP. */
export function bandGeneration(serviceUuids: readonly string[]): BandGeneration | null {
  const offered = new Set(serviceUuids.map((uuid) => uuid.toLowerCase()));
  if (offered.has(GATT.service)) return '5.0';
  return offered.has(WHOOP4_SERVICE) ? '4.0' : null;
}
