# Training trends Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a 7- and 42-day training-load trend on the uncompressed daily dose (`load.trend-ewma@1`), heart-rate recovery after hard efforts (`hrr.post-effort@1`), an observed sustained maximum heart rate (Load only through the alternative `hrmax.observed60s@1`), %HRR zones on the live screen, per-minute cadence (`cadence.minute@1`), corroborated automatic workouts (`workouts.hrr50@2`) and a wider VO2 max error band (`vo2max.uth@2`).

**Architecture:**
- **Analytics** gains `loadTrend.ts`, `hrr.ts`, `cadence.ts` and `observedMax.ts`, the uncompressed dose in `load.ts`, version 2 detection in `workouts.ts`, and the VO2 max changes in `healthspan.ts`.
- **Core** fills the effort part of the day in `day/effort.ts` (dose, trend, recovery events, cadence, version-2 workouts), shares the step-counter rule with `day/summary.ts`, adds the max-HR alternative to `candidates/maxHr.ts`, and computes the observed maximum from recorded activities (`observedMax.ts`, one call in `pipeline.ts`).
- **App** moves the live zones onto heart-rate reserve and gets rows for cadence and the observed maximum, a "possible workout" label, the VO2 max note, terms, names and "Based on" lines. The load trend and recovery cards wait for design approval.

**Tech Stack:** TypeScript strict; vitest (`npx vitest run <path>` from the repo root); jest (`cd apps/mobile && npx jest <path>`).

**Spec:** the literature review, sections "Load already sits in the TRIMP family", "Uth's ratio overstates VO2 max", "Steps", "Auto workouts". Depends on PR 1 on master; starts after wave 2 (PRs 2, 3, 4).

## Global Constraints

- **Code:** no `any`, no untyped values, no implicit `unknown`. No comments unless the logic is non-obvious. Edit with the Edit tool; LF.
- **Licences:** write from the papers. Oxford's `stepcount` (academic licence) is not used. Proprietary, patented fitness methods are not cloned.
- **Alternatives:** Load and zones are parity B, so the observed maximum reaches Load, zones and the activity Load only through the alternative `hrmax.observed60s@1`; the default for everyone stays the profile value, else 208 − 0.7 × age. VO2 max, recovery and auto workouts are level C and change directly. Do not append to `ALGO`; change only the `workouts` and `vo2max` lines (PR 1 reserved the rest).
- **Constants (from the review unless marked own design):**
  - Trend: g(t) = g(t − 1) · e^(−1/τ) + w(t) · (1 − e^(−1/τ)), τ = **7** and **42** days, on the uncompressed daily dose (platform convention in Kontro et al.). Own design: both start from the mean dose of the first **28** days; a day without a dose counts as 0, except the running day, which is left out; at least **21** doses in the last 28 days; "building" when (fatigue − fitness) ÷ fitness > **0.10**, "easing" below **−0.10**, otherwise "steady". Never an injury zone, a risk colour or a 0.8–1.3 band.
  - Recovery: an effort whose 30-s mean before the stop is at least **85 %** of heart-rate reserve; a stop the step counter (no new steps) and motion (mean at most **0.1 g**) confirm for **120 s**; HRR60 and HRR120 = that peak minus the 10-s mean centred on +60 s and +120 s. Own design: heart rate on at least **95 %** of the seconds from −30 to +125 s; events at least **300 s** apart. A personal trend only, no age rating and no mortality framing.
  - Observed maximum: the highest **60-s** rolling mean in recorded activities, with at least **57** valid seconds in the window; only raises the formula value, never an explicit profile value; rejected above **230** bpm or above the age formula + **32** bpm (3 × the 10.8 bpm standard error of Nes et al. 2013).
  - Cadence: steps per minute from the counter; **100** steps/min brisk, **130** vigorous, as heuristics (Tudor-Locke et al. 2018).
  - Auto workouts: the version-1 stretch (≥ 50 % of reserve for ≥ 10 min, gaps ≤ 2 min) counts only with corroboration: cadence ≥ 100 on at least **half** its minutes, or median motion at least **2 ×** the day's awake median and at least **0.015 g** (own design, to calibrate on the owner's activities). A stretch without either is a "possible workout". Walks of ≥ 10 min at ≥ 100 steps/min below 50 % of reserve count as workouts.
  - VO2 max: shown error at least **±5 mL/kg/min** (Nes et al. 2011); the screen says the ratio was fitted in well-trained men (Uth et al. 2004).
  - Live zones: the analytics zones, 40/60/70/80/90 % of heart-rate reserve, or the user's own zone floors.
- **Copy:** no medical claims; every new string in en and nl; Dutch written. New keys go in `apps/mobile/src/i18n/sections/activity.en.json` / `activity.nl.json`, VO2 max keys in `health.*.json`.
- **Evidence:** cite studies by author and year; citations copied from the linked record.
- **Layout:** 360 dp at font scale 1.3; existing components only for unblocked work.
- **Git:** branch `feature/training-trends`; conventional commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, via `git commit -F <file>`; push after each task; one code review before the PR; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Rebase:** before merging, set `DAY_RECORD_VERSION` to master's value + 1.

## Review Focus

1. **A day without the band in the middle of training.** It counts as rest, and the trend may ease; the running day never counts as 0. Tests: Task 1 `a missing day counts as rest`, `the running day is left out`.
2. **A cadence-locked or noisy activity** that reads 215 bpm for a minute at age 40. The cap rejects it; a later easy session never lowers an accepted maximum. Test: Task 5 `rejects a peak above the age formula plus 32`.
3. **Cycling or rowing without new steps.** The workout counts through motion. A recovery event still needs step data to confirm the stop, so a band with no step values gives none. Tests: Task 4 `cycling with motion but no cadence is a workout`, Task 2 `no event without step data`.
4. **The step counter wraps (65,536) inside a minute.** Cadence uses the same wrap rule as the day's steps. Test: Task 3 `a counter wrap inside a minute keeps its steps`.
5. **The user has set a max heart rate in the profile.** The observed alternative never overrides it. Test: Task 5 `an explicit profile max wins`.

---

### Task 1: Uncompressed dose and the load trend

**Files:**
- Modify: `packages/analytics/src/load.ts`, `packages/analytics/src/index.ts` (after the `load` line)
- Create: `packages/analytics/src/loadTrend.ts`
- Test: `packages/analytics/test/loadTrend.test.ts` (new), `packages/analytics/test/scores.test.ts`

**Interfaces:**
- Produces: `dayDose(minuteHr: (number | null)[], rest: number, max: number, c?: Calibration): Outcome<number>` (the sum before compression, with `dayLoad`'s reasons and algo `ALGO.load`); `LOAD_TREND_FATIGUE_DAYS = 7`, `LOAD_TREND_FITNESS_DAYS = 42`, `LOAD_TREND_SEED_DAYS = 28`, `LOAD_TREND_MIN_DOSES = 21`, `LOAD_TREND_BAND = 0.1`; `type LoadTrendState = 'building' | 'steady' | 'easing'`; `interface LoadTrend { fatigue: number; fitness: number; state: LoadTrendState }`; `loadTrend(doses: readonly (number | null)[], running: boolean): Outcome<LoadTrend>`, algo `ALGO.loadTrend`. `doses` is chronological and ends with today; with `running` true a trailing null is dropped first. Reasons: fewer than 28 entries → `needs-history`; fewer than 21 non-null in the last 28 → `low-coverage`.

- [ ] **Step 1: Write the failing tests:**
  - `dayDose equals sumFromLoad of dayLoad below the cap` and `dayDose keeps growing where Load stops at 21`.
  - `28 steady days read steady`: 28 × 100 → fatigue 100, fitness 100.
  - `a hard week reads building`: 28 × 100 then 7 × 200 → fatigue 163.21, fitness 115.35.
  - `a rest week reads easing`: 28 × 100 then 7 × 0 → 36.79, 84.65.
  - `one big day reads building`: then 1 × 300 → 126.62, 104.71; `two slightly harder days stay steady`: then 2 × 115 → 103.73, 100.70.
  - `a missing day counts as rest`; `the running day is left out` (trailing null with `running` true equals the series without it).
  - `27 days need history`; `8 missing doses in the last 28 are low coverage`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/loadTrend.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add a 7- and 42-day load trend on the uncompressed dose`.

### Task 2: Heart-rate recovery after hard efforts

**Files:**
- Create: `packages/analytics/src/hrr.ts`
- Modify: `packages/analytics/src/index.ts`
- Test: `packages/analytics/test/hrr.test.ts` (new)

**Interfaces:**
- Produces: `HRR_EFFORT_RESERVE = 0.85`, `HRR_PEAK_WINDOW_S = 30`, `HRR_MEAN_WINDOW_S = 10`, `HRR_OFFSETS_S = [60, 120] as const`, `HRR_STILL_S = 120`, `HRR_STILL_MOTION_G = 0.1`, `HRR_MIN_COVERAGE = 0.95`, `HRR_MIN_GAP_S = 300`; `interface HrrEvent { stopT: number; peakHr: number; hrr60: number; hrr120: number }`; `recoveryEvents(samples: readonly Sample[], rest: number, max: number): HrrEvent[]`.
- Rule: `t` is a stop when (a) the mean heart rate over `[t − 30, t)` is at least `rest + 0.85 × (max − rest)`; (b) there was movement before it (new steps or mean motion above 0.1 g over `[t − 30, t)`); (c) over `[t, t + 120]` no new steps (step values present) and mean motion at most 0.1 g; (d) coverage holds. Take the first such `t` of a run, then skip 300 s.

- [ ] **Step 0:** Read Fecchio et al. 2019.
- [ ] **Step 1: Write the failing tests** (rest 50, max 190, so the threshold is 169): five minutes at 170 bpm with steps rising and motion 0.3 g, then a stop with steps flat, motion 0.02 g and heart rate falling linearly to 140 at +60 s and 120 at +120 s, then flat to +130 s → one event, peak 170, HRR60 and HRR120 within 1 bpm of 30 and 50 (the centred 10-s means read 140.4 and 120.5); `no event when the wrist keeps moving`; `no event below 85 % of reserve` (160 bpm); `no event with heart-rate gaps after the stop`; `no event without step data`; `two stops 3 minutes apart give one event`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/hrr.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: measure heart-rate recovery after hard efforts`.

### Task 3: Per-minute cadence

**Files:**
- Create: `packages/analytics/src/cadence.ts`
- Modify: `packages/analytics/src/index.ts`, `packages/core/src/day/summary.ts` (import `stepDelta` from analytics instead of its own copy)
- Test: `packages/analytics/test/cadence.test.ts` (new)

**Interfaces:**
- Produces: `STEP_MODULUS = 65_536`, `STEP_WRAP_MAX = 4_096`, `stepDelta(previous: number, current: number): number` (moved unchanged from core); `CADENCE_BRISK_SPM = 100`, `CADENCE_VIGOROUS_SPM = 130`; `minuteCadence(samples: readonly Pick<Sample, 't' | 'steps'>[], from: number, to: number): (number | null)[]` (steps per minute, `null` for a minute without step values); `cadenceMinutes(cadence: readonly (number | null)[]): { brisk: number; vigorous: number; measured: number }`.

- [ ] **Step 0:** Read Tudor-Locke et al. 2018.
- [ ] **Step 1: Write the failing tests:** a counter rising 2 per second for 3 minutes → `[120, 120, 120]`; `a minute without step values is null`; `a counter wrap inside a minute keeps its steps` (65,530 → 4 → 110 steps); `cadenceMinutes counts 100 and 130 inclusively`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/cadence.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement; `countSteps` and `stepsPerHour` in `day/summary.ts` use the moved `stepDelta`.
- [ ] **Step 4:** Run `npx vitest run packages` (the PR 1 golden fixture stays unchanged). Expect PASS.
- [ ] **Step 5:** Commit `feat: add per-minute cadence from the step counter`.

### Task 4: Automatic workouts version 2

**Files:**
- Modify: `packages/analytics/src/workouts.ts`, `packages/analytics/src/types.ts` (`workouts: 'workouts.hrr50@2'`), `packages/analytics/src/index.ts:20-21`
- Test: `packages/analytics/test/scores.test.ts` (`detectWorkouts` cases) or a new `workouts.test.ts`

**Interfaces:**
- Consumes: Task 3 `minuteCadence`.
- Produces: `WORKOUT_CADENCE_SHARE = 0.5`, `WORKOUT_MOTION_RATIO = 2`, `WORKOUT_MOTION_FLOOR_G = 0.015`; `type WorkoutTrigger = 'hr+cadence' | 'hr+motion' | 'hr' | 'cadence'`; `interface WorkoutV2 extends Workout { trigger: WorkoutTrigger; possible: boolean }`; `detectWorkoutsV2(samples: Sample[], rest: number, max: number, floors: ZoneFloors | null, sleepSpans: readonly { start: number; end: number }[]): WorkoutV2[]`. The day's awake motion median is taken outside `sleepSpans`. `detectWorkouts` (version 1) stays for its existing tests.

- [ ] **Step 1: Write the failing tests:** `a seated heart-rate rise without motion or cadence is a possible workout`; `a run at 160 steps/min is a workout (hr+cadence)`; `cycling with motion but no cadence is a workout` (hr+motion); `a 15-minute brisk walk below 50 % of reserve is a cadence workout`; `a 9-minute walk is not`; `a walk inside a heart-rate workout is not counted twice`.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: require motion or cadence before calling a stretch a workout`.

### Task 5: Observed maximum heart rate and the Load alternative

**Files:**
- Create: `packages/analytics/src/observedMax.ts`, `packages/core/src/observedMax.ts`
- Modify: `packages/analytics/src/calibration.ts` (`Profile.observedMaxHr?: number | null`), `packages/analytics/src/index.ts`, `packages/core/src/candidates/maxHr.ts`, `packages/core/src/pipeline.ts` (one call in the day loop's setup), `packages/core/src/index.ts`, `apps/mobile/src/data/controller.ts` (compute, store and pass the value; activity Load uses the active max), `apps/cli/src/commands/recompute.ts` only if typecheck requires it
- Test: `packages/analytics/test/observedMax.test.ts` (new), `packages/core/test/observedMax.test.ts` (new)

**Interfaces:**
- Produces, analytics: `OBSERVED_MAX_WINDOW_S = 60`, `OBSERVED_MAX_MIN_VALID = 57`, `OBSERVED_MAX_ABOVE_FORMULA_BPM = 32`, `OBSERVED_MAX_LIMIT_BPM = 230`; `sustainedPeakHr(hr: readonly (number | null)[]): number | null`; `plausibleObservedMax(bpm: number, ageYears: number | null): boolean`.
- Produces, core: `interface ObservedMaxHr { bpm: number; activityId: number; at: number }`; `observedMaxHr(store: Store, deviceId: number, ageYears: number | null): Promise<ObservedMaxHr | null>`: every non-deleted activity from the activity store in `activities.ts`, its samples between start and end without paused intervals, the plausible peak, the highest one, `bpm` floored.
- `MAX_HR_SLOT` gains the alternative `hrmax.observed60s@1`: the explicit profile max if set; else `max(effectiveMaxHr(profile, year), profile.observedMaxHr ?? 0)`. `maxHrFor(profile: Profile, year: number, choices: AlgoChoices, slots?: Slots): number` for callers outside the day loop.
- The day loop fills `profile.observedMaxHr` with `observedMaxHr(…)` when it is `undefined` and either the active max-HR version is the alternative or the loop runs in shadow mode (so the preview can show it).
- App: the controller computes the value at start and after any activity change, stores it as setting `hrmax.observed` (JSON `ObservedMaxHr`, type-guarded on read), passes it in `analyticsProfile()`, uses `maxHrFor` for activity Load references, and runs the full recompute when the value changes while the alternative is chosen.

- [ ] **Step 0:** Read Tanaka et al. 2001, Nes et al. 2013 and the 2025 Sensors study.
- [ ] **Step 1: Write the failing tests:**
  - `sustainedPeakHr`: 60 s at 180 within 10 min at 150 → 180; a 5-s spike to 210 → 155; a window with 56 valid seconds is ignored.
  - `plausibleObservedMax`: age 40 (formula 180, cap 212): 205 true, 215 false; age unknown: 225 true, 231 false; `rejects a peak above the age formula plus 32`.
  - Core: `takes the highest plausible activity peak` (176 and 184 → 184); `ignores deleted activities and paused stretches`.
  - Slot: `an explicit profile max wins` (190 → 190); `only raises the formula` (age 40, observed 186 → 186; observed 175 → 180).
  - `the preview of Use my highest recorded heart rate returns two Load series` (`calculationPreview`, `optionAlgo: 'hrmax.observed60s@1'`).
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/observedMax.test.ts packages/core/test/observedMax.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run` and `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: observe the sustained maximum heart rate and offer it for Load`.

### Task 6: Effort stage: dose, trend, recovery, cadence and workouts

**Files:**
- Modify: `packages/core/src/day/effort.ts`, `packages/core/src/store/types.ts` (after `workouts`; `WorkoutRecord` gains `trigger?` and `possible?`), `packages/core/src/versions.ts`
- Test: `packages/core/test/effort.test.ts` (new)

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces:
  - `DayRecord.loadDose?: Derived`.
  - `DayRecord.loadTrend?: LoadTrendRecord`, `interface LoadTrendRecord { algo: string; reason: string | null; fatigue: number | null; fitness: number | null; state: LoadTrendState | null }`, from history doses plus today (`running` = today's window still open).
  - `DayRecord.hrRecovery?: { algo: string; events: HrrEvent[] }`.
  - `DayRecord.cadence?: { algo: string; briskMin: number; vigorousMin: number; measuredMin: number } | null`.
  - Auto workouts come from `detectWorkoutsV2`, and `WorkoutRecord.trigger` and `.possible` are stored. Manual workouts are unchanged; stress keeps excluding every workout, possible ones included.
  - `DAY_RECORD_VERSION` + 1.

- [ ] **Step 1: Write the failing tests** (fixtures as in `pipeline.test.ts`): `stores the dose beside Load`; `stores the trend from the 28th day`; `stores a recovery event after a synthetic hard effort and stop`; `stores cadence minutes`; `a heart-rate-only stretch is stored as a possible workout`; `older records without these fields still parse`.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/effort.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement. Regenerate the PR 1 golden fixture for the new keys and the workout fields only, and say so in the commit body.
- [ ] **Step 4:** Run `npx vitest run packages/core` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: store the load trend, recovery events, cadence and corroborated workouts`.

### Task 7: VO2 max version 2

**Files:**
- Modify: `packages/analytics/src/healthspan.ts:26-123`, `packages/analytics/src/types.ts` (`vo2max: 'vo2max.uth@2'`), `apps/mobile/src/data/healthspanDerived.ts` (pass the observed maximum), `apps/mobile/src/app/health/vo2max.tsx` (the derivation line in its `MethodCard`), `apps/mobile/src/i18n/sections/health.en.json` / `health.nl.json`, `README.md` ("Healthspan")
- Test: `packages/analytics/test/healthspan.test.ts`, `packages/analytics/test/bodyAge.test.ts`, `apps/mobile/__tests__/healthspan.test.tsx`

**Interfaces:**
- Produces: `VO2_MIN_SEE_ML_KG_MIN = 5`; `MaxHrSource` gains `'observed'`; `Vo2Request.observedMaxHr: number | null`; `seeMlKgMin = max(5, UTH_SEE_ML_KG_MIN[source])` (5 for an observed source); with no profile setting, an observed value above the age formula is used with source `'observed'`.
- Copy: `health.vo2max.error` "Typical error for most people: ±{see} mL/kg/min or more." / "Gebruikelijke fout voor de meeste mensen: ±{see} mL/kg/min of meer."; new `health.vo2max.derivation` "The ratio comes from a study of well-trained men (Uth 2004). For most people, estimates from resting heart rate read about 2 points high (Molina-Garcia 2022)." / "De verhouding komt uit een studie bij goed getrainde mannen (Uth 2004). Bij de meeste mensen liggen schattingen uit de rusthartslag zo'n 2 punten te hoog (Molina-Garcia 2022)."; `basis.vo2max.uth@2` "Uth 2004; Nes 2011; Molina-Garcia 2022".

- [ ] **Step 0:** Read Nes et al. 2011, Molina-Garcia et al. 2022 and Uth et al. 2004; settle "10 of 46" against the README's "46".
- [ ] **Step 1: Write the failing tests:** `the error is at least 5 for both sources`; `an observed maximum above the formula is used and labelled observed`; `a profile setting still wins`; `the fitness-age band widens to ±5` (`bodyAge.test.ts`); `the VO2 max screen shows the derivation note`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics` and `cd apps/mobile && npx jest __tests__/healthspan.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement; update the README paragraph.
- [ ] **Step 4:** Run `npx vitest run` and `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `fix: show the VO2 max error for most people and where the formula comes from`.

### Task 8: Live screen on heart-rate-reserve zones

**Files:**
- Modify: `apps/mobile/src/data/activityDerived.ts:102-112` (`liveZone`), its callers (search `liveZone` in `apps/mobile/src`), the zones explain copy (`term.zones.body`, in the file that holds it)
- Test: `apps/mobile/__tests__/activityLive.test.tsx`, `apps/mobile/__tests__/activity.test.tsx`

**Interfaces:**
- Produces: `liveZone(heartRate: number, ref: { rest: number; max: number; zoneFloors?: ZoneFloors }): number | null` through analytics `zoneIndex`; zone 0 (below 40 %) → `null`. `ZONE_FLOORS` (fractions of max) is removed. The live screen's reference comes from the same `loadReference` (with `maxHrFor`) as activity Load.
- Copy: `term.zones.body` gains one sentence: "The reserve starts from your sleeping resting heart rate, which is lower than a resting value taken awake, so each zone spans a little more." / "De reserve begint bij je rusthartslag in slaap, die lager is dan een rustwaarde overdag, dus elke zone is iets breder."

- [ ] **Step 1: Write the failing tests:** rest 50, max 190: 105 → null, 106 → 1, 134 → 2, 162 → 4, 176 → 5; floors `[100, 120, 140, 160, 180]`: 150 → 3; `the live screen shows the zone from the reserve`.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/activityLive.test.tsx __tests__/activity.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `fix: put the live screen on the same reserve zones as Load`.

### Task 9: Rows, possible workouts, terms, name and "Based on" lines

**Files:**
- Create: `apps/mobile/src/data/trainingTrends.ts`
- Modify: `apps/mobile/src/app/steps.tsx` (two cadence `StatRow`s), `apps/mobile/src/app/profile/edit.tsx` (an observed-maximum `KeyValueRow` beside the max heart-rate field), the workout list rows (search `source === 'auto'` in `apps/mobile/src/app/load` and `apps/mobile/src/ui/load`), `apps/mobile/src/data/terms.ts` (insert `'loadTrend'` after `'loadTarget'`, `'hrRecovery'` and `'maxHrObserved'` after `'zones'`, `'cadence'` after `'steps'`), `apps/mobile/src/ui/parity.ts` (all four `'C'`), `apps/mobile/src/app/settings/accuracy.tsx` (`LABELS`), `activity.en.json` / `activity.nl.json`
- Test: `apps/mobile/__tests__/trainingTrends.test.ts` (new), `apps/mobile/__tests__/loadScreens.test.tsx`, `apps/mobile/__tests__/profileScreen.test.tsx`, `apps/mobile/__tests__/terms.test.ts`

**Interfaces:**
- Produces, in `trainingTrends.ts`: `loadTrendView(days, index): { state: LoadTrendState; fatigue: number; fitness: number } | { reason: string; daysNeeded: number | null }`; `recoveryTrend(days: readonly DayRecord[]): { day: string; hrr60: number; hrr120: number }[]` (per day the event with the highest peak); `isPossibleWorkout(workout: WorkoutRecord, activities: readonly ActivityRow[]): boolean` (possible and no activity with `detectedStart` equal to its start).
- A possible workout shows a `Chip` "Possible workout" and a "Confirm" action that saves it through the existing edit flow for detected workouts (an `auto` activity with `detectedStart`).
- Terms (category `effort`, window `day`, level C, method `explain.method.own`): `loadTrend` (`algo: (d) => d?.loadTrend?.algo ?? ALGO.loadTrend`), `hrRecovery` (`… d?.hrRecovery?.algo ?? ALGO.hrRecovery`), `maxHrObserved` (`() => CANDIDATE_ALGO.maxHr`), `cadence` (`… d?.cadence?.algo ?? ALGO.cadence`).
- Copy (en / nl):
  - `metric.loadTrend` "Load trend" / "Belastingstrend"; `.full` "Your last week of load against your last six weeks" / "Je belasting van de laatste week tegen die van de laatste zes weken"; `.line` "Building, steady or easing: recent load against your longer run." / "Opbouwen, stabiel of afbouwen: recente belasting tegen je langere lijn."; `.body` "Each day's load before it is squeezed onto the 0–21 scale feeds two running averages, one that follows the last week and one the last six weeks. It describes your training; it does not predict injury." / "De belasting van elke dag, voordat die op de schaal 0–21 wordt samengeperst, voedt twee lopende gemiddelden: een voor de laatste week en een voor de laatste zes weken. Het beschrijft je training; het voorspelt geen blessures."
  - `metric.hrRecovery` "Heart-rate recovery" / "Hartslagherstel"; `.full` "How fast your heart rate falls after a hard effort" / "Hoe snel je hartslag daalt na een zware inspanning"; `.line` "The drop 1 and 2 minutes after you stop, for your own trend." / "De daling 1 en 2 minuten nadat je stopt, voor je eigen verloop."; `.body` "OpenHoop finds moments where you stopped after working near your maximum and stood still for two minutes. Heat, how long and how hard you worked change the number, so compare it with your own earlier values, not with other people." / "OpenHoop zoekt momenten waarop je stopte na bijna maximale inspanning en twee minuten stil bleef. Warmte, hoe lang en hoe hard je werkte veranderen het getal, dus vergelijk het met je eigen eerdere waarden, niet met anderen."
  - `metric.maxHrObserved` "Highest steady heart rate" / "Hoogste aangehouden hartslag"; `.full` "Your highest one-minute average in a recorded activity" / "Je hoogste gemiddelde over één minuut in een opgenomen activiteit"; `.line` "Used for VO₂ max when it is above the age formula." / "Gebruikt voor VO₂ max als die boven de leeftijdsformule ligt."; `.body` "A one-minute average, because single readings at full effort are the least reliable on the wrist. Values far above the age formula are set aside. A maximum you enter yourself always wins." / "Een gemiddelde over één minuut, omdat losse metingen bij volle inspanning aan de pols het minst betrouwbaar zijn. Waarden ver boven de leeftijdsformule worden weggelaten. Een maximum dat je zelf invult, gaat altijd voor."
  - `metric.cadence` "Brisk minutes" / "Stevige minuten"; `.full` "Minutes at 100 steps a minute or more" / "Minuten met 100 stappen per minuut of meer"; `.line` "About 100 steps a minute is a moderate walk and 130 a vigorous one." / "Ongeveer 100 stappen per minuut is stevig wandelen en 130 heel stevig."; `.body` "Counted from the band's step counter, minute by minute. The thresholds are rules of thumb for adults; your pace may differ." / "Geteld uit de stappenteller van de band, minuut per minuut. De drempels zijn vuistregels voor volwassenen; jouw tempo kan anders zijn."
  - `workout.possible` "Possible workout" / "Mogelijke training"; `workout.confirm` "Confirm" / "Bevestigen"
  - `calc.hrmax.observed60s@1.name` "Use my highest recorded heart rate" / "Mijn hoogst gemeten hartslag gebruiken"; `.line` "Raises the maximum heart rate behind Load and zones to your highest steady minute in a recorded activity, when that is above the age formula." / "Verhoogt de maximale hartslag achter belasting en zones naar je hoogste aangehouden minuut in een opgenomen activiteit, als die boven de leeftijdsformule ligt."
  - `basis.load.dse-hrr@1` "Clemente 2025"; `basis.load.trend-ewma@1` "Kontro 2025; Williams 2017"; `basis.hrr.post-effort@1` "Fecchio 2019; {first author and year of DOI 10.1080/15438627.2021.1954513}"; `basis.hrmax.profile@1` and `basis.hrmax.observed60s@1` "Tanaka 2001"; `basis.cadence.minute@1` "Tudor-Locke 2018".

- [ ] **Step 1: Write the failing tests:** `loadTrendView passes the days still needed`; `recoveryTrend keeps the best event per day`; `isPossibleWorkout is false once confirmed`; `the steps screen shows brisk and vigorous minutes`; `the profile shows the observed maximum with its explain sheet`; `a possible workout shows its label and confirm action`; `rows hold at 360 dp with font scale 1.3`; term texts (covered by `it.each(TERM_IDS)`); PR 1's `every alternative in SLOTS has a name and a line` passes for `hrmax.observed60s@1`.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/trainingTrends.test.ts __tests__/loadScreens.test.tsx __tests__/profileScreen.test.tsx __tests__/terms.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: show cadence, the observed maximum and possible workouts`.

### Task 10: Evidence section and README

**Files:**
- Modify: `docs/evidence.md` (replace the "Training trends" placeholder), `README.md` (level-C bullets "Load trend", "Heart-rate recovery", "Highest steady heart rate", "Brisk minutes"; the auto-workout sentence in "Parity levels"; "Healthspan" already done in Task 7)

**Section content** (`Study | Year | n | Type | Depth | Link | Used for`):

| Study | n | Type | Depth | Used for |
|---|---|---|---|---|
| Clemente et al. 2025, DOI 10.1186/s40798-025-00952-4 | 40 studies | Meta-analysis | abstract | Heart-rate TRIMP relates to VO2 max change (Load's family) |
| Kontro et al. 2025, arXiv 2503.14841 | from record | Modelling preprint | full text | τ 42 and 7 days as platform defaults; EWMA form |
| Williams et al. 2017, PubMed 27650255 | — | Method paper | depth not recorded | EWMA over rolling averages (check 18) |
| Ding et al. 2026, DOI 10.3389/fpubh.2026.1896651 | 16 studies, 797 athletes | Meta-analysis | abstract | No stand-alone injury prediction, so no injury zone (check 17) |
| Impellizzeri et al. 2020, PMC7534938 | — | Critique | snippet | Ratio artefacts (context) |
| Tanaka et al. 2001, PubMed 11153730 | 351 studies, 18,712 | Meta-analysis | abstract | Default max HR; cap (check 10) |
| Nes et al. 2013, PubMed 22376273 | 3,320 | Cohort | abstract | SE 10.8 bpm for the cap (check 11) |
| Shookster et al. 2020, DOI 10.70252/xfsj6815 | 99 tests | Validation study | abstract | Formulas agree poorly with measured maxima |
| Sensors 2025, PMC12568089 | from record | Validation study | snippet | Optical error grows with intensity (check 12) |
| Cole et al. 1999, DOI 10.1056/nejm199910283411804 | 2,428 | Cohort | abstract | Recovery matters clinically (context; no cut-off shown) |
| Qiu et al. 2017, DOI 10.1161/jaha.117.005505 | 9 cohorts, 41,600 | Meta-analysis | abstract | Context; no mortality framing in the app |
| Fecchio et al. 2019, PubMed 31493664 | from record | Reliability review | snippet | 60 and 120 s most reproducible (check 9) |
| Mongin et al., DOI 10.1080/15438627.2021.1954513 | from record | Validation study | abstract | Simple differences, not exponential fits |
| Daanen et al. 2012, DOI 10.1123/ijspp.7.3.251 | from record | Review | abstract | Confounders, so a personal trend only |
| Uth et al. 2004, DOI 10.1007/s00421-003-0988-y | 46 men | Derivation study | abstract | Where 15.3 comes from (check 15) |
| Castagna et al. 2022, DOI 10.1007/s00421-022-04928-0 | 66 | Validation study | abstract | The factor overestimates untrained people |
| Molina-Garcia et al. 2022, DOI 10.1007/s40279-021-01639-y | 14 studies | Meta-analysis | abstract | +2.17 mL/kg/min, limits −13.07 to +17.41 (check 14) |
| Nes et al. 2011, DOI 10.1249/mss.0b013e31821d3f6f | 4,637 | Cohort | abstract | ±5 mL/kg/min error band (check 13) |
| Tudor-Locke et al. 2018, PMC6029645 | from record | Review with systematic search | depth not recorded | 100 and 130 steps/min (check 16) |
| O'Driscoll et al. 2020; Brage et al. 2004 | from record | Meta-analysis; small study | snippet; abstract | Heart rate plus movement beats either alone (indirect support for corroborated workouts) |

  Plus two sentences: the trend's seed, coverage and band, the recovery thresholds and the workout motion rule are own design; no study validates free-living wrist recovery or automatic workout detection.

- [ ] **Step 1:** Write the section and README changes.
- [ ] **Step 2:** Run `npm run lint`. Expect PASS.
- [ ] **Step 3:** Commit `docs: record the evidence behind the training trends`.

### Task 11: Load trend card and heart-rate recovery card — **BLOCKED: design approval**

Start only after the owner approves both cards on the design canvas. If the rest is done first, merge without this task and carry it to `feature/training-trends-screens`.

**Files:**
- Modify: the screens the canvas places them on (expected `apps/mobile/src/app/load/trends.tsx` for the trend and `apps/mobile/src/app/load/index.tsx` or `activity/details.tsx` for recovery)
- Test: `apps/mobile/__tests__/loadScreens.test.tsx`, `apps/mobile/__tests__/activityDetails.test.tsx`

**Content:** the trend card from `loadTrendView` (state, the two lines, the reason while building) with `MetricName` for `loadTrend`; the recovery card from `recoveryTrend` (HRR60 and HRR120 over time) with `MetricName` for `hrRecovery`.

- [ ] **Step 1: Write the failing tests:** `the trend card shows building, steady or easing`; `the trend card has no injury or risk wording` (assert the text has no `injury`, `risk`, `blessure`, `risico`); `the recovery card shows the personal trend without an age rating`; `both hold at 360 dp with font scale 1.3`.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement as drawn.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`; screenshot on the 360 dp emulator at font scale 1.3 with the demo build.
- [ ] **Step 5:** Commit `feat: show the load trend and heart-rate recovery`.

---

## docs/evidence.md section added by this PR

"Training trends" (Task 10).

## terms.ts and i18n

- New terms `loadTrend`, `hrRecovery`, `maxHrObserved`, `cadence`, all level C; `PARITY` and `LABELS` beside their anchors; `term.zones.body` gains one sentence.
- i18n in `activity.*.json`: the `metric.*`, `term.*`, `workout.*` keys above, `calc.hrmax.observed60s@1.*`, six `basis.*` keys; in `health.*.json`: the VO2 max keys and `basis.vo2max.uth@2`.

## Done when

- [ ] `npm run lint`, `npm run typecheck` and `npm test` pass from the repo root.
- [ ] `cd apps/mobile && npx tsc --noEmit && npx jest` passes.
- [ ] The default Load, zones and activity Load are unchanged for a user who has not chosen the alternative (golden fixture: only new keys and workout fields changed).
- [ ] The steps screen, the profile and the VO2 max screen hold at 360 dp with font scale 1.3 (demo build screenshots).
- [ ] Task 11 done, or carried to `feature/training-trends-screens` and named in the PR body.
- [ ] One code review done; the PR body says what was verified and that the default stays the current calculation.
