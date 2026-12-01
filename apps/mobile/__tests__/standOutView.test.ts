import type { DayRecord } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { standOutMethod, standOutView, type StandOutText, type StandOutView } from '@/data/standOutView';
import type { Language, Units } from '@/data/types';
import type { JournalAnswer } from '@/data/userData';
import { allTranslations, translate } from '@/i18n';

import { FIRST_DAY, standOutDay, usualDays, type StandOutValues } from './support/standOutDays';

const DAY = addDays(FIRST_DAY, 30);

function text(language: Language = 'en', units: Units = 'metric'): StandOutText {
  return { t: (key, params) => translate(language, key, params), language, units };
}

type Journal = Record<string, Record<string, JournalAnswer>>;

function viewOf(values: Partial<StandOutValues>, into: StandOutText = text(), journal: Journal = {}, before: DayRecord[] = usualDays(30)): StandOutView {
  const day = addDays(before[before.length - 1]?.day ?? FIRST_DAY, 1);
  const days = [...before, standOutDay(day, values), standOutDay(addDays(day, 1))];
  return standOutView({ days, index: before.length, journal, questions: null }, into);
}

describe('the answer', () => {
  it('"Nothing stood out" is complete: no rows under it', () => {
    const view = viewOf({});
    expect(view).toMatchObject({ kind: 'compared', headline: 'Nothing stood out', findings: [], logged: [], history: [] });
    expect(view.body).toBe('No value of this day was further from your normal range than your own days usually get.');
    expect(view.comparedNames).toHaveLength(8);
  });

  it('counts what stood out', () => {
    expect(viewOf({ restingHr: 60 })).toMatchObject({ headline: '1 value stood out', body: null });
    expect(viewOf({ restingHr: 60, hrv: 30 }, text('nl')).headline).toBe('2 waarden vielen op');
  });

  it('says how many nights are missing', () => {
    expect(viewOf({ restingHr: 90 }, text(), {}, usualDays(1))).toMatchObject({ kind: 'needs-history', headline: '3 more nights needed', findings: [] });
    expect(viewOf({ restingHr: 90 }, text('nl'), {}, usualDays(3)).headline).toBe('Nog 1 nacht nodig');
  });

  it('names an unfinished night', () => {
    const day = standOutDay(DAY);
    const offset = Math.max(...day.sleep.periods.filter((p) => !p.nap).map((p) => p.offset));
    const view = standOutView({ days: [...usualDays(30), { ...day, end: offset }], index: 30, journal: {}, questions: null }, text());
    expect(view).toMatchObject({ headline: 'Nothing to compare', body: 'Your night was still running at the last sync. Sync again after you get up.' });
  });

  it('has an answer before any day is recorded', () => {
    expect(standOutView({ days: [], index: -1, journal: {}, questions: null }, text())).toMatchObject({ kind: 'no-values', headline: 'Nothing to compare', logged: [], history: [] });
  });
});

describe('a finding', () => {
  it.each<[Partial<StandOutValues>, string, string]>([
    [{ restingHr: 60 }, 'Resting heart rate was higher than on 30 of 30 earlier nights', '60 bpm. That is 8 bpm above your normal range of 48 to 52 bpm.'],
    [{ hrv: 30 }, 'HRV was lower than on 30 of 30 earlier nights', '30 ms. That is 24 ms below your normal range of 54 to 66 ms.'],
    [{ asleepH: 4 }, 'You slept less than on 30 of 30 earlier nights', '4 h. That is 2 h 59 min below your normal range of 6 h 59 min to 8 h 1 min.'],
    [{ steps: 16000 }, 'You took more steps than on 30 of 30 earlier days', '16000. That is 6474 above your normal range of 6474 to 9526.'],
    [{ load: 21 }, 'Load was higher than on 30 of 30 earlier days', '100. That is 47 above your normal range of 24 to 53.'],
  ])('%j reads as a direction and a distance', (values, sentence, detail) => {
    const [finding] = viewOf(values).findings;
    expect(finding?.sentence).toBe(sentence);
    expect(finding?.detail).toBe(detail);
  });

  it('uses the chosen temperature unit, with the distance as a difference', () => {
    expect(viewOf({ skinTemp: 35 }).findings[0]?.detail).toBe('35.0 °C. That is 1.7 °C above your normal range of 32.7 to 33.3 °C.');
    expect(viewOf({ skinTemp: 35 }, text('en', 'imperial')).findings[0]?.detail).toBe('95.0 °F. That is 3.1 °F above your normal range of 90.9 to 91.9 °F.');
  });

  it('opens the page of its own value on that day', () => {
    expect(viewOf({ restingHr: 60 }).findings[0]?.href).toBe(`/health/vital/resting-heart-rate?day=${DAY}`);
    expect(viewOf({ steps: 16000 }).findings[0]?.href).toEqual({ pathname: '/training/steps', params: { day: DAY } });
    expect(viewOf({ load: 21 }).findings[0]?.href).toEqual({ pathname: '/training', params: { day: DAY, range: 'day' } });
    expect(viewOf({ asleepH: 4 }).findings[0]?.href).toEqual({ pathname: '/sleep', params: { day: DAY, range: 'day' } });
  });

  it('reads in Dutch with a decimal comma', () => {
    const [finding] = viewOf({ respiratoryRate: 18 }, text('nl')).findings;
    expect(finding?.sentence).toBe('Ademfrequentie was hoger dan in 30 van 30 eerdere nachten');
    expect(finding?.detail).toBe('18,0 /min. Dat is 3,5 /min boven je normale bereik van 13,5 tot 14,5 /min.');
  });
});

describe('what the user logged', () => {
  const journal: Journal = { [DAY]: { alcohol: 2, sauna: true, water: 0, nap: false } };

  it('stands apart from the findings and changes nothing about them', () => {
    const view = viewOf({ restingHr: 60 }, text(), journal);
    expect(view.logged).toEqual([
      { id: 'alcohol', name: 'Alcohol', value: '2 Drinks' },
      { id: 'sauna', name: 'Sauna', value: null },
    ]);
    const plain = viewOf({ restingHr: 60 });
    expect(view.findings).toEqual(plain.findings);
    expect(view.headline).toBe(plain.headline);
  });

  it('is listed on a day without findings too', () => {
    expect(viewOf({}, text(), journal).logged).toHaveLength(2);
  });
});

describe('history', () => {
  it('names the day and the values, without numbers of its own', () => {
    const before = usualDays(30);
    before[20] = standOutDay(addDays(FIRST_DAY, 20), { restingHr: 70 });
    const [entry] = viewOf({}, text(), {}, before).history;
    expect(entry).toMatchObject({ day: addDays(FIRST_DAY, 20), names: 'Resting heart rate' });
    expect(entry?.label).toMatch(/21 Jan/);
  });
});

describe('wording', () => {
  const CLOCK = 'standOut.noValues.clock';
  const keys = Object.keys(allTranslations.en).filter((key) => key.startsWith('standOut.') && key !== CLOCK);

  it.each(['en', 'nl'] as const)('never judges, explains or names a cause (%s)', (language) => {
    const forbidden = /alcohol|illness|\bsick|\bziek|fever|koorts|infect|diagnos|better|worse|\bgood\b|\bbad\b|\bgoed\b|slecht|beter|because|caused|omdat|warning|waarschuw/i;
    for (const key of keys) expect(allTranslations[language][key]).not.toMatch(forbidden);
    for (const paragraph of standOutMethod(text(language).t)) expect(paragraph).not.toMatch(forbidden);
  });
});
