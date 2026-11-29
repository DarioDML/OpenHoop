# Beat quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add alternative calculations for nightly HRV (`hrv.rmssd5m@2`, "Stricter beat cleaning"), resting heart rate (`rhr.low3x5m@1`, "Average of the three calmest blocks") and breathing rate (`resp.rsa@2`, "Clear breaths only") that clean beats relative to heart rate and gate on quality, and store the share of beats set aside each night.

**Architecture:**
- **Analytics** gains a heart-rate-relative artefact rule in `rr.ts`, and new functions beside the current ones in `hrv.ts` and `respiratory.ts`. The version-1 functions keep their bodies, so their parity tests stay untouched.
- **Core** registers the new versions in the PR 1 slot files `candidates/hrv.ts`, `restingHr.ts` and `respiratory.ts`. The night stage `day/night.ts` stores `hrvBeatsRejected` from whichever HRV version is active.
- **App** shows the stored share as a row on the HRV detail screen, with a term, "Based on" lines and the user-facing names of the three alternatives. The PR 1 choice and preview screens list them automatically.

**Tech Stack:** TypeScript strict; vitest (`npx vitest run <path>` from the repo root); jest (`cd apps/mobile && npx jest <path>`).

**Spec:** the literature review, section "Beat quality, not the RMSSD formula, limits nightly HRV and resting HR", plus "Respiratory rate" in the next section. Depends on `feature/calculation-choice` (PR 1) being on master.

## Global Constraints

- **Code:** no `any`, no untyped values, no implicit `unknown`. No comments unless the logic is non-obvious. Edit with the Edit tool; the repo is LF.
- **Licences:** reimplement from the papers. NeuroKit2 (MIT) and Systole (Apache-2.0) may be read as references; do not copy code from GPL projects.
- **Alternatives:** all three changes are alternatives a user may choose after the preview. `ALGO.hrv`, `ALGO.restingHr` and `ALGO.respiratory` stay the default for everyone. Do not edit `ALGO` or `CANDIDATE_ALGO`; PR 1 reserved `hrv.rmssd5m@2`, `rhr.low3x5m@1` and `resp.rsa@2`. The 0.70 and 0.80 HRV variants are probes for `openhoop compare` only, never choosable.
- **Version 1 stays bit-identical:** `cleanRr`, `rmssd`, `nightlyHrv`, `restingHr`, `respiratoryWindows` and `respiratoryRate` keep their bodies. `packages/analytics/test/parity.test.ts` and the HRV cases in `signals.test.ts` must pass unchanged.
- **Constants (from the review):**
  - Artefact rule: an interval is abnormal when it lies more than **16 bpm** from the median of the **7** intervals around it; it is used only when the **2** intervals before it and the **2** after it are normal too (Altini and Kinnunen 2021, full text).
  - Valid-beat share per 5-minute window: **0.75** (`hrv.rmssd5m@2`), probes **0.70** and **0.80**. 20-window minimum and the median are unchanged.
  - Low-motion gate per window: reuse the sleep module's restless rule (`RESTLESS_MOTION_RATIO` 3 × the period's median motion, floor `RESTLESS_MOTION_FLOOR_G` 0.015 g); a window with `RESTLESS_MIN_S` (3) or more restless seconds does not count.
  - Robust resting HR: mean of the **3** lowest 5-minute blocks (own design, no study on definitions).
  - Breathing peak gate: drop a 60-s window whose spectral peak holds less than **0.10** of the band's power (own design: on seeded synthetic data a clean breathing peak holds ≈ 0.19, white R-R noise at most ≈ 0.09, a flat spectrum 1/81).
- **Copy:** no medical claims; every new string in en and nl; Dutch written. New keys go in `apps/mobile/src/i18n/sections/daily.en.json` / `daily.nl.json`, beside the `metricDetail.*` keys.
- **Evidence:** cite studies by author and year; citations copied from the linked record.
- **Layout:** 360 dp at font scale 1.3; existing components only.
- **Git:** branch `feature/beat-quality`; conventional commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, via `git commit -F <file>`; push after each task; one code review before the PR; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Rebase:** before merging, set `DAY_RECORD_VERSION` to master's value + 1.

## Review Focus

1. **Slow heart rate with strong breathing swings** (40 bpm, ±150 ms). Version 2 keeps those beats, version 1 drops many. Test: Task 1 `keeps strong sinus arrhythmia at 40 bpm`.
2. **A night without motion values** (older recordings, `motionG` null). The motion gate passes every window instead of failing them. Test: Task 2 `a night without motion values is not gated`.
3. **A ten-minute strap gap in the middle of the night.** The stream joins across the gap; the jump is rejected, windows over the gap fail the beat share, and nothing throws. Test: Task 2 `a ten-minute gap costs only the windows that touch it`.
4. **Every window fails version 2.** HRV is `low-coverage` with its reason, `hrvBeatsRejected` is missing with the same reason, and the app row shows that reason. Tests: Task 5 `a night that fails HRV stores no share`, Task 6 `the row explains a missing share`.
5. **Ectopic beats at 100 bpm** (a 120 ms swing). Version 2 rejects the beat and its neighbours; version 1 keeps it. Test: Task 1 `rejects a 120 ms swing at 100 bpm`.

---

### Task 1: Heart-rate-relative artefact rule

**Files:**
- Modify: `packages/analytics/src/rr.ts` (append), `packages/analytics/src/index.ts:4` (the `rr` export line)
- Test: `packages/analytics/test/signals.test.ts` (new `describe('relative artefact rule')`)

**Interfaces:**
- Produces, in `rr.ts`:
  - `RR_ARTEFACT_BPM = 16`, `RR_MEDIAN_SPAN = 7`, `RR_NORMAL_NEIGHBOURS = 2`
  - `interface RrCleaning { accepted: boolean[]; kept: number; total: number }`
  - `cleanRrRelative(rrMs: readonly number[]): RrCleaning`
  - `rmssdAccepted(rrMs: readonly number[], accepted: readonly boolean[], from?: number, to?: number): number | null`: successive differences only between `i` and `i + 1` when both are accepted; `null` below 10 differences.
  - `stepRejectedShare(rrMs: readonly number[]): number | null`: `1 − cleanRr(rr).length / rr.length`, `null` for an empty stream (version 1's quality value).
- Rule, per index `i`:
  - `normal[i]` is false when `rr[i]` is outside 300–2000 ms. Otherwise it is `|60000 / rr[i] − 60000 / med| ≤ 16`, where `med` is the median of the in-range values at `i − 3 … i + 3` (clipped to the array); fewer than 4 such values makes `normal[i]` false.
  - `accepted[i]` is true when `normal[j]` holds for every `j` in `i − 2 … i + 2`; positions outside the array count as not normal.

- [ ] **Step 1: Write the failing tests:**
  - `accepts a 200 ms swing at 50 bpm that the step rule drops`: `[1200 ×10, 1400, 1200 ×10]` → `accepted[10]` true; `cleanRr` of the same keeps 19 of 21.
  - `rejects a 120 ms swing at 100 bpm and two neighbours on each side`: `[600 ×10, 720, 600 ×10]` → `accepted` false at 8 to 12; `kept` 12 (the first and last two are never accepted); `cleanRr` keeps all 21.
  - `rejects a missed beat`: `[1000 ×10, 2000, 1000 ×10]` → `accepted[10]` false.
  - `never accepts an out-of-range interval and keeps it out of the median`: `[1000 ×10, 250, 1000 ×10]`.
  - `keeps strong sinus arrhythmia at 40 bpm`: `round(1500 + 150 · sin(2π · 0.25 · t))` over 300 beats → `kept / total` > 0.95, while `cleanRr` keeps fewer than 70 %.
  - `rmssdAccepted differences only adjacent accepted pairs`: 20 values alternating 1000/1010, all accepted except index 5 → 10 (17 differences); with 9 differences → null.
  - `stepRejectedShare is the share cleanRr drops` (`[1200 ×10, 1400, 1200 ×10]` → 2/21).
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/signals.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement and export.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS, parity tests unchanged.
- [ ] **Step 5:** Commit `feat: clean beat intervals relative to heart rate`.

### Task 2: HRV version 2

**Files:**
- Modify: `packages/analytics/src/hrv.ts` (append), `packages/analytics/src/sleep.ts:113` (export `restlessThreshold`), `packages/analytics/src/index.ts:5` (the `hrv` line)
- Test: `packages/analytics/test/signals.test.ts` (new `describe('HRV version 2')`)

**Interfaces:**
- Consumes: Task 1 `cleanRrRelative`, `rmssdAccepted`, `stepRejectedShare`; `restlessThreshold(rows, from, to)` and `RESTLESS_MIN_S` from `sleep.ts`.
- Produces, in `hrv.ts`:
  - `HRV_V2_MIN_BEAT_FRACTION = 0.75`; `HRV_BEAT_SHARE_PROBES = [0.7, 0.8] as const`
  - `interface HrvNight { rmssd: number; rejectedShare: number | null }`
  - `nightlyHrvV2(samples: Sample[], night: Night, minBeatFraction?: number): Outcome<HrvNight>`, algo `CANDIDATE_ALGO.hrv`
  - `nightlyHrvV1WithShare(samples: Sample[], night: Night): Outcome<HrvNight>`: `nightlyHrv` plus `stepRejectedShare` over the night's intervals.
- Approach for `nightlyHrvV2`: per sleep period, concatenate that period's R-R values in time order, remembering each value's sample index, and clean the whole stream once with `cleanRrRelative`. Then walk the same 300-s windows, stepped every 30 s, as version 1, using prefix sums of accepted beats and restless seconds per sample. A window counts when its accepted beats reach `minBeatFraction × expectedBeats` (expected beats from the band's mean HR, as in version 1), it has fewer than `RESTLESS_MIN_S` restless seconds, and `rmssdAccepted` over its beats is not null. The median, the 20-window minimum and coverage follow version 1. `rejectedShare = 1 − kept / total` over every period.

- [ ] **Step 1: Write the failing tests:**
  - `recovers a known RMSSD of 40 ms` (the version-1 generator) → within the same tolerance; `algo` `'hrv.rmssd5m@2'`; `rejectedShare` < 0.01.
  - `a 72 % beat share passes version 1 and the 0.70 probe but not 0.75`: `beatSamples` with `keep` true for beat index `% 25 < 18` → `nightlyHrv` ok, `nightlyHrvV2(…, 0.7)` ok, `nightlyHrvV2(…)` `low-coverage`.
  - `restless seconds throughout the night leave too few windows`: a 0.1 g burst of 5 s every 4 minutes over a 0.002 g baseline → version 2 `low-coverage`, version 1 still ok.
  - `a night without motion values is not gated`: same night with `motionG` null → version 2 ok.
  - `a ten-minute gap costs only the windows that touch it`: a 3-hour night with 600 s of no samples in the middle → ok, coverage lower than without the gap.
  - `stores the share of beats set aside`: 600 ms with every 60th beat at 720 ms over 30 minutes → `rejectedShare` ≈ 0.085 (5 of every 60, plus 4 at the stream edges; assert `toBeCloseTo(…, 2)`).
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/signals.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics` and `npm run bench` (the 30 000-second night must stay in the same order of magnitude as version 1). Expect PASS.
- [ ] **Step 5:** Commit `feat: add HRV version 2 with a stricter beat share and a motion gate`.

### Task 3: Robust resting heart rate

**Files:**
- Modify: `packages/analytics/src/hrv.ts`, `packages/analytics/src/index.ts:5`
- Test: `packages/analytics/test/signals.test.ts`

**Interfaces:**
- Produces: `RHR_LOW_BLOCKS = 3`; `restingHrLow3(samples: Sample[], night: Night): Outcome<number>`, algo `CANDIDATE_ALGO.restingHr`: the mean of the `min(3, n)` lowest 5-minute block means, with the same block rule as `restingHr` (at least 240 valid seconds). Extract the block means into a private helper that both functions call, only if `signals.test.ts` stays green unchanged.

- [ ] **Step 1: Write the failing tests:** blocks with constant HR 52, 50, 55, 51, 60 → 51 (version 1: 50); two blocks 50 and 54 → 52; a block with 200 valid seconds is ignored; `algo` `'rhr.low3x5m@1'`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/signals.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add a resting heart rate from the three lowest blocks`.

### Task 4: Breathing rate version 2

**Files:**
- Modify: `packages/analytics/src/respiratory.ts` (append), `packages/analytics/src/index.ts:6-7`
- Test: `packages/analytics/test/signals.test.ts` (new `describe('respiratory rate version 2')`)

**Interfaces:**
- Consumes: Task 1 `cleanRrRelative`.
- Produces: `RESP_MIN_PEAK_FRACTION = 0.1`; `respiratoryWindowsV2(rrMs: readonly number[], options?: RespiratoryOptions & { minPeakFraction?: number }): RespiratoryWindow[]`; `respiratoryRateV2(samples: Sample[], night: Night, minPeakFraction?: number): Outcome<number>`, algo `CANDIDATE_ALGO.respiratory`.
- Differences from version 1:
  - Cleaning uses `cleanRrRelative`.
  - The time axis is the running sum of every reported interval, so a rejected interval no longer pulls later beats earlier. Values come only from accepted intervals.
  - A window whose `peakFraction` is below `minPeakFraction` gets `breathsPerMin: null`.
  - Night median, 20-window minimum and 0.5 coverage are unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `recovers 9, 14 and 18 breaths per minute within 0.3` (the version-1 generator).
  - `drops windows of white R-R noise`: seeded `lcg(7)`, `1000 + (rand − 0.5) · 120` ms, 3000 beats → at least 95 % of version-2 windows have a null rate; version 1 rates every window.
  - `keeps the true time across a rejected interval`: a 15/min series with one 2000 ms interval inserted → version 2 within 0.3 of 15.
  - `minPeakFraction 0 keeps every window that has a peak` (the gate-off probe).
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/signals.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement. `spectralPeak` is shared unchanged.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS, parity unchanged.
- [ ] **Step 5:** Commit `feat: add breathing rate version 2 with a peak gate`.

### Task 5: Register the alternatives and store the share of beats set aside

**Files:**
- Modify: `packages/core/src/candidates/hrv.ts`, `restingHr.ts`, `respiratory.ts`; `packages/core/src/day/night.ts`; `packages/core/src/store/types.ts` (after `hrv: Derived;`); `packages/core/src/versions.ts`
- Test: `packages/core/test/beatQuality.test.ts` (new)

**Interfaces:**
- Consumes: PR 1 `AlgoSlot`, `NightSignalInput`, `runSlot`, `DayInputs`; Tasks 2 to 4.
- Produces:
  - `HrvSlot` becomes `AlgoSlot<NightSignalInput, Outcome<HrvNight>>`: current `nightlyHrvV1WithShare`; alternative `hrv.rmssd5m@2` (`nightlyHrvV2`, 0.75); probes `beatShare=0.70` and `beatShare=0.80` (both `algo: 'hrv.rmssd5m@2'`); `valueOf` gives `rmssd`.
  - `RESTING_HR_SLOT` gains the alternative `rhr.low3x5m@1`.
  - `RESPIRATORY_SLOT` gains the alternative `resp.rsa@2` and the probe `peakGate=off` (`respiratoryRateV2(…, 0)`).
  - `DayRecord.hrvBeatsRejected?: Derived`: the active version's `rejectedShare` (0–1) with the HRV algo; when HRV fails, missing with HRV's reason.
  - `DAY_RECORD_VERSION` + 1.

- [ ] **Step 1: Write the failing tests** (store fixtures as in `pipeline.test.ts`):
  - `default recompute keeps version 1 and stores the share of beats set aside`: `hrv.algo` `'hrv.rmssd5m@1'`, `hrvBeatsRejected.value` ≈ 0 for the clean synthetic night.
  - `choosing hrv.rmssd5m@2 recomputes HRV with version 2`: `saveAlgoChoice(store, 'hrv', 'hrv.rmssd5m@2')`, recompute → `hrv.algo` `'hrv.rmssd5m@2'`.
  - `the shadow pass reports version 1, version 2 and both probes for HRV`; two entries for resting HR; three for breathing.
  - `the preview of Stricter beat cleaning returns both series`: `calculationPreview` with `optionAlgo: 'hrv.rmssd5m@2'` over 20 synthetic nights → 20 paired days.
  - `a night that fails HRV stores no share` (a loose-strap night) → `hrvBeatsRejected.reason` `'low-coverage'`.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/beatQuality.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement. The PR 1 golden fixture changes only by the new `hrvBeatsRejected` key; regenerate it in the same commit and say so in the commit body.
- [ ] **Step 4:** Run `npx vitest run packages/core` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: run the beat-quality versions beside the current ones`.

### Task 6: Beat-quality row, term, names and "Based on" lines

**Files:**
- Modify: `apps/mobile/src/data/terms.ts` (insert `'beatQuality'` after `'respiratoryRate'` in `TERM_IDS` and in `TERMS`), `apps/mobile/src/ui/parity.ts` (`beatQuality: 'C'` after `respiratoryRate`), `apps/mobile/src/app/settings/accuracy.tsx` (`LABELS`), `apps/mobile/src/app/recovery/metric/[metric].tsx` (a `StatRow` on the HRV page), `apps/mobile/src/i18n/sections/daily.en.json`, `daily.nl.json`
- Test: `apps/mobile/__tests__/terms.test.ts`, `apps/mobile/__tests__/readinessScreens.test.tsx` (or the test that renders the recovery metric screen)

**Interfaces:**
- Produces: term `beatQuality` (category `recovery`, window `night`, method `explain.method.own`, level `PARITY.beatQuality`, `algo: (d) => d?.hrvBeatsRejected?.algo ?? ALGO.hrv`); a `StatRow` "Beats set aside" with value `{n} %` (whole percent) and `explain={{ term: 'beatQuality', index, shown }}`; a missing value shows its reason through the existing `WhyValue`.
- Copy (en / nl):
  - `metric.beatQuality` "Beats set aside" / "Weggelaten slagen"
  - `term.beatQuality.full` "Share of heartbeats set aside as artefacts" / "Deel van de hartslagen dat als storing is weggelaten"
  - `term.beatQuality.line` "How many beats last night looked like artefacts and were left out of HRV." / "Hoeveel slagen vannacht op een storing leken en buiten de HRV zijn gelaten."
  - `term.beatQuality.body` "A loose strap, movement or an extra beat can make one interval far too short or long. OpenHoop leaves those out before it computes HRV. A high share means last night's HRV rests on fewer beats." / "Een losse band, beweging of een extra slag kan één interval veel te kort of te lang maken. OpenHoop laat die weg voordat het de HRV berekent. Een hoog deel betekent dat de HRV van vannacht op minder slagen steunt."
  - `basis.hrv.rmssd5m@1` "Task Force 1996; {first author of PMC11644394} 2024"
  - `basis.hrv.rmssd5m@2` "Natarajan 2020; Altini 2021; {first author of PMC11644394} 2024"
  - `basis.rhr.min5m@1` and `basis.rhr.low3x5m@1` "Dial 2025"
  - `basis.resp.rsa@1` and `basis.resp.rsa@2` "Charlton 2018"
  - `calc.hrv.rmssd5m@2.name` "Stricter beat cleaning" / "Strengere slagcontrole"; `.line` "Leaves out beats far from your heart rate and windows where you moved, and needs 75 % of beats in each 5 minutes." / "Laat slagen weg die ver van je hartslag liggen en vensters waarin je bewoog, en vraagt 75 % van de slagen per 5 minuten."
  - `calc.rhr.low3x5m@1.name` "Average of the three calmest blocks" / "Gemiddelde van de drie rustigste blokken"; `.line` "Averages your three lowest 5-minute blocks instead of taking only the lowest one." / "Middelt je drie laagste blokken van 5 minuten in plaats van alleen het laagste te nemen."
  - `calc.resp.rsa@2.name` "Clear breaths only" / "Alleen duidelijke ademhalingen"; `.line` "Uses only minutes with a clear breathing rhythm, after the stricter beat cleaning." / "Gebruikt alleen minuten met een duidelijk ademritme, na de strengere slagcontrole."
  - (The first author of PMC11644394 is taken from its record; the curly braces above are not a placeholder in the copy.)

- [ ] **Step 1: Write the failing tests:** `beatQuality has every text in both languages` (covered by the `it.each(TERM_IDS)` case); `the HRV page shows the share of beats set aside`; `the row explains a missing share`. PR 1's `every alternative in SLOTS has a name and a line in both languages` must now pass for the three new alternatives.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/terms.test.ts __tests__/readinessScreens.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: show the share of beats set aside and name the beat-quality alternatives`.

### Task 7: Evidence section and README

**Files:**
- Modify: `docs/evidence.md` (replace the "Beat quality" placeholder), `README.md` (level-C bullet "Share of beats set aside each night")

**Section content** (`Study | Year | n | Type | Depth | Link | Used for`; citations from the linked records):

| Study | n | Type | Depth | Used for |
|---|---|---|---|---|
| Dial et al. 2025, PMC12367097 | 13 adults, 536 nights | Validation study | full text | Scale of nightly RMSSD and RHR agreement against a chest strap; validation of nocturnal RHR |
| Miller, Sargent and Roach 2022, PMC9412437 | 53 adults, one night | Validation study | full text | Context: raw R-R from the vendor's band |
| Cao et al. 2022, PMC8808342 | from record | Validation study | full text | Absolute RMSSD does not transfer between devices, so within-person ratios |
| PMC11644394 (first author from record), 2024 | 114 adults | Validation study (vendor-affiliated) | abstract | Aggregating to 30 min or more helps; about 80 % valid intervals per window (probe 0.80) |
| Natarajan et al. 2020, PMC7705652 | from record | Industry pipeline | full text | 70 % window coverage and a low-motion condition |
| Sports Med Open 2024, PMC11541970 (authors from record) | 24 runners | Trial | full text | Whole-night windows over end-of-sleep segments |
| Altini and Kinnunen 2021, PMC8271886 | from record | Validation study | full text | 16 bpm from the 7-interval median, two normal neighbours each side |
| Lipponen and Tarvainen 2019 | simulated artefacts | Validation by the method's authors | abstract via search | Considered and not implemented in this PR |
| Charlton et al. 2018, PubMed 29990026 | 196 publications | Review | depth not recorded | Breathing from beat intervals; quality gating |
| Sensors 2023, PMC10536355 | 195 patients | Validation study | depth not recorded | Context: night-level breathing-rate error |

  Plus two sentences: the robust resting HR and the breathing peak gate are own design (the review grades both "none"); they ship as alternatives a user may choose after the preview, and the default stays version 1.

- [ ] **Step 1:** Write the section and the README bullet.
- [ ] **Step 2:** Run `npm run lint`. Expect PASS.
- [ ] **Step 3:** Commit `docs: record the evidence behind the beat-quality versions`.

---

## docs/evidence.md section added by this PR

"Beat quality" (Task 7).

## terms.ts and i18n

- New term `beatQuality` (level C), inserted after `respiratoryRate`; `PARITY.beatQuality = 'C'`; `LABELS.beatQuality = 'metric.beatQuality'`.
- i18n in `daily.*.json`: `metric.beatQuality`, `term.beatQuality.full`, `.line`, `.body`, six `basis.*` keys, and `calc.*.name` / `.line` for the three alternatives.

## No BLOCKED tasks

Every surface here is a row in an existing screen.

## Done when

- [ ] `npm run lint`, `npm run typecheck` and `npm test` pass from the repo root; `packages/analytics/test/parity.test.ts` is unchanged.
- [ ] `cd apps/mobile && npx tsc --noEmit && npx jest` passes.
- [ ] `npm run bench` shows HRV version 2 within the same order of magnitude as version 1.
- [ ] Developer tool: `openhoop compare --db <copy of the owner's export database>` lists HRV `@1`, `@2`, both probes, resting HR `@1` and `rhr.low3x5m@1`, and breathing `@1`, `@2` and the gate-off probe (owner action; unverified until then).
- [ ] The HRV page shows "Beats set aside" at 360 dp with font scale 1.3 (demo build screenshot).
- [ ] On the demo build, the PR 1 preview (or, while its screen is blocked, `controller.previewCalculation` in a test) returns both series for each of the three alternatives.
- [ ] One code review done; the PR body says what was verified and that the default stays the current calculation.
