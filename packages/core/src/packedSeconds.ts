import { PLAUSIBLE_HR_MAX_BPM, PLAUSIBLE_HR_MIN_BPM } from '@openhoop/analytics';
import type { Sample } from '@openhoop/analytics';
import { BLOCK_S, SOURCE_RANK } from './engine/index';
import type { Block, BlockRun } from './engine/index';
import { parseRr, toSampleSource, toSampleState } from './store/store';
import type { SqlDriver } from './store/types';

/*
 * One row per second across the native bridge costs more than the calculation it feeds, so SQLite packs each hour into one text:
 * three whole numbers a second, followed by that second's beats.
 *
 *   first   2^52 | second of the hour, 12 bits | hr 9 | spo2_raw 9 | source and state 5 | skin_temp_c in hundredths 14
 *   second  aux_temp_dc 11 | steps 17 | chunk_id 24
 *   third   motion_g times 2^42
 *
 * They stay below 2^53, so text carries them exactly. Null is all ones, and 2^47 in the third. SQLite checks for every value that it
 * fits and that unpacking gives the same double back; dividing by 100 or by a power of two gives the same bits there and here.
 * An hour in which one second fails that check is read row by row instead.
 *
 * Only a first number reaches 2^52. Beats are the one part that is stored text, so one of them could be that large: it is then taken for a
 * first number, and either finds a real one where its second or third belongs, or makes one second more than SQLite counted.
 */
const HEADER = 2 ** 52;
const HALF = 2 ** 28;
const CHUNK = 2 ** 24;
const MOTION = 2 ** 42;
const MOTION_NULL = 2 ** 47;
const HR_NULL = 0x1ff;
const SPO2_NULL = 0x1ff;
const SKIN_NULL = 0x3fff;
const AUX_NULL = 0x7ff;
const STEPS_NULL = 0x1ffff;
const CHUNK_NULL = 0xffffff;

const STATES = ['WAKE', 'STILL', 'SLEEP', 'UP', null] as const;
const RANKS = [SOURCE_RANK.history, SOURCE_RANK.live, SOURCE_RANK.hrm] as const;

const HUNDREDTHS = 'CAST(skin_temp_c * 100 + 0.5 AS INTEGER)';
const SCALED = `CAST(motion_g * ${MOTION}.0 AS INTEGER)`;
const FITS = [
  't - h = (t - h & 4095)',
  'hr = (hr & 255)',
  'spo2_raw = (spo2_raw & 255)',
  'aux_temp_dc = (aux_temp_dc & 1023)',
  'steps = (steps & 65535)',
  'chunk_id = (chunk_id & 8388607)',
  `skin_temp_c = (${HUNDREDTHS} & 8191) / 100.0`,
  `motion_g = (${SCALED} & ${MOTION_NULL - 1}) / ${MOTION}.0`,
].join(' AND ');
const SOURCE = "CASE source WHEN 'history' THEN 0 WHEN 'live' THEN 8 WHEN 'hrm' THEN 16 END";
const STATE = "CASE state WHEN 'SLEEP' THEN 2 WHEN 'WAKE' THEN 0 WHEN 'STILL' THEN 1 WHEN 'UP' THEN 3 ELSE CASE WHEN state IS NULL THEN 4 END END";
const FIRST = `((((32768 + t - h) << 9 | ifnull(hr, ${HR_NULL})) << 9 | ifnull(spo2_raw, ${SPO2_NULL})) << 5 | (${SOURCE}) + (${STATE})) << 14 | ifnull(${HUNDREDTHS}, ${SKIN_NULL})`;
const SECOND = `(ifnull(aux_temp_dc, ${AUX_NULL}) << 17 | ifnull(steps, ${STEPS_NULL})) << 24 | ifnull(chunk_id, ${CHUNK_NULL})`;
const THIRD = `ifnull(${SCALED}, ${MOTION_NULL})`;
const SECONDS = `(${FIRST}) || ',' || (${SECOND}) || ',' || (${THIRD}) || CASE rr WHEN '' THEN '' ELSE ',' || rr END`;

// A second that does not fit adds nothing to the text, and the count then gives it away.
const PACKED_HOURS = `WITH RECURSIVE hours (h) AS (SELECT ?2 UNION ALL SELECT h + ${BLOCK_S} FROM hours WHERE h + ${BLOCK_S} < ?3)
  SELECT h, (
    SELECT ifnull(count(*) || ',' || group_concat(CASE ${FITS} WHEN 0 THEN NULL ELSE ${SECONDS} END), count(*))
    FROM samples_1hz WHERE device_id = ?1 AND t >= h AND t < h + ${BLOCK_S}
  ) AS seconds FROM hours`;

type RawRow = {
  t: number;
  source: string;
  hr: number | null;
  rr: string;
  steps: number | null;
  skin_temp_c: number | null;
  spo2_raw: number | null;
  state: string | null;
  motion_g: number | null;
  aux_temp_dc: number | null;
  chunk_id: number | null;
};

function plausibleHr(hr: number | null): number | null {
  return hr !== null && hr >= PLAUSIBLE_HR_MIN_BPM && hr <= PLAUSIBLE_HR_MAX_BPM ? hr : null;
}

/** The hour's seconds, each from its best source; null when the text does not hold exactly the rows SQLite counted, in order. */
function unpackHour(start: number, seconds: string | number): Block | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(`[${seconds}]`);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const cells: readonly unknown[] = parsed;
  const { length } = cells;
  const samples: Sample[] = [];
  const chunks: (number | null)[] = [];
  let rows = 0;
  let lastT = -1;
  let lastRank = 0;
  let i = 1;
  while (i < length) {
    const first = cells[i];
    const second = cells[i + 1];
    const third = cells[i + 2];
    if (typeof first !== 'number' || typeof second !== 'number' || typeof third !== 'number' || first < HEADER || second >= HEADER || third >= HEADER) return null;
    i += 3;
    const rr: number[] = [];
    while (i < length) {
      const beat = cells[i];
      if (typeof beat !== 'number' || !(beat > 0)) return null;
      if (beat >= HEADER) break;
      rr.push(beat);
      i++;
    }
    rows++;
    const high = (first / HALF) | 0;
    const low = first - high * HALF;
    const t = (high >> 9) & 0xfff;
    const code = (low >> 14) & 0x1f;
    const rank = RANKS[code >> 3];
    const state = STATES[code & 7];
    if (t < lastT || rank === undefined || state === undefined) return null;
    if (t === lastT) {
      if (rank >= lastRank) continue;
      samples.pop();
      chunks.pop();
    }
    lastT = t;
    lastRank = rank;
    const hr = high & HR_NULL;
    const spo2 = low >> 19;
    const skin = low & SKIN_NULL;
    const rest = Math.floor(second / CHUNK);
    const chunk = second - rest * CHUNK;
    const aux = rest >> 17;
    const steps = rest & STEPS_NULL;
    samples.push({
      t: start + t,
      hr: plausibleHr(hr === HR_NULL ? null : hr),
      rr,
      steps: steps === STEPS_NULL ? null : steps,
      skinTempC: skin === SKIN_NULL ? null : skin / 100,
      spo2Raw: spo2 === SPO2_NULL ? null : spo2,
      state,
      motionG: third === MOTION_NULL ? null : third / MOTION,
      auxTempC: aux === AUX_NULL ? null : aux / 10,
    });
    chunks.push(chunk === CHUNK_NULL ? null : chunk);
  }
  return rows === cells[0] ? { samples, chunks } : null;
}

async function readHour(driver: SqlDriver, deviceId: number, start: number): Promise<Block> {
  const rows = await driver.all<RawRow>(
    'SELECT t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc, chunk_id FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? ORDER BY t, source',
    [deviceId, start, start + BLOCK_S],
  );
  const block: Block = { samples: [], chunks: [] };
  let lastT: number | null = null;
  let lastRank = 0;
  for (const row of rows) {
    const rank = SOURCE_RANK[toSampleSource(row.source)];
    const state = toSampleState(row.state);
    if (row.t === lastT) {
      if (rank >= lastRank) continue;
      block.samples.pop();
      block.chunks.pop();
    }
    lastT = row.t;
    lastRank = rank;
    block.samples.push({
      t: row.t,
      hr: plausibleHr(row.hr),
      rr: parseRr(row.rr),
      steps: row.steps,
      skinTempC: row.skin_temp_c,
      spo2Raw: row.spo2_raw,
      state,
      motionG: row.motion_g,
      auxTempC: row.aux_temp_dc === null ? null : row.aux_temp_dc / 10,
    });
    block.chunks.push(row.chunk_id);
  }
  return block;
}

/** The stored seconds of a run of hours, one block per hour, each second from its best source. */
export async function readSeconds(driver: SqlDriver, deviceId: number, run: BlockRun): Promise<Block[]> {
  const packed = await driver.all<{ h: number; seconds: string | number }>(PACKED_HOURS, [deviceId, run.first * BLOCK_S, (run.last + 1) * BLOCK_S]);
  const blocks: Block[] = [];
  for (const { h, seconds } of packed) blocks.push(unpackHour(h, seconds) ?? (await readHour(driver, deviceId, h)));
  return blocks;
}
