# Features

Everything below is worked out and stored on the phone. [Known limits](#known-limits) are at the end.

<a href="../assets/openhoop.webp"><img src="../assets/readme/film-poster.webp" width="600" alt="Play the film. The app on an iPhone in dark mode as its history grows, one dot for each night. Day 1: Readiness counts the nights it still needs and HRV has no usual range yet. Day 9: the first Readiness score, and each night compared with your usual range. Week 5: a seven-day HRV trend against your normal. Year 1: after two nights with faster breathing and warmer skin, Readiness is low, and What stood out shows both changes; then sleep, a strength set with its rest timer, workouts found on their own, the alarm, widgets, the PDF report, the coach that stays off until you allow it, and the You and settings menu, where by default nothing leaves the phone. December: the year story, told from your own nights."></a>

<sub>The film (12.7 MB) shows the app from the first morning to a year of nights, in under a minute. Demo band, invented data.</sub>

| <img src="../assets/screenshots/load.png" width="180" alt="Load, 64 of 100, with the target for the day"> | <img src="../assets/screenshots/copy.png" width="180" alt="Backup and files, to make, check or put back a locked copy and to import or export data"> | <img src="../assets/screenshots/you.png" width="180" alt="You and settings, one searchable menu"> |
| :---: | :---: | :---: |
| Load, 0 to 100 | Copy of your data | You & settings |

## Sleep

- Sleep periods from the band's own sleep detection, naps, corrections by hand that can be undone
- Make a nap the day's main sleep, or count a night as a nap; the days are recomputed and the change can be undone
- Sleep need, debt and bank, Sleep score, consistency, regularity, efficiency, heart-rate dip
- Estimated stages (awake, light, deep, REM) with their measured accuracy next to them; restorative sleep (deep plus REM) per night
- Planner for tonight, jet lag plan; the planner counts bedtime back from the band alarm when it rings the coming morning (the end of a smart-wake window), else from your usual wake time, and a wind-down reminder moves with the alarm
- Alarm that rings on the band itself, on the days you choose; skip only the next ring, or give it another time, without changing the days; smart wake that rings earlier in a light moment or once you have slept enough
- Smart wake follows your sleep goal (full need, about 85 % or about 70 %) inside the window you pick; a second smart mode, When Readiness looks high, wakes you early only when last night's Readiness is high; asks the band for faster syncing in the last two hours, and warns on Android when battery optimisation may delay it

## Readiness and night values

- Readiness against your own last 28 nights, with what moved it
- HRV, resting heart rate, breathing rate, SpO₂ and skin temperature against your normal range
- Unusual-night notice, 7-night HRV trend, beat quality of every night
- Morning brief and evening review; how you feel comes first: a logged illness or injury keeps the advice easy that day and the three after it, with the reason one tap away and an “I feel well again” button
- What stood out: which values of a day were far from your own days, as a direction and a distance, never a verdict
- One sheet per number that says how it was made, from what, and how certain it is

## Training

- Load for the day with a target, heart rate zones, load trend, weekly plan; Load ignores heart-rate spikes above your maximum + 3 bpm and can use an optional smooth curve with a ceiling
- Activities: live, added by hand, with a GPS route (pace or speed now next to the average while recording, a note to pause when you stop moving, hold to end), detected from heart rate and motion
- Merge two or more activities of the same or the next day into one, with the routes joined and the values worked out again; split them again at any time
- Strength training: builder, live sessions with rest timer (on Android also on the lock screen, with Set done and Skip rest), templates, set types (warm-up, working, drop set, cool-down), muscular load, estimated 1RM, rep suggestion from wrist motion oriented by how the band is worn
- Heart-rate recovery, highest steady heart rate, trends; aerobic against high-intensity minutes per day
- Trend screens offer Day, Week, Month, 6M, Year and All; hold a chart for a moment, then drag, to read each day's value
- Share card of an activity, drawn on the phone

## Health

- Stress, calories, steps and brisk minutes; daytime and sleep stress side by side over 28 days
- A guided breathing timer
- VO₂ max, four healthspan pillars, fitness age and Phenotypic Age
- Body age trail: which way body age moved over 12 weeks, and how the blood-test age changed between two panels
- Cycle, symptoms and pregnancy
- Weight and body composition, blood pressure readings you enter from a cuff
- Lab results, by hand or read from a photo or PDF on the phone
- Health report as a PDF

## Journal and coach

- Daily questions, notes, dictation on the phone, and how behaviours line up with your own numbers
- A coach with your own Anthropic API key, off until you switch it on

## Band

- MG: 30-second raw ECG trace, stored and drawn, never interpreted
- Live heart rate, over the standard heart rate profile too
- Heart rate broadcast, find my band, battery and battery pack, wear and charging history; a reminder to charge when the band went quiet for 12 hours after a sync under 15 %
- Raw optical and motion streams, console log, configuration with undo
- Band clock page that compares the band clock with the phone, says how far off it is, and sets a clock more than 5 seconds off and reads it back; band name page that renames the band (up to 15 bytes, counted live) after a from-and-to confirmation, and reads the name back

## Looking back

- A tap-through story of your year, made on the phone from your own data each time you open it: sleep, bedtimes, training time and kinds, strength sets, load, HRV, the longest run of measured days, records and your year against the year before. Nothing is stored and nothing is compared with other people
- Opens from Looking back under You & settings › Your progress, from 27 December until 1 January while the year is still counting, and for any earlier year with at least 14 measured days. A year whose measured days fall in fewer than 3 calendar months gets a short story about nights and weeks instead of months
- Tap the right side for the next slide and the left side for the previous one, hold to pause, swipe down or use the cross to close; there is no timer, and screen readers step through the slides with increment and decrement
- Twelve month dials show the days measured each month; motion is limited to fades, moves, bars growing and lines drawing, and with the system reduce motion setting on it is a plain fade
- Imported history counts toward a year only where the band did not measure; the story says when its numbers come from imported history
- The close slide offers Make an image: a 1080 × 1920 Story or 1080 × 1080 Square picture of your year, made on the phone. You choose up to three facts (training time, strength sets, longest run, sleep per night, HRV change), the month dials and the first and last day measured; the first three facts and the dials are on and the dates are off. It holds no name and no data file. Share opens the phone's share sheet and Save image opens the folder picker; no photo-library permission is asked for
- One notification a year, on 27 December at the morning digest time and never in quiet hours. It names the year, the number of slides and, for a short story, the days measured, and promises no months. It is planned again until 31 January if it has not been shown, is sent once per year, and opens the Looking back page. The story is made for it only between 24 December and 31 January and only while Year story is on
- Two switches on the Looking back page: Year story, and Tell me when one is ready (both on by default; the second needs notifications on under You & settings, Notifications, and the page says so when they are off). With Year story off the page shows no story, no story or image screen opens a story, no notification is planned and one already scheduled is cancelled; the row under Your progress stays and says the year stories are off. No data is deleted

## Help

- Common questions with answers checked against the app
- Guided tours that point at the real controls
- Report a problem: a prefilled public form, with the exact text shown first

## Your data, elsewhere

- Copy of your data: one file locked with a passphrase you choose; put it back on a new phone or after a loss. You can ask for a reminder when your last copy gets old
- A database that cannot be opened is kept, not deleted, so it can be tried again later

- Health Connect and Apple Health, per data type, with sleep stages, active calories and steps out; on Android also exercise sessions, lean body mass and menstruation in
- Strava upload through your own API application
- Your settings and what the app knows about your band as one small file, on its own or inside a CSV, JSON or full export; choose it on another phone, see what would change and apply it. Settings on the band itself are only compared, never written
- Export of the whole database and one CSV or JSON file for each main table, with one file per month (in UTC) for the per-second values; import of the official app's export for comparison
- Your days as one JSON file, straight from the phone or from a computer, [for your own AI assistant](ai-assistant.md)
- Phone buzzes on the band (Android, off by default): calls, phone alarms and timers, and the apps you pick buzz the band; a double tap stops it. Needs a small add-on. See [Phone buzzes](phone-buzz.md)
- Add-ons (Android): one page under You & settings that lists the small extra apps for OpenHoop, what each one does and can see, and lets you install, update and remove them
- Home-screen widgets on Android and iPhone: the scores, and small single widgets for band battery, Stress and steps
- Stealth mode: hide the scores you pick (Readiness, Sleep score, Load, Stress) on Today, in briefs, on score pages, on widgets, in the coach and in the morning digest; recording and storage carry on. Measurements (HRV, resting heart rate) and the Band and Steps widgets stay visible. Its own settings page; one tap from an Android quick settings tile, an app-icon long-press shortcut, or an iPhone home-screen quick action. Score pages offer "Show it this once"

## Languages

English and Dutch.

## Experimental

Built, but not yet shown to work where it matters:

- Background sync on iPhone ([code](../apps/mobile/modules/smart-wake/ios))
- Smart wake on iPhone, never tried on a real iPhone ([code](../apps/mobile/modules/smart-wake/ios))
- Skin temperature corrected with the second sensor, a calculation you can choose ([code](../packages/analytics/src/temperature.ts))
- Laptop Bluetooth, run on Windows only ([code](../packages/ble-node))

## Not built yet

An optional account with encrypted backup ([#28](https://github.com/DarioDML/OpenHoop/issues/28)) and a community plug-in ([#23](https://github.com/DarioDML/OpenHoop/issues/23)).

## OpenHoop next to the official app

| | OpenHoop | Official app |
| --- | --- | --- |
| Cost | Free, no paid tier | [A membership](https://www.whoop.com/us/en/membership/) |
| Without a membership | The app keeps working, but on recent firmware the band stops giving history when [its certificate runs out](band.md#the-data-lock). Live heart rate stays | WHOOP [no longer collects, uploads or analyses your data](https://support.whoop.com/s/article/Canceling-Your-Membership?language=en_US) |
| Where the numbers are made | On your phone | With WHOOP, after an upload |
| Getting your data out | The whole database, one CSV per main table, or JSON, on the phone at any time | [CSV files, through a link by email](https://support.whoop.com/s/article/How-to-Export-Your-Data) |
| How a score is made | [Method, studies and source code](metrics.md) | The vendor's own scores |
| Firmware updates for the band | Never | Yes |
| Bands | Tried on one MG and one 5.0 | The app from the maker of the band |
| Install | An APK, or an IPA you sign yourself | App stores |

The scores are not the same and are not meant to be. If you want the vendor's scores, support and updates, the official app is the better choice.

## Known limits

- **Two bands so far.** Used with one MG on firmware 50.43.2.0 and one WHOOP 5.0, on one Android phone and one iPhone. Other devices are not supported; for the WHOOP 4.0, [help is wanted](https://github.com/DarioDML/OpenHoop/issues/359).
- **The data lock.** On recent firmware (seen on 50.42, reported from 50.43 on) a band gives its history only while its vendor certificate lasts. OpenHoop cannot change that. See [The band](band.md#the-data-lock) and [Which band should I buy?](buying.md)
- **Background sync.** On Android the band syncs about every two hours when Android allows it, and when you open the app; Samsung and other phones can delay it. On iPhone it is still being tested: OpenHoop asks iOS for a Bluetooth connection to the band about two hours after the last sync, and iOS wakes the app when the band answers, so it also syncs soon after the band comes back into reach. Now and then iOS also runs the app by itself, which puts that request back if it got lost. Swiping OpenHoop away in the app switcher stops both until you open the app again, and after a phone restart a sync may wait until the app has been opened once.
- **A forgotten passphrase cannot be recovered.** A restore replaces what is on the phone, and days synced after the copy was made are lost.
- **Android never backs OpenHoop up by itself**, and leaves it out of a transfer to a new phone. Move phones with a copy.
- **iPhone** is checked on simulated iPhones with a simulated band and used on one real iPhone, installed with SideStore and a free Apple ID: pairing and syncing while the app is open work. Apple Health needs a paid developer account (see [Install](install.md#iphone)), and syncing in the background is still being tested.
- **Phone buzzes are Android only**, and Google Play Protect can block the add-on in some countries. OpenHoop itself keeps working without it.
- **No store.** You install the app yourself; with a free Apple ID the iPhone app has to be signed again every 7 days.
- Scores with constants fitted on one wearer, and sleep stages validated on another watch: see [Metrics](metrics.md).
- Not a medical device.
