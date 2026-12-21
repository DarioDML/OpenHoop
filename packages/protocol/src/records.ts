import { ByteReader } from './bytes';
import { readRaw, readScaled, readValue, schema, spec } from './schema';
import type { FieldSpec } from './schema';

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

// Pre-resolved schema field specs so decodeBiometric / decodeOptical / decodeCompactOptical
// avoid per-frame Map lookups and closure allocations while staying 100% schema-driven.
const BIO_F = schema.biometric.fields;
const BIO_STATE_BITS = spec(BIO_F, 'state_bits');
const BIO_SPO2_82 = spec(BIO_F, 'spo2_byte_82');
const BIO_ACTIVITY = spec(BIO_F, 'activity_class');
const BIO_ACTIVITY_ENUM = BIO_ACTIVITY.enum ?? {};
const BIO_HR = spec(BIO_F, 'heart_rate');
const BIO_RR_COUNT = spec(BIO_F, 'rr_count');
const BIO_STEPS = spec(BIO_F, 'step_counter');
const BIO_DYN_ACCEL = spec(BIO_F, 'dynamic_accel_g');
const BIO_GRAV_X = spec(BIO_F, 'gravity_x_g');
const BIO_GRAV_Y = spec(BIO_F, 'gravity_y_g');
const BIO_GRAV_Z = spec(BIO_F, 'gravity_z_g');
const BIO_SKIN_TEMP = spec(BIO_F, 'skin_temp_c');
const BIO_SKIN_VALID_LO = BIO_SKIN_TEMP.valid?.[0];
const BIO_SKIN_VALID_HI = BIO_SKIN_TEMP.valid?.[1];
const BIO_TEMP_AUX1 = spec(BIO_F, 'temp_aux1_c');
const BIO_BAND_SHIFT = schema.biometric.bandShift;
const BIO_BAND_MASK = schema.biometric.bandMask;
const BIO_RR_OFFSET = schema.biometric.rrOffset;
const BIO_RR_MAX = schema.biometric.rrMax;
const BIO_SPO2_MIN = schema.biometric.spo2Min;
const BIO_SPO2_MAX = schema.biometric.spo2Max;

const OPT_F = schema.optical.blockFields;
const OPT_COUNT = spec(OPT_F, 'count');
const OPT_COUNT_MAX = OPT_COUNT.max ?? 0;
const OPT_SRC_A = spec(OPT_F, 'source_a');
const OPT_DRV_A = spec(OPT_F, 'drive_a');
const OPT_SRC_B = spec(OPT_F, 'source_b');
const OPT_DRV_B = spec(OPT_F, 'drive_b');
const OPT_DET_A = spec(OPT_F, 'detector_a');
const OPT_RNG_A = spec(OPT_F, 'range_a');
const OPT_OFF_A = spec(OPT_F, 'offset_a');
const OPT_DET_B = spec(OPT_F, 'detector_b');
const OPT_RNG_B = spec(OPT_F, 'range_b');
const OPT_OFF_B = spec(OPT_F, 'offset_b');

const COMPACT_F = schema.compactOptical.fields;
const COMPACT_BASE = spec(COMPACT_F, 'base');
const COMPACT_ACC = spec(COMPACT_F, 'acceptance_raw');
const COMPACT_WRIST = spec(COMPACT_F, 'on_wrist_raw');
const COMPACT_BURST = spec(COMPACT_F, 'burst_counter');

const ECG_QUALITY_SPEC: FieldSpec = spec(schema.ecgRaw.status, 'quality');
const ECG_COUNT_SPEC: FieldSpec = spec(schema.ecgRaw.status, 'sample_count');

function decodeBiometric(r: ByteReader): RecordBody {
  const stateBits = required(readValue(r, BIO_STATE_BITS));
  const byte82 = required(readValue(r, BIO_SPO2_82));
  const activityRaw = required(readValue(r, BIO_ACTIVITY));
  const bandIndex = (stateBits >> BIO_BAND_SHIFT) & BIO_BAND_MASK;
  const skinSensorC = readScaled(r, BIO_SKIN_TEMP);
  const skinTempC =
    BIO_SKIN_VALID_LO !== undefined &&
    BIO_SKIN_VALID_HI !== undefined &&
    (skinSensorC < BIO_SKIN_VALID_LO || skinSensorC > BIO_SKIN_VALID_HI)
      ? null
      : skinSensorC;
  return {
    type: 'biometric',
    heartRate: required(readValue(r, BIO_HR)),
    rrMs: rrList(r, BIO_RR_OFFSET, required(readValue(r, BIO_RR_COUNT)), BIO_RR_MAX),
    stepCounter: required(readValue(r, BIO_STEPS)),
    activityClass: BIO_ACTIVITY_ENUM[String(activityRaw)] ?? `raw_${activityRaw}`,
    dynamicAccelG: required(readValue(r, BIO_DYN_ACCEL)),
    gravityG: [required(readValue(r, BIO_GRAV_X)), required(readValue(r, BIO_GRAV_Y)), required(readValue(r, BIO_GRAV_Z))],
    skinTempC,
    skinSensorC,
    spo2Byte82: byte82,
    spo2Percent: byte82 >= BIO_SPO2_MIN && byte82 <= BIO_SPO2_MAX ? byte82 : null,
    bandState: BAND_STATES[bandIndex] ?? 'WAKE',
    stateBits,
    tempAux1C: readValue(r, BIO_TEMP_AUX1),
  };
}

function decodeOptical(r: ByteReader): RecordBody {
  const bases = schema.optical.blockBases;
  const blocks = new Array<OpticalBlock>(bases.length);
  let rateHz = 0;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i] as number;
    const count = required(readValue(r, OPT_COUNT, base));
    if (count > OPT_COUNT_MAX) return LENGTH_ERROR;
    if (count > rateHz) rateHz = count;
    blocks[i] = {
      count,
      sourceA: required(readValue(r, OPT_SRC_A, base)),
      driveA: required(readValue(r, OPT_DRV_A, base)),
      sourceB: required(readValue(r, OPT_SRC_B, base)),
      driveB: required(readValue(r, OPT_DRV_B, base)),
      detectorA: required(readValue(r, OPT_DET_A, base)),
      rangeA: required(readValue(r, OPT_RNG_A, base)),
      offsetA: required(readValue(r, OPT_OFF_A, base)),
      detectorB: required(readValue(r, OPT_DET_B, base)),
      rangeB: required(readValue(r, OPT_RNG_B, base)),
      offsetB: required(readValue(r, OPT_OFF_B, base)),
      slotA: readArray(r, base + schema.optical.slotARel, count, 4),
      slotB: readArray(r, base + schema.optical.slotBRel, count, 4),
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

function decodeEcg(r: ByteReader, layout: 16 | 17): RecordBody {
  const quality = required(readRaw(r, ECG_QUALITY_SPEC));
  const count = required(readRaw(r, ECG_COUNT_SPEC));
  const capacity = layout === 17 ? schema.ecgFiltered.sampleCapacity : schema.ecgRaw.sampleCapacity;
  if (count > capacity) return LENGTH_ERROR;
  if (layout === 17) {
    return { type: 'ecgFiltered', quality, samples: readArray(r, schema.ecgFiltered.sampleOffset, count, 2) };
  }
  const samples = new Array<number>(count);
  const baseOffset = schema.ecgRaw.sampleOffset;
  for (let i = 0; i < count; i++) {
    const o = baseOffset + 3 * i;
    const v = ((r.u8(o) & 0x03) << 16) | (r.u8(o + 1) << 8) | r.u8(o + 2);
    samples[i] = v >= 131072 ? v - 262144 : v;
  }
  const leads = Math.min(r.u8(schema.ecgRaw.leadCountOffset), schema.ecgRaw.leadCapacity);
  return {
    type: 'ecgRaw',
    quality,
    samples,
    leadI: readArray(r, schema.ecgRaw.leadIOffset, leads, 2),
    leadQ: readArray(r, schema.ecgRaw.leadQOffset, leads, 2),
  };
}

export function decodeRecordWithReader(r: ByteReader, rawLength: number, layout: number): RecordBody {
  const expected = RECORD_LENGTHS.get(layout);
  if (expected === undefined) return { type: 'unknown', reason: 'layout' };
  if (rawLength !== expected) return LENGTH_ERROR;
  try {
    switch (layout) {
      case 16:
      case 17:
        return decodeEcg(r, layout);
      case 18:
        return decodeBiometric(r);
      case 20:
        return decodeOptical(r);
      case 21:
        return decodeImu(r);
      case 22:
        return decodeQueued(r);
      case 26:
        return decodeCompactOptical(r);
      default:
        return { type: 'unknown', reason: 'layout' };
    }
  } catch (e) {
    if (e instanceof RangeError) return LENGTH_ERROR;
    throw e;
  }
}

export function decodeRecord(raw: Uint8Array, layout: number): RecordBody {
  const expected = RECORD_LENGTHS.get(layout);
  if (expected === undefined) return { type: 'unknown', reason: 'layout' };
  if (raw.length !== expected) return LENGTH_ERROR;
  return decodeRecordWithReader(new ByteReader(raw, raw.length - 4), raw.length, layout);
}
