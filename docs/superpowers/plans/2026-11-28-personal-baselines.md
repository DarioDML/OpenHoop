# Personal baselines Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Judge each night against the last four weeks instead of all history: alternative calculations for Readiness (`readiness.rec-rhr@2`, "Last four weeks only") and the skin-temperature baseline (`temp.night-mean@2`, "Four-week median baseline"), plus two new level-C outputs, the "unusual night" flag (`flags.off-night@1`) and the 7-day HRV trend (`hrv.trend7d@1`).

**Architecture:**
- **Analytics** gains `readinessV2` beside `readiness`, `skinBaselineMedian` in `temperature.ts`, and two new modules, `offNight.ts` and `hrvTrend.ts`.
- **Core** registers the alternatives in the PR 1 slot files `candidates/readiness.ts` and `candidates/skinTemp.ts`, passes each history night's flag into `day/readiness.ts` and `day/skin.ts`, and adds one stage, `day/recovery.ts`, which `pipeline.ts` calls once.
- **App** gets data access for the flag and the trend, keeps flagged nights out of the normal-range rows, and adds terms, "Based on" lines and the alternatives' names. The PR 1 choice and preview screens list the alternatives automatically. The trend card and the flag are drawn only after design approval.
- A gated task adds the bounded Readiness top end (`readiness.rec-rhr@3`, "Smooth top end"), first as a fitted version in `openhoop compare`, then as a choosable alternative once its constants are committed.

**Tech Stack:** TypeScript strict; vitest (`npx vitest run <path>` from the repo root); jest (`cd apps/mobile && npx jest <path>`).

**Spec:** the literature review, sections "Readiness should judge each night against the last four weeks" and "Breathing, temperature and SpO2 earn a flag, not a place in the score". Depends on `feature/calculation-choice` (PR 1) on master.

## Global Constraints

- **Code:** no `any`, no untyped values, no implicit `unknown`. No comments unless the logic is non-obvious. Edit with the Edit tool; LF.
- **Alternatives:** `readiness.rec-rhr@1` and `temp.night-mean@1` stay the default for everyone and keep their exact output, including flagged nights in their history. Users may choose the alternatives after the preview. Do not edit `ALGO` or `CANDIDATE_ALGO`; PR 1 reserved every id used here.
- **Constants (from the review unless marked own design):**
  - Readiness version 2: the latest **28 qualifying** nights for the HRV, RHR and Sleep-score references, with the same shrinkage toward 103.2555 ms with weight 5.0265 (Manresa-Rocamora et al. 2021; Nuuttila et al. 2022). Weights unchanged.
  - Skin temperature version 2: median of the last **28** unflagged nightly means, minimum **3** nights.
  - Unusual night: z-scores of resting HR, breathing rate, skin temperature and ln RMSSD against the **median and 1.4826 × MAD** of the last **28** unflagged nights; flag when at least **2** go beyond **2** robust SD in the unfavourable direction (RHR, breathing and temperature up; ln RMSSD down). A stronger "repeat" when the next night is flagged again. Own design: at least **14** values per signal; spread floors RHR 1 bpm, breathing 0.3 /min, temperature 0.1 °C, ln RMSSD 0.05; a **7**-night quiet period after an episode ends.
  - HRV trend: mean ln RMSSD of the last **7** nights, shown from **3** valid nights, against the mean ± **0.5** SD of the **28** nights before those 7, flagged nights excluded from the reference (Manresa-Rocamora et al. 2021; Plews et al. 2014). Own design: at least **14** reference values.
  - Flagged nights stay out of every new baseline: Readiness version 2, skin temperature version 2, the HRV trend reference, the flag's own baseline, and the app's normal-range rows.
- **Copy:** the flag says "unusual night", never illness, infection or any diagnosis, and says false alarms are common. SpO2 stays out of the flag. Every new string in en and nl; Dutch written. New keys go in `apps/mobile/src/i18n/sections/readiness.en.json` / `readiness.nl.json`.
- **Evidence:** cite studies by author and year; citations copied from the linked record.
- **Layout:** 360 dp at font scale 1.3; existing components only for unblocked work.
- **Git:** branch `feature/personal-baselines`; conventional commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, via `git commit -F <file>`; push after each task; one code review before the PR; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Rebase:** before merging, set `DAY_RECORD_VERSION` to master's value + 1.

## Review Focus

1. **A night missing some signals** (no skin temperature, no breathing rate). The flag uses what is there, still needs two unfavourable signals, and never flags on one. Test: Task 3 `two missing signals leave a flag that needs both others`.
2. **A long run of flagged nights.** Baselines keep using the nights before the run. When all of the last 28 are flagged, the flag reports `needs-history` instead of adapting to the run. Test: Task 3 `a month of flagged nights reports needs-history`.
3. **Qualifying nights mixed with nights missing HRV.** Readiness version 2 counts 28 usable nights, not 28 calendar nights. Test: Task 1 `counts qualifying nights, not calendar nights`.
4. **Fewer than 3 unflagged nights in the last 28.** The version-2 skin deviation is missing with `needs-history` even where version 1 has a value. Test: Task 2 `needs three unflagged nights`.
5. **Tonight has no HRV.** The 7-day trend still uses the other nights when at least 3 are valid. Test: Task 4 `tonight's missing HRV does not hide the trend`.

---

### Task 1: Readiness version 2

**Files:**
- Modify: `packages/analytics/src/readiness.ts`, `packages/analytics/src/index.ts` (new line after the `readiness` export)
- Test: `packages/analytics/test/scores.test.ts` (new `describe('readiness version 2')`)

**Interfaces:**
- Produces: `ReadinessNight` gains `flagged?: boolean`; `READINESS_V2_NIGHTS = 28`; `readinessV2(i: { history: readonly ReadinessNight[]; hrv: number; sleepScore: number; rhr: number }, c?: Calibration): Outcome<ReadinessResult>`, algo `CANDIDATE_ALGO.readiness`. It keeps the usable, unflagged nights, takes the last 28, and runs the same arithmetic as version 1, which moves into a private `scoreFrom(history, tonight, c, algo)` shared by both. `calibrating`, the own-RHR switch at 4 nights and the strap offset follow version 1 on the reduced history.

- [ ] **Step 1: Write the failing tests** (history nights carry `sleepScore` 70 and `rhr` 55, tonight too, so only HRV moves):
  - `uses only the latest 28 qualifying nights`: 12 nights at 50 ms then 28 at 70 ms, tonight 70 → version 1 score 100 (raw 105.06), version 2 93.89 (`toBeCloseTo(…, 1)`).
  - `tonight at 60 ms`: version 1 89.14, version 2 79.66.
  - `flagged nights stay out of version 2 but not version 1`: 28 nights at 70 then 5 flagged at 40, tonight 70 → version 2 93.89; version 1 differs.
  - `counts qualifying nights, not calendar nights`: 40 nights of which every third has a NaN HRV → version 2 uses the last 28 usable ones.
  - `with fewer than 28 nights version 2 equals version 1` (except `algo`).
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/scores.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement. The existing readiness tests and `parity.test.ts` stay unchanged.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add Readiness version 2 with 28-night references`.

### Task 2: Skin-temperature baseline version 2

**Files:**
- Modify: `packages/analytics/src/temperature.ts`, `packages/analytics/src/index.ts` (after the Task 1 line)
- Test: `packages/analytics/test/signals.test.ts` (`describe('skin temperature')`)

**Interfaces:**
- Produces: `interface SkinNight { meanC: number | null; flagged?: boolean }`; `SKIN_V2_NIGHTS = 28`; `skinBaselineMedian(history: readonly SkinNight[]): number | null`: median of the last 28 entries' non-null, unflagged `meanC`; `null` below 3.

- [ ] **Step 1: Write the failing tests:**
  - `version 2 is the median of the last 28 nights`: 24 nights at 33.1 then 33.9, 34.0, 33.8, 34.1 → 33.1 (the version-1 mean of the last 14 is 33.343).
  - `flagged nights stay out`: 14 at 33.1 and 14 flagged at 33.9 → 33.1 (33.5 if they were counted).
  - `needs three unflagged nights` → `null` with 2.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/signals.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add a 28-night median skin-temperature baseline`.

### Task 3: Unusual-night flag

**Files:**
- Create: `packages/analytics/src/offNight.ts`
- Modify: `packages/analytics/src/index.ts`
- Test: `packages/analytics/test/offNight.test.ts` (new)

**Interfaces:**
- Produces:
  - `OFF_NIGHT_BASELINE_NIGHTS = 28`, `OFF_NIGHT_MIN_NIGHTS = 14`, `OFF_NIGHT_Z = 2`, `OFF_NIGHT_MIN_SIGNALS = 2`, `OFF_NIGHT_QUIET_NIGHTS = 7`, `OFF_NIGHT_MIN_SD = { restingHr: 1, respiratory: 0.3, skinTemp: 0.1, lnRmssd: 0.05 } as const`
  - `type OffNightSignal = 'restingHr' | 'respiratory' | 'skinTemp' | 'lnRmssd'`; `type OffNightLevel = 'none' | 'first' | 'repeat' | 'quiet'`
  - `interface OffNightValues { restingHr: number | null; respiratory: number | null; skinTempC: number | null; hrvMs: number | null }`
  - `interface OffNightHistory extends OffNightValues { flagged: boolean }`
  - `interface OffNightResult { flagged: boolean; level: OffNightLevel; signals: readonly { signal: OffNightSignal; z: number }[] }` (only the unfavourable signals)
  - `offNight(tonight: OffNightValues, history: readonly OffNightHistory[]): Outcome<OffNightResult>`, algo `ALGO.offNight`
- Rules:
  - A signal counts when tonight has it and the last 28 unflagged history nights hold at least 14 values of it. Spread is `max(1.4826 × MAD, floor)`.
  - Fewer than 2 countable signals: `needs-history` when the history lacks them, `missing-signal` when tonight lacks them.
  - Level: `repeat` when the previous history night is flagged; `quiet` when any of the 7 history nights before it is flagged; else `first`.

- [ ] **Step 0:** Read Mishra et al. 2020 and TemPredict 2022 (check 5). Adjust the constants or the copy if they disagree.
- [ ] **Step 1: Write the failing tests** (28-night history; RHR 14 × 50 and 14 × 52, breathing 14 × 14 and 14 × 15, temperature 14 × 33.0 and 14 × 33.2, HRV 14 × 60 and 14 × 66 ms):
  - `two signals beyond 2 robust SD raise the flag`: tonight RHR 55, breathing 16.2, temperature 33.2, HRV 58 → flagged, level `first`, signals RHR z 2.698 and breathing z 2.293 (`toBeCloseTo(…, 3)`).
  - `one signal is not enough`: breathing 14.5 → not flagged.
  - `a better-than-usual night is never unusual`: RHR 47 and HRV 90 → not flagged.
  - `the spread has a floor`: 28 nights of RHR 50 → tonight 53 gives z 3.
  - `the next flagged night is a repeat`; `a new flag within 7 nights of the last episode is quiet`.
  - `flagged nights stay out of the baseline`.
  - `two missing signals leave a flag that needs both others`: no temperature and no HRV tonight; RHR and breathing high → flagged; only RHR high → not flagged.
  - `needs 14 nights per signal`; `a month of flagged nights reports needs-history`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/offNight.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: flag unusual nights from four signals against four weeks`.

### Task 4: 7-day HRV trend

**Files:**
- Create: `packages/analytics/src/hrvTrend.ts`
- Modify: `packages/analytics/src/index.ts`
- Test: `packages/analytics/test/hrvTrend.test.ts` (new)

**Interfaces:**
- Produces: `HRV_TREND_WINDOW = 7`, `HRV_TREND_MIN_NIGHTS = 3`, `HRV_TREND_REFERENCE = 28`, `HRV_TREND_MIN_REFERENCE = 14`, `HRV_TREND_BAND_SD = 0.5`; `type HrvTrendStatus = 'below' | 'within' | 'above'`; `interface HrvTrend { meanLn: number; low: number; high: number; status: HrvTrendStatus; nights: number }`; `hrvTrend(nights: readonly { hrvMs: number | null; flagged: boolean }[]): Outcome<HrvTrend>`, algo `ALGO.hrvTrend`. `nights` is chronological and ends with tonight. The window is the last 7 entries; the reference is the 28 entries before it, unflagged and non-null; the SD is the sample SD of ln values.
- Reasons: fewer than 3 window values → `low-coverage`; fewer than 14 reference values → `needs-history`.

- [ ] **Step 0:** Read Plews et al. 2014.
- [ ] **Step 1: Write the failing tests** (reference: 28 nights alternating 60 and 66 ms → mean ln 4.1420, SD 0.04853, band 4.1177 to 4.1663):
  - `seven nights at 58 ms read below` (mean ln 4.0604).
  - `seven nights at 70 ms read above` (4.2485).
  - `three valid nights at 63 ms read within` (four nulls; 4.1431).
  - `two valid nights are not enough` → `low-coverage`.
  - `the reference needs 14 nights` → `needs-history`.
  - `flagged nights stay out of the reference`.
  - `tonight's missing HRV does not hide the trend`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/hrvTrend.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics`. Expect PASS.
- [ ] **Step 5:** Commit `feat: add a 7-day HRV trend against the four weeks before`.

### Task 5: Pipeline: alternatives, flags in history, the recovery stage

**Files:**
- Modify: `packages/core/src/candidates/readiness.ts`, `candidates/skinTemp.ts`; `packages/core/src/day/readiness.ts`, `day/skin.ts`; `packages/core/src/pipeline.ts` (one stage call and its spread after the readiness part); `packages/core/src/store/types.ts` (after `readinessContributions`); `packages/core/src/versions.ts`; `apps/cli/src/commands/compare.ts` (one line under Readiness: unusual nights per 30, against the 0.66 a month Mishra et al. report in healthy controls)
- Create: `packages/core/src/day/recovery.ts`
- Test: `packages/core/test/baselines.test.ts` (new)

**Interfaces:**
- Consumes: Tasks 1 to 4; PR 1 `DayInputs`, `runSlot`, `calculationPreview`.
- Produces:
  - `READINESS_SLOT` gains the alternative `readiness.rec-rhr@2` (`readinessV2`). `SKIN_TEMP_SLOT` uses `SkinNight` from analytics and gains the alternative `temp.night-mean@2` (`skinBaselineMedian`).
  - `day/readiness.ts` and `day/skin.ts` set `flagged: d.history[k].offNight?.flagged === true` on each history night.
  - `recoveryValues(d: DayInputs, night: NightValues['part'], skin: Pick<DayRecord, 'skinTempC' | 'skinTempDeviationC'>): Pick<DayRecord, 'offNight' | 'hrvTrend'>`.
  - `DayRecord.offNight?: OffNightRecord`, `interface OffNightRecord { algo: string; reason: string | null; flagged: boolean; level: OffNightLevel; signals: { signal: OffNightSignal; z: number }[] }`.
  - `DayRecord.hrvTrend?: HrvTrendRecord`, `interface HrvTrendRecord { algo: string; reason: string | null; meanLn: number | null; low: number | null; high: number | null; status: HrvTrendStatus | null; nights: number }`.
  - Flag inputs are tonight's stored values: `restingHr`, `respiratoryRate`, `skinTempC` (the absolute mean) and `hrv`. Trend input is the stored `hrv` of the history plus tonight.
  - `DAY_RECORD_VERSION` + 1.

- [ ] **Step 1: Write the failing tests** in `baselines.test.ts` (fixtures as in `pipeline.test.ts`; 30 synthetic nights, then 2 with raised heart rate and breathing):
  - `stores an unusual night when two signals rise` and `stores no flag on ordinary nights`.
  - `the current versions ignore flags`: stored Readiness and skin deviation equal a run without flags.
  - `choosing readiness.rec-rhr@2 recomputes Readiness from 28 nights` (`saveAlgoChoice`, then `readiness.algo` `'readiness.rec-rhr@2'`).
  - `the shadow pass reports both versions for Readiness and skin temperature`.
  - `stores the HRV trend once 14 reference nights exist`.
  - `the preview of Last four weeks only returns both Readiness series`: `calculationPreview` with `optionAlgo: 'readiness.rec-rhr@2'`.
  - `offNightRate counts first alerts per 30 nights` for a pure helper `offNightRate(days: readonly DayRecord[]): { nights: number; perThirty: number }` in `day/recovery.ts`, which `openhoop compare` prints under Readiness.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/baselines.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement. Regenerate the PR 1 golden fixture for the two new keys only, and say so in the commit body.
- [ ] **Step 4:** Run `npx vitest run packages/core` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: store unusual nights and the HRV trend and run the 28-night versions in shadow`.

### Task 6: App data access, normal ranges, terms and "Based on" lines

**Files:**
- Create: `apps/mobile/src/data/recoveryFlags.ts`
- Modify: `apps/mobile/src/data/derived.ts:85-95` (`baselineAt` skips flagged nights), `apps/mobile/src/data/terms.ts` (insert `'hrvTrend'` after `'hrv'` and `'offNight'` after `'skinTempChange'`), `apps/mobile/src/ui/parity.ts` (`hrvTrend: 'C'`, `offNight: 'C'`), `apps/mobile/src/app/settings/accuracy.tsx` (`LABELS`), `apps/mobile/src/i18n/sections/readiness.en.json`, `readiness.nl.json`
- Test: `apps/mobile/__tests__/recoveryFlags.test.ts` (new), `apps/mobile/__tests__/derived.test.ts`, `apps/mobile/__tests__/terms.test.ts`

**Interfaces:**
- Produces, in `recoveryFlags.ts`:
  - `interface OffNightView { level: OffNightLevel; signals: readonly { label: TranslationKey; z: number }[] }`; `offNightView(days: readonly DayRecord[], index: number): OffNightView | null`: `null` unless flagged and not `quiet`.
  - `interface HrvTrendView { meanMs: number; lowMs: number; highMs: number; status: HrvTrendStatus } | { reason: string }`; `hrvTrendView(days: readonly DayRecord[], index: number): HrvTrendView` (ms are `exp` of the stored ln values).
- Terms: `hrvTrend` (recovery, night, method `explain.method.own`, `algo: (d) => d?.hrvTrend?.algo ?? ALGO.hrvTrend`); `offNight` (recovery, night, `algo: (d) => d?.offNight?.algo ?? ALGO.offNight`). Both level C.
- Copy (en / nl):
  - `metric.hrvTrend` "7-day HRV" / "HRV over 7 dagen"
  - `term.hrvTrend.full` "Your HRV this week against the four weeks before" / "Je HRV van deze week tegen de vier weken ervoor"
  - `term.hrvTrend.line` "The average of your last 7 nights, against your usual range of the 4 weeks before." / "Het gemiddelde van je laatste 7 nachten, tegen je gewone bereik van de 4 weken ervoor."
  - `term.hrvTrend.body` "One night says little; a week says more. OpenHoop averages your HRV over the last 7 nights and compares it with a narrow band around your average of the 4 weeks before. Below the band means your body is under more strain than usual." / "Eén nacht zegt weinig, een week meer. OpenHoop middelt je HRV over de laatste 7 nachten en vergelijkt dat met een smalle band rond je gemiddelde van de 4 weken ervoor. Onder de band betekent dat je lichaam meer belast is dan gewoonlijk."
  - `metric.offNight` "Unusual night" / "Ongewone nacht"
  - `term.offNight.full` "A night unlike your last four weeks" / "Een nacht anders dan je laatste vier weken"
  - `term.offNight.line` "At least two of your night signals were far from your own usual." / "Minstens twee van je nachtsignalen lagen ver van je eigen gewone waarde."
  - `term.offNight.body` "OpenHoop compares resting heart rate, breathing rate, skin temperature and HRV with your own last four weeks. When at least two are far off in the less favourable direction, the night is marked unusual. Late meals, alcohol, travel, a hard session or a warm room can all cause it, and false alarms are common. It is not a diagnosis." / "OpenHoop vergelijkt rusthartslag, ademhalingsfrequentie, huidtemperatuur en HRV met je eigen laatste vier weken. Als er minstens twee ver afwijken in de minder gunstige richting, wordt de nacht als ongewoon gemarkeerd. Laat eten, alcohol, reizen, een zware training of een warme kamer kunnen dat allemaal veroorzaken, en vals alarm komt vaak voor. Het is geen diagnose."
  - `calc.readiness.rec-rhr@2.name` "Last four weeks only" / "Alleen de laatste vier weken"; `.line` "Compares last night with your last 28 complete nights instead of every night so far, and leaves unusual nights out." / "Vergelijkt afgelopen nacht met je laatste 28 volledige nachten in plaats van met alle nachten tot nu toe, en laat ongewone nachten weg."
  - `calc.temp.night-mean@2.name` "Four-week median baseline" / "Mediaan van vier weken als basis"; `.line` "Measures the change from the middle value of your last 28 nights, leaving unusual nights out, so a few warm nights do not move your usual." / "Meet de verandering tegen de middelste waarde van je laatste 28 nachten, zonder ongewone nachten, zodat een paar warme nachten je gewone waarde niet verschuiven."
  - `basis.readiness.rec-rhr@2` "Manresa-Rocamora 2021; Nuuttila 2022"; `basis.temp.night-mean@2` "Smarr 2020; Mishra 2020"; `basis.hrv.trend7d@1` "Manresa-Rocamora 2021; Plews 2014"; `basis.flags.off-night@1` "Mishra 2020; Natarajan 2020; Smarr 2020".

- [ ] **Step 1: Write the failing tests:** `offNightView hides quiet flags and maps signals to labels`; `hrvTrendView converts ln values to ms and passes reasons through`; `flagged nights stay out of the normal range` (in `derived.test.ts`); the term cases (covered by `it.each(TERM_IDS)`).
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/recoveryFlags.test.ts __tests__/derived.test.ts __tests__/terms.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: give the app the unusual-night flag and the HRV trend`.

### Task 7: Evidence section and README

**Files:**
- Modify: `docs/evidence.md` (replace the "Personal baselines" placeholder), `README.md` ("Scores": one paragraph on the 28-night Readiness alternative; level-C bullets "HRV trend over 7 nights" and "Unusual night")

**Section content** (`Study | Year | n | Type | Depth | Link | Used for`):

| Study | n | Type | Depth | Used for |
|---|---|---|---|---|
| Manresa-Rocamora et al. 2021, PMC8507742 | trials in a methods table | Systematic review | full text | 7-day ln RMSSD against mean ± 0.5 SD of 28 values; single nights against mean − 1 SD (why nightly rows keep ± 1 SD) |
| Nuuttila et al. 2022, PMC9473708 | from record | Trial | full text | Nocturnal wrist HRV with a 4-week rolling mean ± 0.5 SD |
| Granero-Gallegos et al. 2020, PMC7663087 | from record | Meta-analysis | full text | A roughly 4-week baseline period |
| Plews et al. 2014, PubMed 24334285 | from record | Trial | abstract | 3 nights a week recover most of the 7-day signal (check 2) |
| Mishra et al. 2020, PMC9020268 | 5,262 participants; 73 healthy controls | Cohort | fetched summary | 28-day baseline; alert persistence; 0.66 alerts a month (checks 3 and 4) |
| Natarajan et al. 2020, PMC7705652 | from record | Cohort | full text | Breathing and heart rate rise and HRV falls with illness |
| Smarr et al. 2020, PubMed 33318528 | first 50 cases | Cohort | depth not recorded | Dermal temperature rises with fever |
| TemPredict 2022, PMC8891385 | 73 cases | Cohort | depth not recorded | 82 % sensitivity, 63 % specificity: false alarms are common (check 5) |
| Leys et al. 2013, J Exp Soc Psychol 49(4):764-766 | — | Method reference | as in README | Median and 1.4826 × MAD |

  Plus two sentences: no published rule combines these four signals, so the flag's thresholds are OpenHoop's own; no study compares baseline lengths, so 28 nights is the trials' convention.

- [ ] **Step 1:** Write the section and README text.
- [ ] **Step 2:** Run `npm run lint`. Expect PASS.
- [ ] **Step 3:** Commit `docs: record the evidence behind the personal baselines`.

### Task 8: Readiness top-end mapping — **GATED: owner's export**

Run this task only after the owner has run PR 1's developer command `openhoop compare` on their export. If the official recovery at baseline (`atBaseline.median`, nights with |z| ≤ 0.05) is 95 or more, skip Steps 1 to 5: keep the clamp, and add one sentence with the number to the "Personal baselines" section instead.

**Files:**
- Modify: `packages/analytics/src/readiness.ts`, `packages/core/src/candidates/readiness.ts` (a fitted version), later `packages/analytics/src/calibration.ts` and `readiness.*.json` (`calc.readiness.rec-rhr@3.name` "Smooth top end" / "Geleidelijke bovenkant"; `.line` "Lets a night better than your usual score above it, on a curve fitted to official values, instead of stopping at 100 at your usual." / "Laat een nacht die beter is dan gewoonlijk hoger scoren, op een curve die op officiële waarden is afgestemd, in plaats van bij je gewone waarde al op 100 te stoppen.")
- Test: `packages/analytics/test/scores.test.ts`, `packages/core/test/comparison.test.ts`

**Interfaces:**
- Produces:
  - `readinessMapped(z: number, a: number, b: number): number`, which is `100 / (1 + e^−(a + b·z))`.
  - `fitReadinessMapping(rows: readonly { z: number; recoveryPct: number }[]): { a: number; b: number } | null`: least squares of `logit(clamp(recovery / 100, 0.01, 0.99))` on `z`; `null` below 10 rows, with a zero z variance, or when `b ≤ 0` (the curve must rise).
  - Fitted version `readiness.rec-rhr@3`: `features(input)` is `{ z }` from `readinessV2`; `fit` and `predict` use the functions above.
  - Contributions stay additive in z: `share(zi) = (score − readinessMapped(0, a, b)) · zi / z`.

- [ ] **Step 1: Write the failing tests:** `fitReadinessMapping recovers a 0.5 and b 2` (rows from the curve at z −1 to 1 in steps of 0.25); `returns null for a falling curve or fewer than 10 rows`; `the fitted version is judged on held-out nights` (`comparison.test.ts`).
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/scores.test.ts packages/core/test/comparison.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages/analytics packages/core`. Expect PASS.
- [ ] **Step 5:** Commit `feat: compare a bounded Readiness curve fitted on the older nights`.
- [ ] **Step 6 (owner):** if the fitted version reads "no worse", commit its `a` and `b` to `DEFAULT_CALIBRATION` as `readinessMapA` and `readinessMapB` (`chore: calibrate the Readiness curve from the owner's export`), and add the alternative `readiness.rec-rhr@3` that applies the mapping to `readinessV2`'s z, with its `calc.*` keys. Only then does it appear in the choice screen.

### Task 9: HRV trend card and unusual-night flag — **BLOCKED: design approval**

Start only after the owner approves both on the design canvas. If the rest is done first, merge without this task and carry it to `feature/personal-baselines-screens`.

**Files:**
- Modify: the screens the canvas places them on (expected `apps/mobile/src/app/recovery/index.tsx` and `recovery/trends.tsx`; the flag may also appear on the home screen)
- Test: `apps/mobile/__tests__/readinessScreens.test.tsx`

**Content:** the trend card shows `hrvTrendView` (7-day value, band, status, or the reason) with `MetricName` for `hrvTrend`; the flag shows `offNightView` (level and the signals that moved) with `MetricName` for `offNight`. Both explain in place.

- [ ] **Step 1: Write the failing tests:** `the trend card shows the status and the band`; `the trend card shows the reason while building`; `the flag shows only for first and repeat levels`; `the flag never says illness` (assert the rendered text has no `ill`, `ziek` or `infect`); `both hold at 360 dp with font scale 1.3`.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Implement as drawn.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`; screenshot on the 360 dp emulator at font scale 1.3 with the demo build.
- [ ] **Step 5:** Commit `feat: show the HRV trend and unusual nights`.

---

## docs/evidence.md section added by this PR

"Personal baselines" (Task 7; Task 8 adds one sentence when the mapping is skipped).

## terms.ts and i18n

- New terms `hrvTrend` (after `hrv`) and `offNight` (after `skinTempChange`), both level C; `PARITY` and `LABELS` entries beside them.
- i18n in `readiness.*.json`: the `metric.*` and `term.*` keys above, four `basis.*` keys, and `calc.*.name` / `.line` for the two alternatives (three once Task 8 adds the top end).

## Done when

- [ ] `npm run lint`, `npm run typecheck` and `npm test` pass from the repo root.
- [ ] `cd apps/mobile && npx tsc --noEmit && npx jest` passes.
- [ ] Developer tool: `openhoop compare --db <copy of the owner's export database>` lists Readiness `@1` and `@2`, skin temperature `@1` and `@2`, and the unusual-night rate (owner action; unverified until then).
- [ ] Task 8 done or skipped with its reason written in `docs/evidence.md`.
- [ ] Task 9 done, or carried to `feature/personal-baselines-screens` and named in the PR body.
- [ ] One code review done; the PR body says the default stays the current calculation.
