# Navigation Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan. This plan is a roadmap of 15 PRs. Each PR's implementer first breaks their PR into test-first tasks (write the failing test, run it, implement, run it, commit), using the interfaces and tests named here. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild OpenHoop's navigation around Today · Sleep · + · Training · Health, so every metric has one page within two taps, without dropping any data.

**Architecture:**
- Expo Router routes move to the new structure (tabs, Readiness, Band, You, Week review, Find), and every old route becomes a redirect.
- One shared view state (selected day and range) feeds a common range bar on every destination. One detail sheet replaces the explain sheet.
- Screens are rebuilt from the approved canvas cards. The data layer gains a few series for night curves and band diagnostics.

**Tech Stack:** Expo SDK 58, Expo Router, React Native 0.88, TypeScript 6 strict, react-native-svg, jest-expo with Testing Library (mobile), vitest (packages).

**Spec:** `docs/superpowers/specs/2026-11-29-navigation-redesign-design.md`, with `2026-11-29-navigation-redesign-coverage.md` (the checklist every PR ticks). Design references: `D:\dev\OpenHoop-design-ref\ia-navigation\` (the `IA-*.dc.html` screens, the reused boards, the audit reports with file and line numbers).

## Global Constraints

- Branch from up-to-date `master`. Use `feature/<short-description>` (`docs/` for docs only). Never push to `master`. Use conventional commits.
- TypeScript strict: no `any`, no implicit `unknown`, no untyped variables.
- No code comments unless the logic is genuinely non-obvious.
- Every user-facing string in English and Dutch, in `apps/mobile/src/i18n/sections/*.{en,nl}.json` (or `i18n/en.json` / `nl.json` for shared keys). The i18n parity test must pass.
- Every new metric or term gets a `data/terms.ts` entry (English and Dutch). A missing value never shows a bare "No data": it opens the why sheet.
- Colours come only from `ui/theme.ts` tokens. Every changed screen holds at 360 dp width with font scale 1.3.
- Load is shown 0–100 through `lib/loadDisplay.ts` only (PR 1). No 0–21 value or "of 21" text may remain in the UI.
- Cards copy the approved canvas boards named in the spec. A new card needs a line in the PR saying nothing similar existed.
- Old routes redirect with their query string kept. Removing a route without a redirect fails review.
- No competitor names, legal risk notes or patent numbers in code, commits, PR text or docs.
- Every PR must pass, before it is opened:
  - root: `npm run lint`, `npm run typecheck`, `npm test`
  - in `apps/mobile`: `npx tsc --noEmit`, `npx jest`
  - CI also runs `npx expo export`.
- Each PR description lists the coverage-checklist rows it moves and how they were verified, including emulator screenshots for UI changes.
- End commit messages with the attribution line from the session instructions. End PR bodies with the Claude Code line.

## Review Focus

1. **Old links:** a notification, widget, deep link or saved `?day=` link to an old route must land on the new page for the same day and item. The test belongs to the PR that retires the route (each PR: `redirects.test.tsx` cases).
2. **Past days:** viewing a past day and switching tabs, opening a vital or the stress card, must keep that day. "Today" must roll over at local midnight. The test belongs to PR 5 (`viewRange.test.ts`: carry across tabs, midnight rollover, unknown day falls back to the latest day with data).
3. **No data yet:** demo data, no band paired, first nights (calibrating), and a day without a night must show the why sheet or a reason on every new screen, never a blank card or a crash. Tests in PRs 6–9, 13: each screen test renders with `days: []` and with one day only.
4. **Tight layouts:** the 360 dp / font 1.3 layout of the new header (avatar + title + search + battery chip), the five-segment range bar and long Dutch labels. Tests in PRs 4 and 5 render at width 360 with `fontScale: 1.3` and the Dutch locale and assert no `numberOfLines` truncation flag on titles. An emulator screenshot check also applies to every UI PR.
5. **Band and units variants:** a 5.0 band (ECG, blood pressure and rhythm rows still visible, with chips), imperial units (°F, lb) and the Load scale on every screen. Tests: PR 9 (MG and 5.0 Health snapshots), PR 2 (imperial everywhere a temperature or weight appears), PR 1 (no "21" in rendered Load text across Home, Training, widgets, notifications and reports).

---

## Order and parallel lanes

| Wave | PRs (parallel within a wave) | Needs |
|---|---|---|
| 1 | PR 1 Load 0–100 · PR 3 Weight as one value | master |
| 2 | PR 2 Naming and units · PR 4 Navigation shell | PR 1 merged (for PR 2) |
| 3 | PR 5 Range bar and view state | PR 4 |
| 4 | PR 6 Sleep · PR 10 Band · PR 11 You settings list | PR 5 (Sleep), PR 4 (Band, You) |
| 5 | PR 7 Readiness and Journal & impacts · PR 8 Training · PR 9 Health and vital pages | PR 5 |
| 6 | PR 12 Find · PR 13 Detail sheets · PR 14 Week review | PR 9 and PR 11 (Find), PR 6–9 (sheets), PR 5 (Week) |
| 7 | PR 15 Today and final coverage pass | all |

At most 3 implementers and 1 reviewer run at once. Each implementer works in its own git worktree. A PR merges when CI is green and the review comments are answered. Later PRs then rebase on `master`.

---

### PR 1: Load shown 0–100

**Branch:** `feature/load-0-100` · **Coverage:** data point 3 (Load) and every place in it; widgets; notification digest.

**Files:**
- Create: `apps/mobile/src/lib/loadDisplay.ts`, `apps/mobile/__tests__/loadDisplay.test.ts`
- Modify: every UI use of `LOAD_MAX`, `LOAD_SCALE_MAX`, `periodReport.LOAD_MAX` and `max={21}`. Find them with `rg -n "LOAD_MAX|LOAD_SCALE_MAX|max=\{21\}|of 21|/21" apps/mobile/src`, covering Hero, cards, load screens, trends, week, reports, widgets, notification text, share card and strength live. Also every i18n string that says "of 21", "0 to 21" or a load threshold.

**Interfaces (produces):**
- `export const LOAD_DISPLAY_MAX = 100;`
- `export function toDisplayLoad(load: number): number` returns `Math.round(load * 100 / 21)`, clamped to 0–100.
- `export function formatLoad(load: number | null, language: Language): string` returns a whole number, or `'–'` for null.
- `export function displayLoadRange(low: number, high: number): { low: number; high: number }`
- `export function displayLoadThreshold(threshold: number): number` (e.g. 7 becomes 33).

The model and storage keep 0–21: `packages/analytics` and `data/loadDerived.ts` logic are unchanged except their display callers.

**Tests:**
- `loadDisplay.test.ts`:
  - `toDisplayLoad(21) === 100`, `toDisplayLoad(7) === 33`, `toDisplayLoad(10.5) === 50`, `toDisplayLoad(0) === 0`, `toDisplayLoad(25) === 100`
  - `formatLoad(null) === '–'`
  - `displayLoadThreshold(7) === 33`
- Screen tests (Home hero, `/load`, load trends, weekly and monthly report, widget snapshot, digest notification text): assert the rendered Load text is the 0–100 value and that no "of 21" or "/21" appears (Review Focus 5).

**Done when:**
- The emulator shows Load 0–100 on Home, Load, Load target, trends, reports and widgets.
- The legal-review memory note "Load-off-0-21 still owed" can be closed.

---

### PR 2: One name and one unit per thing

**Branch:** `feature/consistent-names-units` · **Needs:** PR 1 merged. **Coverage:** the naming notes in checklist section 1, and the units rows (skin temperature, weight).

**Files:**
- Modify: `apps/mobile/src/data/terms.ts`
  - add `name` and `shortName` translation keys per term, if not present
  - the terms names in `apps/mobile/src/i18n/sections/explain.{en,nl}.json`
- Modify the label keys on Vitals, the metric list, Readiness rows, widgets, the report and Sleep tiles, so each term uses its `name` or `shortName`.
- Modify the units:
  - `ui/daily/metrics.ts` and `cards.tsx` (skin temperature tile)
  - `data/healthDerived.ts` (metric-list temperature and weight)
  - `app/health/pregnancy.tsx` (temperature trends)
  - all of these through `lib/units.ts`

**Interfaces (produces):**
- `export function termName(id: TermId, t: TFunction, short?: boolean): string` in `data/terms.ts`.
- Canonical long names, in English and Dutch:
  - Resting heart rate
  - Respiratory rate
  - Blood oxygen
  - Skin temperature
  - Skin temperature change
  - Time asleep
  - Sleep need
  - Load target
  - Week review
  - Heart rate
- Short names:
  - HRV
  - Resting HR
  - Resp. rate
  - SpO₂
  - Skin temp
  - Skin temp change
- "Breathing" is kept only for the breathing exercise.

**Tests:**
- `terms.test.ts`: every term has `name` and `shortName` in both languages.
- `units.test.tsx`: with `units: 'imperial'`, the Home skin-temperature tile, the metric list, pregnancy trends and Body show °F and lb (Review Focus 5).
- Snapshot of the label set per screen: no screen uses a label outside the term's two names.

---

### PR 3: Weight as one value

**Branch:** `feature/weight-single-source` · **Coverage:** data point "Weight", and settings rows 59–60.

**Files:**
- Modify: `apps/mobile/src/data/bodyComposition.ts`, `data/controller.ts` (startup migration), `data/userData.ts` (weight read path), `app/profile/edit.tsx`, `app/profile/index.tsx`, `app/onboarding/body.tsx`, `data/healthDerived.ts` (metric list), and the Calories, body-age and VO₂ max inputs that read `userData.weightKg`.
- Test: `apps/mobile/__tests__/weightSource.test.ts`

**Interfaces (produces):**
- `export function currentWeightKg(measurements: readonly BodyMeasurement[], profileWeightKg: number | null): number | null` returns the latest entry's weight, else the profile value.
- `export async function seedBodyLogFromProfile(app: AppStore): Promise<boolean>`:
  - adds one entry with source `'manual'`, dated today, when the log has no entry and the profile weight is set
  - runs once, flagged in settings key `weightSeeded`
  - never deletes anything
- Saving weight in Edit profile or onboarding writes a body-log entry dated today.

**Tests:**
- `seedBodyLogFromProfile` adds exactly one entry when the log is empty, none when entries exist, and none on a second run.
- `currentWeightKg` prefers the newest entry.
- The Edit profile weight save creates an entry.
- The Profile, Body and Calories inputs show the same number.

---

### PR 4: Navigation shell

**Branch:** `feature/navigation-shell` · **Coverage:** checklist section 3 rows for `/`, the More and Community tabs, `/profile`, `/settings/device` (entry only), the notification targets, and the orphans (evening review, widgets, rhythm alerts).

**Files:**
- Modify: `app/(tabs)/_layout.tsx` (tabs `index`, `sleep`, `training`, `health`), `ui/TabBar.tsx` (items Today, Sleep, +, Training, Health with icons home, moon, bolt, heart; Coach button unchanged).
- Create:
  - `app/(tabs)/sleep.tsx`: re-exports today's Sleep screen, moved from `app/sleep/index.tsx`, which is deleted
  - `app/(tabs)/training.tsx`: re-exports today's Load screen, moved from `app/load/index.tsx`
  - `app/load/index.tsx`: redirect to `/training`
  - `app/readiness/index.tsx`: moved from `app/recovery/index.tsx`, which becomes a redirect
  - `app/you/index.tsx`, `app/band/index.tsx`
- `app/you/index.tsx` holds today's More content (profile row, tools, settings, about) as the starting point for PR 11.
- `app/band/index.tsx` holds today's Device content as the starting point for PR 10.
- Create: `ui/AppHeader.tsx`:
  - `AppHeader({ title, back?: boolean, search?: boolean, right?: ReactNode })`
  - the avatar opens `/you`, the battery chip opens `/band`, search opens `/find` (the `/find` route is a redirect to `/health/metrics` until PR 12)
- Create: `lib/notificationTargets.ts`, with `targetOf(kind: AlertKind): Href` per the spec table. Use it in `app/home/notifications.tsx`, and in `app/_layout.tsx` for phone-notification taps that carry a `kind`.
- Delete: `app/(tabs)/community.tsx` and `app/(tabs)/more.tsx`. Add redirects `/community` → `/you` and `/more` → `/you`.
- Move Community's share rows: "Share activity" onto `app/activity/details.tsx`, already present (keep); "Share report" stays on the weekly report.
- Link the orphans:
  - `/home/widgets` from You › Today and widgets
  - `/home/evening-review` from the Home brief card after 18:00, interim until PR 15
  - `/health/irregular-rhythm` from the Health tab Heart rows
- Modify: `ui/daily/HomeHeader.tsx`: the battery chip becomes a pressable link to `/band`.

**Interfaces (produces):**
- `AppHeader` as above.
- `targetOf(kind: AlertKind): Href`.
- `export function Redirect` usage pattern: `app/<old>.tsx` renders `<Redirect href={{ pathname: newPath, params }} />`, keeping params.

**Tests:**
- `navigationShell.test.tsx`:
  - the tab bar shows exactly Today, Sleep, +, Training, Health, plus the Coach button
  - the avatar and battery chip open `/you` and `/band`
- `notificationTargets.test.ts`: each kind maps per the spec table.
- `redirects.test.tsx`: each retired route redirects with params (`/load?day=2026-11-28` → `/training?day=2026-11-28`, `/recovery?day=…` → `/readiness?day=…`, `/more`, `/community`) (Review Focus 1).
- Header layout at width 360, `fontScale` 1.3 and the Dutch locale: the title is not truncated (Review Focus 4).
- Update every existing test that taps the More or Community tabs.

---

### PR 5: Range bar and shared view state

**Branch:** `feature/range-bar` · **Needs:** PR 4. **Coverage:** the "range" concept for all destinations; the past-day bugs (Vitals and Stress cards on `/day/[day]`, the metric chart's end day).

**Files:**
- Create:
  - `data/viewRange.ts`: types and pure functions
  - `data/ViewRangeProvider.tsx`: context, mounted in `app/_layout.tsx`
  - `ui/range/RangeBar.tsx`: a segmented control plus a date stepper; the stepper opens `/home/date-picker`
- Modify:
  - `ui/daily/cards.tsx`: the Vitals and Stress cards pass `?day=`
  - `app/recovery/metric/[metric].tsx`: the chart ends at the selected day
  - `app/day/[day].tsx`: sets the view day

**Interfaces (produces):**
- `export type RangeKey = 'day' | 'week' | 'month' | '6m' | 'year';`
- `export interface RangeWindow { from: string; to: string; days: number }`
- `export function rangeWindow(day: string, range: RangeKey): RangeWindow`:
  - Day: that day
  - Week: the Monday–Sunday week containing `day`
  - Month: the calendar month
  - 6M: the 6 calendar months ending with `day`'s month
  - Year: 12 months
- `export function stepDay(day: string, range: RangeKey, direction: -1 | 1): string`
- `export function useViewRange(): { day: string; range: RangeKey; isToday: boolean; window: RangeWindow; setDay(day: string): void; setRange(range: RangeKey): void }`:
  - the day defaults to the latest day with data
  - a `?day=` param sets it
  - it survives tab switches
  - it resets to the new today at local midnight
- `RangeBar({ ranges?: readonly RangeKey[] })`: the default is all five.

**Tests:**
- `viewRange.test.ts`:
  - window math for each range, including month ends and leap years
  - `stepDay` per range
  - the day carries across a tab switch
  - midnight rollover
  - an unknown `?day=` falls back to the latest day with data (Review Focus 2)
- `rangeBar.test.tsx`:
  - five segments render at width 360, font 1.3, Dutch (Review Focus 4)
  - the stepper is disabled beyond the latest day
- `pastDay.test.tsx`: on `/day/2026-11-27`, the Vitals and Stress cards open with `day=2026-11-27`; the metric chart ends on 27 Nov.

---

### PR 6: Sleep tab

**Branch:** `feature/sleep-tab` · **Needs:** PR 5. **Coverage:** every Sleep row in checklist section 1, and the screen rows `/sleep`, `/sleep/last-night`, `/sleep/trends`, `/sleep/planner`, `/sleep/alarm`, `/sleep/jet-lag`.

**Files:**
- Rewrite: `app/(tabs)/sleep.tsx`, rendering the Day view or the Range view from `useViewRange()`.
- Create:
  - `ui/sleep/SleepDayView.tsx`: the 11 cards in the spec's "Sleep Day" order; reuse `SleepTimeline`, `Hypnogram`, `TimeInStage`, `RegularityCard`, `NeedBar` and the contributor rows
  - `ui/sleep/SleepRangeView.tsx`: today's `/sleep/trends` content, driven by `window`
  - `ui/sleep/NightHeartRateCard.tsx`: a scale, the evening-awake and sleeping-average lines, the lowest point and its time, a stage strip, and a lowest · average · highest · dip row
  - `app/sleep/tonight.tsx`: the planner, alarm and jet-lag sections, from today's three screens
- Redirects: `/sleep/last-night`, `/sleep/trends`, `/sleep/planner`, `/sleep/alarm`, `/sleep/jet-lag`, keeping params; `minutes` goes to the alarm section.

**Interfaces (consumes):** `useViewRange`, `RangeBar`, `AppHeader`. **Produces:** `NightHeartRateCard({ day: DayRecord })`, reused by PR 13's sheets.

**Tests:**
- `sleepTab.test.tsx`:
  - the Day view renders every card and data point listed for Sleep in the coverage checklist (one assertion per row's testID)
  - the Week view renders the trends charts
  - with `days: []` and with one day only, each card shows its reason (Review Focus 3)
- `tonight.test.tsx`: the planner, alarm and jet-lag sections render; `/sleep/alarm?minutes=405` lands on the alarm section with that time.

---

### PR 7: Readiness and Journal & impacts

**Branch:** `feature/readiness-page` · **Needs:** PR 5. **Coverage:** the Readiness rows; screen rows `/recovery`, `/recovery/trends`, `/recovery/impacts`, `/journal/*`.

**Files:**
- Rewrite: `app/readiness/index.tsx`, with the Day view following `D1`/`D9`/`D10` per the spec, and Week to Year showing today's trends content.
- Rewrite: `app/journal/index.tsx`, with segments Log · Impacts · History:
  - Impacts merges `recovery/impacts` and `journal/insights`
  - History is `journal/trends`
  - log, customize and notes keep their routes
- Redirects: `/recovery/impacts` → `/journal?tab=impacts`, `/journal/insights` → `/journal?tab=impacts`, `/journal/trends` → `/journal?tab=history`.

**Tests:**
- `readinessPage.test.tsx`:
  - the Day cards render
  - the unusual-night card shows only on a flagged night
  - Week renders the bars and lines
  - empty and one-day cases show a reason
- `journalImpacts.test.tsx`: both impact sources appear in one ranked list, plus the "load and sleep the day before" cards.

---

### PR 8: Training tab

**Branch:** `feature/training-tab` · **Needs:** PR 5. **Coverage:** the Training and Strength rows; the never-shown rows for the calorie split, the max heart rate used, load dose and valid minutes, and workout trigger; screen rows `/load*`, `/steps`.

**Files:**
- Rewrite: `app/(tabs)/training.tsx`:
  - Day follows `E1` (the ring with its target arc, the ready card with Buzz at target and the usual-load row, activities including strength sessions, zones, steps and calories) plus `G21` (min, max, average), heart-rate recovery, load trend, Load last 14 days and Strength
  - Week is today's `/load/week`; Month and longer are today's `/load/trends`
- Create:
  - `app/training/target.tsx`: moved from `/load/target`, plus a "How today was counted" section (max heart rate used, load dose, valid minutes)
  - `app/training/steps.tsx`: moved from `/steps`, plus a steps-goal row
  - `app/training/calories.tsx`: new, with the estimate, the resting and active split and active time
  - `app/training/recovery.tsx`: the heart-rate recovery card and its history
- Modify: `app/activity/details.tsx` to show why a workout was detected (`workout.trigger`). Add strength sessions to the activity list (`data/activities.ts`).
- Redirects: `/load`, `/load/target`, `/load/trends`, `/load/week`, `/steps`.

**Tests:**
- `trainingTab.test.tsx`:
  - the Day cards render
  - a strength session appears in the activity list
  - Week shows the week blocks
  - Month shows the trends lines
  - empty-data reasons
- `calories.test.tsx`: the split values match `caloriesForDay`.
- `loadTarget.test.tsx`: the counted section shows `loadMaxHr`, `loadDose` and `loadValidMinutes`.

---

### PR 9: Health tab and vital pages

**Branch:** `feature/health-vitals` · **Needs:** PR 5. **Coverage:** the Vitals, Heart, Stress, Fitness, Body, Labs and Cycle rows; the never-shown rows for the HRV night curve, skin-temperature and movement curves, awake heart rate and beat intervals; screen rows `/health`, `/health/vitals`, `/recovery/metric/*`, `/health/irregular-rhythm`.

**Files:**
- Rewrite: `app/(tabs)/health.tsx` per the spec sections (search field to `/find`, range bar defaulting to Month).
- Create:
  - `app/health/vital/[vital].tsx`: from `app/recovery/metric/[metric].tsx`, plus the range bar, a Day night curve, related summaries, and a Method and raw data section
  - `ui/health/MethodRawSection.tsx`: calculation in use with a link to `/settings/calculation?metric=`, coverage, beats set aside, and an export button for the night's CSV
- Analytics, in `packages/analytics/src/hrv.ts`: `export function rmssdSeries(samples: readonly Sample[], windowS: number): { t: number; rmssd: number }[]` (5-minute windows), using the existing per-window filter. Tests: `packages/analytics/test/hrvSeries.test.ts`.
- Data, in `data/controller.ts` and `AppData`:
  - `hrvSeries(fromS: number, toS: number): Promise<{ t: number; ms: number }[]>`
  - `skinTempSeries(fromS, toS): Promise<{ t: number; c: number }[]>`
  - `motionSeries(fromS, toS): Promise<{ t: number; g: number }[]>`
  - `beatIntervalsCsv(fromS, toS): Promise<string>`
  - all built on `samplesBetween`
- `app/health/heart-rate.tsx`: add the movement trace and the average awake heart rate.
- `app/health/body-age.tsx`: the pillar overview, pillar details and contributor details open as sheets on this page, instead of the separate `/health/pillar` screen. `/health/pillar?id=` and `?contributor=` redirect to `/health/body-age?sheet=…`. Body age gains the pillar list as a section.
- Redirects: `/recovery/metric/hrv|rhr|resp|spo2|temp` → `/health/vital/hrv|resting-heart-rate|respiratory-rate|blood-oxygen|skin-temperature`, and `/health/vitals` → `/health`.

**Tests:**
- `rmssdSeries` on a fixture night returns windows whose median equals the nightly `hrv` value within 1 ms.
- `healthTab.test.tsx`: renders MG and 5.0 variants (ECG, blood pressure and rhythm rows with the right chips) (Review Focus 5).
- `vitalPage.test.tsx`:
  - each vital renders Day with a night curve and Month with a line
  - Method shows the calculation in use
  - the CSV export produces rows
  - empty-data reasons

---

### PR 10: Band page, raw data and diagnostics

**Branch:** `feature/band-page` · **Needs:** PR 4. **Coverage:** the Band and Raw data rows; the never-shown rows for band events, wear-detection details, console log, sync diagnostics, decoded unused fields and signal strength; screen rows `/settings/device`, `/settings/band-config`, `/settings/battery-pack`, `/settings/safety-lock`, `/settings/developer`, `/settings/selftest`, `/settings/states`.

**Files:**
- Rewrite: `app/band/index.tsx` per the spec: the verdict line, one status list (each item once), actions, recent band events, pair, and unpair with the `Not built` chip (sheet).
- Create:
  - `app/band/battery-pack.tsx`, `app/band/configuration.tsx`: moved
  - `app/band/raw.tsx`: streams, history samples, packets, recordings, decoded-unused list
  - `app/band/diagnostics.tsx`: versions, current state, restarts, sync diagnostics, console log, self-test, system states
- Data, in `data/controller.ts` and `AppData`:
  - `bandEvents(limit: number): Promise<BandEventView[]>`, where `BandEventView = { t: number; kind: 'wear' | 'charger' | 'reboot' | 'boot' | 'sync' | 'other'; text: TranslationKey; params?: TranslationParams }`
  - `consoleLines(limit: number): Promise<{ t: number; text: string }[]>`
  - `syncDiagnostics(): Promise<{ unknownFrames: number | null; clockOffsetS: number | null; readPage: number | null; writePage: number | null; trimPage: number | null }>`
  - `lastSignal(): { rssi: number; at: number } | null`, stored at pairing and reconnect
- Redirects: all the Device and Developer routes above, to their Band equivalents.

**Tests:**
- `bandPage.test.tsx`:
  - each status item appears once
  - events render newest first
  - unpair shows `Not built`
  - battery health shows "The band does not report this"
- `bandRaw.test.tsx`: the streams switches call `rawStreams.start` and `rawStreams.stop`; the decoded-unused list renders.
- `bandDiagnostics.test.tsx`: the console log and sync diagnostics render, with an empty state.

---

### PR 11: You and the settings list

**Branch:** `feature/you-settings` · **Needs:** PR 4. **Coverage:** checklist section 4 (all 78 settings), and screen rows `/more`, `/profile*`, `/settings/app`, `/settings/privacy`, `/settings/integrations`, `/settings/connect-provider`, `/settings/accuracy`, `/settings/import`, `/settings/donate-data`, `/settings/about`, `/settings/support`, `/home/widgets`, `/home/customize`.

**Files:**
- Create:
  - `ui/settings/settingsIndex.ts`: the descriptors
  - `ui/settings/SettingRowView.tsx`
  - `app/you/index.tsx`: rewrite; profile card, search field, sections
  - `app/you/edit.tsx`, `app/you/achievements.tsx`: moved
  - `app/you/accuracy.tsx`: the accuracy report plus a calculation-per-metric list
  - `app/you/data.tsx`: import, export and donate
- New settings rows:
  - location permission (`expo-location` status and request)
  - official-app mode (from onboarding)
  - a Teams row with the `Not built` chip
  - a Strava setup row
- Merge the duplicates: one data-source control, one memory switch, one check-in control (the coach proactivity setting drives the notification switch), one export entry.

**Interfaces (produces):**
- `export type SettingSection = 'general' | 'notifications' | 'today' | 'profile' | 'privacy' | 'connections' | 'accuracy' | 'coach' | 'about';`
- `export interface SettingDescriptor { id: string; section: SettingSection; label: TranslationKey; sub?: TranslationKey; keywords: readonly TranslationKey[]; control: 'toggle' | 'segmented' | 'link' | 'button' | 'value'; href?: Href; chip?: 'notBuilt' | 'notAvailable' }`
- `export const SETTINGS: readonly SettingDescriptor[]`
- `export function searchSettings(query: string, t: TFunction): SettingDescriptor[]`

**Tests:**
- `settingsIndex.test.ts`: every checklist section-4 setting id is present (a fixed list of 78 ids in the test).
- `you.test.tsx`:
  - search "units" shows only Units
  - toggles change state in place
  - Teams and Apple Health show `Not built`
- Redirect tests for every retired settings route.

---

### PR 12: Find a metric or setting

**Branch:** `feature/find` · **Needs:** PR 9, PR 11. **Coverage:** data point "metric list"; screen row `/health/metrics`.

**Files:**
- Create: `data/searchIndex.ts`, `app/find.tsx`. Replace the `/find` interim redirect. Turn `/health/metrics` into a redirect to `/find`.

**Interfaces (produces):**
- `export interface SearchEntry { kind: 'metric' | 'setting' | 'term' | 'page'; label: string; sub?: string; href: Href; keywords: string[] }`
- `export function buildSearchIndex(input: { t: TFunction; language: Language }): SearchEntry[]`, which indexes:
  - every vital and health page
  - Sleep, Training and Readiness metrics, including stages, zones, calories, heart-rate recovery and strength
  - `SETTINGS`
  - `TERMS`
- `export function search(index: SearchEntry[], query: string): SearchEntry[]`

**Tests:**
- `searchIndex.test.ts`:
  - "blood oxygen", "SpO2" and "zuurstof" (Dutch) find the blood oxygen page
  - "units" finds the setting
  - every checklist data point with a page has an entry

---

### PR 13: Detail sheets (tap for more)

**Branch:** `feature/detail-sheets` · **Needs:** PRs 6–9. **Coverage:** goal 6 of the spec, on every summary number.

**Files:**
- Modify: `ui/explain/AboutSheet.tsx`, which becomes `DetailSheet` (keep the export name `AboutSheet` as an alias), and `ui/explain/ExplainProvider.tsx`, with `explain.detail(target, { day })`.
- Create: `data/detailSheet.ts`.
- Wire: `MetricTile`, `StatRow`, contributor rows, time-in-stage rows, zone rows, the 2×2 sleep cards and Training tiles all open the sheet. Stages and zones get dedicated sections (when it happened; where the minutes came from).

**Interfaces (produces):**
- `export interface DetailContent { value: string | null; caption?: string; typical?: { low: string; high: string; inRange: boolean | null }; last7: { label: string; value: number | null }[]; whatItIs: TranslationKey; level: ParityLevel | null; href: Href | null; extra?: 'stageTiming' | 'zoneSources' | 'wakeTimes' }`
- `export function detailFor(term: TermId, days: readonly DayRecord[], index: number): DetailContent`

**Tests:**
- `detailSheet.test.ts`:
  - each term returns last7 of length 7 (null where missing)
  - the typical range comes from the same baseline as the page
- `detailSheetScreen.test.tsx`:
  - tapping Deep in Time in stage opens the stage timing section
  - tapping a name opens at "What it is"
  - a missing value still opens the why sheet

---

### PR 14: Week review

**Branch:** `feature/week-review` · **Needs:** PR 5. **Coverage:** the Weekly plan and Weekly/Monthly report rows; screen rows `/plan`, `/plan/setup`, `/plan/weekly-report`, `/plan/monthly-report`.

**Files:**
- Create: `app/week/index.tsx` (range bar limited to `['week', 'month']`):
  - Week shows the plan goals, then the weekly report
  - Month shows the monthly report
  - both keep sharing
- Create: `app/week/setup.tsx` (moved).
- Redirects for all four plan routes. The Today "This week" card and the goal notification open `/week`.

**Tests:**
- `weekReview.test.tsx`:
  - Week shows the goals and report cards
  - Month shows the five pages
  - share opens the sheet
  - no plan shows the set-up prompt

---

### PR 15: Today and the final coverage pass

**Branch:** `feature/today-and-coverage` · **Needs:** all. **Coverage:** the Today and Readiness-brief rows; the never-shown rows not yet placed; the whole checklist.

**Files:**
- Modify:
  - `ui/daily/Hero.tsx`: the rings open `/sleep`, `/readiness` and `/training`
  - `ui/daily/cards.tsx`: tiles open the vital pages and `/training/steps`; Worn opens `/band`; the brief slot shows the evening review after 18:00
  - `ui/daily/HomeBody.tsx`
- Create: `app/brief.tsx` (morning, and evening after 18:00, with plan items linking out). Redirect `/home/morning-brief` and `/home/evening-review`.
- Remove dead code left by the moves: `PlannedScreen`, `FeaturePage` and unused i18n keys such as `home.action.planner` and `tabs.*` (legacy). Run the i18n unused-key check.
- Create: `apps/mobile/__tests__/coverage.test.tsx`. For each checklist row with a page, render its new route with demo data and assert its testID is present. Assert each old route redirects.
- Docs: tick every row in `2026-11-29-navigation-redesign-coverage.md` with its PR number.

**Tests:**
- `coverage.test.tsx` as above.
- `brief.test.tsx`: before 18:00 shows morning, after shows evening; plan items link to Sleep, Training and Journal.

**Done when:**
- Every checklist row is ticked and reachable in the stated taps.
- An emulator walk of the main flows at 360 dp / font 1.3 has screenshots attached to the PR.
