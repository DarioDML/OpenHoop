<div align="center">

<img src="assets/icon.svg" width="96" height="96" alt="">

# OpenHoop

**Your band. Your phone. Your numbers.**<br>
OpenHoop reads a WHOOP 5.0 or MG and works out sleep, HRV, readiness and load on the phone itself, and shows you how.<br>
No account, no server, no subscription.

[![CI](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml)
[![Licence: Apache-2.0 and GPL-3.0](https://img.shields.io/badge/licence-Apache--2.0%20%2B%20GPL--3.0-3557B7)](#licence)
[![Android and iPhone](https://img.shields.io/badge/platform-Android%20%C2%B7%20iPhone-3557B7)](docs/install.md)
[![No telemetry](https://img.shields.io/badge/telemetry-none-3557B7)](PRIVACY.md)

[Install](#install) · [What it does](#what-it-does) · [How each number is made](docs/metrics.md) · [Try it without a band](#try-it-without-a-band) · [Ask a question](https://github.com/DarioDML/OpenHoop/discussions)

<img src="assets/openhoop.webp" width="800" alt="The app on an iPhone in dark mode as its history grows, one dot for each night. Day 1: Readiness counts the nights it still needs and HRV has no usual range yet. Day 9: the first Readiness score, and each night compared with your usual range. Week 5: a seven-day HRV trend against your normal. Year 1: after two nights with faster breathing and warmer skin, Readiness is low and What stood out says why; then sleep, a strength set with its rest timer, workouts found on their own, the alarm, widgets, the PDF report, the coach that stays off until you allow it, and the You and settings menu, where by default nothing leaves the phone. December: the year story, told from your own nights.">

The app from its first day to its year story. Screens from the demo band, with invented data.

</div>

> [!NOTE]
> **Status: early.** Used with one MG band (firmware 50.43.2.0) and one WHOOP 5.0 on one Android phone. The iPhone app is walked through on simulated iPhones and used on one real iPhone, installed with SideStore. [Which protocol facts were verified on the band, row by row.](docs/provenance.md)

> [!WARNING]
> **Keep the official WHOOP app away from the band.** It can update the firmware without asking. From firmware 50.43 the band is reported to give its history only while it holds a certificate signed by the vendor, and OpenHoop does not bypass that. Live heart rate is reported to keep working. [More about the data lock.](docs/band.md#the-data-lock)

| <img src="assets/screenshots/today.png" width="180" alt="Today"> | <img src="assets/screenshots/hrv.png" width="180" alt="HRV"> | <img src="assets/screenshots/stood-out.png" width="180" alt="What stood out"> | <img src="assets/screenshots/copy.png" width="180" alt="Copy of your data"> |
| :---: | :---: | :---: | :---: |
| Today | A number and your usual | What stood out | Copy of your data |
| <img src="assets/screenshots/sleep.png" width="180" alt="Sleep score"> | <img src="assets/screenshots/load.png" width="180" alt="Load"> | <img src="assets/screenshots/looking-back.png" width="180" alt="Looking back"> | <img src="assets/screenshots/you.png" width="180" alt="You and settings"> |
| Sleep against what you needed | Load, 0 to 100 | Your year, looking back | You & settings |

## Why you might like it

- **You can see where a number comes from.** Every score explains itself, with the method and the studies behind it. Two ways to calculate something? Compare them on your own nights and pick one.
- **It says "I don't know".** When a night has too little data, you get the reason instead of a guess.
- **It was checked against a sleep lab.** On 31 public lab nights the sleep stages agreed 73 % of the time, and the page also says [where they fall short](docs/metrics/sleep-stages.md). Those people wore another watch, not this band.
- **You can hide the scores.** Stealth mode keeps recording while you find out how you feel first.
- **Your data is really yours.** Encrypted on the phone, and you can take all of it out, down to your sleep stage for every 30 seconds.

## What it does

- **Sleep:** sleep periods, need and debt, estimated stages, regularity, naps, corrections by hand
- **Night values:** HRV, resting heart rate, breathing rate, SpO₂, skin temperature, each against your own normal
- **Scores:** Readiness, Sleep score and Load, all 0 to 100
- **Training:** live and manual activities, GPS routes, strength sessions, detected workouts, heart rate zones
- **Health:** what stood out about a day, stress, VO₂ max, body age, cycle, symptoms, lab results, a PDF report
- **Band:** alarm and smart wake, live heart rate, raw ECG trace (MG), raw motion and optical data, settings
- **Around it:** journal, help with guided tours, coach with your own API key, widgets, Health Connect, Apple Health, Strava upload, background sync (on iPhone still being tested)
- **Your data:** in an encrypted database on the phone; a copy locked with your own passphrase that you can put back on a new phone; export whenever you like

The [full list, with the known limits](docs/features.md).

OpenHoop has its own scores and does not reproduce the vendor's. Every value carries a level that says how it relates to the vendor's version, and shows the reason instead of a number when the data does not support one. [How each number is made.](docs/metrics.md)

## Small experiments

Things we found while checking the numbers, with the data and the script next to them:

- [Typing on a keyboard throws off a smartwatch's heart rate](docs/findings/typing-heart-rate.md). Typing on a phone does not.
- [How close wrist sleep stages get to a sleep lab](docs/metrics/sleep-stages.md), one night at a time.

## Install

| | |
| --- | --- |
| Android | [Install the APK](docs/install.md#android) |
| iPhone | [Sign and install the IPA yourself](docs/install.md#iphone) |
| No band yet | Choose the demo band in the app, or run the [simulated band on a laptop](docs/building.md) |

Nederlands: [OpenHoop installeren](docs/install.nl.md).

### Try it without a band

On a laptop with Node 22.13 or newer, the simulated band fills a database and prints the days:

```
git clone https://github.com/DarioDML/OpenHoop && cd OpenHoop && npm install
npm run openhoop -- sim --days 9 --db ./openhoop-data/demo.db
npm run openhoop -- days --db ./openhoop-data/demo.db
```

Readiness appears after seven complete nights, because it compares a night with your own earlier ones. [More commands.](docs/building.md)

## Privacy

Nothing leaves the phone unless you ask for it. There is no telemetry. Network access is off until you switch on one feature (coach, maps or Strava), and then goes only to that feature's fixed address. Details in [PRIVACY.md](PRIVACY.md).

## Documentation

| For | Read |
| --- | --- |
| Using it | [Features](docs/features.md) · [Install](docs/install.md) · [The band](docs/band.md) · [Integrations](docs/integrations.md) · [Your own AI assistant](docs/ai-assistant.md) |
| Understanding the numbers | [Metrics](docs/metrics.md) · [Evidence](docs/evidence.md) · [Levels](docs/metrics/levels.md) |
| Building it | [Building](docs/building.md) · [Releasing](docs/releasing.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) |
| The protocol | [Provenance](docs/provenance.md): the source and test status of every fact |
| The rules | [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Legal](LEGAL.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) |

## Help out

Want to see where this goes? Star the repository, or choose **Watch → Custom → Releases** to hear about new versions. A star also helps other band owners find it.

Reports from real bands are the most useful thing you can send: [open an issue](https://github.com/DarioDML/OpenHoop/issues/new/choose), [contribute code](CONTRIBUTING.md), [donate data](docs/donate-data.md) or [support the project](docs/support.md).

A question, an idea or a band that behaves differently: [start a discussion](https://github.com/DarioDML/OpenHoop/discussions).

## Not a medical device

OpenHoop does not diagnose, treat or monitor any condition, and it makes no rhythm classification and no blood pressure value. Its numbers are estimates from a consumer sensor and from models that have not been validated for clinical use. Do not use them for medical decisions.

## Licence

Code under `packages/` is [Apache-2.0](LICENSE-APACHE), code under `apps/` is [GPL-3.0-only](LICENSE-GPL); [LICENSE](LICENSE) explains the split. Third-party material keeps its own licence, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

OpenHoop is not affiliated with or endorsed by WHOOP, Inc.

Created in [T3 Code](https://t3.codes).
