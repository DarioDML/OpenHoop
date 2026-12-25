# Sleep stages

> **New here?** OpenHoop is a free, open-source app for Android and iPhone that reads a WHOOP 5.0 or MG band and works out sleep, HRV, readiness and load on the phone itself, without an account or a server. [Install it](../install.md), or try it [without a band](../install.md#install). This page shows how well its sleep stages match a sleep lab.

Sleep stages are an estimate, OpenHoop's own method (level C). They are not the vendor's stages and not a sleep lab result. The classes are awake, light (N1 and N2), deep (N3) and REM, per 30-second epoch.

The app stages finished nights with version 3, described under [the standard model](#the-standard-model-version-3). It is built on version 2, which this page describes first, because it shares most of its parts, still stages a night in progress and can still be chosen.

## Version 2

The model uses three signals the band delivers: heart rate, wrist motion and beat intervals. The design follows Walch O, Huang Y, Forger D, Goldstein C, "Sleep stage prediction with raw acceleration and photoplethysmography heart rate data derived from a consumer wearable device", Sleep 2019;42(12):zsz180: heart rate and motion from the wrist plus time in the night, with beat intervals added. It is fitted on three open datasets with a sleep lab recording (polysomnography) of every night. None of them has wrist motion and beat intervals at once, so each teaches part of the model:

| Dataset | Nights | Signals used | Stages used | Licence |
| --- | --- | --- | --- | --- |
| sleep-accel: Walch O, "Motion and heart rate from a wrist-worn wearable and labeled sleep from polysomnography", version 1.0.0, PhysioNet 2019 | 31 (31 people) | Apple Watch heart rate and wrist acceleration; no beat intervals | awake, light, deep, REM | ODC-BY 1.0 |
| BOAS: López-Larraz E et al., "The Bitbrain Open Access Sleep (BOAS) dataset", OpenNeuro ds005555, version 1.1.3 | 87 (73 with motion, from 62 people) | beats from a finger pulse wave, head motion | awake, NREM, REM; its light and deep split is not used | CC0 |
| HMC: Alvarez-Estevez D, Rijsman R, "Haaglanden Medisch Centrum sleep staging database", version 1.1, PhysioNet | 52 (52 people) | beats from the ECG; no motion | awake, light, deep, REM | CC BY 4.0 |

Only the fitted coefficients ship, in `packages/analytics/src/stagesModel.ts`. `packages/analytics/test/train_stages.py` (with `stage_data.py` and `stage_features.py` beside it) is not run in CI; pointed at copies of the datasets it reproduces the coefficients, the numbers below and the test fixture.

- **Per epoch**: the mean heart rate and the mean band motion value, each from at least 10 of the 30 seconds. Beat intervals are cleaned with the relative rule of `rr.ts` and placed in time from the second the band stamped them with.
- **Features**, each against the night itself so that slow drifts and constant differences between sensors and people cancel: heart rate against its median of the hour on either side, its level, spread, steps and variability over 2 to 20 minutes and their ranks within the night; motion against the night's median from 30 seconds to 60 minutes, the most motion in 3 and 10 minutes, the share of active epochs and the time since the last and until the next motion; from the beats, the spectrum of 64 seconds of intervals (power in the LF and HF bands of the Task Force 1996 standard and in the slowest part of LF, the ratio of LF to HF, the breathing rate, how sharp its peak is and how much it varies) and SDNN, RMSSD, their ratio and the mean interval, over 2 to 15 minutes, each against its own median and MAD of the night; and the hours since the start of the period (the time lying still before sleep included) and the position in the night. Beat features count only when the night has at least 60 epochs where every beat measure can be computed, which takes at least 10 clean beats per epoch over the window and no gap over 4 seconds between beats in the 64 seconds of the spectrum; otherwise the model uses heart rate and motion alone.
- **Model**: a neural network with one hidden layer of 16 units gives the four probabilities; a finished night averages the log-probabilities of three of them. Training shows every night that has both beats and motion once with and once without its beats, so a night without usable beats falls back to heart rate and motion. Sleep-accel nights count twice, and 0 to 10 % of the beats are dropped at random, about what the band misses. A four-state hidden Markov model with transition rates counted on sleep-accel smooths the probabilities forward and backward. Its emission is (probability ÷ class share^power)^0.75; the powers were chosen by cross-validation over the training people.
- **Awake**: the epochs called awake are the ones most likely awake, as many as the night's summed probability of being awake times a share chosen by cross-validation from 0.75, 1 and 1.25 (it chose 1). The other epochs take their most likely sleep stage. Taking the most likely stage of every epoch called almost no time awake on nights with only short awakenings.

Validation: leave one sleep-accel person out, with BOAS and HMC always in training and the powers and the awake share chosen again inside each training fold (nested), over 24,498 scored epochs. Sleep-accel has no beat intervals, so these numbers are for heart rate and motion only.

| Lab \ OpenHoop | awake | light | deep | REM | agrees (recall) |
| --- | --- | --- | --- | --- | --- |
| awake | 419 | 634 | 14 | 166 | 34 % |
| light | 415 | 11,298 | 1,155 | 1,338 | 80 % |
| deep | 30 | 1,200 | 2,250 | 63 | 64 % |
| REM | 270 | 1,349 | 60 | 3,837 | 70 % |
| right when it says this (precision) | 37 % | 78 % | 65 % | 71 % | |

- Overall 72.7 % of epochs agree, Cohen's kappa 0.53 (per person median 0.54, range 0.00 to 0.76). Always answering "light" would agree on 58.0 % with kappa 0.
- As awake, NREM and REM the same predictions agree on 82.3 %, kappa 0.575.
- Light against deep: of the epochs that both the lab and OpenHoop call light or deep, 85 % agree, kappa 0.56.
- Totals over all nights are close: awake reads 0.92 times the lab's time, light 1.02, deep 0.98 and REM 0.98. A single night is less certain: per night, model minus lab, awake −1.6 minutes (SD 27.3), deep −1.0 (SD 37.7), REM −1.8 (SD 35.9). Stages are only computed inside detected sleep, so most awake epochs are short awakenings, and the model sees few of them.

Against the previous model (`stages.lr-hmm30s@1`, a logistic regression on heart rate and motion, fitted on sleep-accel alone) on the same people and the same nested procedure:

| | previous | this model | lab |
| --- | --- | --- | --- |
| Kappa, four classes | 0.39 | 0.53 | |
| Accuracy | 63.6 % | 72.7 % | |
| Kappa, night in progress | 0.34 | 0.49 | |
| Nights with a REM bout over 60 minutes | 11 of 31 | 2 | 2 |
| Nights with REM within 30 minutes of the start | 0 | 0 | 1 |
| Nights with REM outside 10 to 35 % of sleep | 14 | 5 | 5 |
| Nights with less than 5 minutes awake | 10 | 8 | 5 |

The lab column counts the same scored epochs; over whole recordings the lab has 3 nights with less than 5 minutes awake. Kappa per person rose for 25 of 31 people, by 0.14 on average (bootstrap 95 % interval 0.09 to 0.18; Wilcoxon signed-rank p = 0.00002); for a night in progress it rose for 27 of 31.

The beat part, checked on the other datasets with whole people held out (eight folds):

- BOAS, 73 nights of 62 people with beats and head motion, as awake, NREM and REM: 84.5 % agree, kappa 0.62; the same nights without their beats 81.4 %, kappa 0.53. With the beats it finds 56 % of the awake epochs instead of 45 %.
- HMC, 52 people, ECG beats and heart rate without motion, four classes: 62.6 % agree, kappa 0.44.

At home, on nights the model never saw: BIDSleep (Song T, Zhang Y, Zhou Z, Dutta J, "A Multi-Night Instantaneous Heart Rate and Accelerometry Dataset with EEG Sleep Stage Labels", version 1.0.1, PhysioNet 2026, [doi:10.13026/rees-1092](https://doi.org/10.13026/rees-1092), ODC-BY 1.0; study: Song T-A et al., IEEE Trans Biomed Eng 2025, [doi:10.1109/TBME.2025.3612158](https://doi.org/10.1109/TBME.2025.3612158)) has Apple Watch heart rate and wrist acceleration from 47 people sleeping at home, 3 to 7 nights each, with stages from an EEG headband that one sleep expert checked. Its labels come about 80 seconds after the watch's movement (pooled over 240 nights, bootstrap 95 % interval 75 to 85 s), so the loader shifts the watch's signals by that much. On the 232 nights with enough heart rate and motion (179,551 scored epochs), version 2:

- Agrees on 62.5 % of epochs, kappa 0.39 (per person median 0.39, range 0.15 to 0.57), lower than in the lab.
- Reads too little deep sleep and REM: on average 40 minutes of deep sleep a night where the headband scored 78, and 59 minutes of REM where it scored 109. Most of the missing time is called light. Awake reads 25 minutes against 18.

`train_stages.py <sleep-accel> <boas> <hmc> --quick --home <bidsleep folder>` prints these numbers for the model it has just fitted; it refits the model and rewrites the model file and the test fixture, which come out the same when nothing else changed.

A model trained with BIDSleep added (32 hidden units, class shares and transitions from sleep-accel and BIDSleep, chosen on BIDSleep folds before the final test) did better on BIDSleep people it had not seen: kappa 0.41 for the current recipe against 0.51 (both refitted for this comparison with the awake share and the powers held fixed, so the current recipe scores a little above the shipped model's 0.39), better on 197 of 232 nights, deep sleep 74 against 78 minutes and REM 98 against 109. On the 31 sleep-accel lab nights it was not better: kappa 0.533 against 0.526 (per person change −0.007, 95 % interval −0.039 to 0.027, better for 12 of 31, Wilcoxon p = 0.34), with more deep sleep than the lab (73 against 57 minutes). The rule set before the test was to ship it only if it beat the current model on the lab nights, so that model did not ship. That comparison was a one-off check outside the script. A headband at home is a weaker reference than a sleep lab, and neither dataset is this band.

## Limits that matter for this band

These hold for both versions:

- The beat intervals were learned from a finger pulse wave and from the ECG, in a lab. The band times beats optically at the wrist, with more missed and split beats, and the model has not seen that. The beat timing check that holds HRV back (`beatTiming.ts`) does not gate the stage model.
- The motion value is not the same signal. Sleep-accel has raw acceleration at about 50 Hz; for training, each second's motion is the mean distance of its samples from that second's mean vector (gravity and offset removed), the closest match to the band's `dynamic_accel_g` (stored as `motion_g`), whose exact filter is not known. BOAS motion comes from a headband. Because motion only enters relative to the night's own median, a constant scale difference cancels out (tested), but a different filter, noise floor or sampling rate still changes the shape of the values. In sleep-accel the median during sleep was about 0.002 g.
- The heart rate in sleep-accel is the watch's estimate every few seconds, interpolated to one second; the band reports every second.
- The model has not been checked against a sleep lab on a WHOOP band. Treat the stages as untested on this band.

Where stages are computed: only for the main night, inside its sleep periods, and only from band readings. For a corrected night the stages follow your corrected times, still using only what the band measured. Naps and sleep you add by hand get no stages, because the model was fitted on whole nights and uses the hours since the start of the night. When fewer than 80 % of the night's epochs have enough heart rate and motion, the app shows the reason instead of stages. Stage totals do not replace "asleep", which stays the band's own sleep detection (level B), so the two can differ. The epochs are stored in the `sleep_stages` table and are part of the export (`sleep_stages.csv`); Health Connect gets no stages. After an update that adds or changes a derived value, the app recomputes every stored day once at the next start, so older nights get the new stages as well.

For a night that is still going on (for example an alarm that waits for light sleep), a separate network uses windows that end at the epoch and references over the epochs so far, the smoothing runs forward only, and each epoch takes its most likely stage, so a stage never depends on later data. For the last epoch at 5-minute cut points it agreed on 70.1 %, kappa 0.49 (previous model 63.1 %, kappa 0.34).

## The standard model (version 3)

Version 3 (`stages.nn-ctx-hmm30s@3`, `stagesV3.ts`, model in `stagesModelV3.ts`) stages finished nights. Version 2 can be chosen instead under You & settings → Help & about → Calculation per metric → Sleep stages ("Earlier sleep stages"). Version 3 differs in four ways:

- **Context.** Next to the inputs of version 2, each epoch also sees the means of its heart rate, heart rate spread, rank in the night and motion over bands of epochs before and after it (up to 15 minutes each way), four short-movement features and twenty features that set the epoch against the rest of the night. Its beat features get the same treatment over bands of up to 4 minutes each way.
- **A second look.** A second small network reads the first network's stage probabilities over bands of up to 20 minutes each way, plus the hours since the start and the hours left, and gives the probabilities the smoothing uses. It was trained on first-network outputs for people the first network had not seen (four folds per dataset), so it learns from honest mistakes.
- **Home nights in training.** BIDSleep is added to sleep-accel, BOAS and HMC. The headband scores more deep sleep than a sleep lab, so BIDSleep gets its own output offset in training, which is left out when the app runs the model. Its labels are softened (15 % of each label spread evenly over the four stages) because a headband is a weaker reference.
- **Missing signals.** Nights with motion and no beats are trained on as well, so a night with too few beats is staged from heart rate and motion.

The class shares and the transitions come from sleep-accel, as in version 2. The smoothing settings were chosen on BOAS and HMC people, never on the lab nights.

Checked the same way as version 2, nested leave one person out on the 31 sleep-accel nights, and at home on BIDSleep with whole people held out (six folds); `train_stages_v3.py <sleep-accel> <boas> <hmc> <bidsleep> --evaluate` prints these numbers and rewrites the model file and the test fixture.

| | Version 2 | Version 3 (standard) |
| --- | --- | --- |
| Lab, 30-second stretches with the same stage (of 24,498) | 72.7 % | 74.1 % |
| Lab, kappa four classes | 0.53 | 0.57 |
| Lab, deep sleep a night (the lab scored 57 min) | 56 min | 70 min |
| Home, kappa four classes | 0.39 | 0.52 |
| Home, deep sleep a night (the headband scored 78 min) | 40 min | 58 min |

In the lab the change per person was +0.046 kappa (bootstrap 95 % interval +0.004 to +0.087), better for 18 of 31 people, Wilcoxon p = 0.066. At home it was better on 219 of 232 nights, +0.13 kappa per night. At home it agreed clearly better, and it reads deep sleep and REM closer to the headband, but in the lab it calls more deep sleep than the lab scored. The lab nights had also been used for final tests of earlier candidates, so the lab result of version 3 may be a little optimistic.

Both versions were then run on a sleep lab dataset neither had seen: AAUWSS (Djanian S, Nielsen TD, Nielsen SH, Bruun A, version 1.1, Zenodo 2025, [doi:10.5281/zenodo.16919071](https://doi.org/10.5281/zenodo.16919071), CC BY 4.0), 13 people for one night each with an Empatica E4 on the wrist. It has wrist motion and wrist beats next to the lab stages. One night had too little signal, which leaves 12 nights and 10,114 scored epochs:

| | Lab | Version 2 | Version 3 |
| --- | --- | --- | --- |
| Kappa, four classes | | 0.52 | 0.55 |
| Awake epochs found | | 39 % | 56 % |
| REM epochs found | | 68 % | 75 % |
| Awake a night | 39 min | 29 min | 50 min |
| Deep sleep a night | 77 min | 99 min | 99 min |
| REM a night | 88 min | 82 min | 87 min |

The change per night was +0.02 kappa (bootstrap 95 % interval −0.03 to +0.07), better for 8 of 12. So version 3 is not proven better in a lab.

Why it is the standard all the same: the rule set before the first test was to switch only if the lab gain was clear (p below 0.025 with the interval above zero), and it was not. That rule was later set aside, on purpose: people wear the band at home, where version 3 was better on 219 of 232 nights, and in neither lab was it worse. The home reference is a headband, which is weaker than a sleep lab. Neither version follows one person's deep sleep well from night to night, so a small change in deep sleep means little.

What differs between the two: the stages of finished nights, and through their awake epochs sleep efficiency, time to fall asleep, disturbances and sleep regularity; the Sleep score in use does not read them. The stage card and the accuracy page show the lab result of the model that staged the night. A night in progress, and the alarm that waits for light sleep, keep using version 2's separate live network. Like version 2 it has not been checked against a sleep lab on a WHOOP band.
