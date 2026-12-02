import { BAND_STATES } from '@openhoop/protocol';
import type { BandState } from '@openhoop/protocol';

export const SAMPLE_CSV_HEADER = 't,hr,rr,steps,skin_temp_c,motion_g,state';
export const MAX_SAMPLE_CSV_ROWS = 1_000_000;

const MIN_T = 1_577_836_800;
const MAX_BEATS_PER_SECOND = 6;
const INTEGER = /^\d{1,10}$/;
const DECIMAL = /^\d{1,4}(\.\d{1,9})?$/;

export interface ImportedSample {
  t: number;
  hr: number | null;
  rr: number[];
  steps: number | null;
  skinTempC: number | null;
  motionG: number | null;
  state: BandState | null;
}

export interface ParsedSampleCsv {
  rows: ImportedSample[];
  invalid: number;
}

function lines(text: string): string[] {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return body.split(/\r?\n/);
}

export function isSampleCsv(text: string): boolean {
  return lines(text.slice(0, SAMPLE_CSV_HEADER.length + 8))[0]?.trim() === SAMPLE_CSV_HEADER;
}

function integerIn(field: string, min: number, max: number): number | null | undefined {
  if (field === '') return null;
  if (!INTEGER.test(field)) return undefined;
  const value = Number(field);
  return value >= min && value <= max ? value : undefined;
}

function decimalIn(field: string, min: number, max: number): number | null | undefined {
  if (field === '') return null;
  if (!DECIMAL.test(field)) return undefined;
  const value = Number(field);
  return value >= min && value <= max ? value : undefined;
}

function beats(field: string): number[] | undefined {
  if (field === '') return [];
  const parts = field.split(' ');
  if (parts.length > MAX_BEATS_PER_SECOND) return undefined;
  const out: number[] = [];
  for (const part of parts) {
    const value = integerIn(part, 200, 3_000);
    if (value === null || value === undefined) return undefined;
    out.push(value);
  }
  return out;
}

function bandState(field: string): BandState | null | undefined {
  if (field === '') return null;
  return BAND_STATES.find((state) => state === field);
}

function sampleFromLine(line: string, nowS: number): ImportedSample | null {
  const fields = line.split(',');
  if (fields.length !== 7) return null;
  const [tField = '', hrField = '', rrField = '', stepsField = '', tempField = '', motionField = '', stateField = ''] = fields.map((field) => field.trim());
  const t = integerIn(tField, MIN_T, nowS + 86_400);
  const hr = integerIn(hrField, 20, 250);
  const rr = beats(rrField);
  const steps = integerIn(stepsField, 0, 4_294_967_295);
  const skinTempC = decimalIn(tempField, 5, 50);
  const motionG = decimalIn(motionField, 0, 32);
  const state = bandState(stateField);
  if (t === null || t === undefined || hr === undefined || rr === undefined || steps === undefined) return null;
  if (skinTempC === undefined || motionG === undefined || state === undefined) return null;
  return { t, hr, rr, steps, skinTempC, motionG, state };
}

export function parseSampleCsv(text: string, nowS: number): ParsedSampleCsv {
  const [header, ...body] = lines(text);
  if (header?.trim() !== SAMPLE_CSV_HEADER) return { rows: [], invalid: 0 };
  const rows: ImportedSample[] = [];
  const seen = new Set<number>();
  let invalid = 0;
  for (const line of body) {
    if (line.trim() === '') continue;
    const sample = rows.length < MAX_SAMPLE_CSV_ROWS ? sampleFromLine(line, nowS) : null;
    if (sample === null || seen.has(sample.t)) {
      invalid += 1;
      continue;
    }
    seen.add(sample.t);
    rows.push(sample);
  }
  return { rows, invalid };
}
