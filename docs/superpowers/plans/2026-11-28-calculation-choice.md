# Calculation choice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user choose, per metric that has an alternative, between the current calculation and a named alternative, after a preview from their own history shows how their results would change; switching recalculates the history and can be undone.

**Architecture:**
- **Core** gains one slot file per switchable metric (`candidates/`), a stored choice (`algoChoices.ts`), the day pipeline split into stage files (`day/`), a non-writing shadow pass (`shadowDays`) and a pure preview (`preview.ts`) that returns both series and a difference summary.
- **Analytics** reserves every algorithm id the evidence series needs, exposes Readiness's z, and gains agreement statistics used only by the developer tool.
- **CLI** gains `compare`, a developer tool that judges versions night by night against an imported vendor export.
- **App** keeps the choice in the snapshot and gets `setAlgoChoice` and `previewCalculation` on the controller, a view model with names, bands and states, and "Based on" lines. The choice and preview screens wait for design approval.

**Tech Stack:** TypeScript strict; vitest for `packages/*` and `apps/cli` (`npx vitest run <path>` from the repo root); jest for `apps/mobile` (`cd apps/mobile && npx jest <path>`); SQLite through `SqlDriver`; Expo / React Native with expo-router.

**Spec:** the owner's evidence review (kept outside the repository), sections "Parity B makes the vendor export the referee" and "Validating on the owner's own band, export and donors", and the owner's decision of 2026-11-28: users choose per metric after a preview of their own data; the current calculation stays the default for everyone; no agreement statistics on screen.

## Global Constraints

- **Code:** no `any`, no untyped values, no implicit `unknown`; type guards wherever JSON or settings text is parsed. No comments unless the logic is non-obvious. Edit with the Edit tool; LF.
- **Licences:** algorithms in `packages/analytics` (Apache-2.0), written from the papers.
- **Alternatives:** a change to an existing parity-B value is an alternative in its slot. The current calculation stays the default for everyone; only `algo.choices` switches a metric. An alternative never changes a metric's parity level.
- **No schema change.** The choice is a `settings` row. Alternative values are computed on demand and never stored.
- **User-facing names** describe what a calculation does ("Stricter beat cleaning"), never an algorithm id. Each selectable alternative has `calc.<algo id>.name` and `calc.<algo id>.line` in en and nl; the current calculation is "Current" / "Huidige".
- **Preview rules (own design):** windows of the last **30** and **90** days; a window needs **14** days where both calculations have a value, else "needs N more nights"; "no visible difference" when every day differs by less than the metric's display resolution (HRV 1 ms, resting HR 1 bpm, breathing 0.1 /min, skin temperature 0.05 °C, Readiness 1, Sleep score 1, Load 0.1). A vendor series may appear as a reference line; the screen shows no bias, limits, CCC, held-out split or verdict.
- **Copy:** no medical claims; scores are estimates; every new string in en and nl with matching placeholders; Dutch written. "Based on" lines name author and year only.
- **Evidence:** cite studies by author and year; `docs/evidence.md` citations copied from the linked record.
- **Layout:** 360 dp at font scale 1.3; theme tokens and existing components.
- **Git:** branch `feature/calculation-choice`. Conventional commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, via `git commit -F <file>`. Push after each task (batch pushes once the PR is open). One code review (`superpowers:requesting-code-review`) before the PR; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Never commit `reports/` or `research_notes/`.
- **Search scope:** `packages/*/src`, `packages/*/test`, `apps/*/src`, `apps/*/test`, `apps/mobile/__tests__`, `docs`.

## Review Focus

1. **A stored choice names a calculation this build does not have** (renamed, removed, or typed by hand). Parsing drops it and recompute uses the current calculation without an error. Tests: Task 1 `parse keeps only selectable alternatives`, Task 3 `an unknown stored choice falls back to the current version`.
2. **The user switches while a sync or a preview is running.** The switch waits for `exclusive`, one full recompute runs, every stored value carries the new `algo`, the preview cache is dropped, and the state reads "recalculating" until it ends. Test: Task 6 `setAlgoChoice recomputes once and shows recalculating`.
3. **Short or patchy history** (a new user, a month off the wrist). The preview says how many more nights it needs, per window, and never shows an average of a handful of days. Test: Task 4 `not-enough below 14 paired days, with the count still needed`.
4. **The alternative equals the current calculation on this user's data.** The preview says "no visible difference" instead of a chart of two identical lines. Test: Task 4 `no-difference below the display resolution`.
5. **The pipeline split changes what is stored.** A golden fixture taken before the split matches byte for byte after it. Test: Task 2 `stored days match the golden fixture`.

---

### Task 1: Reserved ids, slots and the stored choice

**Files:**
- Modify: `packages/analytics/src/types.ts:40-58`, `packages/analytics/src/index.ts:2`, `packages/analytics/src/readiness.ts:16-20` (`ReadinessResult.z`)
- Create: `packages/core/src/candidates/types.ts`, `hrv.ts`, `restingHr.ts`, `respiratory.ts`, `skinTemp.ts`, `readiness.ts`, `sleepScore.ts`, `maxHr.ts`, `index.ts`; `packages/core/src/algoChoices.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/algoChoices.test.ts` (new), `packages/analytics/test/scores.test.ts`

**Interfaces:**
- Produces, appended to `ALGO` (PR 6 runs beside this PR and must not append to `ALGO` itself):
  `hrvTrend: 'hrv.trend7d@1'`, `offNight: 'flags.off-night@1'`, `sleepRegularity: 'sleep.regularity-sri@1'`, `sleepBank: 'sleep.bank@1'`, `hrDip: 'sleep.hr-dip@1'`, `loadTrend: 'load.trend-ewma@1'`, `hrRecovery: 'hrr.post-effort@1'`, `cadence: 'cadence.minute@1'`, `maxHr: 'hrmax.profile@1'`, `vo2max: 'vo2max.uth@1'`, `sessionLoad: 'strength.session-rpe@1'`.
- Produces: `CANDIDATE_ALGO = { hrv: 'hrv.rmssd5m@2', restingHr: 'rhr.low3x5m@1', respiratory: 'resp.rsa@2', skinTemp: 'temp.night-mean@2', readiness: 'readiness.rec-rhr@2', readinessMapped: 'readiness.rec-rhr@3', sleepScore: 'sleep.score@2', maxHr: 'hrmax.observed60s@1' } as const`.
- Produces: `ReadinessResult.z: number`, the summed z before `exp`.
- Produces, in `candidates/types.ts`:
  - `CANDIDATE_METRICS = ['hrv', 'restingHr', 'respiratory', 'skinTemp', 'readiness', 'sleepScore', 'maxHr'] as const`; `type CandidateMetric`.
  - `interface AlgoVersion<I, O> { algo: string; run(input: I): O }`
  - `interface AlgoProbe<I, O> { algo: string; probe: string; run(input: I): O }` (developer tool only, never selectable)
  - `type Features = Readonly<Record<string, number>>`; `type FitParams = Readonly<Record<string, number>>`; `interface FitRow { features: Features; reference: number }`
  - `interface FittedVersion<I> { algo: string; features(input: I): Features | null; fit(rows: readonly FitRow[]): FitParams | null; predict(features: Features, params: FitParams): number | null }` (developer tool only, until its constant is committed)
  - `interface ShadowNumber { value: number | null; reason: string | null; features: Features | null }`
  - `interface AlgoSlot<I, O> { metric: CandidateMetric; current: AlgoVersion<I, O>; candidates: readonly AlgoVersion<I, O>[]; probes: readonly AlgoProbe<I, O>[]; fitted: readonly FittedVersion<I>[]; valueOf(output: O): ShadowNumber }`
- Produces, one slot per file, each with only `current` in this PR and a type alias the later PRs may widen in the same file:
  - `hrv.ts`: `interface NightSignalInput { samples: Sample[]; night: Night }`; `type HrvSlot = AlgoSlot<NightSignalInput, Outcome<number>>`; `HRV_SLOT` (current `nightlyHrv`).
  - `restingHr.ts`: `RestingHrSlot`, `RESTING_HR_SLOT` (current analytics `restingHr`).
  - `respiratory.ts`: `RespiratorySlot`, `RESPIRATORY_SLOT` (current `respiratoryRate`).
  - `skinTemp.ts`: `interface SkinNight { meanC: number | null }`; `interface SkinBaselineInput { history: readonly SkinNight[] }`; `type SkinTempSlot = AlgoSlot<SkinBaselineInput, number | null>`; current = mean of the last 14 non-null values, `null` below `SKIN_BASELINE_MIN_DAYS` (today's `pipeline.ts:422-426`).
  - `readiness.ts`: `interface ReadinessInput { history: readonly ReadinessNight[]; hrv: number; sleepScore: number; rhr: number; calibration: Calibration }`; `ReadinessSlot = AlgoSlot<ReadinessInput, Outcome<ReadinessResult>>`; `valueOf` gives the score and `features: { z }`.
  - `sleepScore.ts`: `interface SleepScoreInput { asleepMs: number; needMs: number; consistency: number | null; efficiency: number | null; calibration: Calibration }`; `SleepScoreSlot = AlgoSlot<SleepScoreInput, Outcome<number>>`; current `sleepScore` (ignores `efficiency`; this PR passes `null`).
  - `maxHr.ts`: `interface MaxHrInput { profile: Profile; year: number }`; `MaxHrSlot = AlgoSlot<MaxHrInput, number>`; current `effectiveMaxHr`.
- Produces, in `candidates/index.ts`: `interface Slots { hrv: HrvSlot; restingHr: RestingHrSlot; respiratory: RespiratorySlot; skinTemp: SkinTempSlot; readiness: ReadinessSlot; sleepScore: SleepScoreSlot; maxHr: MaxHrSlot }`; `SLOTS: Slots`; `type ActiveVersions = { [K in keyof Slots]: Slots[K]['current'] }`; `activeVersions(slots: Slots, choices: AlgoChoices): ActiveVersions`; `alternativesOf(slots: Slots, metric: CandidateMetric): readonly string[]` (the `algo` of each candidate).
- Produces, in `algoChoices.ts`:
  - `ALGO_CHOICES_KEY = 'algo.choices'`; `type AlgoChoices = Readonly<Partial<Record<CandidateMetric, string>>>`; `class AlgoChoiceError extends Error`.
  - `parseAlgoChoices(text: string | null, slots: Slots = SLOTS): AlgoChoices`: invalid JSON, arrays and non-objects give `{}`; an entry survives only when its key is a `CandidateMetric` and its value is one of that slot's candidates.
  - `serializeAlgoChoices(choices: AlgoChoices): string` (keys sorted); `loadAlgoChoices(store: Store, slots?: Slots): Promise<AlgoChoices>`; `saveAlgoChoice(store: Store, metric: CandidateMetric, algo: string | null, slots?: Slots): Promise<AlgoChoices>`: `null` or the current id removes the entry; any other non-candidate id throws `AlgoChoiceError`.

- [ ] **Step 1: Write the failing tests** in `algoChoices.test.ts`, with fake `Slots` whose `hrv` slot has one candidate `hrv.fake@9`, and an in-memory store (follow `store.test.ts`):
  - `parse keeps only selectable alternatives`: `'{"hrv":"hrv.fake@9","readiness":"nope","bogus":"x"}'` → `{ hrv: 'hrv.fake@9' }`.
  - `parse treats bad JSON, arrays and null as no choices`.
  - `save writes, clears with null and with the current id, and rejects unknown ids` (`AlgoChoiceError`).
  - `activeVersions falls back to the current version`.
  - `the real slots start with the current ids and no alternatives`.
  - In `scores.test.ts`, `readiness exposes the summed z`: empty history, `hrv` 103.2555, `sleepScore` 70, `rhr` 59.08321 − 4.6 → `z` ≈ 0, score 100; `hrv` 51.62775 → `z` ≈ −0.7389, score ≈ 47.76.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/algoChoices.test.ts packages/analytics/test/scores.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/core packages/analytics` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add switchable calculation slots and a stored choice`.

### Task 2: Split the day computation into stage files (no behaviour change)

**Files:**
- Create: `packages/core/src/day/inputs.ts`, `day/derive.ts`, `day/night.ts`, `day/skin.ts`, `day/sleepScores.ts`, `day/readiness.ts`, `day/effort.ts`, `day/summary.ts`
- Modify: `packages/core/src/pipeline.ts:393-629` (`computeDay` keeps reading, flags, `worn` and assembly)
- Create: `packages/core/test/fixtures/days-golden.json`
- Test: `packages/core/test/dayStages.test.ts` (new); `packages/core/test/pipeline.test.ts` unchanged and green

**Interfaces:**
- Consumes: Task 1 `ActiveVersions`, `Features`, `CandidateMetric`.
- Produces, in `day/inputs.ts`:
  - `interface ShadowValue { algo: string; probe: string | null; value: number | null; reason: string | null; features: Features | null }`; `interface ShadowSink { add(metric: CandidateMetric, value: ShadowValue): void }`
  - `interface DayInputs { key: string; start: number; end: number; tz: number; year: number; samples: Sample[]; main: Night<MergedSleepPeriod> | null; measured: Night | null; periods: readonly SleepPeriodRecord[]; stageEpochs: readonly StageEpochRow[]; wear: readonly WearChange[]; history: readonly DayRecord[]; existing: DayRecord | null; profile: Profile; calibration: Calibration; versions: ActiveVersions; shadow: ShadowSink | null }`
- Produces, in `day/derive.ts`: `derive`, `missing`, `unmeasuredAsMissing`, `lastValues`, `mean` (moved verbatim from `pipeline.ts:298-323`).
- Produces the stages; each returns the part of `DayRecord` it owns, so later PRs add fields without touching `pipeline.ts`:
  - `night.ts`: `nightValues(d: DayInputs): NightValues`, `interface NightValues { part: Pick<DayRecord, 'hrv' | 'restingHr' | 'respiratoryRate' | 'spo2'>; restingHrTonight: number | null }`
  - `skin.ts`: `skinValues(d: DayInputs): Pick<DayRecord, 'skinTempC' | 'skinTempDeviationC'>`
  - `sleepScores.ts`: `sleepScores(d: DayInputs): Pick<DayRecord['sleep'], 'need' | 'debt' | 'consistency' | 'score'>`
  - `readiness.ts`: `readinessValues(d: DayInputs, night: NightValues['part'], score: Derived): Pick<DayRecord, 'readiness' | 'readinessCalibrating' | 'readinessContributions'>`
  - `effort.ts`: `effortValues(d: DayInputs, restingHrTonight: number | null): Pick<DayRecord, 'load' | 'loadSoFar' | 'loadValidMinutes' | 'zoneSeconds' | 'workouts' | 'activeMinutes' | 'stress'>`
  - `summary.ts`: `daySummary(d: DayInputs): Pick<DayRecord, 'steps' | 'stepsByHour' | 'heartRate'>`; `stepsPerHour` and `countSteps` move here; `pipeline.ts` re-exports `stepsPerHour`.
- `computeDay` builds `DayInputs` (it runs `nightStages` first so `stageEpochs` is set, and reads `existing` with `store.getDay`), calls each stage, and assembles the record **in today's key order**. Each stage calls its slot through `d.versions`.

- [ ] **Step 1: Write the golden test on the unsplit code.** `stored days match the golden fixture`: three synthetic nights and days (`sampleFactory.ts` `nightSamples` and the day helpers of `pipeline.test.ts`), `recomputeDays`, then compare `JSON.stringify` of each stored record with `fixtures/days-golden.json`, generated once from today's code.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/dayStages.test.ts`. Expect PASS on the unsplit code.
- [ ] **Step 3:** Add `nightValues without a main night gives no-sleep for hrv, restingHr, respiratoryRate and spo2` and `effortValues takes the profile resting HR over the 14-night mean` (profile 48, history means 60 → zones use 48). Run; expect FAIL.
- [ ] **Step 4:** Move the code into the stage files.
- [ ] **Step 5:** Run `npx vitest run packages/core` and `npm run typecheck`. Expect PASS, golden unchanged.
- [ ] **Step 6:** Commit `refactor: split the day computation into stage files`.

### Task 3: Recompute follows the choice; the shadow pass

**Files:**
- Create: `packages/core/src/day/shadow.ts`
- Modify: `packages/core/src/pipeline.ts:83-90` (`RecomputeOptions`), `pipeline.ts:641-689` (one shared day loop), every stage that calls a slot
- Test: `packages/core/test/shadow.test.ts` (new)

**Interfaces:**
- Consumes: Task 1 `loadAlgoChoices`, `activeVersions`, `SLOTS`; Task 2 `DayInputs`, `ShadowSink`.
- Produces:
  - `RecomputeOptions` gains `choices?: AlgoChoices` and `slots?: Slots` (tests inject fake slots). Without `choices`, `recomputeDays` reads `loadAlgoChoices(store, slots)`, so the app, the CLI and the self-test all follow the choice.
  - `runSlot<I, O>(slot: AlgoSlot<I, O>, active: AlgoVersion<I, O>, input: I, metric: CandidateMetric, sink: ShadowSink | null): O` in `day/shadow.ts`. It always returns the active output. With a sink it also runs `current`, every candidate and probe (reusing the active output when the id matches), reports each through `slot.valueOf`, and reports each fitted version's `features(input)`.
  - `interface ShadowDay { day: string; start: number; end: number; record: DayRecord; values: Readonly<Partial<Record<CandidateMetric, readonly ShadowValue[]>>> }`
  - `shadowDays(store: Store, opts: RecomputeOptions, onProgress?: (done: number, total: number) => void): Promise<ShadowDay[]>`: the same loop as `recomputeDays` through a private `runDays(store, opts, mode)`, but it never calls `replaceDay` or `replaceSleepStages`; each computed record joins `history`.
  - The max-HR slot reports the day's Load under each max-HR version as its value, with `features: { maxHr }`.

- [ ] **Step 1: Write the failing tests** with fake slots: `hrv` candidate `hrv.fake@9` returns `succeed(77, 1, 'hrv.fake@9')`, probe `{ algo: 'hrv.fake@9', probe: 'x=1' }` returns 78:
  - `recompute uses the chosen version` (stored `hrv.value` 77, `algo` `'hrv.fake@9'`); without choices or setting → `ALGO.hrv`.
  - `recompute reads algo.choices from settings when choices are not passed`.
  - `an unknown stored choice falls back to the current version` (`'{"hrv":"hrv.gone@4"}'`).
  - `shadowDays writes nothing` (every stored record's JSON and `sleepStagesBetween` rows unchanged).
  - `shadowDays reports every version and probe per night` (three entries: current, candidate, probe).
  - `the shadow record equals the stored record` after a recompute.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/shadow.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement; the golden test stays green.
- [ ] **Step 4:** Run `npx vitest run packages/core` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: recompute with the chosen calculations and run alternatives in shadow`.

### Task 4: The preview from the user's own history

**Files:**
- Create: `packages/core/src/preview.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/preview.test.ts` (new)

**Interfaces:**
- Consumes: Task 3 `shadowDays`, `ShadowDay`; `VendorData`.
- Produces:
  - `PREVIEW_DAYS = 90`; `PREVIEW_WINDOWS = [30, 90] as const`; `PREVIEW_MIN_DAYS = 14`.
  - `interface PreviewPoint { day: string; inUse: number | null; option: number | null; reference: number | null }`
  - `interface PreviewSeries { metric: CandidateMetric; inUseAlgo: string; optionAlgo: string; points: readonly PreviewPoint[] }` (`points` covers the last 90 days in day order; `inUse` is the active calculation, `option` the one the user is looking at, so switching back is previewed the same way).
  - `previewSeries(days: readonly ShadowDay[], metric: CandidateMetric, optionAlgo: string, reference: VendorData | null): PreviewSeries`. It takes each day's value from the `ShadowValue` with that `algo` and `probe: null`. `reference` comes from the vendor field of the metric (HRV `hrvMs`, resting HR `restingHr`, breathing cycle or sleep `respiratoryRate`, Readiness `recoveryPct`, Sleep score `performancePct`, Load `dayStrain`; skin temperature none, since the export has only absolute values), paired with `pairedCycle` / `pairedSleep`.
  - `type BandOf = (values: readonly (number | null)[], index: number) => string | null`
  - `interface PreviewSummary { windowDays: number; pairedDays: number; state: 'ready' | 'not-enough' | 'no-difference'; neededDays: number; meanDifference: number | null; bandChanges: number; largest: { day: string; difference: number } | null }`
  - `summarisePreview(series: PreviewSeries, windowDays: number, bandOf: BandOf, resolution: number): PreviewSummary`. Over the last `windowDays` points with both values: `meanDifference` = mean of option − inUse; `bandChanges` = days where `bandOf` of the in-use series differs from `bandOf` of the option series at the same index (each series banded against its own values); `largest` = the day with the largest absolute difference, signed. `not-enough` when paired days < 14, with `neededDays = 14 − pairedDays`; `no-difference` when every |difference| < `resolution`.
  - `interface PreviewOptions extends Omit<RecomputeOptions, 'from' | 'to'> { metric: CandidateMetric; optionAlgo: string; nowS: number; reference: VendorData | null; onProgress?: (done: number, total: number) => void }`; `calculationPreview(store: Store, opts: PreviewOptions): Promise<PreviewSeries>`, which runs `shadowDays` over the last 90 days (history before that comes from the stored records) and then `previewSeries`.
  - `PAIR_WINDOW_S`, `pairedCycle`, `pairedSleep` move here unchanged from `apps/mobile/src/data/accuracy.ts:27-63`.

- [ ] **Step 1: Write the failing tests** on hand-built `ShadowDay` arrays:
  - `pairs inUse and option per day over the last 90 days` (95 days in, 90 out, day order).
  - `summary over 30 days`: in-use Readiness 68 on all days, option 65 on 10 of the last 30 and 68 elsewhere, with `bandOf` = high from 67, medium from 34 → `bandChanges` 10, `meanDifference` −1.0, `largest` −3 on the first of those days.
  - `not-enough below 14 paired days, with the count still needed`: 9 paired days in the window → `neededDays` 5.
  - `no-difference below the display resolution`: differences of 0.4 with resolution 1.
  - `the 90-day window counts its own paired days`.
  - `the reference comes from the vendor export when given` and is `null` for skin temperature.
  - `calculationPreview writes nothing and covers the last 90 days` (store test with synthetic nights and a fake HRV alternative through `slots`).
  - `pairs a day with the cycle starting within 3 h and the sleep that overlaps most` (ported from the app).
- [ ] **Step 2:** Run `npx vitest run packages/core/test/preview.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/core` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: preview how a calculation would change the user's own history`.

### Task 5: Developer tool `openhoop compare` (CLI only)

Kept because it is cheap: it reuses `shadowDays` and pairing, adds one statistics module and one command, and it is how the gated alternatives (Readiness top end, Sleep-score efficiency) get their fitted constants. Nothing here reaches the app.

**Files:**
- Create: `packages/analytics/src/agreement.ts`; `packages/core/src/comparison.ts`; `apps/cli/src/commands/compare.ts`
- Modify: `packages/analytics/src/index.ts` (after the `readiness` line), `packages/core/src/index.ts`, `apps/cli/src/main.ts:17`
- Test: `packages/analytics/test/agreement.test.ts`, `packages/core/test/comparison.test.ts`, `apps/cli/test/cli.test.ts`

**Interfaces:**
- `agreement.ts`:
  - `interface Series { ours: readonly number[]; reference: readonly number[] }`
  - `interface Agreement { n: number; bias: number; sdDiff: number; loaLow: number; loaHigh: number; mae: number; ccc: number | null; zCcc: number | null }`
  - `concordance(x, y): number | null` (Lin's CCC with population moments; `null` when n < 2 or the denominator is 0)
  - `agreement(heldOut: Series, fit: Series | null): Agreement | null` (differences are ours − reference; sample SD; limits ± 1.96 SD; `zCcc` standardises each held-out series with that series' fit-set mean and sample SD)
  - `chronologicalSplit<T>(rows): { fit: T[]; heldOut: T[] }` (`fit` = the first `floor(n · 2/3)`)
  - `COMPARISON_MIN_HELD_OUT = 10`; `noWorse(candidate, current): boolean` (MAE ≤, CCC ≥, z-score CCC ≥; `null` gives false)
- `comparison.ts`:
  - `interface VersionReport { algo: string; probe: string | null; kind: 'current' | 'candidate' | 'probe' | 'fitted'; available: number; heldOut: Agreement | null; params: FitParams | null; verdict: 'current' | 'no-worse' | 'worse' | 'too-few' }`
  - `interface MetricReport { metric: CandidateMetric; shared: number; fitNights: number; heldOutNights: number; versions: readonly VersionReport[]; nights: readonly { day: string; heldOut: boolean; reference: number | null; values: readonly (number | null)[] }[]; atBaseline: { n: number; median: number; q1: number; q3: number } | null }`
  - `interface ComparisonReport { from: string | null; to: string | null; metrics: readonly MetricReport[] }`
  - `READINESS_BASELINE_Z = 0.05`; `buildReport(days: readonly ShadowDay[], vendor: VendorData, slots: Slots): ComparisonReport` (pure); `compareCandidates(store, vendor, opts): Promise<ComparisonReport>` (shadow pass over the export's days)
  - Rules: judge on the nights every non-fitted version and the vendor share; fitted versions fit on the fit set and predict on all; skin temperature compares our deviation with the vendor's absolute series run through the same version's baseline rule; `atBaseline` = official recovery on nights where the current Readiness `features.z` is within ±0.05 (quantiles by linear interpolation).
- CLI: `compare [--metric <name>] [--nights]`, `bluetooth: false`; `formatMetric(report: MetricReport, nights: boolean): string[]` exported for the test; `--json` prints the report. Summary text tells the user to set the CLI profile (`openhoop profile`) to match the app first.

- [ ] **Step 1:** Read Lin 1989 and Bland and Altman 1986 (overview, items the review does not source). Adjust the definitions if they disagree.
- [ ] **Step 2: Write the failing tests:**
  - `agreement matches a worked example`: ours `[60,62,64,66,68]`, reference `[61,62,65,65,70]` → bias −0.6, sdDiff 1.1402, limits −2.8347 and 1.6347, MAE 1.0, CCC 0.9231.
  - `concordance is 1 for identical series, 0.5714 for [1,2,3] against [2,3,4], null for two equal constants`.
  - `z-score CCC standardises with the fit set`: fit ours `[50,52,54,56,58,60]`, reference `[48,51,55,55,59,61]`; held-out ours `[57,53,61]`, reference `[58,52,60]` → 0.9211.
  - `chronologicalSplit`: 30 → 20/10; 31 → 20/11.
  - `judges every version on the nights they all share` (30 shared, 20/10; candidate = vendor + 1 reads no-worse against current = vendor ± 3).
  - `fewer than 10 held-out nights gives too-few`; `fitted versions are fitted on the fit set only` (offset 2 on fit rows, 5 on held-out → `params.offset` 2).
  - `readiness at-baseline cluster`: z `[0.01, −0.04, 0.2, 0.0, 0.05, −0.3]`, vendor `[70, 80, 95, 60, 90, 40]` → n 4, median 75, q1 67.5, q3 82.5.
  - CLI: `compare reports that a database without imported official data has nothing to compare`; `formatMetric prints one line per version and the at-baseline line`.
- [ ] **Step 3:** Run `npx vitest run packages/analytics/test/agreement.test.ts packages/core/test/comparison.test.ts apps/cli/test/cli.test.ts`. Expect FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run `npx vitest run` and `npm run typecheck`. Expect PASS.
- [ ] **Step 6:** Commit `feat: add a developer command that judges calculations against an export`.

### Task 6: App state, controller and the choice view model

**Files:**
- Modify: `apps/mobile/src/data/accuracy.ts:27-63` (import and re-export the pairing from `@openhoop/core`), `apps/mobile/src/data/types.ts` (snapshot), `apps/mobile/src/data/controller.ts` (`startOnce`, new methods)
- Create: `apps/mobile/src/data/calculationChoice.ts`
- Modify: `apps/mobile/src/i18n/sections/manage.en.json`, `manage.nl.json`
- Test: `apps/mobile/__tests__/calculationChoice.test.ts` (new); controller cases beside the existing controller tests (search `apps/mobile/__tests__` for the controller harness)

**Interfaces:**
- Consumes: Task 1 `AlgoChoices`, `loadAlgoChoices`, `saveAlgoChoice`, `alternativesOf`; Task 4 `calculationPreview`, `summarisePreview`, `PREVIEW_WINDOWS`.
- Produces:
  - Snapshot `algoChoices: AlgoChoices` and `calculation: CalculationState`, `interface CalculationState { status: 'idle' | 'previewing' | 'ready' | 'recalculating' | 'failed'; metric: CandidateMetric | null; preview: PreviewSeries | null }`.
  - `controller.setAlgoChoice(metric: CandidateMetric, algo: string | null): Promise<void>`: `saveAlgoChoice`, patch `algoChoices`, status `recalculating`, then the `exclusive` + `recompute(deviceId, null)` block of `updateProfile` (`controller.ts:1517-1533`), then `idle` with the preview dropped.
  - `controller.previewCalculation(metric: CandidateMetric, optionAlgo: string): Promise<void>`: `exclusive(calculationPreview(…))`; the vendor reference is passed only when `userData.vendorUse.accuracy` is true.
  - In `calculationChoice.ts`:
    - `PREVIEW_RESOLUTION: Readonly<Record<CandidateMetric, number>>` = hrv 1, restingHr 1, respiratory 0.1, skinTemp 0.05, readiness 1, sleepScore 1, maxHr 0.1.
    - `previewBand(metric: CandidateMetric): BandOf`: Readiness uses `bandOf` from `readinessDerived.ts` (high from 67, medium from 34); every other metric uses the series' own normal range on that day (mean ± 1 SD of up to 30 earlier values, at least `MIN_BASELINE_NIGHTS`, as `baselineAt` and `rangeStatus` in `derived.ts`).
    - `interface CalculationOption { algo: string; name: TranslationKey; line: TranslationKey; active: boolean }`; `calculationOptions(metric: CandidateMetric, choices: AlgoChoices, slots?: Slots): CalculationOption[]` (current first; `calc.<algo>.name` / `.line`, current = `calc.current.name` / `.line`); `metricsWithChoice(slots?: Slots): CandidateMetric[]`.
    - `previewSummaries(series: PreviewSeries): PreviewSummary[]` (both windows).
  - i18n (manage): `calc.current.name` "Current" / "Huidige"; `calc.current.line` "The calculation OpenHoop uses unless you choose another." / "De berekening die OpenHoop gebruikt, tenzij je een andere kiest."

- [ ] **Step 1: Write the failing tests:**
  - `every alternative in SLOTS has a name and a line in both languages` (iterates `SLOTS`, so each later PR's alternatives are checked here too).
  - `calculationOptions lists Current first and marks the active one` (fake slots).
  - `previewBand for Readiness uses high, medium and low`; `previewBand for HRV uses the series' own range`.
  - `previewSummaries returns the 30- and 90-day windows`.
  - `setAlgoChoice recomputes once and shows recalculating`; `previewCalculation leaves out the vendor reference when its use for accuracy is off`.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/calculationChoice.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: keep the calculation choice in the app and preview it on request`.

### Task 7: "Based on" lines in explain and method sheets

**Files:**
- Modify: `apps/mobile/src/data/terms.ts` (`TermSpec`, every `TERMS` entry), `apps/mobile/src/i18n/index.ts` (`isTranslationKey`), `apps/mobile/src/ui/explain/AboutSheet.tsx` (line inside the `about-level` card), `apps/mobile/src/ui/health/MethodCard.tsx` (optional `basis`), `apps/mobile/src/app/health/vo2max.tsx`, `apps/mobile/src/i18n/sections/explain.en.json`, `explain.nl.json`
- Test: `apps/mobile/__tests__/terms.test.ts`, `apps/mobile/__tests__/explainSheets.test.tsx`

**Interfaces:**
- Produces:
  - `TermSpec.algo?: (day: DayRecord | undefined) => string | null` on every existing entry, so later PRs only insert new terms. It returns the `Derived.algo` of the value the term shows (`d?.hrv.algo ?? ALGO.hrv`; `d?.skinTempDeviationC.algo ?? ALGO.skinTemp`; `d?.sleep.need.algo ?? ALGO.sleepNeed` for need, debt and hours vs need; …), a fixed id for terms without a day value (`ALGO.stress`, `ALGO.stages` for restorative, latency, disturbances and stages, `ALGO.energy`, `ALGO.zones`, `ALGO.sleep` for asleep, in bed and efficiency, `ALGO.vo2max`), and `() => null` for steps, wear time, level, body age and normal range.
  - `basisKey(spec: TermSpec, day: DayRecord | undefined): TranslationKey | null`: `basis.<algo>` when that key exists. `isTranslationKey(key: string): key is TranslationKey`.
  - `AboutSheet` shows `explain.basedOn` with the sources under the method text (shown day, else the last day). `MethodCard` takes `basis?: string`.
- i18n (explain): `explain.basedOn` "Based on: {sources}" / "Gebaseerd op: {sources}"; `basis.stress.hr-hrv-z5m@1` "Task Force 1996; Munoz 2015; Leys 2013"; `basis.energy.keytel-mifflin@1` "Keytel 2005; Mifflin 1990"; `basis.stages.lr-hmm30s@1` "Walch 2019"; `basis.vo2max.uth@1` "Uth 2004; Tanaka 2001" (the same in Dutch).

- [ ] **Step 1: Write the failing tests:** `every basis key has text in both languages`; `basisKey follows the algo of the shown day` (an id without a key → null; stress → its key); `the about sheet shows Based on for stress`.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/terms.test.ts __tests__/explainSheets.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: say which studies each method is based on`.

### Task 8: `docs/evidence.md` and README

**Files:**
- Create: `docs/evidence.md`
- Modify: `README.md:76-89` (the level-C table cell becomes a bullet list under the table, one value per line), `README.md` "Scores" (one paragraph: alternatives, the preview, the default, switching back)

**Content of `docs/evidence.md`:**
- Title "Evidence behind OpenHoop's methods"; a legend of depth (**full text**, **abstract**, **snippet**, **fetched summary**, **depth not recorded**, **not read**) and type (meta-analysis, systematic review, validation study, cohort, trial, lab study, consensus, method reference).
- One `##` heading per PR, in order, each with the placeholder `_Added with feature/<branch>._`: "How calculations are chosen" (this PR), "Methods this series leaves unchanged" (this PR), "Beat quality", "Personal baselines", "Sleep regularity", "Training trends", "Strength".
- Each filled section is a table `Study | Year | n | Type | Depth | Link | Used for`, citations copied from the linked record.
- "How calculations are chosen": the user-facing rule (default for everyone, preview from the user's own data, switch back any time) and the developer tool's rule (fit on the older two-thirds, judge the newest third, no worse on MAE, CCC and z-score CCC). Rows: Lin 1989, Biometrics 45(1):255-268 (method reference, not read); Bland and Altman 1986, Lancet 1(8476):307-310 (method reference, not read); Dial et al. 2025, PMC12367097 (13 adults, 536 nights, validation study, full text: the statistics the developer tool reports).
- "Methods this series leaves unchanged" (stress, calories, stages, VO2 max version 1), as the README cites them: Task Force 1996; Munoz et al. 2015; Leys et al. 2013; Keytel et al. 2005 (115 exercisers, abstract); Mifflin et al. 1990 (not read); Walch et al. 2019 (31 people, depth not recorded); Uth et al. 2004 (46 well-trained men, abstract); Tanaka et al. 2001 (351 studies, 18,712 subjects, abstract).

- [ ] **Step 1:** Write the file and the README changes.
- [ ] **Step 2:** Run `npm run lint`. Expect PASS.
- [ ] **Step 3:** Commit `docs: add the evidence record and explain calculation choices`.

### Task 9: Choice and preview screens — **BLOCKED: design approval**

Start only after the owner approves the choice and preview on the design canvas; build them as drawn. If the rest is done first, merge without this task and carry it to `feature/calculation-choice-screens`. Each later PR's alternatives appear here automatically through `SLOTS`.

**Files:**
- Create: `apps/mobile/src/app/settings/calculation.tsx` (route with a `metric` param)
- Modify: `apps/mobile/src/ui/explain/AboutSheet.tsx` (a "Calculation: {name} · Change" row for terms whose metric has alternatives), `apps/mobile/src/app/settings/accuracy.tsx` (a "Calculations" list, one row per metric with alternatives, showing the one in use), `manage.en.json` / `manage.nl.json`
- Test: `apps/mobile/__tests__/calculationScreen.test.tsx` (new)

**Content the screens must show** (layout from the canvas):
- The options from `calculationOptions`, each with its name and line, the one in use marked.
- For the option being looked at: both series over 30 or 90 days (window switch), the optional official reference line, the average difference, the number of days in a different band ("4 days would move from high to medium"), and the largest single-day change with its date.
- States: "needs {count} more nights" (`not-enough`), "no visible difference on your data" (`no-difference`), "recalculating your history" (`recalculating`), and the failure message.
- Switching opens a confirmation: history is recalculated, and the user can switch back here at any time. It calls `setAlgoChoice`.
- No bias, limits, CCC, held-out split or verdict.

- [ ] **Step 1: Write the failing tests:** `lists Current and the alternative with their lines`; `shows the average difference, band changes and largest change`; `shows needs-more-nights, no-difference and recalculating`; `confirms before switching and offers switching back`; `the explain sheet links to the choice only for metrics with alternatives`; `holds at 360 dp with font scale 1.3`.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/calculationScreen.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement as drawn.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`; screenshot both screens on the 360 dp emulator at font scale 1.3 with the demo build.
- [ ] **Step 5:** Commit `feat: let users preview and choose a calculation per metric`.

---

## docs/evidence.md section added by this PR

"How calculations are chosen" and "Methods this series leaves unchanged" (Task 8).

## terms.ts and i18n

- `terms.ts`: the `algo` accessor on every entry; no new term.
- i18n: `manage` (`calc.current.*`, Task 6; screen copy, Task 9); `explain` (`explain.basedOn` and four `basis.*` keys, Task 7).

## Done when

- [ ] `npm run lint`, `npm run typecheck` and `npm test` pass from the repo root.
- [ ] `cd apps/mobile && npx tsc --noEmit && npx jest` passes.
- [ ] The golden fixture of Task 2 is unchanged.
- [ ] `openhoop compare --db <copy of the owner's export database>` prints current-version statistics and the Readiness at-baseline line (owner action; unverified until then).
- [ ] Task 9 is done, or carried to `feature/calculation-choice-screens` and named in the PR body.
- [ ] One code review done; the PR body lists what was verified and how.
