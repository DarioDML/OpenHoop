# Strength evidence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring strength training in line with the evidence: Epley only up to 10 reps from the heaviest low-rep set, "movement-intensity drop" instead of "velocity loss", no tempo factor, a rep-period check with the band's count shown as a suggestion, and session-RPE (CR-10 × minutes) asked after each session.

**Architecture:**
- **App** data (`apps/mobile/src/data/strength.ts`) caps Epley at 10 and picks the heaviest low-rep set.
- **Analytics** `strengthMotion.ts` renames the drop, drops the tempo factor and adds a rep-period check (`strength.motion@2`).
- **Core** writes a factor of 1, re-analyses sets stored by version 1 when their motion is still present, and stores session-RPE in one new column (`strength_sessions.session_rpe`, the only migration in this series).
- **App** UI shows the count as a suggestion, asks for session-RPE on the summary and shows the session load.

**Tech Stack:** TypeScript strict; vitest (`npx vitest run <path>` from the repo root); jest (`cd apps/mobile && npx jest <path>`); SQLite migrations in `packages/core/src/store/migrations.ts`.

**Spec:** the evidence review, `reports/Evidence for OpenHoop metric algorithms.md` in the owner's main checkout (not committed), section "Wrist motion counts reps and steps but does not measure bar speed". Runs beside PR 1 (`feature/calculation-choice`); Task 7 needs PR 1 on master.

## Global Constraints

- **Code:** no `any`, no untyped values, no implicit `unknown`. No comments unless the logic is non-obvious. Edit with the Edit tool; LF.
- **Shared files:** do not append to `ALGO`; change only the `strengthMotion` line (`'strength.motion@2'`). PR 1 reserved `sessionLoad: 'strength.session-rpe@1'`, which Task 7 uses after PR 1 merges. Do not create `docs/evidence.md`; PR 1 creates it.
- **Migration:** one `ALTER TABLE` in the next free migration (V19 at `e8e756a`). On rebase, if master already holds V19, renumber to the next free version before merging. Never edit a migration once it is on master. The `velocity_loss` and `factor` columns stay; no column is renamed or dropped.
- **Constants (from the review unless marked own design):**
  - `ONE_RM_MAX_REPS = 10` (Reynolds et al. 2006). The estimate comes from the heaviest set with 1 to 10 reps; ties go to fewer reps.
  - Deadlift estimates are marked lower confidence (LeSuer et al. 1997, snippet).
  - Movement-intensity drop: the same ratio as before (1 − last two peak heights ÷ first two), shown only as a relative trend within a set; no velocity-loss thresholds or reps-in-reserve equations.
  - Rep-period check, own design until Morris et al. 2014 is read: the autocorrelation period P of the projected signal over lags 0.6 to 8 s, used only when its autocorrelation reaches **0.3**; two peaks closer than **0.6 × P** keep only the higher one. The band's count is a suggestion; logged reps stay the value.
  - Session-RPE: a whole number from **0** to **10**, session load = rating × session minutes (Haddad et al. 2017). Only the end labels "Rest" and "Maximal" are shown until the CR-10 anchors are checked (overview).
- **Copy:** no claims about bar speed or effort from bar speed; every new string in en and nl; Dutch written. New keys go in `apps/mobile/src/i18n/sections/strength.en.json` / `strength.nl.json`.
- **Evidence:** cite studies by author and year; citations copied from the linked record.
- **Layout:** 360 dp at font scale 1.3; existing components only.
- **Git:** branch `feature/strength-evidence`; conventional commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, via `git commit -F <file>`; push after each task; one code review before the PR; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## Review Focus

1. **Sets stored by version 1 whose raw motion was pruned by retention.** Re-analysis skips them and keeps their row, instead of overwriting a readable set with "none". Test: Task 4 `keeps version-1 rows whose motion is gone`.
2. **Slow presses (4 s per rep) and two-rep sets.** Both still count; the period check never removes the only two peaks. Tests: Task 4 `slow reps are counted`, `a two-rep set counts two`.
3. **A session that is never ended, or ended the next day.** Session load needs an end; a session over 6 h shows the rating but no load (own design guard). Test: Task 6 `no load without an end or above 6 hours`.
4. **An older database opened by this build, then the export.** V19 adds the column as NULL; the export gains `session_rpe`; an out-of-range rating is refused by the check. Test: Task 6 `V19 keeps old sessions and refuses 11`.
5. **Only light high-rep sets in a session** (all above 10 reps). No 1RM estimate rather than an extrapolated one. Test: Task 1 `no estimate above 10 reps`.

---

### Task 1: Epley cap at 10 reps from the heaviest low-rep set

**Files:**
- Modify: `apps/mobile/src/data/strength.ts:230-275,365-380,515-540` (`ONE_RM_MAX_REPS`, `topSetOf`, `bestOneRepMax`, `bestSet`), the screen that shows a 1RM (search `oneRepMaxKg` in `apps/mobile/src/app/strength`), `strength.en.json` / `strength.nl.json`
- Test: `apps/mobile/__tests__/strength.test.ts`, `strengthRecords.test.ts`, `strengthTrends.test.ts`

**Interfaces:**
- Produces: `ONE_RM_MAX_REPS = 10`; `oneRepMaxSet(sets: readonly StrengthSet[]): StrengthSet | null` (weight > 0 and 1–10 reps; highest weight; ties to fewer reps); `topSetOf`, `bestOneRepMax` and `bestSet` estimate from `oneRepMaxSet` per session; `lowerConfidenceOneRm(exerciseKey: string): boolean` (keys containing `deadlift`). Copy `strength.oneRm.lowerConfidence` "Less certain for deadlifts" / "Minder zeker bij deadlifts".

- [ ] **Step 0:** Read Reynolds et al. 2006 and LeSuer et al. 1997 (overview checks 19 and 20).
- [ ] **Step 1: Write the failing tests:** `epleyOneRepMax(100, 10)` → 133.33; `(100, 11)` → null; `[100 × 3, 90 × 10]` estimates 110 (the 90 × 10 set alone would give 120); `[100 × 5, 100 × 3]` estimates 110; `no estimate above 10 reps`; `a deadlift estimate is marked less certain`. Update the record and trend tests whose expected values used 11 or 12 reps.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/strength.test.ts __tests__/strengthRecords.test.ts __tests__/strengthTrends.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `fix: estimate 1RM only from sets of up to 10 reps`.

### Task 2: "Movement-intensity drop" instead of "velocity loss"

**Files:**
- Modify: `packages/analytics/src/strengthMotion.ts:43-50,263-276` (`SetMotion.intensityDrop`), `packages/core/src/strengthMotion.ts:22-72,128-132` (`SetMotionRow.intensityDrop`, still reading and writing the `velocity_loss` column), `apps/mobile/src/data/types.ts:217`, `apps/mobile/src/data/controller.ts:1916`
- Test: `packages/analytics/test/strengthMotion.test.ts`, `packages/core/test/strengthMotion.test.ts`

**Interfaces:**
- Produces: `SetMotion.intensityDrop: number | null` and `SetMotionRow.intensityDrop`, same value as before. Search `velocity` in `packages/*/src`, `apps/*/src` and `README.md`; the dated specs and plans under `docs/superpowers` stay as written.

- [ ] **Step 1:** Rename the field in the tests first (`intensityDrop`), keeping their expected values.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/strengthMotion.test.ts packages/core/test/strengthMotion.test.ts`. Expect FAIL (type and field).
- [ ] **Step 3:** Rename in the code; the SQL keeps `velocity_loss`.
- [ ] **Step 4:** Run `npx vitest run packages`, `npm run typecheck` and `cd apps/mobile && npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5:** Commit `refactor: call the rep peak ratio a movement-intensity drop`.

### Task 3: Retire the tempo factor

**Files:**
- Modify: `packages/analytics/src/strengthMotion.ts:3-27,278-283` (remove `tempoFactor`, `referenceSets`, `factorMin`, `factorMax`), `packages/analytics/src/index.ts:122`, `packages/core/src/strengthMotion.ts` (write `factor` 1 for every row; remove `otherSessionReferences` if nothing else uses it), `apps/mobile/src/data/strength.ts:305-330` (`MOTION_FACTOR_ENABLED` and the `factors` and `applyFactors` parameters of `muscleLoad` go), `apps/mobile/src/app/strength/summary.tsx:113`
- Test: `packages/analytics/test/strengthMotion.test.ts`, `packages/core/test/strengthMotion.test.ts`, `apps/mobile/__tests__/strength.test.ts`

**Interfaces:**
- Produces: `muscleLoad(sets: readonly StrengthSet[]): MuscleLoad[]` (plain volume; `motionSets` still counts sets with readable motion, taken from the set-motion rows instead of the factor map). Rows keep `factor = 1`, which satisfies the column's 0.7–1.3 check.

- [ ] **Step 1: Write the failing tests:** `every stored set-motion row has factor 1`; `muscleLoad is plain volume per muscle`; remove the tempo-factor tests.
- [ ] **Step 2:** Run the three test files. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages` and `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `refactor: retire the tempo factor that no study supports`.

### Task 4: Rep-period check (`strength.motion@2`) and re-analysis

**Files:**
- Modify: `packages/analytics/src/strengthMotion.ts` (`boutSignal`, `STRENGTH_MOTION`), `packages/analytics/src/types.ts` (`strengthMotion: 'strength.motion@2'`), `packages/core/src/strengthMotion.ts` (re-analysis), `apps/mobile/src/data/controller.ts` (run it once at start)
- Test: `packages/analytics/test/strengthMotion.test.ts`, `packages/core/test/strengthMotion.test.ts`

**Interfaces:**
- Produces: `STRENGTH_MOTION` gains `periodMaxS: 8`, `periodMinAcf: 0.3`, `periodSpacing: 0.6`; `repPeriodS(signal: readonly number[], rate: number): number | null` (exported for tests); `boutSignal` drops peaks closer than `periodSpacing × P` to the previous kept one, keeping the higher, when a period exists; `reanalyseStaleMotion(driver: SqlDriver, deviceId: number, offsetS: number): Promise<number>` re-runs `computeSessionMotion` for sessions with a row whose `algo` is not `STRENGTH_MOTION.algo` and that still have motion seconds; returns the number of sessions redone.

- [ ] **Step 0:** Read Morris et al. 2014 (overview: the rep-period rule). If its rule differs, follow it and note the change in the evidence section.
- [ ] **Step 1: Write the failing tests:**
  - `repPeriodS finds a 2.5-s rep` on a 10-rep sinusoid at 100 Hz → within 0.1 s of 2.5.
  - `a spurious bump inside one rep is not counted`: build a set that version 1 counts as 11 (assert that first), then expect 10.
  - `slow reps are counted` (6 reps of 4 s) → 6; `a two-rep set counts two`; `an irregular set without a clear period keeps every peak`.
  - Core: `re-analyses version-1 rows when motion is still stored`; `keeps version-1 rows whose motion is gone`.
- [ ] **Step 2:** Run `npx vitest run packages/analytics/test/strengthMotion.test.ts packages/core/test/strengthMotion.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run packages` and `npm run typecheck`. Expect PASS.
- [ ] **Step 5:** Commit `feat: check rep peaks against the set's own rhythm`.

### Task 5: The band's count as a suggestion

**Files:**
- Modify: `apps/mobile/src/app/strength/live.tsx:116-118`, `apps/mobile/src/app/strength/summary.tsx` (the per-set motion line), `strength.en.json` / `strength.nl.json`
- Test: `apps/mobile/__tests__/strengthScreens.test.tsx`

**Interfaces:**
- Copy: `strength.motion.line` becomes "Band counted {reps} reps, a suggestion beside your logged reps · {tut} s · {tempo} s per rep" / "De band telde {reps} herhalingen, een suggestie naast je ingevoerde aantal · {tut} s · {tempo} s per herhaling" (same placeholders). The logged reps stay the value everywhere; nothing copies the band's count into a set.

- [ ] **Step 1: Write the failing tests:** `the live screen shows the band's count as a suggestion`; `saving a set keeps the logged reps when the band counted more`.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/strengthScreens.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: show the band's rep count as a suggestion`.

### Task 6: Session-RPE and session load

**Files:**
- Modify: `packages/core/src/store/migrations.ts` (next free version), `packages/core/src/strength.ts` (`StrengthSession.sessionRpe`, read and write), `packages/core/src/export.ts` (the `strength_sessions` columns), `packages/core/src/donation/tables.ts` if it lists `strength_sessions` columns, `apps/mobile/src/data/strength.ts`, the controller's strength actions, `apps/mobile/src/app/strength/summary.tsx`, `apps/mobile/src/data/terms.ts` (insert `'sessionLoad'` after `'vo2max'`, without `algo` until Task 7), `apps/mobile/src/ui/parity.ts` (`sessionLoad: 'C'`), `apps/mobile/src/app/settings/accuracy.tsx` (`LABELS`), `strength.en.json` / `strength.nl.json`
- Test: `packages/core/test/schemaVersion.test.ts`, `packages/core/test/strength.test.ts`, `apps/mobile/__tests__/strength.test.ts`, `apps/mobile/__tests__/strengthScreens.test.tsx`

**Interfaces:**
- Migration (V19 or the next free number):

```sql
ALTER TABLE strength_sessions ADD COLUMN session_rpe INTEGER CHECK (session_rpe IS NULL OR (session_rpe BETWEEN 0 AND 10));
```

- Produces, core: `StrengthSession.sessionRpe: number | null`; `setSessionRpe(driver: SqlDriver, sessionId: number, rpe: number | null): Promise<void>` (whole numbers 0–10, else the module's existing input error).
- Produces, app: `SESSION_RPE_RANGE = { min: 0, max: 10 }`; `SESSION_LOAD_MAX_S = 21_600`; `sessionLoad(session: StrengthSession): { load: number; rpe: number; minutes: number } | null` (rating × whole minutes between start and end; `null` without rating or end, or above 6 h).
- UI on the summary, existing components only: the question "How hard was the whole session?" with chips 0 to 10 and the end labels; after a choice, a `StatRow` "Session load" `{load}` with caption `{rpe} × {minutes} min` and `explain` for `sessionLoad`; the rating can be changed later.
- Copy (en / nl): `strength.rpe.ask` "How hard was the whole session?" / "Hoe zwaar was de hele sessie?"; `strength.rpe.low` "Rest" / "Rust"; `strength.rpe.high` "Maximal" / "Maximaal"; `metric.sessionLoad` "Session load" / "Sessiebelasting"; `strength.sessionLoad.caption` "{rpe} × {minutes} min"; `term.sessionLoad.full` "How hard the session was, times how long it lasted" / "Hoe zwaar de sessie was, maal hoe lang ze duurde"; `term.sessionLoad.line` "Your 0–10 rating of the whole session times its minutes." / "Je cijfer van 0 tot 10 voor de hele sessie maal het aantal minuten."; `term.sessionLoad.body` "Heart rate reads low on strength days, so a rating of the whole session gives those days a load of their own. It stays separate from the day's Load." / "Bij krachttraining leest de hartslag laag, dus een cijfer voor de hele sessie geeft die dagen een eigen belasting. Ze blijft los van de belasting van de dag."

- [ ] **Step 0:** Read Haddad et al. 2017 and, if quoted, Day et al. 2004 (overview checks 21 and 22); read Foster et al. 2001 for the scale's anchors, their reuse and the timing of the question.
- [ ] **Step 1: Write the failing tests:** `V19 keeps old sessions and refuses 11` (a V18 database with a session migrates with `session_rpe` NULL; inserting 11 fails the check); `setSessionRpe stores 0 to 10 and refuses 7.5`; `the export has session_rpe`; `sessionLoad is rating times minutes` (rating 6 over 52 min → 312); `no load without an end or above 6 hours`; `the summary asks for the rating and then shows the session load`; `holds at 360 dp with font scale 1.3`.
- [ ] **Step 2:** Run `npx vitest run packages/core/test/schemaVersion.test.ts packages/core/test/strength.test.ts` and `cd apps/mobile && npx jest __tests__/strength.test.ts __tests__/strengthScreens.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run`, `npm run typecheck` and `cd apps/mobile && npx tsc --noEmit && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `feat: ask for session-RPE after strength sessions and show the session load`.

### Task 7: "Based on" line, evidence section and README (after PR 1 is on master)

Rebase on master once PR 1 has merged, then do this task.

**Files:**
- Modify: `apps/mobile/src/data/terms.ts` (`sessionLoad` gains `algo: () => ALGO.sessionLoad`), `strength.en.json` / `strength.nl.json` (`basis.strength.session-rpe@1` "Haddad 2017; Day 2004"), `docs/evidence.md` (replace the "Strength" placeholder), `README.md` ("Strength training": 1 to 10 reps from the heaviest set, the deadlift label, the band's count as a suggestion, the movement-intensity drop, session-RPE and session load; level-C bullet "Session load")
- Test: `apps/mobile/__tests__/terms.test.ts`

**Section content** (`Study | Year | n | Type | Depth | Link | Used for`):

| Study | n | Type | Depth | Used for |
|---|---|---|---|---|
| Epley 1985 (as cited in the README) | — | Coaching chart | not read | The formula |
| Reynolds et al. 2006, DOI 10.1519/r-15304.1 | 70 adults | Validation study | abstract | At most 10 reps; low-rep sets predict best (check 19) |
| LeSuer et al. 1997, via PMC9465738 | 67 per notes | Validation study | snippet | Deadlift underestimated by 9–14 % (check 20) |
| PMC9612483 | 14 equations | Review | search summary | Equations spread −24 % to +27 % (context) |
| Morris et al. 2014 | 114 participants | Authors' validation | depth not recorded | Principal-axis peaks with a period check; ±1 rep in 93 % of sets |
| Soro et al. 2019, PMC6387025 | from record | Authors' validation | depth not recorded | 91 % within ±1 (context) |
| Oberhofer et al. 2021, PMC8471343 | from record | Independent small study | depth not recorded | Good for squat and deadlift, poor for bench: the count stays a suggestion |
| Achermann et al. 2023 | from record | Validation study | snippet | Wrist velocity needs device-specific processing |
| Pareja-Blanco et al. 2017 | from record | Trial | record | Velocity-loss evidence comes from linear transducers |
| Sánchez-Medina and González-Badillo 2011, DOI 10.1249/mss.0b013e318213f880 | from record | Validation study | abstract | Same |
| Wilk et al. 2021, PMC8310485 | — | Review | full text | Tempo effects "not conclusive": no tempo factor |
| Haddad et al. 2017, PMC5673663 | 36 studies | Systematic review | depth not recorded | Session-RPE valid and reliable (check 21) |
| Day et al. 2004, DOI 10.1519/r-13113.1 | from record | Validation study | abstract | Works for resistance training, ICC 0.88 (check 22) |
| Sweet et al. 2004, DOI 10.1519/14153.1 | from record | Validation study | abstract | Rates heavy low-rep work harder |

  Plus two sentences: the rep-period constants are own design until checked against Morris et al. 2014; the drop is an acceleration ratio, not bar speed, so no velocity thresholds apply.

- [ ] **Step 1: Write the failing test:** `the session load sheet says what it is based on`.
- [ ] **Step 2:** Run `cd apps/mobile && npx jest __tests__/terms.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement and write the docs.
- [ ] **Step 4:** Run `npm run lint` and `cd apps/mobile && npx jest`. Expect PASS.
- [ ] **Step 5:** Commit `docs: record the evidence behind the strength changes`.

---

## docs/evidence.md section added by this PR

"Strength" (Task 7).

## terms.ts and i18n

- New term `sessionLoad` (level C), inserted after `vo2max`; `PARITY.sessionLoad = 'C'`; `LABELS.sessionLoad = 'metric.sessionLoad'`.
- i18n in `strength.*.json`: the keys of Tasks 1, 5, 6 and `basis.strength.session-rpe@1`.

## No BLOCKED tasks

The rating question, the session-load row and the suggestion line use existing components on existing screens.

## Done when

- [ ] `npm run lint`, `npm run typecheck` and `npm test` pass from the repo root.
- [ ] `cd apps/mobile && npx tsc --noEmit && npx jest` passes.
- [ ] The migration number is the next free one on master at merge time, and `schemaVersion.test.ts` covers it.
- [ ] The summary asks for the rating and shows the session load at 360 dp with font scale 1.3 (demo build screenshot).
- [ ] One code review done; the PR body names the migration and says old sessions keep a NULL rating.
