import { ByteReader, viewOf } from './bytes';
import { maxOf, offsetOf, readValue, relOf, schema, spec } from './schema';
import { float32Unchecked, int16Unchecked, uint16Unchecked } from './uncheckedReads';

// Bound here because a call through an import is a property read each time once the modules are bundled for the phone.
const u16 = uint16Unchecked;
const i16 = int16Unchecked;
const f32 = float32Unchecked;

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

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function cumulative(base: number, deltas: number[]): number[] {
  const out = new Array<number>(deltas.length + 1);
  out[0] = base;
  let acc = base;
  let at = 1;
  for (const delta of deltas) {
    acc += delta;
    out[at++] = acc;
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
const BIO_STATE_BITS_OFF = offsetOf(BIO_F, 'state_bits');
const BIO_SPO2_82_OFF = offsetOf(BIO_F, 'spo2_byte_82');
const BIO_ACTIVITY = spec(BIO_F, 'activity_class');
const BIO_ACTIVITY_OFF = offsetOf(BIO_F, 'activity_class');
const BIO_ACTIVITY_ENUM = BIO_ACTIVITY.enum ?? {};
const BIO_ACTIVITY_NAMES: readonly string[] = Array.from({ length: 256 }, (_, raw) => BIO_ACTIVITY_ENUM[String(raw)] ?? `raw_${raw}`);
const BIO_HR_OFF = offsetOf(BIO_F, 'heart_rate');
const BIO_HR_QUALITY_OFF = offsetOf(BIO_F, 'hr_quality');
const BIO_RR_COUNT_OFF = offsetOf(BIO_F, 'rr_count');
const BIO_STEPS_OFF = offsetOf(BIO_F, 'step_counter');
const BIO_DYN_ACCEL_OFF = offsetOf(BIO_F, 'dynamic_accel_g');
const BIO_GRAV_X_OFF = offsetOf(BIO_F, 'gravity_x_g');
const BIO_GRAV_Y_OFF = offsetOf(BIO_F, 'gravity_y_g');
const BIO_GRAV_Z_OFF = offsetOf(BIO_F, 'gravity_z_g');
const BIO_SKIN_TEMP = spec(BIO_F, 'skin_temp_c');
const BIO_SKIN_TEMP_OFF = offsetOf(BIO_F, 'skin_temp_c');
const BIO_SKIN_TEMP_SCALE = typeof BIO_SKIN_TEMP.scale === 'number' ? BIO_SKIN_TEMP.scale : 1;
const BIO_SKIN_VALID_LO = BIO_SKIN_TEMP.valid?.[0];
const BIO_SKIN_VALID_HI = BIO_SKIN_TEMP.valid?.[1];
const BIO_TEMP_AUX1 = spec(BIO_F, 'temp_aux1_c');
const BIO_TEMP_AUX1_OFF = offsetOf(BIO_F, 'temp_aux1_c');
const BIO_TEMP_AUX1_SCALE = typeof BIO_TEMP_AUX1.scale === 'number' ? BIO_TEMP_AUX1.scale : 1;
const BIO_TEMP_AUX1_LO = BIO_TEMP_AUX1.valid?.[0];
const BIO_TEMP_AUX1_HI = BIO_TEMP_AUX1.valid?.[1];
const BIO_BAND_SHIFT = schema.biometric.bandShift;
const BIO_BAND_MASK = schema.biometric.bandMask;
const BIO_RR_OFFSET = schema.biometric.rrOffset;
const BIO_RR_MAX = schema.biometric.rrMax;
const BIO_SPO2_MIN = schema.biometric.spo2Min;
const BIO_SPO2_MAX = schema.biometric.spo2Max;

const BIO_END = Math.max(
  BIO_STATE_BITS_OFF + 1,
  BIO_SPO2_82_OFF + 1,
  BIO_ACTIVITY_OFF + 1,
  BIO_HR_OFF + 1,
  BIO_HR_QUALITY_OFF + 1,
  BIO_RR_COUNT_OFF + 1,
  BIO_STEPS_OFF + 2,
  BIO_SKIN_TEMP_OFF + 2,
  BIO_TEMP_AUX1_OFF + 2,
  BIO_DYN_ACCEL_OFF + 4,
  BIO_GRAV_X_OFF + 4,
  BIO_GRAV_Y_OFF + 4,
  BIO_GRAV_Z_OFF + 4,
);

const OPT_F = schema.optical.blockFields;
const OPT_COUNT_REL = relOf(OPT_F, 'count');
const OPT_COUNT_MAX = maxOf(OPT_F, 'count');
const OPT_SRC_A_REL = relOf(OPT_F, 'source_a');
const OPT_DRV_A_REL = relOf(OPT_F, 'drive_a');
const OPT_SRC_B_REL = relOf(OPT_F, 'source_b');
const OPT_DRV_B_REL = relOf(OPT_F, 'drive_b');
const OPT_DET_A_REL = relOf(OPT_F, 'detector_a');
const OPT_RNG_A_REL = relOf(OPT_F, 'range_a');
const OPT_OFF_A_REL = relOf(OPT_F, 'offset_a');
const OPT_DET_B_REL = relOf(OPT_F, 'detector_b');
const OPT_RNG_B_REL = relOf(OPT_F, 'range_b');
const OPT_OFF_B_REL = relOf(OPT_F, 'offset_b');

const OPT_HEADERS_END = Math.max(...schema.optical.blockBases) + Math.max(
  OPT_COUNT_REL + 1,
  OPT_SRC_A_REL + 1,
  OPT_DRV_A_REL + 2,
  OPT_SRC_B_REL + 1,
  OPT_DRV_B_REL + 2,
  OPT_DET_A_REL + 1,
  OPT_RNG_A_REL + 4,
  OPT_OFF_A_REL + 2,
  OPT_DET_B_REL + 1,
  OPT_RNG_B_REL + 4,
  OPT_OFF_B_REL + 2,
);

const COMPACT_F = schema.compactOptical.fields;
const COMPACT_BASE = spec(COMPACT_F, 'base');
const COMPACT_ACC = spec(COMPACT_F, 'acceptance_raw');
const COMPACT_WRIST = spec(COMPACT_F, 'on_wrist_raw');
const COMPACT_BURST = spec(COMPACT_F, 'burst_counter');

const ECG_QUALITY_OFF = offsetOf(schema.ecgRaw.status, 'quality');
const ECG_COUNT_OFF = offsetOf(schema.ecgRaw.status, 'sample_count');

function decodeBiometricRaw(raw: Uint8Array, bodyEnd: number): RecordBody {
  if (bodyEnd < BIO_END) return LENGTH_ERROR;
  const stateBits = raw[BIO_STATE_BITS_OFF];
  const byte82 = raw[BIO_SPO2_82_OFF];
  const activityRaw = raw[BIO_ACTIVITY_OFF];
  const rrCount = raw[BIO_RR_COUNT_OFF];
  const heartRate = raw[BIO_HR_OFF];
  const hrQuality = raw[BIO_HR_QUALITY_OFF];
  if (activityRaw === undefined) return LENGTH_ERROR;
  const activityClass = BIO_ACTIVITY_NAMES[activityRaw];
  if (activityClass === undefined || stateBits === undefined || byte82 === undefined || rrCount === undefined || heartRate === undefined || hrQuality === undefined) {
    return LENGTH_ERROR;
  }
  const bandIndex = (stateBits >> BIO_BAND_SHIFT) & BIO_BAND_MASK;
  const skinSensorC = round4(u16(raw, BIO_SKIN_TEMP_OFF) * BIO_SKIN_TEMP_SCALE);
  const skinTempC =
    BIO_SKIN_VALID_LO !== undefined &&
    BIO_SKIN_VALID_HI !== undefined &&
    (skinSensorC < BIO_SKIN_VALID_LO || skinSensorC > BIO_SKIN_VALID_HI)
      ? null
      : skinSensorC;
  const tempAux1Scaled = round4(i16(raw, BIO_TEMP_AUX1_OFF) * BIO_TEMP_AUX1_SCALE);
  const tempAux1C =
    BIO_TEMP_AUX1_LO !== undefined &&
    BIO_TEMP_AUX1_HI !== undefined &&
    (tempAux1Scaled < BIO_TEMP_AUX1_LO || tempAux1Scaled > BIO_TEMP_AUX1_HI)
      ? null
      : tempAux1Scaled;
  const rrLimit = rrCount < BIO_RR_MAX ? rrCount : BIO_RR_MAX;
  const rrMs: number[] = [];
  for (let i = 0; i < rrLimit; i++) {
    const o = BIO_RR_OFFSET + 2 * i;
    if (o + 2 > bodyEnd) break;
    const t = u16(raw, o);
    if (t !== 0) rrMs.push(t);
  }
  return {
    type: 'biometric',
    heartRate,
    rrMs,
    stepCounter: u16(raw, BIO_STEPS_OFF),
    activityClass,
    dynamicAccelG: f32(raw, BIO_DYN_ACCEL_OFF),
    gravityG: [f32(raw, BIO_GRAV_X_OFF), f32(raw, BIO_GRAV_Y_OFF), f32(raw, BIO_GRAV_Z_OFF)],
    skinTempC,
    skinSensorC,
    spo2Byte82: byte82,
    spo2Percent: byte82 >= BIO_SPO2_MIN && byte82 <= BIO_SPO2_MAX ? byte82 : null,
    bandState: BAND_STATES[bandIndex] ?? 'WAKE',
    stateBits,
    tempAux1C,
    hrQuality,
  };
}

function decodeOptical(raw: Uint8Array): RecordBody {
  const r = new ByteReader(raw, raw.length - 4);
  const view = viewOf(raw);
  r.require(0, OPT_HEADERS_END);
  const { slotARel, slotBRel } = schema.optical;
  const blocks: OpticalBlock[] = [];
  let rateHz = 0;
  for (const base of schema.optical.blockBases) {
    const count = view.getUint8(base + OPT_COUNT_REL);
    if (count > OPT_COUNT_MAX) return LENGTH_ERROR;
    if (count > rateHz) rateHz = count;
    blocks.push({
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
      slotA: r.i32Array(base + slotARel, count),
      slotB: r.i32Array(base + slotBRel, count),
    });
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
    accel: [r.i16Array(ax, na), r.i16Array(ay, na), r.i16Array(az, na)],
    gyro: [r.i16Array(gx, ng), r.i16Array(gy, ng), r.i16Array(gz, ng)],
  };
}

function decodeCompactOptical(r: ByteReader): RecordBody {
  const deltas = r.i16Array(schema.compactOptical.deltaOffset, schema.compactOptical.deltaCount);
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
  let at = 1;
  for (const delta of r.i16Array(v.delta_offset, count)) {
    acc += delta;
    sampleBits[at++] = acc >>> 0;
  }
  return {
    type: 'queued',
    innerVersion,
    channel: r.u8(v.channel_offset),
    sampleBits,
  };
}

function decodeEcg(r: ByteReader, layout: 16 | 17): RecordBody {
  const quality = r.u8(ECG_QUALITY_OFF);
  const count = r.u16(ECG_COUNT_OFF);
  const capacity = layout === 17 ? schema.ecgFiltered.sampleCapacity : schema.ecgRaw.sampleCapacity;
  if (count > capacity) return LENGTH_ERROR;
  if (layout === 17) {
    return { type: 'ecgFiltered', quality, samples: r.i16Array(schema.ecgFiltered.sampleOffset, count) };
  }
  const samples = r.i18Array(schema.ecgRaw.sampleOffset, count);
  const leads = Math.min(r.u8(schema.ecgRaw.leadCountOffset), schema.ecgRaw.leadCapacity);
  return {
    type: 'ecgRaw',
    quality,
    samples,
    leadI: r.i16Array(schema.ecgRaw.leadIOffset, leads),
    leadQ: r.i16Array(schema.ecgRaw.leadQOffset, leads),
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
        return decodeOptical(raw);
      case 16:
      case 17:
        return decodeEcg(new ByteReader(raw, raw.length - 4), layout);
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
