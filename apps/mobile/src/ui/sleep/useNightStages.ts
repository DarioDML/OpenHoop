import type { DayRecord, StageEpochRow } from '@openhoop/core';
import { useEffect, useState } from 'react';

import { useAppData } from '@/data/context';
import { mainNightSpan } from '@/data/dailyDerived';

interface Loaded {
  onset: number;
  epochs: StageEpochRow[];
}

export interface NightStages {
  epochs: StageEpochRow[];
  loaded: boolean;
  staged: boolean;
}

export function useNightStages(day: DayRecord | undefined): NightStages {
  const { sleepStagesBetween } = useAppData();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const night = day ? mainNightSpan(day) : null;
  const onset = night?.onset ?? null;
  const offset = night?.offset ?? null;
  const staged = (day?.sleep.stages?.totals ?? null) !== null;

  useEffect(() => {
    if (onset === null || offset === null || !staged) return;
    let cancelled = false;
    void sleepStagesBetween(onset, offset + 1).then(
      (result) => {
        if (!cancelled) setLoaded({ onset, epochs: result });
      },
      () => {
        if (!cancelled) setLoaded({ onset, epochs: [] });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sleepStagesBetween, onset, offset, staged]);

  const current = loaded !== null && loaded.onset === onset;
  return { epochs: current ? loaded.epochs : [], loaded: current, staged };
}
