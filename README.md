<img src="assets/icon.svg" width="64" height="64" alt="">

# OpenHoop

Read your own WHOOP 5.0 / MG band, on your own phone. OpenHoop talks to the band over Bluetooth and works out sleep, heart rate variability, readiness and load from what it measured. No account, no server, no subscription.

> **Status: early.** Used with one MG band (firmware 50.43.2.0) on one Android phone. WHOOP 5.0 is untested. The iPhone app is walked through on simulated iPhones but was never tried on a real one. There is no release yet. [Which protocol facts were verified on the band, row by row.](docs/provenance.md)

> **Keep the official WHOOP app away from the band.** It can update the firmware without asking. From firmware 50.43 the band is reported to give its history only while it holds a certificate signed by the vendor, and OpenHoop does not bypass that. Live heart rate is reported to keep working. [More about the data lock.](docs/band.md#the-data-lock)

| <img src="assets/screenshots/today.png" width="180" alt="Today"> | <img src="assets/screenshots/hrv.png" width="180" alt="HRV"> | <img src="assets/screenshots/stood-out.png" width="180" alt="What stood out"> | <img src="assets/screenshots/copy.png" width="180" alt="Copy of your data"> |
| :---: | :---: | :---: | :---: |
| Today | A number and your usual | What stood out | Copy of your data |

Screens from the demo band, with invented data.

## What it does

- **Sleep:** sleep periods, need and debt, estimated stages, regularity, naps, corrections by hand
- **Night values:** HRV, resting heart rate, breathing rate, SpO₂, skin temperature, each against your own normal
- **Scores:** Readiness, Sleep score and Load, all 0 to 100
- **Training:** live and manual activities, GPS routes, strength sessions, detected workouts, heart rate zones
- **Health:** what stood out about a day, stress, VO₂ max, body age, cycle, symptoms, lab results, a PDF report
- **Band:** alarm and smart wake, live heart rate, raw ECG trace (MG), raw motion and optical data, settings
- **Around it:** journal, help with guided tours, coach with your own API key, widgets, Health Connect, Apple Health, Strava upload, background sync on Android
- **Your data:** in an encrypted database on the phone; a copy locked with your own passphrase that you can put back on a new phone; export whenever you like

The [full list, with the known limits](docs/features.md).

OpenHoop has its own scores and does not reproduce the vendor's. Every value carries a level that says how it relates to the vendor's version, and shows the reason instead of a number when the data does not support one. [How each number is made.](docs/metrics.md)

## Install

| | |
| --- | --- |
| Android | [Install the APK](docs/install.md#android) |
| iPhone | [Sign and install the IPA yourself](docs/install.md#iphone) |
| No band yet | Choose the demo band in the app, or run the [simulated band on a laptop](docs/building.md) |

Nederlands: [OpenHoop installeren](docs/install.nl.md).

## Privacy

Nothing leaves the phone unless you ask for it. There is no telemetry. Network access is off until you switch on one feature (coach, maps or Strava), and then goes only to that feature's fixed address. Details in [PRIVACY.md](PRIVACY.md).

## Documentation

| For | Read |
| --- | --- |
| Using it | [Features](docs/features.md) · [Install](docs/install.md) · [The band](docs/band.md) · [Integrations](docs/integrations.md) |
| Understanding the numbers | [Metrics](docs/metrics.md) · [Evidence](docs/evidence.md) · [Levels](docs/metrics/levels.md) |
| Building it | [Building](docs/building.md) · [Releasing](docs/releasing.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) |
| The protocol | [Provenance](docs/provenance.md): the source and test status of every fact |
| The rules | [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Legal](LEGAL.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) |

## Help out

Reports from real bands are the most useful thing you can send: [open an issue](https://github.com/DarioDML/OpenHoop/issues/new/choose), [contribute code](CONTRIBUTING.md), [donate data](docs/donate-data.md) or [support the project](docs/support.md).

## Not a medical device

OpenHoop does not diagnose, treat or monitor any condition, and it makes no rhythm classification and no blood pressure value. Its numbers are estimates from a consumer sensor and from models that have not been validated for clinical use. Do not use them for medical decisions.

## Licence

Code under `packages/` is [Apache-2.0](LICENSE-APACHE), code under `apps/` is [GPL-3.0-only](LICENSE-GPL); [LICENSE](LICENSE) explains the split. Third-party material keeps its own licence, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

OpenHoop is not affiliated with or endorsed by WHOOP, Inc.

Created in [T3 Code](https://t3.codes).
