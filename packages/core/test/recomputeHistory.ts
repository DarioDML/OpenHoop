import type { Profile } from '@openhoop/analytics';
import {
  ALGO_CHOICES_KEY,
  bindActivityStore,
  clearOwedRecompute,
  earliestNewHistory,
  loadOwedRecompute,
  markRecomputeOwed,
  noteTzOffset,
  observedMaxHr,
  openStore,
  recomputeDays,
  recomputeInputsKey,
  serializeAlgoChoices,
} from '../src/index';
import type { AlgoChoices, EventRow, SampleRow, SqlDriver, Store } from '../src/index';
import { openStrictDriver } from './strictDriver';

const HOUR_S = 3_600;
const DAY_S = 24 * HOUR_S;
const BACK_S = 2 * DAY_S;
const START_S = Date.UTC(2026, 4, 4) / 1000;
const ALL = Number.MAX_SAFE_INTEGER;
/**
 * How a phone looks back after a sync: always two days, as before; as the app does now; always over everything; or, to show that this
 * test notices a mistake, from the first new reading without asking whether anything else changed.
 */
type LookBack = 'two-days' | 'app' | 'everything' | 'unchecked';
export type Choice = <T>(items: readonly T[]) => T;

export function randomOf(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

class StoppedError extends Error {}

/** The band's memory of one wearer: when they slept, moved and wore it, made up as time goes on. */
class Wearer {
  private readonly spans: { from: number; to: number; kind: 'awake' | 'asleep' | 'busy' | 'off' }[] = [];
  /** `everyS` leaves out readings, so that a history costs less to calculate; the times of sleep, wear and new readings stay as they are. */
  constructor(private readonly random: () => number, private readonly everyS: number) {}

  private extend(to: number): void {
    const { random, spans } = this;
    for (let from = spans.at(-1)?.to ?? START_S; from < to; from = spans.at(-1)?.to ?? to) {
      const hour = (((from - START_S) % DAY_S) + DAY_S) % DAY_S / HOUR_S;
      const late = hour >= 21 || hour < 5;
      const before = spans.at(-1)?.kind;
      const roll = random();
      const kind = before === 'asleep' ? (roll < 0.9 ? 'awake' : 'off') : roll < (late ? 0.65 : 0.12) ? 'asleep' : roll < 0.9 ? (random() < 0.15 ? 'busy' : 'awake') : 'off';
      const hours = kind === 'asleep' ? (late ? 0.3 + random() * 8 : 0.2 + random() * 3) : kind === 'busy' ? 0.3 + random() : kind === 'off' ? random() * (random() < 0.1 ? 40 : 3) : 0.2 + random() * (late ? 2 : 6);
      spans.push({ from, to: from + Math.max(60, Math.round(hours * HOUR_S)), kind });
    }
  }

  rows(deviceId: number, from: number, to: number): SampleRow[] {
    this.extend(to);
    const out: SampleRow[] = [];
    for (const span of this.spans) {
      if (span.kind === 'off') continue;
      const asleep = span.kind === 'asleep';
      const base = asleep ? 50 : span.kind === 'busy' ? 135 : 72;
      for (let t = Math.ceil(Math.max(from, span.from) / this.everyS) * this.everyS; t < Math.min(to, span.to); t += this.everyS) {
        const wave = Math.sin(t / 700) + 0.5 * Math.sin(t / 97);
        const hr = Math.round(base + 4 * wave);
        out.push({
          deviceId, t, source: 'history', hr, rr: asleep ? [Math.round(60_000 / hr + 30 * Math.sin(t / 2.1))] : [], steps: Math.floor(t / (asleep ? 4_000 : 3)) % 65_536,
          skinTempC: Math.round((asleep ? 34 : 32.5) * 100 + 20 * wave) / 100, spo2Raw: asleep && t % 1_200 < 10 ? 96 : null, state: asleep ? 'SLEEP' : span.kind === 'busy' ? 'UP' : 'WAKE',
          motionG: Math.fround(asleep ? 0.008 : span.kind === 'busy' ? 0.8 : 0.15 + 0.02 * wave), auxTempC: null, hrQuality: 200, chunkId: null,
        });
      }
    }
    return out;
  }

  wear(deviceId: number, from: number, to: number): EventRow[] {
    this.extend(to);
    return this.spans.flatMap((span, i) => {
      const was = this.spans[i - 1]?.kind === 'off';
      const is = span.kind === 'off';
      if (span.from < from || span.from >= to || (i > 0 && was === is)) return [];
      return [{ deviceId, t: span.from, event: is ? 10 : 9, name: is ? 'WRIST_OFF' : 'WRIST_ON', payloadHex: '' }];
    });
  }
}

/** One phone, going through the same steps as `controller.ts`: what it marks, what it asks to calculate, and what it does when that fails. */
class Phone {
  profile: Profile = { maxHr: 190, birthYear: 1990, restingHr: null };
  choices: AlgoChoices = {};
  private stopAt: 'before' | 'after' | null = null;
  private constructor(readonly store: Store, readonly deviceId: number, private readonly lookBack: LookBack) {}

  static async open(lookBack: LookBack): Promise<Phone> {
    const driver = openStrictDriver();
    let phone: Phone | null = null;
    const watched: SqlDriver = {
      ...driver,
      transaction: async (work, options) => {
        const stop = phone?.stopAt ?? null;
        if (stop === 'before') throw new StoppedError('the app was closed');
        const out = await driver.transaction(work, options);
        if (stop === 'after') throw new StoppedError('the app was closed');
        return out;
      },
    };
    const store = await openStore(watched);
    const { id } = await store.upsertDevice({ bleId: 'sim', name: 'SIM', model: '5.0', firmware: null, serial: 'SIM', ownerSince: null, configSnapshot: null });
    phone = new Phone(store, id, lookBack);
    return phone;
  }

  async recompute(asked: number | null, nowS: number, offsetS: number, newFrom: number | null = null): Promise<number> {
    const { store, deviceId } = this;
    await noteTzOffset(store, deviceId, nowS, () => offsetS);
    const owed = await markRecomputeOwed(store, deviceId, asked ?? 0);
    const unchecked = this.lookBack === 'unchecked' && newFrom !== null && asked === owed.from;
    const from = this.lookBack === 'everything' ? 0 : unchecked ? newFrom : owed.from;
    const observed = (await observedMaxHr(store, deviceId, 36))?.bpm ?? null;
    const profile = { ...this.profile, observedMaxHr: observed };
    const days = await recomputeDays(store, {
      deviceId, from, to: ALL, nowS, profile, tzOffsetS: offsetS, choices: this.choices,
      ...(this.lookBack === 'app' && newFrom !== null && asked === owed.from ? { newFrom } : {}),
    });
    await clearOwedRecompute(store, deviceId, owed);
    return days.length;
  }

  /** Runs a step that is cut off half-way, and what the app does at its next start. */
  async cutOff(when: 'before' | 'after', step: () => Promise<number>, nowS: number, offsetS: number): Promise<void> {
    this.stopAt = when;
    try {
      await step();
    } catch (error) {
      if (!(error instanceof StoppedError)) throw error;
    } finally {
      this.stopAt = null;
    }
    const owed = await loadOwedRecompute(this.store, this.deviceId);
    if (owed !== null) await this.recompute(owed.from, nowS, offsetS);
  }

  /** Every derived table, apart from the row numbers that count how often a day was written. */
  async stored(): Promise<Record<string, string>> {
    const { driver } = this.store;
    const read = async (sql: string): Promise<string> => JSON.stringify(await driver.all(sql));
    return {
      daily_metrics: await read('SELECT * FROM daily_metrics ORDER BY device_id, day'),
      sleep_stages: await read('SELECT * FROM sleep_stages ORDER BY device_id, t'),
      sleeps: await read('SELECT device_id, day, onset, offset, asleep_s, in_bed_s, nap FROM sleeps ORDER BY device_id, onset, offset'),
      workouts: await read('SELECT device_id, day, start, end, zone_seconds, avg_hr, max_hr, source, label FROM workouts ORDER BY device_id, start, end, source'),
      baselines: await read('SELECT * FROM baselines ORDER BY 1, 2, 3'),
    };
  }
}

export interface HistoryResult {
  steps: string[];
  /** Syncs that calculated less than two days back. */
  shortCuts: number;
  syncs: number;
  /** Steps after which even two days back left something that a calculation over everything does not. */
  behindEverything: string[];
}

export class HistoryMismatch extends Error {
  constructor(seed: number, steps: readonly string[], detail: string) {
    super(`seed ${seed}, step ${steps.length}: ${detail}\n${steps.join('\n')}`);
  }
}

function firstDifference(a: string, b: string): string {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `at ${i}: …${a.slice(Math.max(0, i - 160), i + 60)}\n  against …${b.slice(Math.max(0, i - 60), i + 60)}`;
}

/** A made-up history on phones that look back differently, compared byte for byte after every step. */
export async function runHistory(seed: number, count: number, { everythingEvery = 4, lookBack = 'app', everyS = 1 }: { everythingEvery?: number; lookBack?: 'app' | 'unchecked'; everyS?: number } = {}): Promise<HistoryResult> {
  const random = randomOf(seed);
  const pick: Choice = (items) => {
    const item = items[Math.floor(random() * items.length)];
    if (item === undefined) throw new Error('nothing to pick');
    return item;
  };
  const wearer = new Wearer(randomOf(seed ^ 0x5f3759df), everyS);
  const phones = [await Phone.open('two-days'), await Phone.open(lookBack)] as const;
  const [twoDays, app] = phones;
  const everything = await Phone.open('everything');
  const all = [...phones, everything];
  const id = app.deviceId;
  const steps: string[] = [];
  const behindEverything: string[] = [];
  let now = START_S + Math.round((30 + random() * 40) * HOUR_S);
  let offsetS = pick([0, 7_200, -18_000, 34_200]);
  let bandUpTo = START_S;
  let clockAheadS = 0;
  let syncs = 0;
  let shortCuts = 0;
  let late: SampleRow[] = [];
  let lateWear: EventRow[] = [];
  const hoursAgo = (t: number): string => ((now - t) / HOUR_S).toFixed(1);

  const sync = async (upTo: number, cut: 'before' | 'after' | null): Promise<void> => {
    let rows = wearer.rows(id, bandUpTo, upTo);
    let wear = wearer.wear(id, bandUpTo, upTo);
    const held = random();
    const hold = <R extends { t: number }>(items: R[], from: number, to: number): R[] => items.filter((r) => r.t >= from && r.t < to);
    const early = late;
    const earlyWear = lateWear;
    late = [];
    lateWear = [];
    if (held < 0.15 && rows.length > 0) {
      const from = pick(rows).t;
      late = hold(rows, from, from + Math.round(random() * 2 * HOUR_S));
      const gone = new Set(late.map((r) => r.t));
      rows = rows.filter((r) => !gone.has(r.t));
    } else if (held < 0.3) {
      lateWear = wear.slice(-1);
      wear = wear.slice(0, -1);
    }
    rows = [...early, ...rows.map((r) => (clockAheadS === 0 ? r : { ...r, t: r.t + clockAheadS }))];
    const newest = rows.reduce<number | null>((latest, r) => (latest === null || r.t > latest ? r.t : latest), null);
    const skewed = random() < 0.1 ? 300 : 0;
    const calculated: number[] = [];
    for (const phone of all) {
      const { store } = phone;
      const earliest = await earliestNewHistory(store, id);
      const since = earliest === null ? null : earliest - BACK_S;
      const work = async (): Promise<void> => {
        await markRecomputeOwed(store, id, since ?? 0);
        const before = (await store.getSyncState(id))?.newestSampleT ?? null;
        await store.commitChunk({ deviceId: id, endToken: null, frames: [new Uint8Array([syncs & 255, syncs >> 8])], clockOffsetS: skewed, receivedAt: now }, rows, {
          unknownFrames: 0,
          events: [...earlyWear, ...wear],
          console: [],
          syncState: { deviceId: id, lastEndToken: null, lastSyncAt: now, newestSampleT: newest === null ? before : Math.max(before ?? newest, newest), readPage: null, writePage: null, trimPage: null, totalPages: null },
        });
      };
      await work();
      const calculate = (): Promise<number> => phone.recompute(since, now, offsetS, earliest);
      if (cut === null) calculated.push(await calculate());
      else await phone.cutOff(cut, calculate, now, offsetS);
    }
    bandUpTo = upTo;
    syncs++;
    if ((calculated[1] ?? 0) < (calculated[0] ?? 0)) shortCuts++;
  };

  const everywhere = async (since: number | null, change: (phone: Phone) => Promise<void>, calculated = true): Promise<void> => {
    for (const phone of all) {
      await change(phone);
      if (calculated) await phone.recompute(since, now, offsetS);
    }
  };

  const changes: Record<string, () => Promise<string>> = {
    sync: async () => {
      now += Math.round((random() < 0.5 ? random() * 4 : random() * 20) * HOUR_S);
      const partly = random() < 0.12 ? Math.round(random() * 6 * HOUR_S) : 0;
      const cut = random() < 0.1 ? pick(['before', 'after'] as const) : null;
      await sync(Math.max(bandUpTo, now - partly), cut);
      return `up to ${partly / HOUR_S}h ago${cut === null ? '' : `, cut off ${cut} writing`}, ${late.length} readings and ${lateWear.length} wear events held back`;
    },
    live: async () => {
      const from = now;
      now += Math.round(random() * HOUR_S);
      const source = pick(['live', 'hrm'] as const);
      const rows = wearer.rows(id, from, now).map((r) => ({ ...r, source, chunkId: null }));
      for (const phone of all) await phone.store.insertSamples(rows);
      return `${rows.length} readings`;
    },
    zone: async () => {
      offsetS += pick([-9, -6, -1, 1, 5.5, 8]) * HOUR_S;
      offsetS = Math.max(-11 * HOUR_S, Math.min(14 * HOUR_S, offsetS));
      if (random() < 0.5) for (const phone of all) await noteTzOffset(phone.store, id, now, () => offsetS);
      return `to ${offsetS / HOUR_S}h`;
    },
    sleepEdit: async () => {
      const day = pick(await twoDays.store.listDays(id, '0000-01-01', '9999-12-31'));
      const period = day.sleep.periods.length === 0 ? null : pick(day.sleep.periods);
      const kind = period === null ? 'add' : pick(['add', 'move', 'remove', 'main', 'nap'] as const);
      const onset = period === null || kind === 'add' ? Math.min(now - 2 * HOUR_S, day.start + Math.round(random() * DAY_S)) : period.onset + (kind === 'move' ? Math.round((random() - 0.5) * 3 * HOUR_S) : 0);
      const end = period === null || kind === 'add' ? onset + Math.round((0.3 + random() * 1.6) * HOUR_S) : Math.max(onset + 600, Math.min(now, period.offset + 1));
      const target = period === null || kind === 'add' ? null : period;
      const reaches = Math.min(onset, target?.onset ?? onset) - DAY_S;
      const told = random() < 0.85;
      await everywhere(reaches, async ({ store }) => void (await store.saveSleepEdit({ id: null, deviceId: id, targetOnset: target?.onset ?? null, targetOffset: target?.offset ?? null, onset, offset: end, createdAt: now, removed: kind === 'remove', ...(kind === 'main' || kind === 'nap' ? { role: kind } : {}) })), told);
      return `${kind} ${hoursAgo(onset)}h to ${hoursAgo(end)}h ago${told ? '' : ', app closed before calculating'}`;
    },
    sleepUndo: async () => {
      const edit = (await twoDays.store.listSleepEdits(id)).at(-1);
      if (edit === undefined) return 'nothing to undo';
      await everywhere(Math.min(edit.onset, edit.targetOnset ?? edit.onset) - DAY_S, async ({ store }) => void (await store.deleteSleepEdit(id, edit.id)));
      return `${hoursAgo(edit.onset)}h ago`;
    },
    activity: async () => {
      const start = now - Math.round(random() * 3.5 * DAY_S);
      const end = Math.min(now, start + Math.round((0.2 + random() * 2) * HOUR_S));
      const told = random() < 0.85;
      await everywhere(start, async ({ store }) => {
        await store.driver.run("INSERT INTO activities (device_id, source, type, start, end, created_at, updated_at) VALUES (?, 'manual', 'run', ?, ?, ?, ?)", [id, start, Math.max(end, start + 60), now, now]);
      }, told);
      return `${hoursAgo(start)}h ago${told ? '' : ', app closed before calculating'}`;
    },
    activityGone: async () => {
      const row = (await bindActivityStore(twoDays.store.driver).list(id)).at(-1);
      if (row === undefined) return 'none';
      await everywhere(row.start, async ({ store }) => bindActivityStore(store.driver).remove(row.id));
      return `${hoursAgo(row.start)}h ago`;
    },
    strength: async () => {
      const start = now - Math.round(random() * 2.5 * DAY_S);
      await everywhere(start, async ({ store }) => {
        await store.driver.run("INSERT INTO strength_sessions (day, name, started_at, ended_at) VALUES ('2026-05-05', 'Gym', ?, ?)", [start, start + 2_400]);
      }, random() < 0.7);
      return `${hoursAgo(start)}h ago`;
    },
    journal: async () => {
      for (const { store } of all) await store.driver.run("INSERT INTO journal (device_id, day, entry, created_at) VALUES (?, '2026-05-05', 'late coffee', ?)", [id, now]);
      return '';
    },
    wearFix: async () => {
      const t = now - Math.round(random() * 3 * DAY_S);
      const event = pick([9, 10]);
      for (const { store } of all) await store.driver.run("INSERT INTO events (device_id, t, event, name, payload_hex) VALUES (?, ?, ?, 'WRIST', '')", [id, t, event]);
      return `${event === 9 ? 'on' : 'off'} ${hoursAgo(t)}h ago, seen late`;
    },
    profile: async () => {
      const profile: Profile = { maxHr: pick([175, 185, 195, 205]), birthYear: pick([1970, 1990, 2001]), restingHr: pick([null, 48, 61]) };
      const told = random() < 0.8;
      await everywhere(null, async (phone) => void (phone.profile = profile), told);
      return JSON.stringify(profile) + (told ? '' : ', app closed before calculating');
    },
    choices: async () => {
      const choices: AlgoChoices = pick([{}, { maxHr: 'hrmax.observed60s@1' }, { stages: 'stages.nn-hmm30s@2' }, { skinTemp: 'temp.night-mean@3', respiratory: 'resp.rsa@2' }]);
      await everywhere(null, async (phone) => {
        phone.choices = choices;
        await phone.store.setSetting(ALGO_CHOICES_KEY, serializeAlgoChoices(choices));
      });
      return JSON.stringify(choices);
    },
    csvImport: async () => {
      const from = Math.max(START_S - DAY_S, now - Math.round(random() * 4 * DAY_S));
      const newest = (await twoDays.store.getSyncState(id))?.newestSampleT ?? from;
      const rows = Array.from({ length: Math.max(0, Math.min(Math.round(random() * 3 * HOUR_S), newest - from)) }, (_, i): SampleRow => ({
        deviceId: id, t: from + i, source: 'history', hr: 64, rr: [], steps: null, skinTempC: 33.1, spo2Raw: null, state: 'STILL', motionG: 0.05, chunkId: null,
      }));
      if (rows.length === 0) return 'nothing';
      await everywhere(from - BACK_S, async ({ store }) => void (await store.insertSamples(rows)));
      return `${rows.length} readings from ${hoursAgo(from)}h ago`;
    },
    clock: async () => {
      clockAheadS = clockAheadS === 0 ? pick([-3_600, -90, 40, 115]) : 0;
      return `band ${clockAheadS}s ahead`;
    },
    prune: async () => {
      const before = now - pick([3, 7]) * DAY_S;
      for (const { store } of all) {
        await store.driver.run('UPDATE samples_1hz SET chunk_id = NULL WHERE device_id = ? AND t < ?', [id, before]);
      }
      return `raw bytes before ${hoursAgo(before)}h ago`;
    },
    typedWorkout: async () => {
      const day = pick(await twoDays.store.listDays(id, '0000-01-01', '9999-12-31'));
      for (const { store } of all) {
        const held = await store.getDay(id, day.day);
        if (held === null) continue;
        await store.replaceDay({ ...held, workouts: [...held.workouts, { start: held.start + 600, end: held.start + 1_800, zoneSeconds: [0, 0, 1_200, 0, 0, 0], avgHr: 120, maxHr: 140, source: 'manual', label: 'row' }] });
      }
      return day.day;
    },
  };
  const weights: [string, number][] = [
    ['sync', 30], ['live', 5], ['zone', 3], ['sleepEdit', 5], ['sleepUndo', 3], ['activity', 4], ['activityGone', 2], ['strength', 2], ['journal', 1], ['wearFix', 2], ['profile', 1], ['choices', 1], ['csvImport', 2], ['clock', 2], ['prune', 1], ['typedWorkout', 1],
  ];
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  const next = (): string => {
    let roll = random() * total;
    for (const [name, weight] of weights) if ((roll -= weight) < 0) return name;
    return 'sync';
  };

  for (let i = 0; i < count; i++) {
    const name = i === 0 ? 'sync' : next();
    const change = changes[name];
    if (change === undefined) throw new Error(name);
    steps.push(`${i + 1}. ${name} at +${((now - START_S) / HOUR_S).toFixed(1)}h`);
    steps[i] += `: ${await change()}`;
    const [was, is] = [await twoDays.stored(), await app.stored()];
    for (const table of Object.keys(was)) {
      const a = was[table] ?? '';
      const b = is[table] ?? '';
      if (a !== b) throw new HistoryMismatch(seed, steps, `${table} ${firstDifference(b, a)}`);
    }
    if (i % everythingEvery !== everythingEvery - 1) continue;
    await everything.recompute(null, now, offsetS);
    const whole = await everything.stored();
    if (JSON.stringify(whole) !== JSON.stringify(is)) behindEverything.push(steps[i] ?? '');
  }
  if (lookBack === 'app' && syncs > 1 && (await app.store.getSetting(recomputeInputsKey(id))) === null) throw new Error('the app never noted its inputs');
  for (const phone of all) await phone.store.driver.close();
  return { steps, shortCuts, syncs, behindEverything };
}
