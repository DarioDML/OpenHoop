# Algorithms

The full arithmetic behind Sleep, HRV, Readiness and Load, as the code computes them. [Metrics](metrics.md) is the short overview, [Evidence](evidence.md) lists the studies and how deeply each was read, and [Levels](metrics/levels.md) explains the levels A to D.

The pure functions live in `packages/analytics` (`@openhoop/analytics`). `packages/core` (`@openhoop/core`) decides which samples, nights and earlier days each one gets: `src/engine/` makes the days, with the values of one day in `src/day/`, and `src/pipeline.ts` reads the store for it and writes the result. The app and the command line call the same code.

OpenHoop's scores are its own. They do not reproduce the vendor's, and none has been validated for clinical use.

- [Versions and choices](#versions-and-choices)
- [From samples to a day](#from-samples-to-a-day)
- [Sleep](#sleep)
- [HRV](#hrv)
- [Resting heart rate](#resting-heart-rate)
- [Readiness](#readiness)
- [Load](#load)
- [Worked examples](#worked-examples)
- [Assumptions and limits](#assumptions-and-limits)

## Versions and choices

Every stored value carries the id of the calculation that made it, or the reason there is no value. The ids are `ALGO` (defaults) and `CANDIDATE_ALGO` (others) in `packages/analytics/src/types.ts`. Which ids can be chosen is defined by the slots in `packages/core/src/candidates/`. A choice is stored under the setting `algo.choices`; an id that is not an alternative of that metric is ignored.

| Value | Default | Alternatives a user can choose |
| --- | --- | --- |
| Sleep periods | `sleep.band-state@1` | none |
| Sleep need and debt | `sleep.need@2` | none |
| Sleep score | `sleep.score@1` | none (`sleep.score@2` is fitted only in developer comparisons) |
| Sleep consistency | `sleep.consistency@1` | none |
| Sleep stages | `stages.nn-ctx-hmm30s@3` | `stages.nn-hmm30s@2` |
| HRV | `hrv.rmssd5m@2` | `hrv.rmssd5m@1` |
| Resting heart rate | `rhr.min5m@1` | `rhr.low3x5m@1` |
| Readiness | `readiness.own-range@1` | `readiness.rec-rhr@1`, `readiness.rec-rhr@2` |
| Load | `load.dse-hrr@1` | `load.sigmoid@1` |
| Maximum heart rate | `hrmax.profile@1` | `hrmax.observed60s@1` |

A value that cannot be computed gives one of the reasons `no-data`, `low-coverage`, `no-sleep`, `missing-signal`, `needs-history` or `no-profile` instead of a number.

## From samples to a day

The input is one `Sample` per second (`packages/analytics/src/types.ts`): heart rate, beat intervals `rr` in ms, step counter, skin temperature, SpO₂, band state (`WAKE`, `STILL`, `SLEEP`, `UP`) and motion in g.

Before anything is scored:

- When a second is stored more than once, history wins over the live stream, and the live stream over the standard heart rate profile (`SOURCE_RANK` in `packages/core/src/engine/samples.ts`).
- A heart rate outside 25 to 230 bpm counts as missing.
- A record with a skin temperature above 0 and below 15 °C (`WORN_MIN_SKIN_C`) was not on a wrist: all its readings are dropped (`packages/core/src/mapping.ts`).
- A second the wear history calls off the wrist cannot be sleep.
- A reading dated more than 120 s after the phone's time is left out: a clock was wrong when it was made.
- Where seconds are missing, the beats on either side are not compared with each other, and five minutes or more without readings do not count as worn.

A **day** runs from the onset of its main night to the onset of the next day's main night, or from local midnight when a day has no main night. So a day holds one night and the waking hours that follow it (`dayWindow` in `engine/day.ts`). Near a change of time zone, a day does not start before the two days before it. Days are computed oldest first, and each sees the earlier day records.

The **main night** of a date is, among the nights that end on that date before 15:00 local time in the zone the night was slept in, see below (`MAIN_NIGHT_LATEST_TOD_S`), the one with the most time asleep. A night you marked as the main sleep wins regardless of the time; a night you marked as a nap never counts (`pickMainNight` in `engine/nights.ts`).

**Time zones.** The app and the command line remember each change of the phone's offset (`packages/core/src/tzTimeline.ts`), so an earlier day keeps the zone it was lived in. A day record takes the offset at its main night's wake-up, or at noon without one. A phone may notice a new zone only after you wake: when a night would end too late in the old zone, the offset noticed within 6 hours is tried. Without a stored history, the one offset the caller passes counts for every day.

Stored values that cannot be right (a sleep period over 20 hours, a workout over 24 hours, a heart-rate summary outside 25 to 230 bpm) stay stored but are left out of baselines and totals.

## Sleep

### Periods and nights

`sleepPeriods` in `packages/analytics/src/sleep.ts` works from the band's own sleep state.

1. A second counts as asleep when the state is `SLEEP` and the heart rate is not above 100 bpm (`SLEEP_MAX_HR`).
2. Majority smoothing over ±150 s (`SLEEP_SMOOTH_S` = 300): a sample is kept when more than half of the samples around it are asleep.
3. Kept samples less than or equal to 600 s apart join into one span (`SLEEP_MAX_GAP_S`).
4. Spans shorter than 1,200 s are dropped (`SLEEP_MIN_DURATION_S`). So is a span where fewer than half the seconds have a skin temperature, on a band that reports it elsewhere.

Three corrections follow (`withoutAwakeTails`, `withStillLeadIn`, `withBedTime`):

- **Awake tail.** Walking back minute by minute from the end, a minute is awake when its mean heart rate (at least 10 s of data) is 5 bpm or more above the period's sleeping median, and the mean of that minute and the two before it on the walk is 8 bpm or more above (5 bpm when the minute also has 3 or more restless seconds). A restless second has motion above max(3 × the period's median motion, 0.015 g). Five calm minutes in a row are sleep. The period ends at the wake-up; time in bed still runs until the band saw you get up.
- **Still lead-in.** `STILL` time directly before the period, at most 3,600 s, is time in bed. From the end of its last restless or raised minute it also counts as sleep.
- **Bed time.** Time in bed starts after the last counted steps before the night, at most 3,600 s earlier.

Periods less than 7,200 s apart form one night (`NIGHT_MERGE_GAP_S`, `groupNights`). Sleep you correct or add by hand is merged in by `packages/core/src/sleepEdits.ts`. Night values (HRV and the others below) use only what the band detected, never minutes added by hand.

### Stages

Stages are computed for the main night only, in 30-second epochs. They do not change the Sleep score, sleep need or "asleep". [Sleep stages](metrics/sleep-stages.md) gives the training data, the method and its measured accuracy.

For the default, `stages.nn-ctx-hmm30s@3` (`stagesV3.ts`):

1. Each epoch needs at least 10 s of heart rate and of motion (`STAGE_MIN_VALID_S`). Features are expressed against the night itself (rolling medians, ranks, night medians).
2. A first network (3 members, 177 features plus 2 "signal present" flags, 48 hidden units with rectified-linear activation, 4 outputs) gives log-probabilities of wake, light, deep and REM; the members' log-probabilities are averaged.
3. A second network (3 members, 59 inputs, 24 hidden units) reads those over bands of epochs around each one.
4. Each class emission is exp(0.75 · (log p − a · log prior)), with a = 0.5, 0.5, 0.375, 0.5 for wake, light, deep, REM and priors 0.050, 0.580, 0.145, 0.225. A four-state hidden Markov model smooths the emissions forward and backward. Epochs without signal emit evenly.
5. The number of wake epochs is the summed wake probability, rounded (`wakeShare` = 1); those most likely awake get that label, and every other epoch takes its most likely sleep stage.

With fewer than 80 % of the night's epochs scored (`STAGE_MIN_COVERAGE`), the result is `low-coverage`. The alternative `stages.nn-hmm30s@2` uses one smaller network (71 inputs, 16 hidden units) with the same smoothing and wake rule. A night in progress (smart wake) uses a third network that sees only the past.

### Sleep need

`sleepNeedMs` in `sleepNeed.ts`, constants in `DEFAULT_CALIBRATION` (`calibration.ts`):

```
need = max(0, 27,834,000 ms + debt + strain(load) − naps)

strain(L) = 25995.162137 · L^0.728090984 · e^(0.167421361 · L)     for L ≤ 15
          = strain(15) + 372,000 · (L − 15)                        for L > 15
```

- 27,834,000 ms is 7 h 43 min 54 s.
- `debt`, `load` (0 to 21, not the shown 0 to 100) and `naps` (time asleep) come from the previous stored day, when that day is at most 2 calendar days before this one (one day without the band is bridged). With no such day all three are 0; a missing Load counts as 0.

### Sleep debt

```
debt = clamp(floor(0.5 · (need − asleep)), 0, 7,668,000 ms)
```

The cap is 2 h 7 min 48 s. `asleep` is the main night's.

### Sleep consistency

`sleepConsistency` takes the main nights of up to 3 earlier days of the last 7 that have one, plus tonight, and needs 2 in total. For the local clock times of falling asleep (each night in its own zone, so a trip or a clock change does not count), and again of waking, it takes the mean absolute deviation from their mean (times are unwrapped across midnight). With M the average of those two in minutes:

```
consistency = clamp(100 − M / 1.8, 0, 100)
```

### Sleep score

```
r     = asleep / need
score = clamp(94.81929 − 4.67893 · r^(−2.8839) + 0.23588 · (consistency − 80), 0, 100)
```

A night without a consistency value uses 80, so the last term is 0. No main night gives `no-sleep`. The score is stored unrounded. Efficiency and stages do not enter it.

### Other sleep values

| Value | How | Needs |
| --- | --- | --- |
| Efficiency (%) | round(100 · min(asleep, window − staged wake) / time in bed) | time in bed |
| Sleep bank (s) | Σ e^(−k/4) · max(0, need − debt carried − asleep) over the last 14 nights, k = 1 for last night, capped at 36,000 s | 7 known nights |
| Regularity | Sleep Regularity Index: 200 · (share of minute pairs 24 h apart in the same asleep/awake state − 0.5), over 7 days | 7,200 pairs; a minute counts with 30 samples |
| Heart-rate dip (%) | (awake mean − asleep mean) / awake mean · 100 | 14,400 awake samples on the day before |

## HRV

`nightlyHrvV2` in `hrv.ts`, the default.

**Beat cleaning** (`cleanRrRelative` in `rr.ts`), per sleep period:

1. An interval is in range from 300 to 2,000 ms.
2. It is normal when 60,000/rr differs by at most 16 bpm from 60,000/m, where m is the median of the in-range intervals among the 7 centred on it (at least 4 of them).
3. It is accepted when it and the 2 before and 2 after it are all normal.

**Windows.** 300 s windows start every 30 s from the period's onset and lie inside it. A window counts when

- it has fewer than 3 restless seconds,
- the accepted intervals add up to at least 75 % of the window (225,000 ms), and
- there are at least 10 differences between neighbouring accepted intervals.

```
RMSSD = sqrt( Σ (rr[i+1] − rr[i])² / n )     over neighbouring accepted pairs
```

**The night.** The value is the median RMSSD of all counting windows of all periods, in ms. It needs 20 windows (`HRV_MIN_WINDOWS`). The night is held back as `low-coverage` when most of it looks like timing error rather than rhythm (`noisyBeatTiming` in `beatTiming.ts`): in more than half of at least 6 five-minute tiles, the lag-1 autocorrelation of the successive differences is below −0.35 and the spectrum of the intervals has no line (peak below 4 × median), under both the step rule and the stricter rule.

`coverage` is the share of the night inside a counting window. The share of beats set aside is stored beside the value.

The alternative `hrv.rmssd5m@1` uses the step rule instead (a beat 200 ms or more from the previous in-range one is left out), asks for 60 % of the beats expected from the window's heart rate, and has no motion gate.

### 7-night HRV trend

`hrvTrend.ts` (`hrv.trend7d@1`), shown beside Readiness and not part of it. It compares the mean ln RMSSD of the last 7 calendar nights (at least 3) with mean ± 0.5 SD of the 28 latest earlier nights with HRV that were not unusual, looking back at most 56 nights: `below`, `within` or `above`.

## Resting heart rate

`restingHr` in `hrv.ts`. Each sleep period is cut into 300 s blocks from its onset; a block needs 240 s with a heart rate. The value is the lowest block mean of the night. The alternative `rhr.low3x5m@1` averages the three lowest.

## Readiness

`readinessOwnRange` in `readiness.ts` (`readiness.own-range@1`). The weights and floors are OpenHoop's own.

**Inputs** are last night's HRV (RMSSD), Sleep score and resting heart rate. The baseline is the latest 28 earlier days that have all three, **unusual nights left out**, however long ago they were. At least 7 are needed; until then the result is `needs-history`.

With `mean` and sample SD (n − 1) over the baseline:

```
z_hrv   = 0.50 · (ln HRV − mean(ln HRV))  / max(SD(ln HRV), 0.05)
z_sleep = 0.15 · (score − mean(score))    / max(SD(score), 3)
z_rhr   = 0.35 · (mean(rhr) − rhr)        / max(SD(rhr), 1)

S      = z_hrv + z_sleep + z_rhr
spread = max( SD of S over the baseline nights, 0.6 )
z      = S / spread

Readiness = 100 / (1 + e^(−ln(67/33) · z))
```

A usual night gives 50 and one spread above it gives 67. The app's bands are low below 34, medium from 34, high from 67 (`readinessBand`).

The contribution of each input is (Readiness − 50) · z_i / spread / z, so the three add up to Readiness − 50.

No Readiness without a main night, or when any of the three inputs is missing; the missing input's reason is passed on.

**Unusual night** (`offNight.ts`, `flags.off-night@1`). It needs 28 days of history. Resting heart rate, breathing rate, skin temperature and ln RMSSD are each compared with the median and 1.4826 × MAD of the last 28 calendar nights that were not unusual themselves (14 values per signal; spread floors 1 bpm, 0.3 breaths/min, 0.1 °C, 0.05). A night is unusual when at least 2 signals lie more than 2 spreads to the unfavourable side. It never changes that morning's Readiness; it only keeps the night out of later baselines.

**Alternatives.** `readiness.rec-rhr@1` and `@2` are the earlier calculation. With n baseline nights:

```
base  = exp( (5.0265 · ln 103.2555 + Σ ln HRV) / (5.0265 + n) )
z     = 1.066 · ln(HRV / base) + 0.07735 · (score − mean score) / 10 − 0.05156 · (rhr − reference)
score = clamp(100 · e^z, 0, 100)
```

`reference` is the mean resting heart rate from 4 nights on; before that it is 59.08321 bpm and 4.6 bpm is added to tonight's. With n = 0 the sleep term is 0. It shows a value from the first night and marks it as calibrating while n < 3. Version 1 uses every earlier night; version 2 the latest 28 that were not unusual.

## Load

`load.ts`. The model works on 0 to 21. The app, the `days` table and the days JSON export show round(load · 100 / 21), from 0 to 100 (`toDisplayLoadOrNull` in `load.ts`); `days --json` and the other exports keep 0 to 21.

**Minutes.** The day is cut into minutes from its start. A minute has a heart rate when it has at least 30 samples; its value is their mean (`minuteMeans`). A day needs 600 such minutes (`LOAD_MIN_VALID_MINUTES`). With fewer there is no Load; the day record keeps a separate "so far" value from the minutes it has, which is how the running day fills up.

**Resting and maximum heart rate.**

- Rest: your profile entry; else the mean of last night's resting heart rate and up to 13 earlier ones; else 60.
- Maximum: your profile entry; else 208 − 0.7 × (year of the day − birth year); else 190. With `hrmax.observed60s@1` chosen and no profile entry, the highest 60 s mean of a recorded activity replaces the formula when it is higher.

**Default model**, `load.dse-hrr@1`. For each minute with heart rate h:

```
h'   = min(h, max + 3)
ref  = 57 + (h' − rest) · (189 − 57) / (max − rest)
term = e^(0.065 · (ref − 100))      if ref ≥ 94, else 0
S    = Σ term
Load = clamp(0.78115 · S^0.40855, 0, 21)
```

`ref` maps your heart rate onto the reserve of the wearer the constants were fitted on (rest 57, maximum 189). The threshold `ref ≥ 94` is (94 − 57)/132 ≈ 28 % of reserve.

**Alternative**, `load.sigmoid@1` (own design, not validated):

```
r    = clamp((h − rest) / (max + 3 − rest), 0, 1)
rate = 16 / (e^((1 − r)/0.15) + 1)   per second, 0 when r ≤ 0.3
D    = Σ 60 · rate / 691,200
Load = min(21, 21 · (1 − e^(−150 · D)))
```

**Load trend** (`loadTrend.ts`, `load.trend-ewma@2`). Each day's dose is S (with the alternative model, its Load converted back to S). Two averages follow it:

```
g(t) = g(t−1) · e^(−1/τ) + dose(t) · (1 − e^(−1/τ))      τ = 7 (fatigue) and 42 (fitness)
```

Both start at the mean dose of the measured days among the first 28. A day without a dose leaves them unchanged, and the running day is left out. It needs 28 days of which the last 28 hold at least 21 doses. It reads `building` when fatigue is more than 10 % above fitness, `easing` when more than 10 % below, else `steady`.

## Worked examples

All inputs are invented. Each result was produced by calling the function named.

### Sleep need, debt and score

Previous day: debt 1,800 s, Load 12, one nap of 1,200 s.

```
strain(12) = 1,183,469 ms
need       = 27,834,000 + 1,800,000 + 1,183,469 − 1,200,000 = 29,617,469 ms   (8 h 13 min)
```

For comparison, `strain(15)` = 2,300,629 ms and `strain(18)` = 3,416,629 ms, 1,116,000 ms (18.6 min) more.

Tonight 25,200,000 ms asleep (7 h):

```
debt = floor(0.5 · (29,617,469 − 25,200,000)) = 2,208,734 ms   (37 min)
```

Four nights asleep 23:00–07:00, 23:30–07:00, 22:45–06:45 and 23:15–07:15 give `sleepConsistency` = 93.75.

```
r     = 25,200,000 / 29,617,469 = 0.85085
r^(−2.8839) = 1.59330
score = 94.81929 − 4.67893 · 1.59330 + 0.23588 · 13.75 = 90.61
```

### HRV

A 30-minute night, 60 bpm, still, with the intervals repeating 1,000, 1,040, 1,000, 960 ms. Every successive difference is ±40 ms, every beat passes the cleaning (except the 2 at each end of the period), there are 51 windows, and `nightlyHrvV2` returns **40 ms**. The same night cut to 14 minutes has 19 windows and returns `low-coverage`.

In the series 1000, 1010, 990, 1000, **600**, 1000, 1010, 990, 1000, 1000, 1000, `cleanRrRelative` accepts only the 8th and 9th: the artefact rejects itself and two neighbours on each side, and the first and last two have no full neighbourhood.

With a heart rate of 58 bpm for the first 5 minutes, 52 for the next 5 and 55 after, `restingHr` returns **52 bpm**.

### Readiness

Seven baseline nights:

| Night | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| HRV (ms) | 40 | 44 | 38 | 42 | 46 | 40 | 43 |
| Sleep score | 80 | 85 | 78 | 82 | 88 | 79 | 84 |
| Resting HR | 55 | 54 | 57 | 55 | 53 | 56 | 54 |

Tonight: HRV 48, Sleep score 86, resting heart rate 53.

```
mean(ln HRV) = 3.73244, SD = 0.06529
mean(score)  = 82.286,  SD = 3.5923
mean(rhr)    = 54.857,  SD = 1.3452

z_hrv = 1.0626   z_sleep = 0.1551   z_rhr = 0.4832   S = 1.7009
spread = 0.9896  z = 1.7187

Readiness = 77.16
```

Contributions: HRV +17.0, sleep +2.5, resting heart rate +7.7, together +27.2. With only 6 baseline nights the result is `needs-history`.

### Load

Rest 60, maximum 190. 600 minutes at 70 bpm and 60 minutes at 150 bpm.

```
ref(70)  = 67.15  → below 94, counts nothing
ref(150) = 148.38 → term = e^(0.065 · 48.38) = 23.220
S        = 60 · 23.220 = 1,393.2
Load     = 0.78115 · 1,393.2^0.40855 = 15.04   → shown as 72
```

With 599 valid minutes instead of these 660, one short of the 600 a day needs, the result is `low-coverage`. The same day under `load.sigmoid@1`: r = 0.6767, rate = 1.6613 per second, D = 0.008652, **Load 15.26**.

## Assumptions and limits

- **Fitted on one wearer.** The sleep need, Sleep score and default Load constants, and those of the earlier Readiness, come from the reference project `wearable5.0` and were fitted on one person. They may be wrong for you. They sit in a `Calibration` object; the app uses the defaults.
- **The night rests on the band.** Sleep periods are only as good as the band's sleep state. The corrections above are rules drawn from observations on one MG band.
- **Stages are untested on this band.** See [the limits](metrics/sleep-stages.md#limits-that-matter-for-this-band).
- **Wrist beats are noisy.** RMSSD from optical beats reads high against a chest ECG; see [Beat quality](evidence.md#beat-quality). Compare your own nights, not another device's number.
- **Readiness is relative.** 50 means usual for you, not good. A slow drift moves the baseline with it, and an unchanged bad stretch becomes usual.
- **The time zone** history is only what the phone noticed. After a trip the exact moment of the change is unknown, so it counts from when it was noticed.
- **Not medical.** No value here diagnoses, treats or monitors a condition.
