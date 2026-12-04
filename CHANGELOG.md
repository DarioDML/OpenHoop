# Changelog

What changed for the people who use OpenHoop. Each version has up to three parts: **New**, **Better numbers** (a value is computed differently, and why) and **Fixes**. Stored days are recomputed when a calculation changes.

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
