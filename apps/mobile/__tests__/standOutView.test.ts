import type { DayRecord } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { STAND_OUT_KEYS } from '@/data/standOut';
import { standOutMethod, standOutView, type StandOutText, type StandOutView } from '@/data/standOutView';
import type { Language, Units } from '@/data/types';
import type { JournalAnswer } from '@/data/userData';
import { allTranslations, translate } from '@/i18n';

import { FIRST_DAY, SPREAD, USUAL, standOutDay, usualDays, type Recording, type StandOutValues } from './support/standOutDays';

/** The first day is only there to have been recorded before the second night. */
const BEFORE = 31;
const DAY = addDays(FIRST_DAY, BEFORE);
const CUT_AT_3: Partial<Recording> = {
  wake: 3,
  recorded: [
    [-1, 3],
    [9, 23],
  ],
};

function text(language: Language = 'en', units: Units = 'metric'): StandOutText {
  return { t: (key, params) => translate(language, key, params), language, units };
}

type Journal = Record<string, Record<string, JournalAnswer>>;

function viewOf(values: Partial<StandOutValues>, into: StandOutText = text(), journal: Journal = {}, before: DayRecord[] = usualDays(BEFORE), over: Partial<DayRecord> = {}): StandOutView {
  const day = addDays(before[before.length - 1]?.day ?? FIRST_DAY, 1);
  const days = [...before, standOutDay(day, values, over), standOutDay(addDays(day, 1))];
  return standOutView({ days, index: before.length, journal, questions: null }, into);
}

function newest(values: Partial<StandOutValues>, recording: Partial<Recording>, into: StandOutText = text()): StandOutView {
  return standOutView({ days: [...usualDays(BEFORE), standOutDay(DAY, values, {}, recording)], index: BEFORE, journal: {}, questions: null }, into);
}

function farOff(): StandOutValues {
  const values = { ...USUAL };
  STAND_OUT_KEYS.forEach((key, k) => {
    values[key] = USUAL[key] - (6 + k / 4) * SPREAD[key];
  });
  return values;
}

describe('the answer', () => {
  it('"Nothing stood out" is complete: no rows under it, and only about what was compared', () => {
    const view = viewOf({});
    expect(view).toMatchObject({ kind: 'compared', headline: 'Nothing stood out', findings: [], more: null, caution: null, notCompared: [], logged: [], history: [] });
    expect(view.body).toBe('None of the values compared was further from your normal range than your own days usually get.');
    expect(view.comparedNames).toHaveLength(STAND_OUT_KEYS.length);
  });

  it('counts what stood out', () => {
    expect(viewOf({ restingHr: 60 })).toMatchObject({ headline: '1 value stood out', body: null, more: null });
    expect(viewOf({ restingHr: 60, hrv: 30 }, text('nl')).headline).toBe('2 waarden vielen op');
  });

  it('counts all of them and says how many are not listed', () => {
    const view = viewOf(farOff());
    const total = Number(/^\d+/.exec(view.headline)?.[0]);
    expect(view.findings).toHaveLength(5);
    expect(total).toBeGreaterThan(5);
    expect(view.more).toBe(total - 5 === 1 ? '1 more value stood out, less far.' : `${total - 5} more values stood out, less far.`);
    expect(viewOf(farOff(), text('nl')).more).toMatch(/^Nog \d/);
  });

  it('says how many nights are missing', () => {
    expect(viewOf({ restingHr: 90 }, text(), {}, usualDays(2))).toMatchObject({ kind: 'needs-history', headline: '2 more nights needed', findings: [] });
    expect(viewOf({ restingHr: 90 }, text('nl'), {}, usualDays(3)).headline).toBe('Nog 1 nacht nodig');
  });

  it('names a night that had not ended, and one that has only just', () => {
    expect(newest({}, { end: 5, wake: 5 })).toMatchObject({ headline: 'Nothing to compare', body: 'The recording ends before you got up. Sync again after you have been up for a few minutes.' });
    const fresh = newest({ restingHr: 60 }, { end: 7 + 10 / 60 });
    expect(fresh.findings).toHaveLength(1);
    expect(fresh.caution).toBe('You have only just got up, so your night may still be running. This can change after the next sync.');
    expect(newest({}, { end: 9 }).caution).toBeNull();
  });

  it('has an answer before any day is recorded', () => {
    expect(standOutView({ days: [], index: -1, journal: {}, questions: null }, text())).toMatchObject({ kind: 'no-values', headline: 'Nothing to compare', logged: [], history: [] });
  });
});

describe('what was not compared', () => {
  it('is listed with its reason', () => {
    const view = newest({}, { end: 9 });
    expect(view.headline).toBe('Nothing stood out');
    expect(view.notCompared).toEqual([
      { key: 'steps', name: 'Steps', reason: 'the day is not over' },
      { key: 'load', name: 'Load', reason: 'the day is not over' },
    ]);
  });

  it.each<[string, Partial<DayRecord>, string, string]>([
    ['no value', { hrv: { value: null, reason: 'low-coverage', coverage: null, algo: 'x' } }, 'no value', 'geen waarde'],
    ['too little signal', { hrv: { ...standOutDay(DAY).hrv, coverage: 0.2 } }, 'too little signal', 'te weinig signaal'],
  ])('%s', (_, over, en, nl) => {
    expect(viewOf({}, text(), {}, usualDays(BEFORE), over).notCompared).toEqual([{ key: 'hrv', name: 'HRV', reason: en }]);
    expect(viewOf({}, text('nl'), {}, usualDays(BEFORE), over).notCompared[0]?.reason).toBe(nl);
  });

  it('is never a number of its own, except the nights still needed', () => {
    const before = usualDays(BEFORE).map((d, i) => (i < BEFORE - 3 ? { ...d, spo2: { value: null, reason: 'no-data', coverage: null, algo: d.spo2.algo } } : d));
    expect(viewOf({}, text(), {}, before).notCompared).toEqual([{ key: 'spo2', name: 'Blood oxygen', reason: '1 more night needed' }]);
  });
});

describe('a finding', () => {
  it.each<[Partial<StandOutValues>, string, string]>([
    [{ restingHr: 60 }, 'Resting heart rate was higher than on 30 of your 30 usual nights', '60 bpm. That is 8 bpm above your normal range of 48 to 52 bpm.'],
    [{ hrv: 30 }, 'HRV was lower than on 30 of your 30 usual nights', '30 ms. That is 24 ms below your normal range of 54 to 66 ms.'],
    [{ asleepH: 4 }, 'You slept less than on 30 of your 30 usual nights', '4 h. That is 2 h 59 min below your normal range of 6 h 59 min to 8 h 1 min.'],
    [{ steps: 25000 }, 'You took more steps than on 30 of your 30 usual days', '25000. That is 15474 above your normal range of 6474 to 9526.'],
    [{ load: 21 }, 'Load was higher than on 30 of your 30 usual days', '100. That is 55 above your normal range of 31 to 45.'],
  ])('%j reads as a direction and a distance', (values, sentence, detail) => {
    const [finding] = viewOf(values).findings;
    expect(finding?.sentence).toBe(sentence);
    expect(finding?.detail).toBe(detail);
  });

  it('counts usual nights only, so the sentence is true when an unusual night was further out', () => {
    const before = usualDays(BEFORE);
    const own = before[20];
    if (own === undefined) throw new Error('no day 20');
    before[20] = { ...standOutDay(own.day, { restingHr: 80 }), offNight: { algo: 'x', reason: null, flagged: true, level: 'first', run: 1, signals: [], checks: [] } };
    expect(viewOf({ restingHr: 60 }, text(), {}, before).findings[0]?.sentence).toBe('Resting heart rate was higher than on 29 of your 29 usual nights');
  });

  it('prints the range of the app, and says so when that range also covers the value', () => {
    const before = usualDays(BEFORE).map((d, i) => (i % 3 === 0 ? standOutDay(d.day, { restingHr: 75 }, {}, CUT_AT_3) : d));
    const [finding] = viewOf({ restingHr: 60 }, text(), {}, before).findings;
    expect(finding?.sentence).toContain('of your 20 usual nights');
    expect(finding?.detail).toMatch(/^60 bpm\. Your normal range of \d+ to \d+ bpm also counts nights or days that are not compared here\.$/);
  });

  it('uses the chosen temperature unit, with the distance as a difference', () => {
    expect(viewOf({ skinTemp: 35 }).findings[0]?.detail).toBe('35.0 °C. That is 1.7 °C above your normal range of 32.7 to 33.3 °C.');
    expect(viewOf({ skinTemp: 35 }, text('en', 'imperial')).findings[0]?.detail).toBe('95.0 °F. That is 3.1 °F above your normal range of 90.9 to 91.9 °F.');
  });

  it('opens the page of its own value on that day', () => {
    expect(viewOf({ restingHr: 60 }).findings[0]?.href).toBe(`/health/vital/resting-heart-rate?day=${DAY}`);
    expect(viewOf({ steps: 25000 }).findings[0]?.href).toEqual({ pathname: '/training/steps', params: { day: DAY } });
    expect(viewOf({ load: 21 }).findings[0]?.href).toEqual({ pathname: '/training', params: { day: DAY, range: 'day' } });
    expect(viewOf({ asleepH: 4 }).findings[0]?.href).toEqual({ pathname: '/sleep', params: { day: DAY, range: 'day' } });
  });

  it('reads in Dutch with a decimal comma', () => {
    const [finding] = viewOf({ respiratoryRate: 18 }, text('nl')).findings;
    expect(finding?.sentence).toBe('Ademfrequentie was hoger dan in 30 van je 30 gewone nachten');
    expect(finding?.detail).toBe('18,0 /min. Dat is 3,5 /min boven je normale bereik van 13,5 tot 14,5 /min.');
  });
});

describe('what the user logged', () => {
  const journal: Journal = { [DAY]: { alcohol: 2, sauna: true, water: 0, nap: false } };

  it('stands apart from the findings and changes nothing about them', () => {
    const view = viewOf({ restingHr: 60 }, text(), journal);
    expect(view.logged).toEqual([
      { id: 'alcohol', name: 'Alcohol', value: '2 drinks' },
      { id: 'sauna', name: 'Sauna', value: null },
    ]);
    const plain = viewOf({ restingHr: 60 });
    expect(view.findings).toEqual(plain.findings);
    expect(view.headline).toBe(plain.headline);
  });

  it.each<[string, Record<string, JournalAnswer>, readonly string[] | null, string, string]>([
    ['one drink', { alcohol: 1 }, null, '1 drink', '1 drankje'],
    ['drinks', { alcohol: 3 }, null, '3 drinks', '3 drankjes'],
    ['one glass', { water: 1 }, ['water'], '1 glass', '1 glas'],
    ['glasses', { water: 2 }, ['water'], '2 glasses', '2 glazen'],
    ['one cup', { caffeine: 1 }, ['caffeine'], '1 cup', '1 kopje'],
    ['cups', { caffeine: 2 }, ['caffeine'], '2 cups', '2 kopjes'],
  ])('counts %s in the right number', (_, answers, questions, en, nl) => {
    const days = [...usualDays(BEFORE), standOutDay(DAY), standOutDay(addDays(DAY, 1))];
    const logged = (language: Language): string | null | undefined => standOutView({ days, index: BEFORE, journal: { [DAY]: answers }, questions }, text(language)).logged[0]?.value;
    expect(logged('en')).toBe(en);
    expect(logged('nl')).toBe(nl);
  });

  it('is listed on a day without findings too', () => {
    expect(viewOf({}, text(), journal).logged).toHaveLength(2);
  });
});

describe('history', () => {
  it('names the day and the values, without numbers of its own', () => {
    const before = usualDays(BEFORE);
    before[20] = standOutDay(addDays(FIRST_DAY, 20), { restingHr: 70 });
    const [entry] = viewOf({}, text(), {}, before).history;
    expect(entry).toMatchObject({ day: addDays(FIRST_DAY, 20), names: 'Resting heart rate' });
    expect(entry?.label).toMatch(/21 Jan/);
  });

  it('says how many are behind the five it names', () => {
    const before = usualDays(40);
    before[35] = standOutDay(addDays(FIRST_DAY, 35), farOff());
    expect(viewOf({}, text(), {}, before).history[0]?.names).toMatch(/ and \d more$/);
  });
});

describe('wording', () => {
  const CLOCK = ['standOut.noValues.clock', 'standOut.notCompared.clock'];
  const keys = Object.keys(allTranslations.en).filter((key) => key.startsWith('standOut.') && !CLOCK.includes(key));

  it.each(['en', 'nl'] as const)('never judges, explains or names a cause (%s)', (language) => {
    const forbidden = /alcohol|illness|\bsick|\bziek|fever|koorts|infect|diagnos|better|worse|\bgood\b|\bbad\b|\bgoed\b|slecht|beter|because|caused|omdat|warning|waarschuw/i;
    for (const key of keys) expect(allTranslations[language][key]).not.toMatch(forbidden);
    for (const paragraph of standOutMethod(text(language).t)) expect(paragraph).not.toMatch(forbidden);
  });

  it('describes the compared days as what they are', () => {
    const [how] = standOutMethod(text().t);
    expect(how).toContain('recorded completely, with the same band and calculation, and without unusual nights');
    expect(how).toContain('over a year');
    expect(how).not.toMatch(/same ones/);
  });
});
