# Parity levels

Every value carries a level that says how it relates to the vendor's equivalent. The level is fixed per value and does not change per night.

- **A**: the band measures it itself.
- **B**: an own model, calibrated against the vendor's output.
- **C**: an own method that gives a different result.
- **D**: raw data only, with no judgement attached.

| Level | Values |
| --- | --- |
| A | SpO2, skin temperature, battery pack charge (experimental, as the band relays it from the pack) |
| B | HRV, resting heart rate, respiratory rate, sleep periods, sleep need and debt, Sleep score, Load, heart rate zones, the Load and zone split of an activity you add or record live |
| C | The values in the list below the table |
| D | Raw records, for example optical and motion data, and the ECG trace. Also the values you enter by hand or read from Health Connect (weight, body fat, steps on days without band steps, lab results with the reference range you copied from your own report, periods, symptoms, due date) and the plain arithmetic on them (BMI, lean mass, change over a period, unit conversion, inside or outside the range you entered, average cycle and period length, next-period estimate, pregnancy week). OpenHoop ships no reference ranges of its own |

Level C values:

- Readiness
- Sleep consistency
- Sleep regularity
- Sleep bank (estimate)
- Heart-rate dip
- Sleep stages (estimate)
- Share of beats set aside each night
- HRV trend over 7 nights
- Unusual night
- Automatic workouts
- Load trend
- Heart-rate recovery
- Highest steady heart rate
- Brisk minutes
- Calories (estimate)
- Coach check-ins (latest day against your own 30-day range)
- Stress (estimate)
- Muscular load and estimated 1RM (strength training)
- Session load (your 0 to 10 rating of a strength session times its minutes)
- Jet lag plan (rule-based guidance)
- VO2 max (estimate)
- Healthspan pillars
- Body age (an effective age from five habits; fitness age and Phenotypic Age beside it)
- Route distance, pace, speed and elevation gain from the phone GPS (estimates); while recording, also the current pace or speed over the last 10 seconds, from a smoothed line

When the data does not support a number, the app shows the reason instead of a number.

You can correct the start and end of a detected sleep and add a nap by hand. A correction is stored next to the detected sleep, which is kept, so it can be restored. Sleep need, debt, Sleep score and Readiness are recomputed from your times, keep their level, and the sleep is labelled "edited" or "added by hand". HRV, resting heart rate and the other night values still come only from what the band measured, from when you lay still before sleep until you woke.

The main sleep of a day is normally the longest night that ends on that day before 15:00. You can make a nap the main sleep instead, as long as it ends before 18:00, or count a night as a nap. The choice is stored as a sleep correction with the times unchanged, the day boundary and every value made from the main sleep are recomputed, and removing the correction undoes it.

An activity's Load uses the same minute formula as the day's Load, over the heart rate the band recorded during the activity (pauses left out). The day's Load already counts every minute of heart rate once, so adding an activity never counts the same minutes twice, also when it overlaps a detected workout. Editing or deleting a detected workout is stored next to it; the detected record is kept. Merging activities makes one activity from the first start to the last end, with the pauses of each and the time between them counted as activity; its Load, zones and heart rate are worked out again over that span, the routes are joined in time order with a break between them, and the originals are kept hidden so splitting brings them back. A workout is detected from heart-rate stretches (at least half of the reserve, gaps of at most 120 seconds) and brisk-step runs (100 steps a minute or more, at most two missing minutes), joined across pauses of at most 5 minutes that are no longer than the stretches on either side and contain no sleep; it must last 10 minutes with at least 60 % of its seconds in a stretch or run, and the band also saw brisk steps or clearly more wrist motion than usual for the day; heart rate alone gives a possible workout that you can confirm, and a brisk walk of 10 minutes or more counts as well. An edit or deletion of a detected workout stays with it when a later recomputation moves its start, as long as the two overlap by at least half of the shorter one. A detected workout is called a run when at least 60 % of its minutes with a step count are at 140 steps a minute or more, and a walk when at least 60 % are brisk walking below that; a possible workout, a mixed one or one with fewer than 10 such minutes keeps the generic name. The name, the type sent to Health Connect, Apple Health and Strava, and automatic sharing by type follow it, but a type you saved for the workout always wins, also "Other".
