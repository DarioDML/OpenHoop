# @openhoop/analytics

Pure functions from samples to night values and scores. No storage, no clock, no randomness: the same input gives the same output.

```ts
import { groupNights, nightlyHrvV2, sleepPeriods } from '@openhoop/analytics';
import type { Sample } from '@openhoop/analytics';

export function lastHrv(samples: Sample[]): number | string {
  const night = groupNights(sleepPeriods(samples)).at(-1);
  if (night === undefined) return 'no sleep';
  const hrv = nightlyHrvV2(samples, night);
  return hrv.ok ? Math.round(hrv.value.rmssd) : hrv.reason;
}
```

A calculation returns an `Outcome`: a value with its coverage and the id of the calculation, or the reason there is none. It never fills a gap with a guess.

[docs/metrics.md](../../docs/metrics.md) lists each method, [docs/evidence.md](../../docs/evidence.md) the studies behind it. A changed formula gets a new id in `types.ts`.

Depends on nothing in this repository, and stays that way. Licence: Apache-2.0.
