# Changelog

What changed for the people who use OpenHoop. Each version has up to four parts: **New**, **Better numbers** (a value is computed differently, and why), **Faster** and **Fixes**. Stored days are recomputed when a calculation changes.

## 0.6.0 (2026-12-25)

Several calculations changed, so OpenHoop works your stored days out again once after this update. On a test phone 30 days took about 12 minutes; a longer history takes longer. You can use the app meanwhile, but keep it open until it is done: if it is closed, it finishes the next time. Numbers of past days can change, most of all sleep stages and active calories. This version also holds everything from the 0.5.2 beta.

### New

- **Undo for small deletions:** a set, body entry, lab result, period, symptom, note or activity you delete, and notifications you clear, can be brought back for 8 seconds with the bar at the bottom of the screen. What cannot be undone now takes a full hold: ending a live activity, ending a route recording and deleting all cycle data.
- **Buttons that answer:** a button that is working shows a spinner and cannot be tapped twice. The alarm, journal, profile and sync buttons show a check when it worked, and several buttons that are off now say why. The update button and putting a copy back show how far they are. A field that stops a save shakes, and you feel a short tick when a set is done, a recording starts or ends, or a save works or is refused. With Reduce Motion nothing moves.
- **Add-ons on one page (Android):** You & settings → Add-ons lists the small extra apps for OpenHoop, today OpenHoop Buzz. It says what each one does and can see, and lets you install, update and remove it.
- **Moving minutes:** the Steps page now also counts the minutes in which your wrist clearly moved. Brisk minutes need 100 steps in one minute and so miss cycling, housework and a walk with a pause in it. In a test on 76 people, moving minutes found 66% of the moderately active minutes, against 9% for brisk minutes. About half of the minutes it counts are lighter than what guidelines call moderate, and some driving counts too.
- **How clear the heart-rate signal was:** Health → Heart rate shows a small signal trace with the share of the time it was clear, so you can judge a short peak or dip. It uses a number the band sends every second; what that number means is our own reading of it.
- **How clearly breathing showed:** the "How certain" card of the breathing rate now says in how much of the night breathing showed clearly in your heartbeat. When that is little, the value can be further off.
- **Skin temperature corrected with the second sensor:** a new choice under Calculation per metric. It learns from your last 28 nights how much your wrist temperature moves along with the band's second sensor, and takes that part out. It needs 7 earlier nights with both sensors. The standard calculation stays the default, because a fever could be partly taken out as well.
- **Exports per month:** CSV and JSON exports now hold one file per month for the per-second values, so a spreadsheet can open them. Exports above 4 GiB no longer stop with an error.

### Better numbers

- **Sleep stages look wider by default:** "Wider look at the night", a choice since 0.5.2, is now the standard. On nights it never saw, it matched an EEG headband at home clearly better than the earlier stages (kappa 0.52 against 0.39) and a sleep lab about as well (0.57 against 0.53). Sleep efficiency, time to fall asleep, times awake and sleep regularity move with it; the Sleep score does not. Want the old way back? Choose "Earlier sleep stages" under You & settings → Help & about → Calculation per metric.
- **Light movement counts in calories:** cooking, cleaning and moving about used to count as rest unless you took steps. Wrist motion now adds to the estimate, so active calories go up for everyone, also in what goes to Health Connect. This is the least certain part of the estimate and can be a third off, so follow the trend rather than one day.
- **Steadier blood oxygen:** the night's value is now the median, so a few bad moments no longer move it. The page also shows the average of the last 7 nights.
- **Load trend without empty days:** a day without enough heart rate no longer counts as a rest day. Before, two days off the wrist could make steady training read as "Easing".
- **Automatic sets finds more:** in recordings of 47 people it now finds 85.7% of the sets instead of 82.8%, and counts the reps within one in 71.9% instead of 68.3%. Past workouts whose motion is still on the phone are read again; sets you typed or corrected stay as they are. It is still being tested and off by default.
- **Honest margins:** VO₂ max now shows ±10 instead of ±5, body age is in whole years, give or take about 4, blood-test age shows ±5 and an estimated 1RM ±10%. Small differences are no longer called a change. Stress now says what it measures: your heart working harder than usual at rest, not how tense you feel.
- **Heart-rate recovery compares three with three:** the card compared your latest hard stop with the first one and often named a change that was only chance. It now needs six efforts and compares the first three with the last three.
- **Missing seconds and hours:** beats on both sides of a gap are no longer joined, which made the breathing rate and HRV too high when seconds were missing. Hours without readings no longer count as worn.
- **Old days stay in their own time zone:** after a trip or a clock change, past nights could move to another date, count twice or turn into naps. Each day now keeps the time zone it was lived in, and sleep consistency compares local clock times.

### Faster

This is the work from the 0.5.2 beta. Except for the first point, the speeds were measured on a computer, before the other changes in 0.6.0. An iPhone was not measured.

- **Lighter live workouts:** a live strength workout uses 9 times less processor time in the app's script, and OpenHoop takes about 15 to 23 MB less memory, measured on an emulated Android phone.
- **Quicker first load and sync:** loading 20 days for the first time is about 1.5 times as fast, and handling an 8-hour sync about 1.4 times. The band still sends its data at its own pace.
- **Quicker calculations:** the same day is worked out 1.3 to 1.5 times as fast, with the same results. The new sleep stages take some of that back.
- **Less work at startup:** OpenHoop asks its database half as many questions when it opens, and Looking back loads a year of routes in one go.

### Fixes

- **Live heart rate comes back by itself:** after a lost link or a sync it starts again, also during a workout, and the screen says "Waiting for the band…" until then.
- **History is kept after the band ran empty:** a band whose battery ran out starts its clock again, and what it recorded before the next sync was lost. OpenHoop now gives those records their real time back when it is certain about it.
- **A sync gets further and loses less:** OpenHoop confirms history to the band only when every record that arrived is stored. One damaged part no longer blocks newer days for good, and days that an interrupted sync left empty are worked out at the next start or sync.
- **Your data stays readable:** one damaged part no longer keeps the rest from loading, and a missing or damaged database key is never replaced while there is data on the phone. Putting a copy back checks the key first, and user data it cannot read is kept.
- **A wrong date on the phone:** readings dated in the future no longer stop new days from being worked out.
- **Delete all data is fast and complete:** with a long history it could take hours. It now also waits for syncs and imports that are still writing.
- **Stricter checks on what comes in:** the CSV files in an export zip you import are checked for damage, a link from a website or another app can no longer start a workout or a recording, and a downloaded update or add-on is checked for its signature before Android's installer opens.
- **Bluetooth closes properly:** a lost link no longer makes a sync wait for nothing or keeps the band out of reach. On Android the fast connection is used only when needed.
- **Command line:** `openhoop` ends quietly when the program reading its output stops, for example with `| head`. Thanks to mahabub407 for this fix.

## 0.5.2 (2026-12-16)

### New

- **See how far an export is, and stop it:** a data export now shows a bar with the step it is on and how far it is, like "Writing your data · 43%", on the export page, under the strength export button and on the sessions card. "Stop export" ends it without sharing anything and removes what it had written so far. While one export runs, the other export buttons wait.
- **A second way to read your sleep stages:** under You & settings → Help & about → Calculation per metric → Sleep stages you can now choose "Wider look at the night". It weighs the 15 minutes before and after each moment, rereads its first guess against the 20 minutes around it, and also learned from nights people slept at home. Checked on nights it never saw, it matched an EEG headband at home clearly better than the standard stages (kappa 0.52 against 0.39) and a sleep lab about as well (0.57 against 0.53, not a clear enough win to make it the default), but in the lab it found more deep sleep than the lab scored. The awake time it finds also counts in sleep efficiency, time to fall asleep and times awake; the Sleep score itself does not change. Past nights are worked out again when you switch. The night in progress, and the alarm that waits for light sleep, keep the standard stages. It has not been checked against a sleep lab on this band yet. The standard stages stay the default.

### Fixes

- **A live workout survives Android closing the app:** a workout without a route was lost when the phone closed OpenHoop in the background during a long session. The running workout is now kept on the phone, and the next time you open the app it carries on with its first start time and pauses; Stop saves it as usual. A workout with a route comes back with its time and pauses, but without the route recorded before the app was closed. While a workout without a route runs, Android shows a notification with its clock. A workout started more than 24 hours ago is not brought back.
- **Exports are much faster:** the phone's own compression now packs the export zip. On a test phone with 20 days of demo data, the full export went from about 64 to 11 seconds and the CSV export from about 49 to 19 seconds. The files inside are the same as before.
- **Shared files are complete:** the days file for your AI assistant and the vital and sample CSV files could reach the share menu before they were fully written. The share menu now opens when the file is done.
- **History reads in faster:** the phone now packs and checks each piece of band history with its own built-in tools instead of in the app's script, and works out days about a fifth faster with the same results. The demo band's first start went from almost 9 minutes to under a minute and a half for 20 days on a test phone. A real band still sends its history at its own pace, so there the gain is smaller.

## 0.5.1 (2026-12-15)

### New

- **Settings you can find:** the long You page is now a short menu, You & settings, with one small page per part: your profile, Your progress, Band, App & display, Notifications, Connections, Coach, Privacy, Backup & files, Help & about and Developer options. Each row says how things stand, like "Connected, battery 62%" or "Everything stays on this phone". The gear at the top of Today opens it; the band pill next to it opens the Band page. Nothing was taken away: every setting, number and page from before has a place, and old links still work. One search finds settings (with where they live), numbers, help answers and words.
- **Allow one thing online at a time:** Privacy lists each part that can use the network with what it sends and to whom. "Allow Strava" switches on the network for Strava only; nothing else goes online with it. The Coach and Strava pages have the same button, so you no longer go looking for the switch. Turning "Keep everything on this phone" off again no longer brings back what you had allowed before; allow each part again from its own page.
- **Tonight and the alarm at the top of Sleep:** when to be in bed and the alarm now sit above the day picker, and the alarm in the + menu opens the alarm straight away.
- **Developer options:** band configuration, raw data, diagnostics, the self test and the states gallery moved out of the everyday pages into Developer options.
- **Syncs by itself on iPhone (still being tested):** when the band is near, an iPhone now fetches what the band holds about every two hours and soon after the band comes back into reach, without you opening the app. It works with a free Apple ID, as installed through SideStore or AltStore. It is on unless you switched Auto sync off; the switch is on the Auto sync card on the Band page. Swiping OpenHoop away in the app switcher stops it until you open the app again. Before, an iPhone only synced while the app was open.
- **Your settings in a file:** under You & settings → Backup & files, "Include settings and band" adds your settings to a CSV, JSON or full export, and a separate row shares only the settings file. Read it back with the usual import button: OpenHoop first shows what would change, and nothing changes until "Use these settings". The file holds your profile, goals, layout, notification choices, alarm, journal questions and calculation choices, plus the band's name, model, settings and start date. It never holds passwords, keys, the band's serial number, journal answers, measurements or pregnancy settings. Reading it never switches on notifications, anything online, the coach or background sync, and band settings are only compared with your band, never written to it. Exports now also hold your journal answers, which no CSV or JSON had before.
- **Feel your phone on the band (Android):** calls, the phone's alarms and timers, and the apps you pick can buzz the band, for when you don't feel the phone in your pocket. Switch it on under You & settings → Notifications → Phone buzzes on the band. OpenHoop then installs a small add-on, OpenHoop Buzz, and you give that add-on notification access; OpenHoop itself never gets it. The add-on uses which app a notification is from and whether it is a call or an alarm, never what it says, and it has no internet permission. A call buzzes every 3 seconds and an alarm every 6 seconds, up to 30 seconds; an app gives two short buzzes, at most once a minute. A double tap on the band stops the buzzing. Nothing buzzes while you use the phone, when Do Not Disturb holds the notification back or when the band is off your wrist, and your quiet hours count. In some countries Google Play Protect can block the add-on; the page then links to what you can do. Off by default.
- **Check for a new version when you want:** the Updates page has a Check now button. Before, OpenHoop asked at most once a day, so the page could say "You have the newest version" for hours after a new one came out.
- **Another alarm time for one day:** the alarm screen has "Change only tomorrow at 07:00" (with the real day and time) under the alarm status. Pick another time for that one ring; the weekly time and days stay as they are, and "Back to 07:00" takes it away again. Tonight's bedtime and a wind-down reminder follow the new time. Before, you could only skip that ring or change the time for every day.
- **More of what the band says about itself:** Band → All band readings has a new section with whether the band is on your wrist and charging, whether it broadcasts your heart rate, its signal processing version and its circuit board number. The Broadcast heart rate switch on the Band page now follows what the band reports when it connects. Checked on an MG band, which left its circuit board number empty.
- **A lock state that is not set up yet:** when the band says its lock state is not initialised, OpenHoop says exactly that, instead of calling the band locked or unlocked.
- **Battery temperature:** Band → All band readings shows the ambient temperature and the battery cell temperature, from the last battery report. Which sensor is which has not been checked on a real band yet.

### Better numbers

- **HRV from cleaner beats:** OpenHoop now leaves out heartbeats that do not fit the ones around them, and stretches of the night where you moved. Against a chest ECG, in 23 people with two wrist devices, this was clearly closer when the wrist signal was poor and about the same when it was good. Your HRV can shift a little, and Readiness with it, also for past nights, which are worked out again once after the update. A night with too few clean beats now shows no HRV instead of a number that could be too high. The HRV curve of a night uses the same cleaning. Want the old way back? Choose "Earlier beat cleaning" under You & settings → Help & about → Calculation per metric.

### Fixes

- **Smart wake asks the band for frequent syncs in the right way:** before, the request lacked the period and the duration, which the band needs to accept it. Smart wake now asks for a sync every 5 minutes for at most 2 hours. Checked on an MG band; if a band refuses, smart wake works as before.
- **Starting a raw recording while the band is still recording:** that counted as a refusal, and the app no longer tried to stop the old recording. OpenHoop now stops it and starts a new one of full length.
- **No second ring after an early smart wake:** skipping the next alarm just after smart wake had already rung could make the band ring again at the set time that morning. Skip and change now wait until that time has passed, and the screen says so.
- **Importing your history gets you into the app:** "I have data already" on the welcome screens stored the import but never finished them, so without a band the demo band, with its made-up days, was the only way in. After an import the page now says "Your history is in" with a button into the app, which also switches away from the demo band. The year story also reads more activity names from an export: Weightlifting, Strength Trainer, Powerlifting, Spin, Assault Bike, Mountain Biking, Hiking/Rucking, Soccer and Hot Yoga no longer end up under Other.
- **Strength workout on the lock screen of stock Android:** in 0.4.0 the workout notification used a quiet channel that stock Android hides on the lock screen unless "show silent notifications" is on. It now uses a normal channel, still without sound or vibration. If you had changed that notification's settings by hand, they are back to the defaults.
- **Tour buttons stay above the gesture bar:** on a small screen with large text, Next and Stop in "Show me around" could sit under the gesture bar, or the card could slide off the top of the screen. The card now always stays between the status bar and the gesture bar.
- **Libraries without known security problems:** three libraries that the app and its build use (css-what, glob and minimatch) were updated to versions in which the reported problems are fixed.
- **Updating inside the app works for your own builds too (Android):** a build you made yourself and signed with the release key was treated as a test build, so Updates only offered the release page. OpenHoop now looks at the key the installed app is signed with, which is what Android checks as well.

## 0.4.0 (2026-12-12)

### New

- **Looking back, your year as a story:** under You there is a new row, Looking back. From 27 December it opens a tap-through story of your year made from your own data on the phone: sleep, bedtimes, training time, strength sets, load, HRV, your longest run of measured days, records and how the year compares with the year before. Tap the right side to go on, the left side to go back, hold to pause, and swipe down or use the cross to close. A year with fewer than three months of data gets a shorter story, and a year with fewer than 14 measured days gets none. One notification comes on 27 December at the morning digest time, never in quiet hours, and opens the Looking back page; Looking back has two switches, Year story and Tell me when one is ready, and with Year story off nothing is made and nothing is sent. The page lists earlier years too, including years from your imported history. Stories are never stored; nothing is deleted. The last slide has Make an image: a picture of your year, 1080 × 1920 or square, with up to three facts you pick, the month dials and, if you want, the first and last day measured. It holds no name and no data file, and it goes nowhere until you pick an app to share it with or a folder to save it in.
- **Automatic sets (test setting):** with Automatic sets on (Band page, under High-rate motion), the band finds your sets during a workout, counts the reps and logs each set under your plan. Tap a logged set to change its reps, weight or exercise, or to delete it. A set appears about ten seconds after its last rep, under the exercise and weight on your screen. Log these by hand: sets of one or two reps, and lifts that hardly move the wrist, such as squats, deadlifts and leg machines. The band cannot feel the weight, so check it. It is still being tested, so it is off by default.
- **Days for your AI assistant, straight from the phone:** You → Import, export and donate has a new row, "Days for your AI assistant (JSON)". It first says what leaves the phone once you hand the file to an AI service and what the file does not hold, then writes `openhoop_days.json` and opens the share menu. It is the same file the `openhoop export --days` command writes, so you no longer need a computer for it.
- **Strength workout on the lock screen (Android):** during a strength workout a notification shows the exercise, the next set and the rest countdown, with "Set done" and "Skip rest" buttons, so you can log a set without unlocking the phone. "Set done" logs the set as the live screen shows it and starts the rest timer; a set with numbers the app cannot read asks you to check it in the app. When rest is over the band buzzes (if that is on), even with the screen off. The notification goes away when the workout ends, when you leave the live screen or when the app is closed. It stays on the phone. Turn it off under You → Notifications → Workout on the lock screen. The iPhone version follows later.

### Better numbers

- **Reps counted by the band:** the band now counts a rep only when the same movement comes back from the same position several times in a row. Before, it counted every movement, so resting, walking and changing plates could become sets, and a short set could read as dozens of reps. This changes the "Band: … reps" line under the sets you log and the sets that Automatic sets finds. Finished workouts whose motion is still on the phone are read again after the next sync: sets that only the band had logged are replaced by the ones it finds now. Sets you logged or changed keep your numbers, and sets you deleted stay away.

### Fixes

- **Skip one alarm without losing the weekly days:** the alarm screen has "Skip only tomorrow at 07:00" (with the real day and time) under the alarm status. It skips that one ring, moves the band to the next one and keeps your repeat days as they are; "Undo skip" brings it back. Before, the only ways to drop one morning were to switch the whole alarm off or to change the weekly days. The sleep planner then plans that night from your usual wake time.
- **Bedtime follows the alarm:** when the band alarm rings the coming morning, the sleep planner counts bedtime back from the alarm instead of your usual wake time, so moving the alarm moves the bedtime. With smart wake it counts from the end of the window, the latest the band wakes you. A wind-down reminder you set moves with the alarm too, or goes away when its new time has already passed. The bedtime on Today, in the morning brief and in the evening review follows it as well. The planner says when the bedtime follows the alarm; the earlier and later buttons still shift it. Without an alarm for the coming morning it keeps using your usual wake time.
- **Live heart rate no longer needs Broadcast heart rate:** with Broadcast heart rate off, the Live heart rate card stayed on "Waiting for R-R interval" and never showed a number. Live now uses the band's own live stream first. When that stays silent, as it does on a locked band, OpenHoop switches the band's standard heart rate service on for as long as live runs and off again when you stop.
- **Stealth tile no longer crashes a closed app (Android):** using the stealth tile in the quick settings after the app was closed could show "OpenHoop keeps stopping". The tile now works without the app open.
- **Your own copy on the import screen:** picking an OpenHoop copy or export under Import, export and donate now says it is your own copy and has a "Put a copy back" button. Before, it said the file was over 25 MB and held nothing to import.
- **Dictated notes stay out of the Android system log:** the speech library also wrote the text it recognised to the phone's own log. Other apps normally cannot read that log, but a bug report can hold it. The updated library no longer does this.

## 0.3.2 (2026-12-09)

### Fixes

- **Routes keep recording with the screen off:** an activity with route now keeps recording its route when the phone is locked or OpenHoop is in the background, so distance and pace stay right with the phone in a pocket. Before, the route stopped when the screen went off while the clock kept running. Location is still used only while the activity records and stops when you end it; the app never asks for "always" location. On Android a "Recording your route" notification shows while it records, on iPhone the blue location indicator does.

## 0.3.1 (2026-12-09)

### New

- **Data lock on Diagnostics:** Band → Diagnostics shows whether the band says its history is locked, how long its certificate has left and how many pages it still holds that OpenHoop has not read. The app reads this from the band on every connection. A band that says it is locked is shown as locked, whatever its firmware version. `openhoop triage` reports the same.

### Fixes

- The certificate time left no longer shows thousands of days that change between connections.
- Firmware before 50.42 does not report the lock flag or the certificate time. Diagnostics and `triage` now say so instead of "The band has not sent this yet".

## 0.3.0 (2026-12-09)

Everything merged since 0.2.1.

### New

- **Updates:** switch on Updates (off by default) and OpenHoop checks at most once a day whether a new version is out. On Android it updates in one tap. After an update a sheet shows what is new.
- **iPhone updates through SideStore:** add `https://dariodml.github.io/OpenHoop/source.json` as a source in SideStore, and each new version shows up as an update instead of a file to download by hand.
- **Band clock:** a page under Band → Configuration & flags shows how far the band's clock runs ahead of or behind the phone, and sets it on request. Before each sync OpenHoop now sets a clock that is not set or more than two minutes off by itself, instead of stopping the sync.
- **Band name:** give the band its own name, on its own page next to the band clock.
- **Battery health:** the Band page shows the battery's state of health, full capacity and charge cycles as the band reports them.
- **Low battery reminder:** its own switch on the Band page, on by default. It says how low the battery was at the last sync, and the Band page shows that reading once the band has gone quiet.
- **Widgets:** Battery, Stress and Steps widgets on Android and iPhone. A value older than two hours turns grey and says when it was synced.
- **Stealth mode:** hide Readiness, Sleep score, Load and Stress, all four or a few, while the band keeps recording. Switch it in Settings, with an Android quick settings tile or app shortcut, or with an iPhone quick action. Measurements such as HRV and resting heart rate stay visible.
- **Smart wake:** choose how much of your sleep need it waits for (all of it, about 85 % or about 70 %) and how wide the wake window is. "When Readiness looks high" replaces "In the green". On Android the alarm page warns when battery optimisation can stop the alarm.
- **Easy days when you are ill:** logging feeling ill, fever, a cold or flu, or an injury makes that day and the three after it easy. A sheet says why, and **I feel well again** ends them early.
- **An event to train for:** add one event with a date, and the morning brief and the week review count down to it.
- **Coach memory:** the coach keeps a short profile, things to avoid, corrections and dated notes. It names the day of every number it uses and calls a missing value missing.
- **Your history:** You → Privacy and data → Your history shows for each value how many days have it and why the rest are missing.
- **Set-aside values:** a stored value that cannot be right (a workout over 24 hours, a sleep over 20 hours, a heart rate outside 25 to 230 bpm) is left out of the scores, shown with the reason, and can be fixed or deleted.
- **Nap or main sleep:** choose which sleep of a day is the main one, with Undo, and see what was worked out again.
- **Merge and split activities:** pick the activities to merge on their own screen, and split them again later.
- **Strength set types:** mark a set as warm-up, working set, drop set or cool-down. Warm-ups stay out of volume and records.
- **Trends:** press and hold a chart to read its values, use the new All range, and see new cards for easy and hard training minutes, restorative sleep per week, and stress by day and by night.
- **Live GPS:** while recording, the route on screen is smoothed, the current pace is shown and a stale GPS fix is ignored. The saved route stays as measured.
- **Health Connect (Android):** send sleep stages, active calories and steps, and read exercise sessions, lean body mass and periods. Each one is off until you switch it on, and later syncs read only what changed.
- **Your days as JSON:** `openhoop export --json` on the laptop writes your days to one file you can give your own assistant. [docs/ai-assistant.md](docs/ai-assistant.md) explains how.

### Better numbers

- **Sleep need after very hard days** grows in a straight line above Load 15 instead of on an ever steeper curve. At Load 21 the extra need is about 76 minutes instead of 134, which was more than a hard training day calls for.
- **Load** counts a heart-rate spike as at most 3 bpm above your maximum, so one optical spike can no longer blow up a day's Load. A smoother Load curve is available as a choice.
- **Stress** leaves out activities you recorded live or added by hand, strength sessions and the 30 minutes after each one, as it already did for detected workouts. The awake resting heart rate behind VO₂ max and body age comes from the same windows, so those follow.

### Fixes

- **Unpair band** now really unpairs the band. On iPhone the app tells you to choose Forget in the Bluetooth settings, because apps cannot do that there. Your history stays.
- **Export all** no longer fails on a phone with a few months of data.
- Renaming an MG band no longer ends on "It did not confirm the new name".
- Android widgets show a preview in the widget picker, and **Add to home screen** works.
- The metric explanations describe what the app actually computes.

## 0.2.1 (2026-12-04)

The first published release. It contains everything in [docs/features.md](docs/features.md). Versions 0.1.0 and 0.2.0 were tagged but never published; their changes are part of this one.

### New

- **Body age from your habits:** the body age now comes from the last four weeks of band data: sleep duration and regularity, steps or active minutes, strength training and resting heart rate, each weighed by how it relates to the risk of death in published studies (an "effective age", Spiegelhalter 2016). It needs three of them, your age and a band read in the last week. The fitness age and Phenotypic Age stay on the screen.
- **Trail:** one point a week for twelve weeks shows which way the body age is moving, and says whether it is heading younger, older or holding steady.
- **Running or walking:** a workout the band found by itself is named a run or a walk when its steps say so clearly. A type you chose always wins. Health Connect, Strava and auto-share by type follow it.
- **Your own lab biomarkers are remembered:** a result you kept as your own biomarker is recognised and switched on in the next report, and one button keeps all other new results as your own.
- **What stood out:** a page and a section on Today with the values of a day that were far from your own days.
- **Clearer screens:** plain words, every number with its scale or usual range, one sheet per number that says how it was made, and a new palette checked for contrast and colour blindness.
- **Help:** answers, guided tours and a way to report a problem.
- **Copy of your data:** a passphrase-locked copy you can put back on a new phone.
- **Background sync on Android,** with the last day of syncs and the reason for any gap on the band page.
- **Fill a gap** in band data from a per-second CSV.

### Better numbers

- **Before the band is on a wrist:** a band still in its box can send a heart rate made of noise. Records with a skin temperature below 15 °C now hold nothing.
- **Readiness** compares last night with your own last 28 nights and appears after seven of them; 50 is a usual night. The earlier calculations stay as a choice.
- **Stress** uses heart rate variability only from windows with clean beats, because missed beats while moving looked like stress.
- **Calories** add the cost of walking.
- **VO₂ max** uses a resting heart rate measured awake and still, as the study behind it did, instead of the lowest one in sleep.
- **HRV** is held back on a night whose beat times are mostly measurement error.
- **Detected workouts** are built from heart rate and brisk steps together, so a session that mixes both, two walks a few minutes apart, or a long session is found as one workout instead of being missed or cut short.
- **Strength days** and the strength part of the body age also count activities you added or set as strength training, not only the strength tracker. Time logged in both counts once.
- **VO₂ max** leaves out the day that is still running, because its lowest resting heart rate is not reached yet.
- **Sleep stages** also use the time between heartbeats, from a small neural network fitted on three open sleep lab datasets. On the same 31 people they agree with the lab more often (kappa 0.53 instead of 0.39), long REM bouts and nights with too much or too little REM became as rare as in the lab, and the time awake over all nights came closer to the lab's (0.92 instead of 0.62 times). Stored nights get the new stages.

### Fixes

- A change or deletion you made to a detected workout stays with it when a later sync moves the workout's start.
- A workout already shared to Strava is not shared again when its start moves.
