import { describe, expect, it } from 'vitest';
import { PLAUSIBLE_HR_MAX_BPM, PLAUSIBLE_HR_MIN_BPM } from '@openhoop/analytics';
import type { Sample } from '@openhoop/analytics';
import { openStore, parseRr } from '../src/store/store';
import type { SqlDriver, SqlValue } from '../src/store/types';
import { readSeconds } from '../src/packedSeconds';
import { openStrictDriver } from './strictDriver';
import { lcg } from './sampleFactory';

const HOUR = 3_600;
const START = 494_000 * HOUR;
const RANK: Readonly<Record<string, number>> = { history: 0, live: 1, hrm: 2 };

type Row = {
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

const PLAIN: Row = { t: START, source: 'history', hr: 61, rr: '812,790', steps: 1234, skin_temp_c: 33.41, spo2_raw: 97, state: 'SLEEP', motion_g: Math.fround(0.034), aux_temp_dc: 312, chunk_id: null };

interface Bench {
  driver: SqlDriver;
  deviceId: number;
  /** How many hours were read row by row. */
  slow: () => number;
  put: (...rows: Partial<Row>[]) => Promise<void>;
}

async function bench(): Promise<Bench> {
  const driver = openStrictDriver();
  const store = await openStore(driver);
  const { id } = await store.upsertDevice({ bleId: 'sim', name: 'SIM', model: '5.0', firmware: null, serial: 'SIM', ownerSince: null, configSnapshot: null });
  await driver.exec('PRAGMA foreign_keys = OFF');
  let slow = 0;
  const watched: SqlDriver = {
    ...driver,
    all: <T extends Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> => {
      if (sql.startsWith('SELECT t, source')) slow++;
      return driver.all<T>(sql, params);
    },
  };
  return {
    driver: watched,
    deviceId: id,
    slow: () => slow,
    put: async (...rows) => {
      for (const part of rows) {
        const r = { ...PLAIN, ...part };
        await driver.run(
          'INSERT INTO samples_1hz (device_id, t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc, chunk_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, r.t, r.source, r.hr, r.rr, r.steps, r.skin_temp_c, r.spo2_raw, r.state, r.motion_g, r.aux_temp_dc, r.chunk_id],
        );
      }
    },
  };
}

/** What the app read before the packing: every column as its own value. */
async function rowByRow(driver: SqlDriver, deviceId: number, first: number, last: number): Promise<{ samples: Sample[]; chunks: (number | null)[] }[]> {
  const rows = await driver.all<Row>('SELECT * FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? ORDER BY t, source', [deviceId, first * HOUR, (last + 1) * HOUR]);
  const blocks = Array.from({ length: last - first + 1 }, (): { samples: Sample[]; chunks: (number | null)[] } => ({ samples: [], chunks: [] }));
  const best = new Map<number, Row>();
  for (const row of rows) {
    const held = best.get(row.t);
    if (held === undefined || (RANK[row.source] ?? 9) < (RANK[held.source] ?? 9)) best.set(row.t, row);
  }
  for (const r of best.values()) {
    const block = blocks[Math.floor(r.t / HOUR) - first];
    block?.chunks.push(r.chunk_id);
    block?.samples.push({
      t: r.t,
      hr: r.hr !== null && r.hr >= PLAUSIBLE_HR_MIN_BPM && r.hr <= PLAUSIBLE_HR_MAX_BPM ? r.hr : null,
      rr: parseRr(r.rr),
      steps: r.steps,
      skinTempC: r.skin_temp_c,
      spo2Raw: r.spo2_raw,
      state: r.state === null || r.state === 'WAKE' || r.state === 'STILL' || r.state === 'SLEEP' ? r.state : 'UP',
      motionG: r.motion_g,
      auxTempC: r.aux_temp_dc === null ? null : r.aux_temp_dc / 10,
    });
  }
  return blocks;
}

async function same(b: Bench, first = START / HOUR, last = first): Promise<void> {
  expect(await readSeconds(b.driver, b.deviceId, { first, last })).toStrictEqual(await rowByRow(b.driver, b.deviceId, first, last));
}

describe('packed seconds', () => {
  it('gives an ordinary hour without reading it row by row', async () => {
    const b = await bench();
    await b.put(
      {},
      { t: START + 1, rr: '', hr: null, steps: null, skin_temp_c: null, spo2_raw: null, state: null, motion_g: null, aux_temp_dc: null },
      { t: START + 7, rr: '1', hr: 0, steps: 0, skin_temp_c: 0, spo2_raw: 0, state: 'WAKE', motion_g: 0, aux_temp_dc: 0, chunk_id: 0 },
      { t: START + 8, rr: '65535,1,2,3', hr: 255, steps: 65_535, skin_temp_c: 45, spo2_raw: 255, state: 'STILL', motion_g: Math.fround(31.999998), aux_temp_dc: 600, chunk_id: 8_388_607 },
      { t: START + 3_599, state: 'UP', source: 'live' },
    );
    await same(b);
    expect(b.slow()).toBe(0);
  });

  it('keeps empty hours, negative times and times before 1970 in their own block', async () => {
    const b = await bench();
    await b.put({ t: -1 }, { t: 0 }, { t: -HOUR }, { t: -HOUR - 1 }, { t: 3 * HOUR });
    await same(b, -4, 4);
    expect(b.slow()).toBe(0);
  });

  it('takes the best source of a second whatever its place in the alphabet', async () => {
    const b = await bench();
    await b.put(
      { source: 'live', hr: 70 }, { source: 'hrm', hr: 71 }, { hr: 72 },
      { t: START + 1, source: 'hrm', hr: 73 }, { t: START + 1, source: 'live', hr: 74 },
      { t: START + 2, source: 'hrm', hr: 75, state: null },
    );
    await same(b);
    expect(b.slow()).toBe(0);
  });

  const ODD: [string, Partial<Row>][] = [
    ['a temperature between two hundredths', { skin_temp_c: 33.4 + 0.1 * Math.sin(1) }],
    ['a temperature one step from a hundredth', { skin_temp_c: 33.410000000000004 }],
    ['an endless temperature', { skin_temp_c: Infinity }],
    ['a negative temperature', { skin_temp_c: -0.5 }],
    ['a movement with 53 bits', { motion_g: 0.1 + 0.2 }],
    ['the smallest movement', { motion_g: 5e-324 }],
    ['the largest movement', { motion_g: Number.MAX_VALUE }],
    ['an endless movement', { motion_g: Infinity }],
    ['a movement of minus infinity', { motion_g: -Infinity }],
    ['a negative movement', { motion_g: -0.25 }],
    ['a movement just past the largest', { motion_g: 32 }],
    ['a heart rate past a byte', { hr: 256 }],
    ['the code for no heart rate', { hr: 511 }],
    ['a heart rate with a fraction', { hr: 61.5 }],
    ['a negative heart rate', { hr: -1 }],
    ['a step count past its bits', { steps: 262_143 }],
    ['the largest safe step count', { steps: Number.MAX_SAFE_INTEGER }],
    ['the code for no blood oxygen', { spo2_raw: 511 }],
    ['a negative second temperature', { aux_temp_dc: -12 }],
    ['the code for no second temperature', { aux_temp_dc: 2_047 }],
    ['the code for no chunk', { chunk_id: 16_777_215 }],
    ['a chunk past its bits', { chunk_id: 2 ** 33 }],
    ['beats with quotes', { rr: '812,"790"' }],
    ['beats with letters', { rr: 'é,812,😀' }],
    ['beats with a stray comma', { rr: '812,,790' }],
    ['beats that end early', { rr: '812,' }],
    ['beats with a leading zero', { rr: '0812' }],
    ['a beat of minus zero', { rr: '-0' }],
    ['a beat of zero', { rr: '0' }],
    ['beats that look like a second of their own', { rr: '4503599627370496,1,1' }],
    ['beats with brackets', { rr: '812],[790' }],
    ['a list inside the beats', { rr: '812,[1]' }],
    ['an endless beat', { rr: '1e999' }],
    ['null as a beat', { rr: 'null' }],
  ];
  for (const [name, odd] of ODD) {
    it(`reads ${name} exactly, by falling back for that hour alone`, async () => {
      const b = await bench();
      await b.put({ t: START - 1 }, {}, { t: START + 1, ...odd }, { t: START + 2 }, { t: START + HOUR });
      await same(b, START / HOUR - 1, START / HOUR + 1);
      expect(b.slow()).toBe(1);
    });
  }

  it('never takes a beat for the start of a second', async () => {
    for (const header of [2 ** 49, 2 ** 52]) {
      const secondOne = String(header + 2 ** 37);
      for (const rr of [String(header), secondOne, `812,${secondOne}`, `${secondOne},812`, `${secondOne},812,790`, `${secondOne},${secondOne},${secondOne}`, `${secondOne},812,790,${secondOne}`, `${header / 1e3}e3`]) {
        for (const source of ['history', 'live']) {
          const b = await bench();
          await b.put({ source, rr }, { t: START + 1 }, { t: START + 2, aux_temp_dc: null, steps: null }, { t: START + 3 });
          await same(b);
        }
      }
    }
  });

  it('leaves a number past 2^53 to the driver, as before', async () => {
    const b = await bench();
    await b.put({ steps: 2 ** 60 });
    await expect(readSeconds(b.driver, b.deviceId, { first: START / HOUR, last: START / HOUR })).rejects.toThrow('too large');
    expect(b.slow()).toBe(1);
  });

  it('reads beats SQLite and JavaScript write in another way', async () => {
    const b = await bench();
    await b.put({ rr: ' 812 , 790' }, { t: START + 1, rr: '812.5,8e2' }, { t: START + 2, rr: '100000000000001' });
    await same(b);
  });

  it('gives minus zero back as the zero SQLite stores', async () => {
    const b = await bench();
    await b.put({ motion_g: -0, skin_temp_c: -0 });
    await same(b);
  });

  it('holds every hundredth, every tenth and every heart rate', async () => {
    const b = await bench();
    const rows: Partial<Row>[] = [];
    for (let i = 0; i < 8_192; i++) rows.push({ t: START + i, skin_temp_c: i / 100, aux_temp_dc: i % 1_024, hr: i % 256, spo2_raw: (i >> 3) % 256, steps: i * 8, chunk_id: i * 1_023 });
    await b.driver.transaction(async (tx) => {
      for (const part of rows) {
        const r = { ...PLAIN, ...part };
        await tx.run('INSERT INTO samples_1hz (device_id, t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc, chunk_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [b.deviceId, r.t, r.source, r.hr, r.rr, r.steps, r.skin_temp_c, r.spo2_raw, r.state, r.motion_g, r.aux_temp_dc, r.chunk_id]);
      }
    });
    await same(b, START / HOUR, START / HOUR + 2);
    expect(b.slow()).toBe(0);
  });

  it('gives the same bits for random rows, ordinary and not', async () => {
    const random = lcg(20_261_225);
    const pick = <T>(items: readonly T[]): T => {
      const item = items[Math.floor(random() * items.length)];
      if (item === undefined) throw new Error('nothing to pick');
      return item;
    };
    const float = new Float32Array(1);
    const bits = new Uint32Array(float.buffer);
    const anyFloat = (): number | null => {
      bits[0] = random() * 2 ** 32;
      const value = float[0] ?? 0;
      return Number.isNaN(value) ? null : value;
    };
    const b = await bench();
    await b.driver.transaction(async (tx) => {
      for (let hour = 0; hour < 60; hour++) {
        const odd = hour % 3 === 0 ? 0.002 : 0;
        for (let i = 0; i < HOUR; i += 1 + Math.floor(random() * 20)) {
          const strange = random() < odd;
          await tx.run('INSERT INTO samples_1hz (device_id, t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc, chunk_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            b.deviceId,
            START + hour * HOUR + i,
            pick(['history', 'live', 'hrm']),
            pick([null, Math.floor(random() * 256)]),
            Array.from({ length: Math.floor(random() * 5) }, () => 1 + Math.floor(random() * 65_535)).join(','),
            pick([null, Math.floor(random() * 65_536)]),
            strange ? random() * 50 : pick([null, Math.round(random() * 4_500) / 100]),
            pick([null, Math.floor(random() * 256)]),
            pick([null, 'WAKE', 'STILL', 'SLEEP', 'UP']),
            strange ? anyFloat() : pick([null, Math.fround(0.001 + random() * 8)]),
            pick([null, Math.floor(random() * 601)]),
            pick([null, Math.floor(random() * 100_000)]),
          ]);
        }
      }
    });
    await same(b, START / HOUR, START / HOUR + 59);
    expect(b.slow()).toBeGreaterThan(0);
    expect(b.slow()).toBeLessThan(21);
  });
});
