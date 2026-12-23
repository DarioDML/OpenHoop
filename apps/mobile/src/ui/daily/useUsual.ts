import { usesSecondSensor } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { baselineAt, type RangeStatus } from '@/data/derived';
import { buildingProgress, type Progress } from '@/data/progress';
import type { Language, Units } from '@/data/types';
import { usualStatus, type UsualRange } from '@/data/usual';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { formatTemperatureDelta, temperatureIn, temperatureRangeIn, useUnits } from '@/lib/units';
import type { UsualLimits } from '@/ui/usualText';

import { METRIC_SPECS, type MetricSlug } from './metrics';

export interface UsualView {
  value: number;
  range: UsualRange | null;
  limits: UsualLimits | null;
  status: RangeStatus | null;
  coverage: number | null;
  learning: Progress | null;
  change: string | null;
}

/** Where one night's vital lies next to the wearer's own usual, in the units shown. */
export function usualView(slug: MetricSlug, days: readonly DayRecord[], index: number, units: Units, language: Language, t: TFunction): UsualView | null {
  const day = days[index];
  if (day === undefined) return null;
  const spec = METRIC_SPECS[slug];
  const derived = spec.pick(day);
  if (derived.value === null) return null;
  const temp = slug === 'temp';
  const baseline = baselineAt(days, index, spec.key);
  const range = baseline === null ? null : temp ? temperatureRangeIn(baseline, units) : { low: baseline.low, high: baseline.high };
  const value = temp ? temperatureIn(derived.value, units) : derived.value;
  const text = (v: number): string => formatNumber(v, spec.decimals, language);
  const deviation = temp ? day.skinTempDeviationC.value : null;
  const delta = deviation === null ? null : formatTemperatureDelta(deviation, units, language);
  return {
    value,
    range,
    limits: range === null ? null : { low: text(range.low), high: text(range.high) },
    status: usualStatus(value, range),
    coverage: derived.coverage,
    learning: range === null ? buildingProgress('normalRange', days, index) : null,
    change: delta === null ? null : t(usesSecondSensor(day.skinTempDeviationC.algo) ? 'usual.fromUsualCorrected' : 'usual.fromUsual', { change: `${delta.value} ${delta.unit}` }),
  };
}

export function useUsual(): (slug: MetricSlug, days: readonly DayRecord[], index: number) => UsualView | null {
  const { t, language } = useT();
  const units = useUnits();
  return (slug, days, index) => usualView(slug, days, index, units, language, t);
}
