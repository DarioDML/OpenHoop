import type { DayRecord, StageEpochRow } from '@openhoop/core';
import { itemAt } from '@openhoop/protocol/guards';

import { addDays, baselineAt } from '@/data/derived';
import { detailFor, detailEpochsKey } from '@/data/detailSheet';
import { createFixtureDays } from '@/data/fixtureSource';
import { loadBandAt } from '@/data/loadDerived';
import { RESTORATIVE_TYPICAL, typicalStageRanges } from '@/data/sleepDerived';
import { stressForDay } from '@/data/stressDerived';
import { TERM_IDS } from '@/data/terms';
import { eveningAwakeHr } from '@/data/nightHeartRate';
import { formatNumber } from '@/lib/format';
import { displayLoadRange } from '@/lib/loadDisplay';
import { displayedZones } from '@/ui/ZoneBar';

const NOW = new Date('2026-11-25T12:00:00Z');
const days = createFixtureDays(NOW);
const last = days.length - 1;

function withGap(source: readonly DayRecord[]): DayRecord[] {
  const copy = [...source];
  copy.splice(copy.length - 3, 1);
  return copy;
}

describe('detailFor', () => {
  it('returns seven entries for every term, null where a day is missing', () => {
    for (const term of TERM_IDS) {
      for (const set of [days, [], days.slice(-1)]) {
        const content = detailFor(term, set, set.length - 1);
        expect(content.last7).toHaveLength(7);
        expect(content.whatItIs).toBeTruthy();
      }
    }
    const one = detailFor('hrv', days.slice(-1), 0);
    expect(one.last7.slice(0, 6).every((p) => p.value === null)).toBe(true);
    expect(one.last7[6]?.value).toBe(days[last]?.hrv.value);
    const empty = detailFor('hrv', [], -1);
    expect(empty.value).toBeNull();
    expect(empty.last7.every((p) => p.value === null)).toBe(true);
  });

  it('keeps calendar order and leaves a gap day empty', () => {
    const gapped = withGap(days);
    const end = gapped.length - 1;
    const content = detailFor('restingHr', gapped, end);
    const endDay = gapped[end]?.day ?? '';
    expect(content.last7.map((p) => p.day)).toEqual([6, 5, 4, 3, 2, 1, 0].map((n) => addDays(endDay, -n)));
    expect(content.last7[4]?.value).toBeNull();
    expect(content.last7[6]?.value).toBe(gapped[end]?.restingHr.value);
    expect(content.last7[6]?.label).toBe(new Date(`${endDay}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }));
  });

  it('takes the typical range from the same baseline the page uses', () => {
    const hrv = baselineAt(days, last, 'hrv');
    const content = detailFor('hrv', days, last);
    expect(hrv).not.toBeNull();
    expect(content.typical?.low).toBe(formatNumber(hrv?.low ?? 0, 0, 'en'));
    expect(content.typical?.high).toBe(formatNumber(hrv?.high ?? 0, 0, 'en'));
    expect(content.band).toEqual({ low: hrv?.low, high: hrv?.high });

    const band = loadBandAt(days, last);
    const shown = band === null ? null : displayLoadRange(band.low, band.high);
    const load = detailFor('load', days, last);
    expect(load.typical?.low).toBe(String(shown?.low));
    expect(load.typical?.high).toBe(String(shown?.high));

    const temps = [33, 34, 33, 34, 33.5];
    const flat = days.slice(0, 5).map((d, i): DayRecord => ({ ...d, offNight: undefined, skinTempC: { value: temps[i] ?? null, reason: null, coverage: 1, algo: 'x' } }));
    const metric = detailFor('skinTemp', flat, 4);
    expect([metric.typical?.low, metric.typical?.high]).toEqual(['32.9', '34.1']);
    const imperial = detailFor('skinTemp', flat, 4, { units: 'imperial' });
    expect([imperial.value, imperial.typical?.low, imperial.typical?.high]).toEqual(['92.3', '91.3', '93.3']);
    expect(imperial.unit).toBe('temperature');

    const totals = days[last]?.sleep.stages?.totals;
    expect(totals).toBeTruthy();
    if (totals === null || totals === undefined) return;
    const deep = detailFor('stages', days, last, { part: { kind: 'stage', stage: 'deep' } });
    const range = typicalStageRanges(totals).deep;
    expect(deep.band).toEqual({ low: range.low / 3600, high: range.high / 3600 });
    expect(deep.extra).toBe('stageTiming');

    const restorative = detailFor('restorative', days, last);
    expect(restorative.band).toEqual(RESTORATIVE_TYPICAL);
  });

  it('shows Load on the 0-100 scale', () => {
    const content = detailFor('load', days, last);
    for (const point of content.last7) if (point.value !== null) expect(point.value).toBeLessThanOrEqual(100);
    const raw = days[last - 1]?.load.value ?? null;
    expect(content.last7[5]?.value).toBe(raw === null ? null : Math.round((raw * 100) / 21));
  });

  it('says which inside count falls in the typical range', () => {
    const content = detailFor('hrv', days, last);
    const band = content.band;
    expect(band).toBeTruthy();
    const inside = content.last7.filter((p) => p.value !== null && band !== undefined && p.value >= band.low && p.value <= band.high).length;
    expect(content.typical?.inside).toBe(inside);
    expect(content.typical?.of).toBe(content.last7.filter((p) => p.value !== null).length);
  });

  it('links to the page for the viewed day', () => {
    expect(detailFor('hrv', days, last).href).toBe('/health/vital/hrv');
    expect(detailFor('hrv', days, last - 2).href).toBe(`/health/vital/hrv?day=${days[last - 2]?.day}`);
    expect(detailFor('normalRange', days, last).href).toBeNull();
  });

  it('counts zone minutes per zone and names the sources', () => {
    const zone = detailFor('zones', days, last, { part: { kind: 'zone', zone: 1 } });
    expect(zone.extra).toBe('zoneSources');
    expect(zone.last7[6]?.value).toBe((displayedZones(days[last]?.zoneSeconds ?? [])[1] ?? 0) / 3600);
  });

  it('reads disturbances and latency from loaded epochs for each night', () => {
    const day = days[last];
    if (day === undefined) return;
    const onset = day.sleep.periods.find((p) => !p.nap)?.onset ?? day.start;
    const epochs: StageEpochRow[] = [
      { t: onset + 600, stage: 'light' },
      { t: onset + 630, stage: 'wake' },
      { t: onset + 660, stage: 'deep' },
      { t: onset + 690, stage: 'wake' },
      { t: onset + 720, stage: 'rem' },
    ];
    const content = detailFor('disturbances', days, last, { epochs: new Map([[detailEpochsKey(day), epochs]]) });
    expect(content.value).toBe('2');
    expect(content.last7[6]?.value).toBe(2);
    expect(content.extra).toBe('wakeTimes');
  });

  it('marks terms that have no day-by-day history', () => {
    expect(detailFor('normalRange', days, last).history).toBe(false);
    expect(detailFor('hrv', days, last).history).toBe(true);
  });

  it('shows beats set aside as a percentage, like the vital page', () => {
    const day = { ...days[last], hrvBeatsRejected: { value: 0.08, reason: null, coverage: 1, algo: 'x' } } as DayRecord;
    const content = detailFor('beatQuality', [...days.slice(0, last), day], last);
    expect(content.value).toBe('8');
    expect(content.unit).toBe('unit.percent');
  });

  it('judges each stage night against its own typical range', () => {
    const content = detailFor('stages', days, last, { part: { kind: 'stage', stage: 'rem' } });
    const week = days.slice(-7).flatMap((d) => (d.sleep.stages?.totals ? [d.sleep.stages.totals] : []));
    const inside = week.filter((totals) => totals.rem >= typicalStageRanges(totals).rem.low && totals.rem <= typicalStageRanges(totals).rem.high).length;
    expect(content.typical?.of).toBe(week.length);
    expect(content.typical?.inside).toBe(inside);
    expect(content.typical?.kind).toBe('adults');
  });

  it('names each range the way its page does', () => {
    expect(detailFor('hrv', days, last).typical?.kind).toBe('normal');
    expect(detailFor('load', days, last).typical?.kind).toBe('usual');
    expect(detailFor('restorative', days, last).typical?.kind).toBe('adults');
  });

  it('shows no range where the page shows none', () => {
    for (const term of ['sleepScore', 'asleep', 'inBed', 'consistency', 'efficiency', 'readiness'] as const) {
      expect(detailFor(term, days, last).typical).toBeUndefined();
      expect(detailFor(term, days, last).history).toBe(true);
    }
  });

  it('shows a skin temperature change with one decimal, converted without +32', () => {
    const day = { ...days[last], skinTempDeviationC: { value: 0.5, reason: null, coverage: 1, algo: 'x' } } as DayRecord;
    const set = [...days.slice(0, last), day];
    expect(detailFor('skinTempChange', set, last).value).toBe('+0.5');
    const imperial = detailFor('skinTempChange', set, last, { units: 'imperial' });
    expect(imperial.value).toBe('+0.9');
    expect(imperial.last7[6]?.text).toBe('+0.9');
  });

  it('falls back to the chart mean for the sleeping heart rate, like the page', () => {
    const day = itemAt(days, last);
    const set = [...days.slice(0, last), { ...day, sleep: { ...day.sleep, hrDip: undefined } }];
    expect(detailFor('sleepingHr', set, last).value).toBeNull();
    expect(detailFor('sleepingHr', set, last, { nightMeanHr: new Map([[day.day, 60]]) }).value).toBe('60');
  });

  it('uses the number on screen when the caller has a newer one', () => {
    const content = detailFor('load', days, last, { current: 100 });
    expect(content.last7[6]?.value).toBe(100);
    expect(content.typical?.status).toBe('above');
  });

  it('takes the sleep stress, evening heart rate and stress series from the page functions', () => {
    const endDay = days[last]?.day ?? '';
    expect(detailFor('sleepStress', days, last, { sleepStress: new Map([[endDay, 12]]) }).last7[6]?.value).toBe(12);
    const day = itemAt(days, last);
    expect(detailFor('eveningHr', days, last).last7[6]?.value).toBe(eveningAwakeHr(days, day));
    expect(detailFor('stress', days, last - 1).last7[6]?.value).toBe(stressForDay(days[last - 1]).latest?.score ?? null);
  });

  it('says how far a stage is from its typical range', () => {
    const totals = days[last]?.sleep.stages?.totals;
    if (totals === null || totals === undefined) throw new Error('fixture night has no stages');
    const stages = { ...days[last]?.sleep.stages, totals: { wake: 0, light: 20_000, deep: 60, rem: 5_000 } };
    const low = { ...days[last], sleep: { ...days[last]?.sleep, stages } } as DayRecord;
    expect(detailFor('stages', [...days.slice(0, last), low], last, { part: { kind: 'stage', stage: 'deep' } }).typical?.status).toBe('below');
  });

  it('hides the Load range while load targets are hidden', () => {
    expect(detailFor('load', days, last, { loadTargetsHidden: true }).typical).toBeUndefined();
    expect(detailFor('load', days, last).typical).toBeDefined();
  });

  it('links a term of a tab to that tab at Week', () => {
    expect(detailFor('latency', days, last).href).toBe('/sleep?range=week');
    expect(detailFor('latency', days, last - 1).href).toBe(`/sleep?range=week&day=${days[last - 1]?.day}`);
    expect(detailFor('wearTime', days, last - 1).href).toBe('/band/readings');
  });
});
