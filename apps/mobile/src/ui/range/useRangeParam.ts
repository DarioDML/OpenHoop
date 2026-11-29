import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';

import { singleParam } from '@/data/dailyDerived';
import { RANGE_KEYS, type RangeKey } from '@/data/viewRange';

function rangeOf(value: string | null, ranges: readonly RangeKey[]): RangeKey | null {
  return ranges.find((key) => key === value) ?? null;
}

export function useRangeParam(range: RangeKey, setRange: (range: RangeKey) => void, ranges: readonly RangeKey[] = RANGE_KEYS): RangeKey {
  const params = useLocalSearchParams<{ range?: string | string[] }>();
  const raw = singleParam(params.range);
  const requested = rangeOf(raw, ranges);
  const applied = useRef<string | null>(null);

  useEffect(() => {
    if (raw === null) {
      applied.current = null;
      return;
    }
    if (raw === applied.current) return;
    applied.current = raw;
    if (requested !== null) setRange(requested);
    router.setParams({ range: undefined });
  }, [raw, requested, setRange]);

  return requested !== null && raw !== applied.current ? requested : range;
}
