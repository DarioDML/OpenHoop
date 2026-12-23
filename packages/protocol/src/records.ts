import { ByteReader } from './bytes';
import { readValue, schema, spec } from './schema';

export type BandState = 'WAKE' | 'STILL' | 'SLEEP' | 'UP';

export const BAND_STATES: readonly BandState[] = ['WAKE', 'STILL', 'SLEEP', 'UP'];

export interface Biometric {
  heartRate: number;
  rrMs: number[];
  stepCounter: number;
  activityClass: string;
  dynamicAccelG: number;
  gravityG: [number, number, number];
  skinTempC: number | null;
  /** What the skin sensor read, also outside the range a worn wrist can have. */
  skinSensorC?: number;
  spo2Byte82: number;
  spo2Percent: number | null;
  bandState: BandState;
  stateBits: number;
  tempAux1C?: number | null;
  /** How clear the heart-rate signal was, 0 to 255 as the band sends it. Inferred, see docs/provenance.md. */
  hrQuality?: number;
}

export interface OpticalBlock {
  count: number;
  sourceA: number;
  driveA: number;
  sourceB: number;
  driveB: number;
  detectorA: number;
  rangeA: number;
  offsetA: number;
  detectorB: number;
  rangeB: number;
  offsetB: number;
  slotA: number[];
  slotB: number[];
}

export type RecordBody =
  | ({ type: 'biometric' } & Biometric)
  | { type: 'ecgRaw'; quality: number; samples: number[]; leadI: number[]; leadQ: number[] }
  | { type: 'ecgFiltered'; quality: number; samples: number[] }
  | { type: 'optical'; rateHz: number; blocks: OpticalBlock[] }
  | { type: 'imu'; rateHz: number; accel: [number[], number[], number[]]; gyro: [number[], number[], number[]] }
  | { type: 'compactOptical'; samples: number[]; acceptanceRaw: number; onWristRaw: number; burstCounter?: number }
  | { type: 'queued'; innerVersion: number; channel?: number; sampleBits?: number[] }
  | { type: 'unknown'; reason: 'layout' | 'length' };

export const RECORD_LENGTHS: ReadonlyMap<number, number> = new Map([
  [16, schema.ecgRaw.length],
  [17, schema.ecgFiltered.length],
  [18, schema.biometric.length],
  [20, schema.optical.length],
  [21, schema.imu.length],
  [22, schema.queued.length],
  [26, schema.compactOptical.length],
]);

const LENGTH_ERROR: RecordBody = { type: 'unknown', reason: 'length' };

export const GYRO_INVALID: number = schema.imu.gyroInvalid;

const F32_BUF = new ArrayBuffer(4);
const F32_U8 = new Uint8Array(F32_BUF);
const F32_DV = new DataView(F32_BUF);

function u16leAt(raw: Uint8Array, o: number): number {
  return (raw[o] as number) | ((raw[o + 1] as number) << 8);
}

function i16leAt(raw: Uint8Array, o: number): number {
  return (((raw[o] as number) | ((raw[o + 1] as number) << 8)) << 16) >> 16;
}

function f32leAt(raw: Uint8Array, o: number): number {
  F32_U8[0] = raw[o] as number;
  F32_U8[1] = raw[o + 1] as number;
  F32_U8[2] = raw[o + 2] as number;
  F32_U8[3] = raw[o + 3] as number;
  return F32_DV.getFloat32(0, true);
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function readViewI32Array(view: DataView, offset: number, count: number): number[] {
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) out[i] = view.getInt32(offset + 4 * i, true);
  return out;
}

function readViewI16Array(view: DataView, offset: number, count: number): number[] {
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) out[i] = view.getInt16(offset + 2 * i, true);
  return out;
}

function readArray(r: ByteReader, offset: number, count: number, size: 2 | 4): number[] {
  const out = new Array<number>(count);
  if (size === 2) {
    for (let i = 0; i < count; i++) out[i] = r.i16(offset + 2 * i);
  } else {
    for (let i = 0; i < count; i++) out[i] = r.i32(offset + 4 * i);
  }
  return out;
}

function cumulative(base: number, deltas: number[]): number[] {
  const out = new Array<number>(deltas.length + 1);
  out[0] = base;
  let acc = base;
  for (let i = 0; i < deltas.length; i++) {
    acc += deltas[i] as number;
    out[i + 1] = acc;
  }
  return out;
}

export function rrList(r: ByteReader, offset: number, count: number, limit: number): number[] {
  const n = count < limit ? count : limit;
  const out: number[] = [];
  const len = r.length;
  for (let i = 0; i < n; i++) {
    const o = offset + 2 * i;
    if (o + 2 > len) break;
    const t = r.u16(o);
    if (t !== 0) out.push(t);
  }
  return out;
}

function required(value: number | null): number {
  if (value === null) throw new RangeError('required field out of range');
  return value;
}

// Pre-resolved schema field specs & offsets so hot decoders avoid per-frame DataView/ByteReader
// allocations and Map/switch dispatch while remaining 100% driven by whoop5_protocol.json.
const BIO_F = schema.biometric.fields;
const BIO_STATE_BITS_OFF = spec(BIO_F, 'state_bits').offset ?? 0;
const BIO_SPO2_82_OFF = spec(BIO_F, 'spo2_byte_82').offset ?? 0;
const BIO_ACTIVITY = spec(BIO_F, 'activity_class');
const BIO_ACTIVITY_OFF = BIO_ACTIVITY.offset ?? 0;
const BIO_ACTIVITY_ENUM = BIO_ACTIVITY.enum ?? {};
const BIO_HR_OFF = spec(BIO_F, 'heart_rate').offset ?? 0;
const BIO_HR_QUALITY_OFF = spec(BIO_F, 'hr_quality').offset ?? 0;
const BIO_RR_COUNT_OFF = spec(BIO_F, 'rr_count').offset ?? 0;
const BIO_STEPS_OFF = spec(BIO_F, 'step_counter').offset ?? 0;
const BIO_DYN_ACCEL_OFF = spec(BIO_F, 'dynamic_accel_g').offset ?? 0;
const BIO_GRAV_X_OFF = spec(BIO_F, 'gravity_x_g').offset ?? 0;
const BIO_GRAV_Y_OFF = spec(BIO_F, 'gravity_y_g').offset ?? 0;
const BIO_GRAV_Z_OFF = spec(BIO_F, 'gravity_z_g').offset ?? 0;
const BIO_SKIN_TEMP = spec(BIO_F, 'skin_temp_c');
const BIO_SKIN_TEMP_OFF = BIO_SKIN_TEMP.offset ?? 0;
const BIO_SKIN_TEMP_SCALE = typeof BIO_SKIN_TEMP.scale === 'number' ? BIO_SKIN_TEMP.scale : 1;
const BIO_SKIN_VALID_LO = BIO_SKIN_TEMP.valid?.[0];
const BIO_SKIN_VALID_HI = BIO_SKIN_TEMP.valid?.[1];
const BIO_TEMP_AUX1 = spec(BIO_F, 'temp_aux1_c');
const BIO_TEMP_AUX1_OFF = BIO_TEMP_AUX1.offset ?? 0;
const BIO_TEMP_AUX1_SCALE = typeof BIO_TEMP_AUX1.scale === 'number' ? BIO_TEMP_AUX1.scale : 1;
const BIO_TEMP_AUX1_LO = BIO_TEMP_AUX1.valid?.[0];
const BIO_TEMP_AUX1_HI = BIO_TEMP_AUX1.valid?.[1];
const BIO_BAND_SHIFT = schema.biometric.bandShift;
const BIO_BAND_MASK = schema.biometric.bandMask;
const BIO_RR_OFFSET = schema.biometric.rrOffset;
const BIO_RR_MAX = schema.biometric.rrMax;
const BIO_SPO2_MIN = schema.biometric.spo2Min;
const BIO_SPO2_MAX = schema.biometric.spo2Max;

const OPT_F = schema.optical.blockFields;
const OPT_COUNT = spec(OPT_F, 'count');
const OPT_COUNT_REL = OPT_COUNT.rel ?? 0;
const OPT_COUNT_MAX = OPT_COUNT.max ?? 0;
const OPT_SRC_A_REL = spec(OPT_F, 'source_a').rel ?? 0;
const OPT_DRV_A_REL = spec(OPT_F, 'drive_a').rel ?? 0;
const OPT_SRC_B_REL = spec(OPT_F, 'source_b').rel ?? 0;
const OPT_DRV_B_REL = spec(OPT_F, 'drive_b').rel ?? 0;
const OPT_DET_A_REL = spec(OPT_F, 'detector_a').rel ?? 0;
const OPT_RNG_A_REL = spec(OPT_F, 'range_a').rel ?? 0;
const OPT_OFF_A_REL = spec(OPT_F, 'offset_a').rel ?? 0;
const OPT_DET_B_REL = spec(OPT_F, 'detector_b').rel ?? 0;
const OPT_RNG_B_REL = spec(OPT_F, 'range_b').rel ?? 0;
const OPT_OFF_B_REL = spec(OPT_F, 'offset_b').rel ?? 0;

const COMPACT_F = schema.compactOptical.fields;
const COMPACT_BASE = spec(COMPACT_F, 'base');
const COMPACT_ACC = spec(COMPACT_F, 'acceptance_raw');
const COMPACT_WRIST = spec(COMPACT_F, 'on_wrist_raw');
const COMPACT_BURST = spec(COMPACT_F, 'burst_counter');

const ECG_QUALITY_OFF = spec(schema.ecgRaw.status, 'quality').offset ?? 0;
const ECG_COUNT_OFF = spec(schema.ecgRaw.status, 'sample_count').offset ?? 0;

function decodeBiometricRaw(raw: Uint8Array, bodyEnd: number): RecordBody {
  const stateBits = raw[BIO_STATE_BITS_OFF] as number;
  const byte82 = raw[BIO_SPO2_82_OFF] as number;
  const activityRaw = raw[BIO_ACTIVITY_OFF] as number;
  const bandIndex = (stateBits >> BIO_BAND_SHIFT) & BIO_BAND_MASK;
  const skinSensorC = round4(u16leAt(raw, BIO_SKIN_TEMP_OFF) * BIO_SKIN_TEMP_SCALE);
  const skinTempC =
    BIO_SKIN_VALID_LO !== undefined &&
    BIO_SKIN_VALID_HI !== undefined &&
    (skinSensorC < BIO_SKIN_VALID_LO || skinSensorC > BIO_SKIN_VALID_HI)
      ? null
      : skinSensorC;
  const tempAux1Scaled = round4(i16leAt(raw, BIO_TEMP_AUX1_OFF) * BIO_TEMP_AUX1_SCALE);
  const tempAux1C =
    BIO_TEMP_AUX1_LO !== undefined &&
    BIO_TEMP_AUX1_HI !== undefined &&
    (tempAux1Scaled < BIO_TEMP_AUX1_LO || tempAux1Scaled > BIO_TEMP_AUX1_HI)
      ? null
      : tempAux1Scaled;
  const rrCount = raw[BIO_RR_COUNT_OFF] as number;
  const rrLimit = rrCount < BIO_RR_MAX ? rrCount : BIO_RR_MAX;
  const rrMs: number[] = [];
  for (let i = 0; i < rrLimit; i++) {
    const o = BIO_RR_OFFSET + 2 * i;
    if (o + 2 > bodyEnd) break;
    const t = u16leAt(raw, o);
    if (t !== 0) rrMs.push(t);
  }
  return {
    type: 'biometric',
    heartRate: raw[BIO_HR_OFF] as number,
    rrMs,
    stepCounter: u16leAt(raw, BIO_STEPS_OFF),
    activityClass: BIO_ACTIVITY_ENUM[String(activityRaw)] ?? `raw_${activityRaw}`,
    dynamicAccelG: f32leAt(raw, BIO_DYN_ACCEL_OFF),
    gravityG: [f32leAt(raw, BIO_GRAV_X_OFF), f32leAt(raw, BIO_GRAV_Y_OFF), f32leAt(raw, BIO_GRAV_Z_OFF)],
    skinTempC,
    skinSensorC,
    spo2Byte82: byte82,
    spo2Percent: byte82 >= BIO_SPO2_MIN && byte82 <= BIO_SPO2_MAX ? byte82 : null,
    bandState: BAND_STATES[bandIndex] ?? 'WAKE',
    stateBits,
    tempAux1C,
    hrQuality: raw[BIO_HR_QUALITY_OFF] as number,
  };
}

function decodeOpticalRaw(raw: Uint8Array): RecordBody {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.length - 4);
  const bases = schema.optical.blockBases;
  const slotARel = schema.optical.slotARel;
  const slotBRel = schema.optical.slotBRel;
  const blocks = new Array<OpticalBlock>(bases.length);
  let rateHz = 0;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i] as number;
    const count = view.getUint8(base + OPT_COUNT_REL);
    if (count > OPT_COUNT_MAX) return LENGTH_ERROR;
    if (count > rateHz) rateHz = count;
    blocks[i] = {
      count,
      sourceA: view.getUint8(base + OPT_SRC_A_REL),
      driveA: view.getUint16(base + OPT_DRV_A_REL, true),
      sourceB: view.getUint8(base + OPT_SRC_B_REL),
      driveB: view.getUint16(base + OPT_DRV_B_REL, true),
      detectorA: view.getUint8(base + OPT_DET_A_REL),
      rangeA: view.getUint32(base + OPT_RNG_A_REL, true),
      offsetA: view.getInt16(base + OPT_OFF_A_REL, true),
      detectorB: view.getUint8(base + OPT_DET_B_REL),
      rangeB: view.getUint32(base + OPT_RNG_B_REL, true),
      offsetB: view.getInt16(base + OPT_OFF_B_REL, true),
      slotA: readViewI32Array(view, base + slotARel, count),
      slotB: readViewI32Array(view, base + slotBRel, count),
    };
  }
  return { type: 'optical', rateHz, blocks };
}

function decodeImu(r: ByteReader): RecordBody {
  const na = r.u16(schema.imu.accelCountOffset);
  const ng = r.u16(schema.imu.gyroCountOffset);
  if (na > schema.imu.capacity || ng > schema.imu.capacity) return LENGTH_ERROR;
  const [ax, ay, az] = schema.imu.accelOffsets;
  const [gx, gy, gz] = schema.imu.gyroOffsets;
  if (ax === undefined || ay === undefined || az === undefined) throw new Error('schema accel offsets');
  if (gx === undefined || gy === undefined || gz === undefined) throw new Error('schema gyro offsets');
  const rateByte = r.u8(schema.imu.rateOffset);
  return {
    type: 'imu',
    rateHz: rateByte === 0 ? na : rateByte,
    accel:[readArray(r, ax, na, 2), readArray(r, ay, na, 2), readArray(r, az, na, 2)],
    gyro: [readArray(r, gx, ng, 2), readArray(r, gy, ng, 2), readArray(r, gz, ng, 2)],
  };
}

function decodeCompactOptical(r: ByteReader): RecordBody {
  const deltas = readArray(r, schema.compactOptical.deltaOffset, schema.compactOptical.deltaCount, 2);
  return {
    type: 'compactOptical',
    samples: cumulative(required(readValue(r, COMPACT_BASE)), deltas),
    acceptanceRaw: required(readValue(r, COMPACT_ACC)),
    onWristRaw: required(readValue(r, COMPACT_WRIST)),
    burstCounter: required(readValue(r, COMPACT_BURST)),
  };
}

function decodeQueued(r: ByteReader): RecordBody {
  const innerVersion = r.u8(schema.queued.innerVersionOffset);
  if (innerVersion !== 9) return { type: 'queued', innerVersion };
  const v = schema.queued.v9;
  const count = v.delta_count;
  const sampleBits = new Array<number>(count + 1);
  let acc = r.u32(v.initial_offset);
  sampleBits[0] = acc >>> 0;
  for (let i = 0; i < count; i++) {
    acc += r.i16(v.delta_offset + 2 * i);
    sampleBits[i + 1] = acc >>> 0;
  }
  return {
    type: 'queued',
    innerVersion,
    channel: r.u8(v.channel_offset),
    sampleBits,
  };
}

function decodeEcgRaw(raw: Uint8Array, layout: 16 | 17): RecordBody {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.length - 4);
  const quality = view.getUint8(ECG_QUALITY_OFF);
  const count = view.getUint16(ECG_COUNT_OFF, true);
  const capacity = layout === 17 ? schema.ecgFiltered.sampleCapacity : schema.ecgRaw.sampleCapacity;
  if (count > capacity) return LENGTH_ERROR;
  if (layout === 17) {
    return { type: 'ecgFiltered', quality, samples: readViewI16Array(view, schema.ecgFiltered.sampleOffset, count) };
  }
  const samples = new Array<number>(count);
  const baseOffset = schema.ecgRaw.sampleOffset;
  for (let i = 0; i < count; i++) {
    const o = baseOffset + 3 * i;
    const v = (((raw[o] as number) & 0x03) << 16) | ((raw[o + 1] as number) << 8) | (raw[o + 2] as number);
    samples[i] = v >= 131072 ? v - 262144 : v;
  }
  const leadRaw = view.getUint8(schema.ecgRaw.leadCountOffset);
  const leads = leadRaw < schema.ecgRaw.leadCapacity ? leadRaw : schema.ecgRaw.leadCapacity;
  return {
    type: 'ecgRaw',
    quality,
    samples,
    leadI: readViewI16Array(view, schema.ecgRaw.leadIOffset, leads),
    leadQ: readViewI16Array(view, schema.ecgRaw.leadQOffset, leads),
  };
}

export function decodeRecord(raw: Uint8Array, layout: number): RecordBody {
  const expected = RECORD_LENGTHS.get(layout);
  if (expected === undefined) return { type: 'unknown', reason: 'layout' };
  if (raw.length !== expected) return LENGTH_ERROR;
  try {
    switch (layout) {
      case 18:
        return decodeBiometricRaw(raw, raw.length - 4);
      case 20:
        return decodeOpticalRaw(raw);
      case 16:
      case 17:
        return decodeEcgRaw(raw, layout);
      case 21:
        return decodeImu(new ByteReader(raw, raw.length - 4));
      case 22:
        return decodeQueued(new ByteReader(raw, raw.length - 4));
      case 26:
        return decodeCompactOptical(new ByteReader(raw, raw.length - 4));
      default:
        return { type: 'unknown', reason: 'layout' };
    }
  } catch (e) {
    if (e instanceof RangeError) return LENGTH_ERROR;
    throw e;
  }
}
