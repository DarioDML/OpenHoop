# Navigation redesign: design

**Status:** approved by the owner on 29 November 2026, after review of the audit page and the canvas page "IA · New navigation".
**Coverage checklist:** `2026-11-29-navigation-redesign-coverage.md` (every data point, screen and setting, old place to new place).
**Design references:** the canvas page "IA · New navigation" on the project canvas, exported to `D:\dev\OpenHoop-design-ref\ia-navigation\` (outside the repo because the canvas is private). It holds the `IA-*.dc.html` screens, the approved boards they reuse (`C1`, `C2`, `C11`, `D1`, `D9`, `D10`, `E1`, `G21`) and the four audit reports with file and line references.

## Why

Data is scattered over about 110 screens. Sleep, Readiness and Load have no tab and open only from rings on Home. Settings sit up to four taps deep under More, and raw sensor data sits four taps and a switch deep. The same metric appears in up to 21 places under different names and units. Three screens have no way in, and 13 kinds of collected or computed data are never shown. People can't predict where a metric lives.

## Goals

1. Navigation follows the questions people open the app with: what matters today, how did I sleep, how recovered am I, how hard did I train, how is my health trending, is my band OK.
2. Every metric is within two taps of Today. The only exception is one record picked out of a list (one lab marker, one ECG recording, one strength exercise), which is a third tap; its latest value shows at two taps.
3. Each metric has one page with a fixed parent. Every other appearance is a summary that opens that page.
4. Every page follows the same pattern: summary, then detail, then history (a longer range on the same page), then method and raw data at the bottom.
5. One shared time-range switcher: Day · Week · Month · 6M · Year, with a date stepper. It replaces the separate trends, past-day and report screens. The chosen day and range carry across tabs and into detail pages.
6. Tap for more: every number, ring, bar, zone or stage on a summary opens one detail sheet. The sheet shows the value in more depth, your typical range, the last 7 days or nights, what it is and how it is measured (with its data level), and a link to the full page. It is the same sheet as today's explain-in-place sheet; tapping the name opens it at "What it is". A missing value still opens the "why is there no number" sheet.
7. Settings are one flat, searchable list on You. A switch changes in place; only multi-step flows (Strava setup, import, calculation choice, donation) open a screen.
8. MG-only, unavailable and not-built features stay where they belong, with a chip in place: `MG only`, `Not available`, `Not built`, `The band does not report this`.
9. No data point is lost. The redesign moves data and never drops it: a Day view keeps everything the screens it replaces showed for that day.
10. The 13 kinds of data that were collected or computed but never shown get a place (coverage checklist, section 2).

## Non-goals

- New health metrics or new algorithms. The exception is per-window series the night curves need: 5-minute HRV values while asleep, the skin-temperature curve and the movement curve, all from samples already stored.
- Changing the Readiness cut-offs (34 and 67) or the sleep-need model.
- Blood-pressure values from the band, ECG verdicts, accounts or a community.
- A visual restyle. Cards reuse the approved designs on the canvas (see "Reuse rule").

## Anti-goals (failure even if it works)

- A replacement screen that shows less than the screens it replaces.
- A home-made card where an approved card already exists on the canvas or in the app.
- A broken deep link, notification tap, widget tap or saved link to an old route.
- A layout that clips or overflows at 360 dp with font scale 1.3, the owner's phone.
- A bare "No data" with no reason.
- Anything that moves the app closer to another wearable app's look, such as the old palette or a 0–21 scale in the interface.

## Decisions taken by the owner (29 November 2026)

| Topic | Decision |
|---|---|
| Bottom bar | Today · Sleep · **+** · Training · Health, with the round Coach button beside it. The + stays in the middle of the bar. |
| Readiness | No tab. It opens from its ring on Today (1 tap). Readiness rows elsewhere open it too. |
| Community | Tab removed. "Share activity" moves to the activity page and "Share report" to Week review. "Teams · Not built" becomes a row under You › Connections. |
| More | Tab removed. The avatar in every header opens You; the battery chip opens Band. |
| Load scale | Shown 0–100 everywhere. A linear, display-only remap: `shown = round(load × 100 / 21)`. The model and storage stay 0–21, so sleep need and load targets are unchanged. Thresholds shown to people scale the same way (a load day of 7+ becomes 33+). |
| Weight | The body log becomes the only weight. Once, if the log has no entry, the current profile weight is added as one entry dated that day. From then on the profile shows the latest log entry. Nothing is deleted. |
| Visual style | Reuse the approved canvas boards. The app's own palette (PR #136, merged) replaces the old palette shown on the canvas Foundations board. |

## Approaches considered

1. **Five tabs including Readiness, with + in the header.** One tab per score. Rejected by the owner: the + is used a lot, and Readiness is already one tap away through its ring.
2. **Today · Sleep · + · Training · Health; Readiness through its ring. Chosen.** It keeps the + and gives the two scores with the most sub-pages (Sleep and Load) a tab of their own.
3. **Keep the current four tabs and only fix links.** Rejected: it keeps the nesting under More and the scattered metric pages.

For history, separate trends screens per area (today) were rejected in favour of one range switcher on the same page. For explanations, two sheets (explain and detail) were rejected in favour of one sheet.

## Structure

### On every screen

- **Bottom bar** (tab roots only): Today, Sleep, + (opens the existing quick-add sheet), Training, Health. The Coach button sits beside it.
- **Header**: the avatar (left) opens You. The battery chip (right: percent, battery glyph, connection dot) opens Band. On Sleep, Training and Health a search icon opens Find; on Today the bell opens Notifications and a "Find a metric" link sits in the dashboard section. Pushed pages show a back arrow instead of the avatar.
- **Range switcher**: Day · Week · Month · 6M · Year plus a date stepper, on Sleep, Readiness, Training, Health and every metric page. Windows that are part of a formula (30-day baseline, 28-night comparison, 7-day HRV average) stay fixed and say so on their card.

### Destinations and routes

| Destination | Route | Opens from | Contents |
|---|---|---|---|
| Today | `/` (tab) | bar | Rings (Sleep, Readiness, Load 0–100), band notice when something is wrong, brief (morning; evening review after 18:00), vitals and stress, coach pill with check-in chip, live heart rate, My day, This week, Tonight, dashboard tiles, Customize. Date stepper only. |
| Sleep | `/sleep` (tab) | bar, Sleep ring | Day: the merged Sleep + Last night content (see "Sleep Day"). Week to Year: the old Sleep trends content. |
| Need & debt | `/sleep/need` | Sleep | As today. |
| Tonight | `/sleep/tonight` | Sleep, Today | Planner, haptic alarm, wind-down and jet-lag trip as sections of one page. |
| Edit sleep | `/sleep/edit` | Sleep, + | As today. |
| Readiness | `/readiness` | Readiness ring, readiness rows | Day: score, verdict, Load target card, contributors, HRV 7-day card, unusual night (only on a flagged night), what counts, last 7 days, method. Week to Year: the old Readiness trends content. |
| Journal & impacts | `/journal` | Readiness, + | Segments Log · Impacts · History. Impacts merges "What affects readiness" and "Behaviour insights". History is the old Behaviour trends. |
| Training | `/training` (tab) | bar, Load ring | Day: the old Load content. Week: the old Weekly overview. Month to Year: the old Load trends. Strength sessions appear in the activity list. |
| Load target | `/training/target` | Training, Readiness | As the old `/load/target`. |
| Steps | `/training/steps` | Training, Today tile | As the old `/steps`, plus a steps-goal row that edits the goal in place. |
| Calories | `/training/calories` | Training | Estimate, with the resting and active split and active time (computed today but never shown). |
| Heart-rate recovery | `/training/recovery` | Training, activity | The heart-rate recovery card and its history. |
| Strength | `/strength` and its sub-routes | Training | As today. |
| Activity | `/activity/*` | Training, Today | As today. Share lives here. |
| Health | `/health` (tab) | bar | Search field on top, range switcher (opens on Month). Sections: Vitals (five rows), Heart (heart rate, ECG, blood pressure as a cuff log, rhythm alerts `Not available`), Stress (stress, breathing), Fitness & longevity (VO₂ max, body age & healthspan), Body, labs and cycle, Health report. |
| Vital page | `/health/vital/[vital]` with `hrv`, `resting-heart-rate`, `respiratory-rate`, `blood-oxygen`, `skin-temperature` | Health, Today tiles, Readiness and Sleep rows | Value and status, range switcher (Day shows the night curve), baseline and range, related summaries, what it means, method and raw data (calculation in use with a link to change it, coverage, beats set aside, export). |
| Other health pages | `/health/*` as today | Health | Same pages. The pillar and contributor details open as sheets on Body age. |
| Find | `/find` | header search, Health search field, Today | Searches every metric, every setting and every glossary term. |
| Band | `/band` | battery chip | Verdict line, status (connection, battery, charging, last sync, waiting pages, wear, history lock, firmware, restarts, battery health `The band does not report this`), actions (sync, find, buzz, heart-rate broadcast, high-rate motion, wear location), recent band events, pair, unpair `Not built`. |
| Band sub-pages | `/band/battery-pack`, `/band/configuration`, `/band/raw`, `/band/diagnostics` | Band | Raw data: live streams, the last night's history samples (movement, skin temperature, beat intervals), packet log, saved recordings, decoded fields not used yet. Diagnostics: algorithm and data-format versions, current state, restarts, sync diagnostics, console log, phone self-test, system states. |
| You | `/you` | avatar | Profile card (name, level, streaks, lifetime, body age), then the settings list: General, Notifications, Today & widgets, Profile, Privacy & data, Connections, Accuracy & methods, Coach, About. A search field on top filters every row. |
| You sub-pages | `/you/edit`, `/you/achievements`, `/you/accuracy`, `/you/data` | You | Edit profile; achievements; accuracy report plus calculation per metric; import, export and donate in one place. |
| Week review | `/week` | Today's This week card, notifications | Week: plan goals, then the weekly report. Month: the monthly report. Edit opens `/week/setup`. |
| Brief | `/brief` | Today | Morning brief; after 18:00 the evening review. Plan items link to Sleep, Training and Journal. |
| Notifications | `/notifications` | bell | As today, but each row opens the screen it is about. |
| Coach | `/coach/*` | Coach button | As today. Its settings are also listed under You › Coach. |

Every old route stays as a redirect to its new place, keeping its query (`?day=`, `?id=`, …): the old Home and More tabs, `/recovery*`, `/load*`, `/steps`, `/plan*`, `/sleep/last-night`, `/sleep/trends`, `/sleep/planner`, `/sleep/alarm`, `/sleep/jet-lag`, `/health/metrics`, `/health/vitals`, `/home/*`, `/profile*`, `/settings/device`, `/settings/band-config`, `/settings/battery-pack`, `/settings/developer`, `/settings/selftest`, `/settings/states`, `/settings/app`, `/settings/privacy`, `/settings/integrations`, `/settings/accuracy`, `/settings/import`, `/settings/donate-data`, `/settings/about`, `/settings/support`, `/journal/*`. Flows keep their routes: `/settings/calculation`, `/settings/strava`, `/settings/terms`, `/onboarding/*`, `/activity/*`, `/strength/*`, `/coach/*`.

### Sleep Day (the most-merged view)

In this order, each card copied from its approved board:

1. Hero: date and span, score ring, "Slept" and "Needed" pills (`C1`).
2. Contributors: hours vs needed, consistency, efficiency, high sleep stress (`C1`).
3. Your night: in-bed band with the sleep bar inside, hour ticks, then Main sleep and In bed rows, plus nap rows (the app's `SleepTimeline`).
4. Sleep stages: legend and hypnogram (`C2`).
5. Time in stage against the typical range (`C2`).
6. Restorative, latency, disturbances and respiratory rate (`C2` 2×2 cards).
7. Heart rate through the night: scale, evening-awake and sleeping-average lines, lowest point with time, stage strip, and lowest · average · highest · dip (`C2`, extended).
8. Sleep need with its breakdown (`C1`).
9. Sleep regularity (`C11`).
10. Night vitals as summary rows that open their vital pages.
11. Tonight card (`C1` planner), Edit sleep, coach pill, level note.

Data-quality flags, the edited badge and calibration states appear when they apply, as today.

### Today's changes

- The rings open Sleep, Readiness and Training. The Load ring shows 0–100 with its target arc.
- The battery chip becomes a link to Band.
- The brief slot shows the evening review after 18:00. Its plan items link to their screens.
- On a past day, the vitals and stress cards open that day, not today.
- The coach pill keeps its check-in chip, and the live heart-rate card stays.

### Notifications

Each kind opens what it is about:

| Kind | Opens |
|---|---|
| digest | `/brief` |
| goal | `/week` |
| stepsGoal | `/training/steps` |
| windDown | `/sleep/tonight` |
| coachCheckin | `/coach/check-in` |
| syncFailed, dataAtRisk | `/band` |

Tapping a phone notification opens its target directly when the notification carries its kind; otherwise it opens the inbox, as today.

### Data shown for the first time

See section 2 of the coverage checklist. Placement:

- **Vital pages, Day range:** HRV through the night (5-minute RMSSD while asleep), the skin-temperature curve, the blood-oxygen curve.
- **Heart rate page:** the movement trace.
- **Calories page:** the resting and active split.
- **Training › Load target, "How today was counted":** the max heart rate used for the day's Load, the load dose and the valid minutes.
- **Activity page:** why a workout was detected.
- **Band:** recent band events, and the last signal strength after pairing.
- **Band › Diagnostics:** the console log, undecodable frames, clock offset and sync page pointers.
- **Band › Raw data:** decoded fields not used yet, labelled as such.
- **Heart rate page:** the average awake heart rate.

### Naming and units

Each term in `data/terms.ts` gets exactly one long name and one short name (for tight rows), in English and Dutch. Every screen uses those two; the coverage checklist lists today's variants. Canonical long names:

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

Units follow the units setting everywhere: °C/°F for skin temperature, kg/lb for weight. Durations use one format per context: h:mm for clocks and totals, decimal hours only on chart axes.

## Reuse rule

When a card exists on the canvas or in the app, copy its structure and only change data and labels. Draw a new card only when nothing similar exists, and say so in the PR. The owner rejected home-made cards twice (27 and 29 November).

## Constraints

- Expo Router app under `apps/mobile/src/app`, React Native 0.88, TypeScript strict. No `any`, no implicit `unknown`.
- Every string in English and Dutch (`apps/mobile/src/i18n/sections/*.{en,nl}.json`).
- Every new metric or term gets an entry in `data/terms.ts` (explain in place).
- Colours come from `ui/theme.ts` tokens. Layouts hold at 360 dp with font scale 1.3.
- No competitor names, legal risk notes or patent numbers in the repo.
- CI must pass on every PR:
  - root: `npm run lint`, `npm run typecheck`, `npm test`
  - mobile: `npx tsc --noEmit`, `npx jest`, `npx expo export`

## Verification

- Every PR adds or updates jest tests for the screens and logic it changes, including a redirect test for each old route it retires.
- Every PR that changes a screen is checked on the 360 dp / font 1.3 emulator with the demo build, with before and after screenshots kept in `D:\dev\OpenHoop-design-ref\ia-navigation\shots\`.
- Each PR description ticks the coverage-checklist rows it moves.
- The last PR walks the whole checklist and confirms each row is reachable in the number of taps stated.

## Left to the builder

Component split, chart internals, query batching, and the exact copy of new helper text (short and plain; see `explain-in-place` in the terms registry).
