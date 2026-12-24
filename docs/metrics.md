# Metrics

How the main numbers are made, in one line each. Code paths are under `packages/analytics/src` unless they say otherwise. Values that are plain sums or come straight from a sensor, such as steps or route distance, are in the [list of levels](metrics/levels.md) instead. A value the data cannot support is left out, with the reason instead. [Evidence](evidence.md) lists the studies, how deeply each was read and what rests on it. The formulas and constants of Sleep, HRV, Readiness and Load are written out in [Algorithms](ALGORITHMS.md).

**Level** says how a value relates to the vendor's equivalent: **A** measured by the band, **B** own model calibrated against the vendor's output, **C** own method with a different result, **D** raw data or your own entry. [What the levels mean, with the full list.](metrics/levels.md)

## Night

| Value | Level | Method | Code | Based on |
| --- | --- | --- | --- | --- |
| Sleep periods | B | The band's own sleep state, smoothed and merged into nights | `sleep.ts` | reference project |
| [Sleep stages](metrics/sleep-stages.md) | C | Two small neural networks on heart rate, beat intervals and motion, the second rereading 20 minutes around each moment, smoothed over the night | `stagesV3.ts`, `stages.ts` | Walch 2019, López-Larraz 2024, Alvarez-Estevez 2021, Song 2025 (open data) |
| HRV | B | Median RMSSD of 5-minute windows that slide by 30 seconds, little movement and clean beats over at least 75 % of each; at least 20 windows, about 15 minutes of data | `hrv.ts` | Task Force 1996, Natarajan 2020, Altini 2021, Liang 2024 |
| Resting heart rate | B | Lowest 5-minute mean in sleep | `hrv.ts` | own choice; Dial 2025 for context |
| Breathing rate | B | Rhythm of the beat intervals in sleep, on the real time axis when seconds are missing; "How certain" gives the share of minutes in which breathing showed clearly | `respiratory.ts` | reference project; Fantasia (open data) for the share |
| SpO₂ | A | Median of the valid windows; each window is the median of what the band reports. Its page also shows the average of the last 7 nights (at least 4) | `spo2.ts` | the band |
| Skin temperature | A | Night mean of the band's sensor; the change is against the mean of your last 14 nights with a value (3 needed). Two other calculations can be chosen: the median of 28 nights, and an experimental one corrected with the band's second temperature sensor | `temperature.ts` | the band |
| Sleep need, debt, Sleep score | B | Formulas and constants of the reference project, fitted on one wearer; above Load 15 the Load part of sleep need rises in a straight line, 6.2 min per point (own choice). Debt, Load and naps carry over to the next night, also past one day without a record, but not after a longer break | `sleepNeed.ts` | reference project; Watson 2015, Kitamura 2016 |
| Sleep consistency | C | Spread of bed and wake times, in local clock time, over up to 4 nights of the last 7 days; a trip or a clock change does not lower it | `sleepNeed.ts` | own design |
| Sleep regularity | C | Sleep Regularity Index over 7 days | `regularity.ts` | Phillips 2017 |
| Sleep bank | C | Running balance of sleep against need | `sleepNeed.ts` | own design; Kitamura 2016, Rajdev 2013 |
| Heart-rate dip | C | Asleep against awake mean heart rate | `sleepNeed.ts` | Baka 2021 |
| Unusual night | C | At least two of four signals outside your last 28 nights | `offNight.ts` | own rule; Mishra 2020, Natarajan 2020, Smarr 2020, Leys 2013 |
| What stood out | C | Each night and day value against your usual nights or days of the last month, listed only when it is far enough out that a steady wearer sees a finding on about 3 % of days, and on fewer than 1 day in 10 even for the least steady simulated wearer | `standOut.ts`, `apps/mobile/src/data/standOut.ts` | own rule; Šidák 1967, Coskun 2022 |
| HRV trend | C | 7-night mean against the 28 nights before | `hrvTrend.ts` | Plews 2014, Nuuttila 2022 |

Night values (HRV, resting heart rate, breathing rate, SpO₂, skin temperature and the heart-rate dip) start when you lie still before sleep, up to 60 minutes before the band flags sleep.

The last 28 nights means something a little different for each value. Readiness: your last 28 complete nights, unusual nights left out, however long ago. Unusual night: the last 28 calendar nights, unusual ones left out. HRV trend: the 28 latest nights with HRV that were not unusual, looking back at most 56 nights. Skin temperature change on the four-week alternative: the last 28 stored days, unusual and empty ones left out; the corrected alternative uses the same 28 days and needs both temperature sensors on 7 of them.

## Scores

| Value | Level | Method | Code | Based on |
| --- | --- | --- | --- | --- |
| [Readiness](metrics/scores.md) | C | Last night's HRV, resting heart rate and Sleep score against your own last 28 nights; 50 is a usual night | `readiness.ts` | own design; the 28 nights from Manresa-Rocamora 2021, Granero-Gallegos 2020 |
| [Load](metrics/scores.md) | B | Minutes of heart rate, weighted by intensity, each capped at maximum + 3 bpm; model 0 to 21, shown 0 to 100 | `load.ts` | reference project; Clemente 2025 for context |
| [Load, smooth curve](metrics/scores.md) (alternative) | C | Minutes above 30 % of heart-rate reserve on an S-curve, the day's sum bent onto 0 to 21 by 21 · (1 − e^(−150 · dose)) | `load.ts` | own design, not validated |
| Load trend | C | 7-day against 42-day average of the daily dose; a day without enough data is left out | `loadTrend.ts` | Kontro 2025; Calvert 1976 (not read) |

## Day and training

| Value | Level | Method | Code | Based on |
| --- | --- | --- | --- | --- |
| [Stress](metrics/stress.md) | C | Awake, still 5-minute windows against your own calm; HRV only from clean beats | `stress.ts` | Munoz 2015, Leys 2013 |
| Heart rate zones | B | Share of heart rate reserve | `zones.ts` | reference project |
| Heart-rate signal | D | Share of the seconds with a heart rate in which a number the band sends (0 to 255) is 230 or more. What that number means is inferred. In 40-second optical recordings of one band, the band's heart rate typically agreed within about 2 bpm with the pulse in the optical signal at 230 or more, and clearly less often below it; there were few usable recordings below 215, and none with a chest strap. It changes no other value | `hrSignal.ts`, `packages/core/src/store/store.ts` | own finding |
| Aerobic and high-intensity minutes | C | Minutes per day in zones 1 to 3 against zones 4 and 5, with the high share of the period | `apps/mobile/src/data/extraTrends.ts` | own design |
| Daytime against sleep stress | C | Share of the day's stress windows at the high level beside the night's high sleep stress share, over 28 days | `apps/mobile/src/data/extraTrends.ts`, `apps/mobile/src/data/sleepDerived.ts` | own design; Leys 2013 |
| Load aim | C | Your usual Load, the mean ± 1 SD of up to 30 earlier days with unusual nights left out, narrowed by Readiness. When you logged feeling ill, a fever, a cold or flu, or an injury today or on the three days before, it stays in the lower half whatever Readiness says, the morning brief and weekly plan say to keep it easy, and each such day takes one off the week’s load-day goal. “I feel well again” ends this early | `apps/mobile/src/data/loadDerived.ts`, `apps/mobile/src/data/feelingFirst.ts` | own design |
| Maximum heart rate | B/C | Your entry, else 208 − 0.7 × age (the year of the day minus your birth year); with no birth year, 190 for Load, zones, stress, calories, workouts and heart-rate recovery, and a resting heart rate of 60 when no nights are known. The highest steady minute (C) replaces the age formula for VO₂ max when it is higher or when no age is known, and for Load and zones when you choose that | `calibration.ts`, `observedMax.ts` | Tanaka 2001 |
| Detected workouts | C | 10 minutes of heart rate above half of the reserve or brisk steps, short pauses joined; steps or wrist motion confirm; mostly 140 steps a minute or more is a run, mostly brisk walking a walk | `workouts.ts` | own design; Tudor-Locke 2018 for walking cadence |
| Heart-rate recovery | C | Drop 60 and 120 seconds after a hard effort; the trend compares the mean of the first three with the last three of up to eight efforts, and less than 8 bpm apart is the same | `hrr.ts`, `apps/mobile/src/data/trainingTrends.ts` | Fecchio 2019, Mongin 2023, Buchheit 2014; Cole 1999 for one minute |
| [Calories](metrics/calories.md) | C | Heart rate equation in active minutes, else resting energy plus walking or other wrist movement | `energy.ts`, `motion.ts` | Keytel 2005, Mifflin 1990, Moore 2021, Wei 2025 (open data) |
| Brisk minutes | C | Minutes at 100 steps a minute or more | `cadence.ts` | Tudor-Locke 2018 |
| Moving minutes | C | Awake minutes with a mean wrist motion of 0.30 g over 3 minutes, or 70 steps or more | `motion.ts` | own design, chosen on Capture-24 (Chan Chang 2021) |
| [Strength](metrics/strength.md) | C/D | Volume, estimated 1RM, session rating, rep suggestion from motion | `strengthMotion.ts` (motion), `apps/mobile/src/data/strength.ts` | Epley 1985, Reynolds 2006, Mayhew 2008, Zourdos 2016, Haddad 2017 |
| [VO₂ max, healthspan, body age](metrics/healthspan.md) | C | Heart rate ratio; pillars; effective age; fitness age and Phenotypic Age | `healthspan.ts`, `effectiveAge.ts`, `bodyAge.ts` | Uth 2004, Loe 2016, Castagna 2022, Molina-Garcia 2022, Loe 2013, Levine 2018, Spiegelhalter 2016, Yin 2017, Windred 2024, Paluch 2022, Arem 2015, Momma 2022, Zhang 2016 |

"Reference project" is `wearable5.0` (see [third-party notices](../THIRD_PARTY_NOTICES.md)). Sleep need, Sleep score and Load rest on constants fitted on **one** wearer. Sleep stages were validated on 31 people with another watch, and their beat part on finger pulse and ECG recordings, not on this band.

## Values that cannot be right

A stored value that cannot be right is set aside: a workout or activity longer than 24 hours or that ends before it starts, a sleep period longer than 20 hours, or a heart-rate summary outside 25 to 230 bpm. It stays stored but does not count in scores, baselines or totals, and the day says why instead of showing it (`plausibility.ts`, `packages/core/src/plausibility.ts`; own design, see [Evidence](evidence.md#values-that-cannot-be-right)). You & settings › Privacy › Set-aside values lists them. A workout or night can be fixed or deleted, but none can be marked as real.
