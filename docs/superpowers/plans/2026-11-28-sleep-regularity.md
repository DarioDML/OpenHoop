# Sleep regularity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Sleep Regularity Index (`sleep.regularity-sri@1`), a display-only sleep bank (`sleep.bank@1`) and a heart-rate dip row (`sleep.hr-dip@1`); remove the unused REM debt path; prepare efficiency in the Sleep score as a gated alternative; reword smart wake and log how its live call compares with the next morning's.

**Architecture:**
- **Analytics** gains `regularity.ts` (per-minute sleep states and the index), the sleep bank and the heart-rate dip in `sleepNeed.ts`, sleep efficiency (moved from the app), and the unclamped Sleep score.
- **Core** fills the sleep part of the day in `day/sleepScores.ts` (state runs, index, bank, dip, efficiency into the Sleep-score input) and the awake heart-rate mean in `day/summary.ts`. A fitted Sleep-score version joins `candidates/sleepScore.ts`. `ongoingNight.ts` exposes the live stage.
- **App** gets the dip and bank rows, the smart-wake log and its row, terms and "Based on" lines. The regularity card waits for design approval.

**Tech Stack:** TypeScript strict; vitest (`npx vitest run <path>` from the repo root); jest (`cd apps/mobile && npx jest <path>`).

**Spec:** the literature review, sections "Regularity is the one sleep metric with outcome evidence", "Sleep need", "Sleep debt", "Sleep score" and "Smart wake". Depends on `feature/calculation-choice` (PR 1) on master; runs beside PR 2 and PR 3.

## Global Constraints

- **Code:** no `any`, no untyped values, no implicit `unknown`. No comments unless the logic is non-obvious. Edit with the Edit tool; LF.
- **Licences:** write the index from Phillips et al. 2017. pyActigraphy (GPL-3.0) and `sleepreg` (LGPL-3.0) are references to read, never code to copy.
- **Constants (from the review unless marked own design):**
  - Index: SRI = 200 × (share of minute pairs 24 h apart in the same state − ½), minute epochs, only pairs where both minutes have data; minutes without data are missing, never awake; naps and in-night wake count (Phillips et al. 2017). Window **7** days; shown from **7,200** valid pairs (5 days, Windred et al. 2024). Own design: a minute has data with at least **30** samples and the band on the wrist.
  - The Sleep score keeps the **4-night** consistency (`sleep.consistency@1`) as its input; the index is display only.
  - Bank: Σ over the last **14** nights of e^(−k/τ) × max(0, need − asleep), k = 1 for last night. Own design: τ = **4** nights (informed by Kitamura et al. 2016: about four days to repay one hour), cap **10 h**, at least **7** known nights. Display only; the calibrated carry stays in need and the score.
  - Heart-rate dip: (awake mean − night mean) ÷ awake mean × 100, no cut-off and no score weight. Own design: the awake mean comes from the previous day window's seconds outside every sleep period and needs **4 h** of valid heart rate.
  - REM path: `debtFactorHigh` (9/14) and `debtRemSwitchMs` go; debt is always half the shortfall, capped at 2.13 h. The pipeline already passes REM as null, so no stored value changes and `sleep.need@1` keeps its id.
  - Efficiency alternative: score = clamp(version-1 raw score + w × (efficiency − 85)), with w fitted on the owner's export (gated). The 85 % mark is the NSF "good" threshold (Ohayon et al. 2017).
  - Smart wake: describe it as "tries to avoid deep sleep", never as less grogginess. Log up to **60** rings.
- **Copy:** no medical claims; population figures only as context, never as a cut-off; every new string in en and nl; Dutch written. New keys go in `apps/mobile/src/i18n/sections/sleep.en.json` / `sleep.nl.json`.
- **Evidence:** cite studies by author and year; citations copied from the linked record.
- **Layout:** 360 dp at font scale 1.3; existing components only for unblocked work.
- **Git:** branch `feature/sleep-regularity`; conventional commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, via `git commit -F <file>`; push after each task; one code review before the PR; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Rebase:** before merging, set `DAY_RECORD_VERSION` to master's value + 1.

## Review Focus

1. **A day the band was not worn at all.** Its minutes are missing, never awake, so the index drops to "not enough" instead of reading irregular. Test: Task 1 `a missing middle day leaves too few pairs`.
2. **No main sleep: only naps, or an all-nighter.** Naps count as asleep and an all-nighter counts as awake; the index still computes. Test: Task 1 `a nap counts as asleep`.
3. **Surplus nights after short ones.** The bank never goes below 0, and a long night only fades the shortfall; it does not repay it. Test: Task 2 `surplus nights add nothing`.
4. **A smart ring whose next morning has no stages** (no sync, or the night was edited away). The ring stays unjudged and the audit counts only judged rings. Test: Task 7 `rings without a morning call stay unjudged`.
5. **Removing the REM path changes stored data.** The PR 1 golden fixture must stay identical through Task 4. Test: Task 4 `stored days are unchanged`.

---

### Task 1: Per-minute sleep states and the regularity index

**Files:**
- Create: `packages/analytics/src/regularity.ts`
- Modify: `packages/analytics/src/index.ts` (new line after the `sleepNeed` export)
- Test: `packages/analytics/test/regularity.test.ts` (new)

**Interfaces:**
- Produces:
  - `SRI_WINDOW_DAYS = 7`, `SRI_MIN_PAIRS = 7_200`, `SRI_MIN_SAMPLES_PER_MINUTE = 30`
  - `type SleepStateRun = readonly [start: number, end: number, asleep: 0 | 1]` (unix seconds on minute boundaries; end exclusive; uncovered minutes are missing)
  - `interface StateInputs { samples: readonly Sample[]; periods: readonly { onset: number; offset: number }[]; wakeEpochs: readonly number[]; offWrist: (t: number) => boolean; from: number; to: number }`
  - `sleepStateRuns(i: StateInputs): SleepStateRun[]`: for each minute starting in `[from, to)`, it has data when at least 30 samples carry `hr` or `state` and `offWrist(minuteStart)` is false. It is asleep when its start lies in a period and the two 30-s stage epochs at `minuteStart` and `minuteStart + 30` are not both in `wakeEpochs`; otherwise awake. Equal neighbours merge into one run.
  - `sleepRegularity(runs: readonly SleepStateRun[], windowEnd: number): Outcome<number>`, algo `ALGO.sleepRegularity`, over the 10,080 minutes before `windowEnd` (floored to a minute). Pairs are minute m and m + 1,440 when both have data. `needs-history` when no run starts before `windowEnd − 6 days`; `low-coverage` below 7,200 pairs; coverage = pairs ÷ 8,640.

- [ ] **Step 1: Write the failing tests** (runs built directly, 23:00 to 07:00 asleep unless stated):
  - `identical days score 100`.
  - `one day shifted by two hours scores 88.89` (`toBeCloseTo(…, 2)`).
  - `alternating four-hour shifts score 33.33`.
  - `random states score near 0`: per-minute states from `lcg(1)` < 0.5 over 7 days → |SRI| < 3.
  - `a missing middle day leaves too few pairs` (day 3 of 7 without runs → 5,760 pairs → `low-coverage`); `a missing first day still scores` (7,200 pairs → 100).
  - `fewer than six days of record needs history`.
  - `a nap counts as asleep`, `wake epochs inside the night count as awake`, `off-wrist minutes are missing`, `a minute with 20 samples is missing`, `equal minutes merge into one run` (`sleepStateRuns`).
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/regularity.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add the sleep regularity index`.

### Task 2: Sleep bank

**Files:**
- Modify: `packages/analytics/src/sleepNeed.ts`, `packages/analytics/src/index.ts:15`
- Test: `packages/analytics/test/scores.test.ts` (new `describe('sleep bank')`)

**Interfaces:**
- Produces: `SLEEP_BANK_NIGHTS = 14`, `SLEEP_BANK_TAU_NIGHTS = 4`, `SLEEP_BANK_CAP_S = 36_000`, `SLEEP_BANK_MIN_NIGHTS = 7`; `sleepBankS(nights: readonly { needS: number | null; asleepS: number | null }[]): Outcome<number>`, algo `ALGO.sleepBank`. `nights[0]` is last night (k = 1); a night with a null value adds nothing; fewer than 7 known nights → `needs-history`.

- [ ] **Step 0:** Read Banks et al. 2010 and, if its sentence will be quoted, Van Dongen et al. 2003.
- [ ] **Step 1: Write the failing tests:** 14 nights each 1 h short → 12,292 s (3.4145 h, `toBeCloseTo(…, 0)` in seconds); only last night 2 h short → 5,607 s (1.5576 h); only the night 7 back 2 h short → 1,251 s (0.3475 h); 14 nights each 3 h short → 36,000 s (capped); `surplus nights add nothing`; 6 known nights → `needs-history`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/scores.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add a display-only sleep bank over 14 nights`.

### Task 3: Heart-rate dip

**Files:**
- Modify: `packages/analytics/src/sleepNeed.ts`, `packages/analytics/src/index.ts:15`
- Test: `packages/analytics/test/scores.test.ts`

**Interfaces:**
- Produces: `HR_DIP_MIN_AWAKE_S = 14_400`; `awakeMeanHr(samples: readonly Sample[], sleepSpans: readonly { start: number; end: number }[], from: number, to: number): number | null` (valid heart rate outside every span; `null` below 4 h of seconds); `heartRateDip(nightMeanHr: number | null, awakeMeanHr: number | null): Outcome<number>`, algo `ALGO.hrDip`, in percent; reasons: `no-sleep` without a night mean, `low-coverage` without an awake mean.

- [ ] **Step 1: Write the failing tests:** awake 70, night 56 → 20; awake 60, night 63 → −5 (a rise stays a number, no label); 3 h of awake heart rate → `awakeMeanHr` null and dip `low-coverage`; seconds inside a nap are not awake.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/scores.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add the heart-rate dip during sleep`.

### Task 4: Remove the REM debt path

**Files:**
- Modify: `packages/analytics/src/sleepNeed.ts:13-16` (`debtMs(needMs, asleepMs, c)`), `packages/analytics/src/calibration.ts:12-13,42-43` (drop `debtFactorHigh` and `debtRemSwitchMs`), `packages/core/src/day/sleepScores.ts` (call site), `packages/analytics/test/scores.test.ts:25-34`, `packages/analytics/test/parity.test.ts:187-189`
- Test: those files; `packages/core/test/dayStages.test.ts` (golden)

**Interfaces:**
- Produces: `debtMs(needMs: number, asleepMs: number, c?: Calibration): number`, always `debtFactorLow` (1/2), capped at `debtCapMs`.

- [ ] **Step 1: Change the tests first:** in `scores.test.ts`, replace the REM cases with `debt is half the shortfall`: `debtMs(30e6, 20e6)` → 5,000,000; `debtMs(40e6, 20e6)` → 7,668,000 (cap); `debtMs(20e6, 25e6)` → 0. In `parity.test.ts`, keep the reference cases whose REM is at or below 6,800,000 ms and drop the others, with a one-line comment that OpenHoop removed the reference project's REM factor.
- [ ] **Step 2:** Run `npx vitest run packages/analytics`. Expect FAIL (signature).
- [ ] **Step 3:** Implement. Search `packages/*/src` and `apps/*/src` for `debtFactorHigh`, `debtRemSwitchMs` and three-argument `debtMs` calls, and remove them.
- [ ] **Step 4:** Run `npx vitest run packages` and `npm run typecheck`. Expect PASS with `stored days are unchanged`: the PR 1 golden fixture is identical.
- [ ] **Step 5:** Commit `refactor: remove the REM debt factor that never ran`.

### Task 5: Pipeline: states, index, bank and dip in the day

**Files:**
- Modify: `packages/core/src/day/sleepScores.ts`, `packages/core/src/day/summary.ts`, `packages/core/src/store/types.ts` (inside `sleep` after `stages?`, and `heartRate.awakeAvg?`), `packages/core/src/versions.ts`
- Test: `packages/core/test/sleepExtras.test.ts` (new)

**Interfaces:**
- Consumes: Tasks 1 to 3; PR 1 `DayInputs` (`samples`, `periods`, `stageEpochs`, `wear`, `history`, `main`, `measured`).
- Produces:
  - `DayRecord.sleep` gains `stateRuns?: SleepStateRun[]`, `regularity?: Derived`, `bank?: Derived` (seconds), `hrDip?: Derived` (percent). `DayRecord.heartRate` gains `awakeAvg?: number | null`.
  - `sleepScores` widens its `Pick` to these keys and fills them:
    - `stateRuns` over `[d.start, d.end)`, with wake epochs from `d.stageEpochs` (stage `wake`) and `offWrist` from `phaseAt(d.wear)`.
    - `regularity` from the last 8 history days' `stateRuns` plus today's, with `windowEnd` = main night offset + 1, else `d.start`.
    - `bank` from today's need and asleep and the last 13 history nights.
    - `hrDip` from tonight's measured-night mean heart rate and the previous record's `heartRate.awakeAvg`.
  - `daySummary` sets `heartRate.awakeAvg` with `awakeMeanHr` over the day window outside every period.
  - `DAY_RECORD_VERSION` + 1.

- [ ] **Step 1: Write the failing tests** (fixtures as in `pipeline.test.ts`): `stores state runs that cover the day window`; `stores the index from the seventh night` (7 identical synthetic nights → 100, and `needs-history` before); `stores the bank and the dip`; `older records without state runs still parse and count as missing minutes`.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/sleepExtras.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement. Regenerate the PR 1 golden fixture for the new keys only, and say so in the commit body.
- [ ] **Step 4:** Run `npx vitest run packages/core` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: store sleep states, regularity, bank and heart-rate dip per day`.

### Task 6: Efficiency in the Sleep score — **GATED: owner's export for the choice**

The code, the fit and the developer-tool comparison ship with this PR. The alternative becomes choosable only after the owner has run `openhoop compare` on their export and commits the fitted weight (Step 6). If the fitted version reads "worse", skip Step 6 and write the result in `docs/evidence.md`.

**Files:**
- Modify: `packages/analytics/src/sleepNeed.ts` (`sleepScoreRaw`, `sleepEfficiencyPct`), `packages/analytics/src/index.ts:15`, `packages/core/src/candidates/sleepScore.ts` (fitted version), `packages/core/src/day/sleepScores.ts` (pass `efficiency` into the slot input), `apps/mobile/src/data/dailyDerived.ts:274-281` (call `sleepEfficiencyPct`)
- Test: `packages/analytics/test/scores.test.ts`, `packages/core/test/sleepExtras.test.ts` (not `comparison.test.ts`, which PR 3 edits in the same wave), `apps/mobile/__tests__/sleepDerived.test.ts`

**Interfaces:**
- Produces:
  - `sleepScoreRaw(i: { asleepMs: number; needMs: number; consistency: number | null }, c?: Calibration): number | null` (the unclamped version-1 value; `sleepScore` clamps it).
  - `sleepEfficiencyPct(asleepS: number | null, inBedS: number | null, stageWakeS: number | null, windowS: number | null): number | null` (the app's rule, moved unchanged).
  - `SLEEP_EFFICIENCY_GOOD = 85`.
  - Fitted version `sleep.score@2`: `features` = `{ base: sleepScoreRaw(…), eff: efficiency − 85 }` (`null` without efficiency); `fit(rows)` = `w = Σ eff × (reference − base) ÷ Σ eff²`, `null` below 10 rows or when Σ eff² = 0; `predict` = `clamp(base + w × eff, 0, 100)`.

- [ ] **Step 1: Write the failing tests:** `the fitted weight is recovered` (rows with reference = base + 0.4 × eff → `w` 0.4); `predict clamps to 0–100`; `sleepEfficiencyPct matches the app's results` (port the cases of `sleepDerived.test.ts`); `the developer tool lists the fitted Sleep-score version`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/scores.test.ts packages/core/test/sleepExtras.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement; the app's `sleepEfficiency(day)` now calls `sleepEfficiencyPct`.
- [ ] **Step 4:** Run `npx vitest run` and `cd apps/mobile && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: fit efficiency into the Sleep score in the developer comparison`.
- [ ] **Step 6 (owner):** if the fitted version reads "no worse", commit `w` as `sleepScoreEfficiencyWeight` in `DEFAULT_CALIBRATION` (`chore: calibrate Sleep-score efficiency from the owner's export`) and add the alternative `sleep.score@2` with `calc.sleep.score@2.name` "Count time awake in bed" / "Wakker liggen meetellen" and `.line` "Also lowers the score when much of your time in bed was awake (efficiency below 85 %)." / "Verlaagt de score ook als je een groot deel van je tijd in bed wakker lag (efficiëntie onder 85 %)."

### Task 7: Smart wake: wording and the live-versus-morning log

**Files:**
- Modify: `packages/core/src/ongoingNight.ts:22,42` (`RecentWake` gains `stage: SleepStage`), `apps/mobile/src/data/controller.ts` (`smartWakeCheck`, `ringSmartWake`, after `refreshDays`), `apps/mobile/src/app/sleep/alarm.tsx` (one row), `sleep.en.json` / `sleep.nl.json` (and any other section holding smart-wake copy)
- Create: `apps/mobile/src/data/smartWakeLog.ts`
- Test: `packages/core/test/ongoingNight.test.ts`, `apps/mobile/__tests__/smartWakeLog.test.ts` (new), `apps/mobile/__tests__/alarmScreen.test.tsx`

**Interfaces:**
- Produces, in `smartWakeLog.ts`:
  - `SMART_WAKE_LOG_KEY = 'smartWake.log'`, `SMART_WAKE_LOG_MAX = 60`
  - `interface SmartRing { rangAt: number; epochT: number; reason: 'light' | 'goal' | 'awake'; live: SleepStage; morning: SleepStage | null }`
  - `parseSmartWakeLog(text: string | null): SmartRing[]` (type-guarded; bad entries dropped); `serializeSmartWakeLog(rings: readonly SmartRing[]): string`; `appendRing(log: readonly SmartRing[], ring: SmartRing): SmartRing[]` (keeps the newest 60); `fillMorning(log: readonly SmartRing[], epochs: readonly StageEpochRow[]): SmartRing[]`; `smartWakeAudit(log: readonly SmartRing[]): { rings: number; judged: number; inDeep: number }`
- The controller records the newest recent epoch's `t` and `stage` when it rings, and after each recompute fills `morning` from `store.sleepStagesBetween(deviceId, epochT, epochT + STAGE_EPOCH_S)`.
- Copy: every sentence that promises waking in light sleep or less grogginess becomes "tries to avoid waking you from deep sleep" / "probeert je niet uit diepe slaap te wekken" (search the section files for `light`, `licht`, `groggy` and `suf` in smart-wake keys). New row `alarmx.audit` "Checked the next morning: {judged} smart rings, {deep} in deep sleep by then" / "De volgende ochtend nagekeken: {judged} slimme wekmomenten, waarvan {deep} toen in diepe slaap".

- [ ] **Step 1: Write the failing tests:** `recent epochs carry the live stage` (core); `appendRing keeps the newest 60`; `fillMorning takes the stored stage of the same epoch`; `rings without a morning call stay unjudged`; `parse drops malformed entries`; `the alarm screen shows the audit row`; `no smart-wake copy promises less grogginess` (scan the en and nl values of the smart-wake keys for `groggy`, `suf`, `light sleep`, `lichte slaap`).
- [ ] **Step 2:** Run `npx vitest run packages/core/test/ongoingNight.test.ts` and `cd apps/mobile && npx jest __tests__/smartWakeLog.test.ts __tests__/alarmScreen.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/core` and `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: reword smart wake and log its live call against the next morning`.

### Task 8: Dip and bank rows, terms and "Based on" lines

**Files:**
- Create: `apps/mobile/src/data/sleepRegularity.ts`
- Modify: `apps/mobile/src/data/terms.ts` (insert `'sleepRegularity'` after `'consistency'`, `'sleepBank'` after `'sleepDebt'`, `'hrDip'` after `'sleepStress'`), `apps/mobile/src/ui/parity.ts` (all three `'C'`), `apps/mobile/src/app/settings/accuracy.tsx` (`LABELS`), `apps/mobile/src/app/sleep/last-night.tsx` (dip `StatRow`), `apps/mobile/src/app/sleep/need.tsx` (bank `StatRow`), `sleep.en.json` / `sleep.nl.json`
- Test: `apps/mobile/__tests__/sleepScreens.test.tsx`, `apps/mobile/__tests__/terms.test.ts`, `apps/mobile/__tests__/sleepRegularity.test.ts` (new)

**Interfaces:**
- Produces: `regularityView(days: readonly DayRecord[], index: number): { value: number } | { reason: string; daysNeeded: number | null }` (`daysNeeded` while `needs-history`).
- Terms (category `sleep`, window `night`, level C, method `explain.method.own`): `sleepRegularity` (`algo: (d) => d?.sleep.regularity?.algo ?? ALGO.sleepRegularity`), `sleepBank` (`… d?.sleep.bank?.algo ?? ALGO.sleepBank`), `hrDip` (`… d?.sleep.hrDip?.algo ?? ALGO.hrDip`).
- Rows: "Heart-rate dip" `{n} %` on last night; "Sleep bank (14 nights)" in hours and minutes on the need screen; each with `explain` and the existing `WhyValue` for a missing value.
- Copy (en / nl):
  - `metric.sleepRegularity` "Sleep regularity" / "Slaapregelmaat"; `term.sleepRegularity.full` "How alike your days are, minute by minute" / "Hoe gelijk je dagen zijn, minuut voor minuut"; `.line` "The chance that you are in the same state, asleep or awake, at the same time on consecutive days." / "De kans dat je op opeenvolgende dagen op hetzelfde moment in dezelfde toestand bent, slapend of wakker."; `.body` "100 means every day the same, 0 means no pattern. Naps and waking in the night count. It needs 5 days of readings in the last 7. In a large UK study the middle half of adults scored between 74 and 86; that is context, not a target." / "100 betekent elke dag hetzelfde, 0 geen patroon. Dutjes en wakker worden in de nacht tellen mee. Het vraagt 5 dagen metingen in de laatste 7. In een grote Britse studie scoorde de middelste helft van de volwassenen tussen 74 en 86; dat is context, geen doel."
  - `metric.sleepBank` "Sleep bank" / "Slaapbank"; `.full` "Sleep you missed over the last two weeks" / "Slaap die je de laatste twee weken miste"; `.line` "Your shortfalls of the last 14 nights, with recent nights counting most." / "Je tekorten van de laatste 14 nachten, waarbij recente nachten het zwaarst tellen."; `.body` "An estimate for reading only; it does not change Sleep need or the Sleep score. Studies show that one long night does not undo several short ones, so a shortfall fades over days here instead of being paid back at once." / "Een schatting om te lezen; ze verandert slaapbehoefte en slaapscore niet. Studies tonen dat één lange nacht enkele korte niet ongedaan maakt, dus een tekort vervaagt hier over dagen in plaats van in één keer te worden ingehaald."
  - `metric.hrDip` "Heart-rate dip" / "Hartslagdaling"; `.full` "How much lower your heart rate was asleep than awake" / "Hoeveel lager je hartslag was in slaap dan wakker"; `.line` "Your average heart rate in sleep against the day before, in percent." / "Je gemiddelde hartslag in slaap tegenover de dag ervoor, in procent."; `.body` "A personal number to follow over time. It depends on how the sleep window is set, so OpenHoop gives it no good or bad range and it does not count in any score." / "Een persoonlijk getal om over tijd te volgen. Het hangt af van hoe het slaapvenster gekozen is, dus OpenHoop geeft er geen goed of slecht bereik aan en het telt in geen enkele score mee."
  - `basis.sleep.regularity-sri@1` "Phillips 2017; Windred 2024"; `basis.sleep.bank@1` "Kitamura 2016; Rajdev 2013"; `basis.sleep.hr-dip@1` "{first author and year of PMC8342801}"; `basis.sleep.need@1` "Watson 2015; Kitamura 2016".

- [ ] **Step 0:** Read PMC10263317 before writing the dip body.
- [ ] **Step 1: Write the failing tests:** `regularityView reports the days still needed`; `last night shows the heart-rate dip with its explain sheet`; `the need screen shows the sleep bank`; `rows hold at 360 dp with font scale 1.3`; term texts (covered by `it.each(TERM_IDS)`).
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/sleepScreens.test.tsx __tests__/terms.test.ts __tests__/sleepRegularity.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: show the heart-rate dip and the sleep bank`.

### Task 9: Evidence section and README

**Files:**
- Modify: `docs/evidence.md` (replace the "Sleep regularity" placeholder), `README.md` (level-C bullets "Sleep regularity", "Sleep bank (estimate)", "Heart-rate dip"; the sleep need sentence about REM, if any)

**Section content** (`Study | Year | n | Type | Depth | Link | Used for`):

| Study | n | Type | Depth | Used for |
|---|---|---|---|---|
| Phillips et al. 2017, PMC5468315 | from record | Cohort | full text | SRI definition, minute epochs, valid pairs only, whole weeks |
| Windred et al. 2024, PMC10782501 | 60,977 | Cohort | full text | 120 h of valid pairs; median 81 (IQR 73.8–86.3); 20–48 % lower mortality in the more regular quintiles |
| Lunsford-Avery et al. 2018, PMC6154967 | 1,978 | Cohort | full text | Context: mean about 71–72 in older adults |
| Fischer et al. 2021, PMC8503839 | simulation | Method comparison | abstract | SRI reads day-to-day change |
| Kitamura et al. 2016, PMC5075948 | 15 men | Lab study | full text | About four days to repay one hour (τ = 4); 8.41 h optimal sleep |
| Banks et al. 2010, PMC2910531 | from record | Lab study | abstract | One long night does not undo several short ones (check 6) |
| Van Dongen et al. 2003, PubMed 12683469 | from record | Lab study | abstract | Context, only if quoted (check 7) |
| Rajdev et al. 2013, PubMed 23623949 | from record | Model | abstract | Recency-weighted sleep history as the bank's structure |
| Watson et al. 2015, PubMed 25979105 | — | Consensus | abstract | 7 h or more for adults (need baseline) |
| Ohayon et al. 2017, eScholarship 9xc5x5h2 | 277 studies | Consensus | full text | Efficiency 85 % or more is good |
| PMC8342801 (authors from record) | from record | Review | depth not recorded | Non-dipping and outcomes |
| PMC10263317 (authors from record) | from record | Cohort | depth not recorded | Dipping class depends on the window (check 8) |
| Tassi and Muzet 2000 | — | Review | depth not recorded | Waking from slow-wave sleep gives the most inertia |
| Campanella et al. 2024, PMC10969141 | from record | Small trial | depth not recorded | A smart alarm showed no PVT benefit over two nights |

  Plus two sentences: τ, the cap and the 30-sample minute are own design; the index stays out of the Sleep score until a refit shows it tracks the official consistency as well.

- [ ] **Step 1:** Write the section and README bullets.
- [ ] **Step 2:** Run `npm run lint`. Expect PASS.
- [ ] **Step 3:** Commit `docs: record the evidence behind sleep regularity, bank and dip`.

### Task 10: Sleep regularity card — **BLOCKED: design approval**

Start only after the owner approves the card on the design canvas. If the rest is done first, merge without this task and carry it to `feature/sleep-regularity-screens`.

**Files:**
- Modify: the screen the canvas places it on (expected `apps/mobile/src/app/sleep/trends.tsx` or `sleep/index.tsx`)
- Test: `apps/mobile/__tests__/sleepScreens.test.tsx`

**Content:** the index from `regularityView` with `MetricName` for `sleepRegularity`, the days still needed while it builds, and the population range only as context.

- [ ] **Step 1: Write the failing tests:** `the card shows the index`; `the card shows the days still needed`; `the card never calls a value good or bad`; `holds at 360 dp with font scale 1.3`.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement as drawn.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`; screenshot on the 360 dp emulator at font scale 1.3 with the demo build.
- [ ] **Step 5:** Commit `feat: show sleep regularity`.

---

## docs/evidence.md section added by this PR

"Sleep regularity" (Task 9).

## terms.ts and i18n

- New terms `sleepRegularity`, `sleepBank`, `hrDip`, all level C; `PARITY` and `LABELS` beside their anchors.
- i18n in `sleep.*.json`: the `metric.*` and `term.*` keys above, `alarmx.audit`, the reworded smart-wake keys, four `basis.*` keys, and (Task 6 Step 6) `calc.sleep.score@2.*`.

## Done when

- [ ] `npm run lint`, `npm run typecheck` and `npm test` pass from the repo root.
- [ ] `cd apps/mobile && npx tsc --noEmit && npx jest` passes.
- [ ] The PR 1 golden fixture is unchanged by Task 4 and changed only by Task 5's new keys.
- [ ] Last night and the need screen show the dip and the bank at 360 dp with font scale 1.3 (demo build screenshot).
- [ ] Task 6 Step 6 done or skipped with its reason in `docs/evidence.md`; Task 10 done or carried to `feature/sleep-regularity-screens` and named in the PR body.
- [ ] One code review done; the PR body says no stored need, debt or Sleep score changed.
