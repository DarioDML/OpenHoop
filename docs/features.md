# Features

Everything below is worked out and stored on the phone. [Known limits](#known-limits) are at the end.

## Sleep

- Sleep periods from the band's own sleep detection, naps, corrections by hand that can be undone
- Sleep need, debt and bank, Sleep score, consistency, regularity, efficiency, heart-rate dip
- Estimated stages (awake, light, deep, REM) with their measured accuracy next to them
- Planner for tonight, jet lag plan
- Alarm that rings on the band itself; smart wake that rings earlier in a light moment or once you have slept enough

## Readiness and night values

- Readiness against your own last 28 nights, with what moved it
- HRV, resting heart rate, breathing rate, SpO₂ and skin temperature against your normal range
- Unusual-night notice, 7-night HRV trend, beat quality of every night
- Morning brief and evening review

## Training

- Load for the day with a target, heart rate zones, load trend, weekly plan
- Activities: live, added by hand, with a GPS route, detected from heart rate and motion
- Strength training: builder, live sessions with rest timer, templates, muscular load, estimated 1RM, rep suggestion from wrist motion
- Heart-rate recovery, highest steady heart rate, trends
- Share card of an activity, drawn on the phone

## Health

- Stress, calories, steps and brisk minutes
- VO₂ max, four healthspan pillars, fitness age and Phenotypic Age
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
- Heart rate broadcast, find my band, battery and battery pack, wear and charging history
- Raw optical and motion streams, console log, configuration with undo

## Your data, elsewhere

- Health Connect and Apple Health, per data type
- Strava upload through your own API application
- Export of the whole database and one CSV file per table; import of the official app's export for comparison
- Home-screen widgets on Android and iPhone

## Languages

English and Dutch.

## Known limits

- **One band, one wearer.** Used with one MG on firmware 50.43.2.0 and one Android phone. WHOOP 5.0 is untested. WHOOP 4.0 and other devices are not supported.
- **The data lock.** A band on firmware 50.43 or later is reported to give its history only while its vendor certificate lasts. OpenHoop cannot change that. See [The band](band.md#the-data-lock).
- **Syncing needs the app.** The band syncs when you pull down or tap Sync, for smart wake, and shortly after an alarm rings. There is no other background sync.
- **No restore.** You can export your data, but the app cannot read an export back in.
- **iPhone** is checked only on simulated iPhones with a simulated band.
- **No store.** You install the app yourself; with a free Apple ID the iPhone app has to be signed again every 7 days.
- Scores with constants fitted on one wearer, and sleep stages validated on another watch: see [Metrics](metrics.md).
- Not a medical device.
