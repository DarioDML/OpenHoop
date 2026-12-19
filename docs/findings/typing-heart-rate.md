# Typing on a keyboard throws off a smartwatch's heart rate

> **New here?** OpenHoop is a free, open-source app for Android and iPhone that reads a WHOOP 5.0 or MG band and works out sleep, HRV, readiness and load on the phone itself. [What it does](../../README.md) · [Try it without a band](../install.md#install). This page is a small side experiment with public data, not a test of the app.

<img src="typing-heart-rate.png" width="720" alt="One row per person, 21 people. A blue dot shows the average heart rate error while typing on a phone, an orange dot the error while typing on a keyboard. Every blue dot is below 2 beats per minute. The orange dots run from 0.6 to 28.">

Wrist trackers are known to struggle when you run. This is about something much quieter: sitting still and typing.

21 people wore a Galaxy Watch 5 on one wrist and a Polar H10 chest strap. They typed on a phone and on a keyboard, about three minutes each.

| Sitting and... | People | Middle person is off by | Worst person is off by | Share of seconds more than 10 bpm off |
| --- | --- | --- | --- | --- |
| reading from a screen | 21 | 0.7 bpm | 2.7 bpm | 0.5 % |
| typing on a phone | 21 | 0.9 bpm | 1.7 bpm | 0.3 % |
| typing on a keyboard | 21 | 2.4 bpm | 28.1 bpm | 13 % |

- The keyboard was worse than the phone for **all 21 people**.
- Most people would never notice: 16 of 21 stayed within 5 bpm. For one person the watch showed 110 bpm on average while the chest strap showed 82.
- The mistakes go both ways. For some the watch read too high, for others too low.
- A second wrist device in the same study, the Empatica E4, shows the same pattern: worse on the keyboard for 20 of 23 people, with a middle error of 6.2 bpm against 1.5 on the phone.

## Why it might happen

A wrist sensor shines light into the skin and looks for the small change with every heartbeat. Moving fingers pull on tendons under the sensor, and that changes the light too. Typing on a phone mostly uses the thumbs. That is a likely explanation, not something this data proves.

## What it does not show

- It is one watch model from 2022 and one research wristband. Other watches and bands, WHOOP included, were not in the study.
- The people were 20 to 29 years old, and three minutes is short.
- The dataset does not say how hard anyone typed or how tight the watch was.

## Check it yourself

The data is [GalaxyPPG](https://zenodo.org/records/14635823) (CC BY 4.0), from Park, Zheng and Lee, "A PPG Signal Dataset Collected in Semi-Naturalistic Settings Using Galaxy Watch", Scientific Data 2025, [doi:10.1038/s41597-025-05152-z](https://doi.org/10.1038/s41597-025-05152-z). [The script](typing_heart_rate.py) needs Python and NumPy:

```
python docs/findings/typing_heart_rate.py GalaxyPPG.zip results.json
```

It compares the two devices second by second. The first 15 seconds of each task are left out, and each person's watch is shifted by one fixed delay, a few seconds at most for the watch, so that a slow display does not count as a wrong one. Only seconds the watch itself marks as valid are used.

Seen the same at your desk, or the opposite? [Tell us in the discussions.](https://github.com/DarioDML/OpenHoop/discussions)
