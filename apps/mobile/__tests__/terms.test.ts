import { PARITY } from '@/ui/parity';
import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { TERMS, TERM_IDS, basisKey, isTermId, termFull, termLine, termName, type TermId } from '@/data/terms';
import { allTranslations, translate } from '@/i18n';
import { createFixtureDays } from '@/data/fixtureSource';
import { METRIC_SPECS } from '@/ui/daily/metrics';
import { unitText } from '@/lib/units';
import { CATALOGUE, VITALS } from '@/data/healthDerived';
import { contributorName } from '@/ui/health/contributorText';

it.each(TERM_IDS)('%s has every text in both languages', (id) => {
  const spec = TERMS[id];
  for (const key of [spec.name, spec.body, spec.method, termFull(id), termLine(id), ...(spec.hint ? [spec.hint] : [])])
    for (const lang of ['en', 'nl'] as const) expect(translate(lang, key).trim()).not.toBe('');
});
it('takes levels from PARITY and lists only where the canvas has them', () => {
  expect(TERMS.hrv.level).toBe(PARITY.hrv);
  expect(TERMS.normalRange.level).toBeNull();
  expect(TERM_IDS.filter((id) => TERMS[id].lists !== null)).toEqual(['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp', 'skinTempChange']);
});
it('uses the approved copy', () => {
  expect(translate('en', termLine('hrv'))).toBe('How much the time between heartbeats varies. Above your usual means rested.');
  expect(translate('en', TERMS.spo2.name)).toBe('Blood oxygen');
  expect(translate('nl', TERMS.spo2.name)).toBe('Bloedzuurstof');
  expect(translate('en', TERMS.hrv.lists?.[0].items ?? 'reason.unknown')).toBe('A long night\nA rest day\nA calm evening');
});
it('links every metric spec, vital and catalogue item to a valid term', () => {
  expect(Object.values(METRIC_SPECS).map((s) => s.term)).toEqual(['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp']);
  expect(VITALS.every((v) => isTermId(v.term))).toBe(true);
  expect(CATALOGUE.find((c) => c.id === 'tempDeviation')?.term).toBe('skinTempChange');
  expect(isTermId('bogus')).toBe(false);
});
it('every basis key has text in both languages', () => {
  const { en, nl } = allTranslations;
  const keys = Object.keys(en).filter((key) => key.startsWith('basis.'));
  expect(keys).toEqual(
    expect.arrayContaining([
      'basis.stress.hr-hrv-z5m@2',
      'basis.energy.keytel-mifflin@3',
      'basis.stages.lr-hmm30s@1',
      'basis.stages.nn-hmm30s@2',
      'basis.stages.nn-ctx-hmm30s@3',
      'basis.vo2max.uth@1',
      'basis.hrv.rmssd5m@1',
      'basis.hrv.rmssd5m@2',
      'basis.rhr.min5m@1',
      'basis.rhr.low3x5m@1',
      'basis.resp.rsa@1',
      'basis.resp.rsa@2',
      'basis.strength.session-rpe@1',
    ]),
  );
  for (const key of [...keys, 'explain.basedOn']) {
    expect(en[key]?.trim()).toBeTruthy();
    expect(nl[key]?.trim()).toBeTruthy();
  }
  expect(Object.keys(nl).filter((key) => key.startsWith('basis.')).sort()).toEqual([...keys].sort());
  expect(nl['explain.basedOn']).toContain('{sources}');
  expect(en['explain.basedOn']).toContain('{sources}');
});
it('basisKey follows the algo of the shown day', () => {
  const day: DayRecord | undefined = createFixtureDays(new Date('2026-11-25T12:00:00Z'))[0];
  if (day === undefined) throw new Error('fixture has no day');
  for (const id of TERM_IDS) expect(TERMS[id].algo).toEqual(expect.any(Function));
  expect(TERMS.hrv.algo?.(undefined)).toBe(ALGO.hrv);
  expect(TERMS.hrv.algo?.({ ...day, hrv: { ...day.hrv, algo: 'hrv.other@3' } })).toBe('hrv.other@3');
  expect(TERMS.skinTempChange.algo?.({ ...day, skinTempDeviationC: { ...day.skinTempDeviationC, algo: 'temp.night-mean@2' } })).toBe('temp.night-mean@2');
  expect(TERMS.sleepDebt.algo?.(day)).toBe(day.sleep.need.algo);
  expect(TERMS.steps.algo?.(day)).toBeNull();
  expect(basisKey(TERMS.stress, day)).toBe('basis.stress.hr-hrv-z5m@2');
  expect(basisKey(TERMS.calories, undefined)).toBe('basis.energy.keytel-mifflin@3');
  expect(basisKey(TERMS.stages, day)).toBe('basis.stages.nn-ctx-hmm30s@3');
  const earlier: DayRecord = { ...day, sleep: { ...day.sleep, stages: { algo: CANDIDATE_ALGO.stagesV2, reason: null, coverage: 1, totals: null } } };
  expect(basisKey(TERMS.restorative, earlier)).toBe('basis.stages.nn-hmm30s@2');
  expect(basisKey(TERMS.vo2max, day)).toBe('basis.vo2max.uth@3');
  expect(basisKey(TERMS.hrv, day)).toBeNull();
  expect(basisKey(TERMS.steps, day)).toBeNull();
});
it('the session load sheet says what it is based on', () => {
  expect(TERMS.sessionLoad.algo?.(undefined)).toBe(ALGO.sessionLoad);
  expect(basisKey(TERMS.sessionLoad, undefined)).toBe('basis.strength.session-rpe@1');
  expect(translate('en', 'basis.strength.session-rpe@1')).toBe('Haddad 2017; Day 2004');
  expect(translate('nl', 'basis.strength.session-rpe@1')).toBe('Haddad 2017; Day 2004');
});
it('beatQuality follows the HRV version and is an own method', () => {
  const day: DayRecord | undefined = createFixtureDays(new Date('2026-11-25T12:00:00Z'))[0];
  if (day === undefined) throw new Error('fixture has no day');
  const spec = TERMS.beatQuality;
  expect(spec).toMatchObject({ category: 'recovery', window: 'night', name: 'metric.beatQuality', method: 'explain.method.own', level: 'C', lists: null });
  expect(PARITY.beatQuality).toBe('C');
  expect(TERM_IDS.indexOf('beatQuality')).toBe(TERM_IDS.indexOf('respiratoryRate') + 1);
  expect(spec.algo?.(undefined)).toBe(ALGO.hrv);
  const earlier: DayRecord = { ...day, hrvBeatsRejected: { value: 0.02, reason: null, coverage: 1, algo: CANDIDATE_ALGO.hrvV1 } };
  expect(basisKey(spec, earlier)).toBe('basis.hrv.rmssd5m@1');
  expect(basisKey(TERMS.hrv, { ...day, hrv: { ...day.hrv, algo: ALGO.hrv } })).toBe('basis.hrv.rmssd5m@2');
  expect(translate('en', 'basis.hrv.rmssd5m@1')).toBe('Task Force 1996; Liang 2024');
  expect(translate('en', 'basis.hrv.rmssd5m@2')).toBe('Natarajan 2020; Altini 2021; Liang 2024');
  expect(translate('en', 'basis.rhr.low3x5m@1')).toBe('Dial 2025');
  expect(translate('nl', 'basis.resp.rsa@2')).toBe('Charlton 2018; Natarajan 2020');
  expect(translate('en', 'basis.resp.rsa@1')).toBe('Charlton 2018');
  expect(translate('en', spec.name)).toBe('Beats set aside');
  expect(translate('nl', spec.name)).toBe('Weggelaten slagen');
});

it('the 7-day HRV and the unusual night are own level C values beside their related terms', () => {
  const day: DayRecord | undefined = createFixtureDays(new Date('2026-11-25T12:00:00Z'))[0];
  if (day === undefined) throw new Error('fixture has no day');
  expect(TERM_IDS.indexOf('hrvTrend')).toBe(TERM_IDS.indexOf('hrv') + 1);
  expect(TERM_IDS.indexOf('offNight')).toBe(TERM_IDS.indexOf('skinTempChange') + 1);
  expect(TERMS.hrvTrend).toMatchObject({ category: 'recovery', window: 'night', name: 'metric.hrvTrend', method: 'explain.method.own', level: 'C', lists: null });
  expect(TERMS.offNight).toMatchObject({ category: 'recovery', window: 'night', name: 'metric.offNight', method: 'explain.method.own', level: 'C', lists: null });
  expect(PARITY.hrvTrend).toBe('C');
  expect(PARITY.offNight).toBe('C');
  expect(TERMS.hrvTrend.algo?.(undefined)).toBe(ALGO.hrvTrend);
  expect(TERMS.offNight.algo?.(undefined)).toBe(ALGO.offNight);
  expect(basisKey(TERMS.hrvTrend, day)).toBe('basis.hrv.trend7d@1');
  expect(basisKey(TERMS.offNight, day)).toBe('basis.flags.off-night@1');
  expect(translate('en', 'basis.hrv.trend7d@1')).toBe('Plews 2014; Nuuttila 2022');
  expect(translate('en', 'basis.flags.off-night@1')).toBe('Mishra 2020; Natarajan 2020; Smarr 2020');
});

it('the unusual night never names an illness', () => {
  for (const lang of ['en', 'nl'] as const) {
    const text = Object.entries(allTranslations[lang])
      .filter(([key]) => key.includes('offNight'))
      .map(([, value]) => value)
      .join(' ')
      .toLowerCase();
    expect(text).not.toMatch(/\bill|ziek|infect|covid|fever|koorts/);
  }
});
it('says where the zone reserve starts', () => {
  expect(translate('en', TERMS.zones.body)).toContain('the reserve starts from your resting heart rate in sleep, which is lower than a resting value taken awake, so each zone spans a little more.');
  expect(translate('nl', TERMS.zones.body)).toContain('begint de reserve bij je rusthartslag in slaap, die lager is dan een rustwaarde overdag, dus elke zone is iets breder.');
});

it.each(TERM_IDS)('%s has a name and a short name in both languages', (id) => {
  for (const lang of ['en', 'nl'] as const) {
    const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
    expect(termName(id, t).trim()).not.toBe('');
    expect(termName(id, t, true).trim()).not.toBe('');
    expect(termName(id, t, true).length).toBeLessThanOrEqual(termName(id, t).length);
  }
});
it('uses one canonical long and short name per term', () => {
  const canonical: Partial<Record<TermId, { en: [string, string]; nl: [string, string] }>> = {
    hrv: { en: ['HRV', 'HRV'], nl: ['HRV', 'HRV'] },
    restingHr: { en: ['Resting heart rate', 'Resting HR'], nl: ['Rusthartslag', 'Rusthartslag'] },
    respiratoryRate: { en: ['Respiratory rate', 'Resp. rate'], nl: ['Ademfrequentie', 'Ademfreq.'] },
    spo2: { en: ['Blood oxygen', 'SpO₂'], nl: ['Bloedzuurstof', 'SpO₂'] },
    skinTemp: { en: ['Skin temperature', 'Skin temp'], nl: ['Huidtemperatuur', 'Huidtemp.'] },
    skinTempChange: { en: ['Skin temperature change', 'Skin temp change'], nl: ['Afwijking huidtemperatuur', 'Afwijking huidtemp.'] },
    asleep: { en: ['Time asleep', 'Asleep'], nl: ['Slaaptijd', 'Geslapen'] },
    sleepNeed: { en: ['Sleep need', 'Need'], nl: ['Slaapbehoefte', 'Behoefte'] },
    loadTarget: { en: ['Load target', 'Load target'], nl: ['Belastingsdoel', 'Belastingsdoel'] },
    heartRate: { en: ['Heart rate', 'Heart rate'], nl: ['Hartslag', 'Hartslag'] },
  };
  for (const [id, names] of Object.entries(canonical)) {
    if (!isTermId(id) || names === undefined) throw new Error(`unknown term ${id}`);
    for (const lang of ['en', 'nl'] as const) {
      const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
      expect([termName(id, t), termName(id, t, true)]).toEqual(names[lang]);
    }
  }
});
it('keeps "Breathing" for the breathing exercise only', () => {
  const { en } = allTranslations;
  const keys = Object.keys(en).filter((key) => en[key] === 'Breathing').sort();
  expect(keys).toEqual(['health.breathing.title', 'home.action.breathing']);
  expect(Object.values(en).filter((value) => /breathing rate/i.test(value))).toEqual([]);
});
it('spells the Dutch load target with the linking s everywhere', () => {
  expect(Object.values(allTranslations.nl).filter((value) => /belastingdoel/i.test(value))).toEqual([]);
});
it('keeps the steady sense in the Dutch short name of the highest steady heart rate', () => {
  expect(translate('nl', TERMS.maxHrObserved.shortName)).toMatch(/stabiel|aangehouden/i);
});
it('calls the load target by its canonical name in the goal notification and the readiness label', () => {
  for (const lang of ['en', 'nl'] as const) {
    const name = translate(lang, TERMS.loadTarget.name);
    expect(translate(lang, 'notif.goal.load.title')).toContain(name);
    expect(translate(lang, 'readinessScreen.target.a11y')).toContain(name);
  }
  expect(translate('en', 'notif.goal.load.title')).toBe('Load target reached');
});
it('names the skin temperature change by its term name in coach and Cycle text', () => {
  const keys = ['coach.checkIn.messageSkin', 'health.cycle.phase.temp', 'health.cycle.timeline.hint', 'health.cycle.timeline.legendTemp'] as const;
  for (const lang of ['en', 'nl'] as const) {
    const name = translate(lang, TERMS.skinTempChange.name).toLowerCase();
    for (const key of keys) expect(translate(lang, key).toLowerCase()).toContain(name);
  }
  for (const key of keys) expect(translate('en', key)).not.toMatch(/deviation/i);
});
it('names the health contributors that are terms by their term name', () => {
  for (const lang of ['en', 'nl'] as const) {
    const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
    expect(contributorName('restingHr', t)).toBe(termName('restingHr', t));
    expect(contributorName('sleepHours', t)).toBe(termName('asleep', t));
    expect(contributorName('steps', t)).toBe(termName('steps', t));
    expect(contributorName('vo2max', t)).toBe(termName('vo2max', t));
    expect(contributorName('leanMass', t)).toBe(t('health.contrib.leanMass'));
  }
});
it('keeps the readiness sleep key equal to its term name', () => {
  for (const lang of ['en', 'nl'] as const) {
    expect(translate(lang, 'readiness.contrib.sleep')).toBe(translate(lang, TERMS.sleepScore.name));
  }
});
it('marks temperature specs with the temperature sentinel, never a fixed degree key', () => {
  expect(METRIC_SPECS.temp.unit).toBe('temperature');
  expect(VITALS.find((spec) => spec.id === 'temp')?.unitKey).toBe('temperature');
  const t = (key: Parameters<typeof translate>[1]) => translate('en', key);
  expect(unitText('temperature', 'imperial', t)).toBe('°F');
  expect(unitText('temperature', 'metric', t)).toBe('°C');
  expect(unitText('unit.bpm', 'imperial', t)).toBe(t('unit.bpm'));
});

it('names the inputs behind the day Load and why a workout was detected', () => {
  const day: DayRecord | undefined = createFixtureDays(new Date('2026-11-25T12:00:00Z'))[0];
  if (day === undefined) throw new Error('fixture has no day');
  expect(TERM_IDS.slice(TERM_IDS.indexOf('loadTrend') + 1, TERM_IDS.indexOf('loadTrend') + 4)).toEqual(['loadMaxHr', 'loadDose', 'validMinutes']);
  for (const id of ['loadMaxHr', 'loadDose', 'validMinutes', 'workoutTrigger'] as const) {
    expect(TERMS[id]).toMatchObject({ category: 'effort', window: 'day', method: 'explain.method.own', lists: null });
  }
  expect(translate('en', TERMS.loadMaxHr.name)).toBe('Max heart rate used');
  expect(translate('nl', TERMS.loadDose.name)).toBe('Belastingsdosis');
  expect(translate('en', TERMS.validMinutes.name)).toBe('Valid minutes');
  expect(translate('en', TERMS.workoutTrigger.name)).toBe('Why this was detected');
  expect(TERMS.loadDose.algo?.({ ...day, loadDose: { value: 3, reason: null, coverage: 1, algo: 'load.dose@9' } })).toBe('load.dose@9');
});
