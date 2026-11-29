import type { DayRecord, StageEpochRow } from '@openhoop/core';

import { addDays, baselineAt } from '@/data/derived';
import { detailFor, detailEpochsKey } from '@/data/detailSheet';
import { createFixtureDays } from '@/data/fixtureSource';
import { loadBandAt } from '@/data/loadDerived';
import { RESTORATIVE_TYPICAL, typicalStageRanges } from '@/data/sleepDerived';
import { TERM_IDS } from '@/data/terms';
import { formatNumber } from '@/lib/format';
import { displayLoadRange } from '@/lib/loadDisplay';
import { temperatureRangeIn } from '@/lib/units';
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

    const temp = baselineAt(days, last, 'skinTemp');
    const imperial = detailFor('skinTemp', days, last, { units: 'imperial' });
    const inF = temp === null ? null : temperatureRangeIn(temp, 'imperial');
    expect(imperial.typical?.low).toBe(formatNumber(inF?.low ?? 0, 1, 'en'));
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
    expect(detailFor('hrv', days, last - 2).href).toEqual({ pathname: '/health/vital/hrv', params: { day: days[last - 2]?.day } });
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
});
