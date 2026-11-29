import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';

import { singleParam } from '@/data/dailyDerived';
import { RANGE_KEYS, type RangeKey } from '@/data/viewRange';

function rangeOf(value: string | null, ranges: readonly RangeKey[]): RangeKey | null {
  return ranges.find((key) => key === value) ?? null;
}

export function useRangeParam(range: RangeKey, setRange: (range: RangeKey) => void, ranges: readonly RangeKey[] = RANGE_KEYS): RangeKey {
  const params = useLocalSearchParams<{ range?: string | string[] }>();
  const requested = rangeOf(singleParam(params.range), ranges);
  const applied = useRef<RangeKey | null>(null);

  useEffect(() => {
    if (requested === null || requested === applied.current) return;
    applied.current = requested;
    setRange(requested);
  }, [requested, setRange]);

  return requested !== null && requested !== applied.current ? requested : range;
}
