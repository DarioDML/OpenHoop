import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';

import { singleParam } from '@/data/dailyDerived';
import { RANGE_KEYS, type RangeKey } from '@/data/viewRange';

function isRangeKey(value: string | null): value is RangeKey {
  return value !== null && (RANGE_KEYS as readonly string[]).includes(value);
}

export function useRangeParam(setRange: (range: RangeKey) => void): void {
  const params = useLocalSearchParams<{ range?: string | string[] }>();
  const requested = singleParam(params.range);
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (requested === null) {
      applied.current = null;
      return;
    }
    if (requested === applied.current) return;
    applied.current = requested;
    if (isRangeKey(requested)) setRange(requested);
    router.setParams({ range: undefined });
  }, [requested, setRange]);
}
