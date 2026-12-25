<div align="center">

<h1><picture><source media="(max-width: 600px)" srcset="assets/readme/hero-phone.webp"><img src="assets/readme/hero.webp" width="100%" alt="OpenHoop, the band app that shows its work. Open source, for WHOOP 5.0 and MG. Three scores from the demo band, each with how it is made: Sleep score 90, the sleep you got against the sleep you needed and how regular, sleepNeed.ts. Readiness 16, low: HRV, resting heart rate and sleep against your last 28 nights, readiness.ts. Load 13 of 100: every minute of heart rate, weighted by how hard it was, load.ts."></picture></h1>

OpenHoop reads your band over Bluetooth and works out sleep, HRV, readiness and load on the phone itself.<br>
**Open any score to see how it was made, from what, and how certain it is.**<br>
Free and open source. No account, no server, no subscription.

[![CI](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml)
[![Stars](https://img.shields.io/github/stars/DarioDML/OpenHoop?color=3557B7)](https://github.com/DarioDML/OpenHoop/stargazers)
[![Android and iPhone](https://img.shields.io/badge/platform-Android%20%C2%B7%20iPhone-3557B7)](docs/install.md)
[![No telemetry](https://img.shields.io/badge/telemetry-none-3557B7)](PRIVACY.md)
[![Licence: Apache-2.0 and GPL-3.0](https://img.shields.io/badge/licence-Apache--2.0%20%2B%20GPL--3.0-3557B7)](#licence)

**[Install on Android](docs/install.md#android)** · **[Install on iPhone](docs/install.md#iphone)** · **[Try it without a band](#try-it-without-a-band)** · **[Contribute](#contribute)**

</div>

> [!IMPORTANT]
> **Early, and tried on two bands.** On recent firmware the band gives its history only while it holds a certificate signed by the vendor. OpenHoop does not bypass that. Live heart rate keeps working. [Will my band work?](#will-my-band-work)

## A look inside

<picture><source media="(max-width: 600px)" srcset="assets/readme/screens-phone.webp"><img src="assets/readme/screens.webp" width="100%" alt="Four screens of the app in dark mode. HRV: 58 ms, inside the usual range of 51 to 60, with a button that says how it was made. What stood out: respiratory rate and skin temperature were higher than on your own days. Sleep: 90 of 100, with the time asleep and the time needed. Looking back: 349 days measured this year, month by month."></picture>

<details>
<summary><b>More screens:</b> Today, Load, backup and settings</summary>
<br>

| <img src="assets/screenshots/today.png" width="180" alt="Today, with the three scores, the morning brief and what stood out"> | <img src="assets/screenshots/load.png" width="180" alt="Load, 64 of 100, with the target for the day"> | <img src="assets/screenshots/copy.png" width="180" alt="Backup and files, with a locked copy, import and export"> | <img src="assets/screenshots/you.png" width="180" alt="You and settings, one searchable menu"> |
| :---: | :---: | :---: | :---: |
| Today | Load, 0 to 100 | Copy of your data | You & settings |

</details>

**From the first morning to a year of nights**, in under a minute:

<a href="assets/openhoop.webp"><picture><source media="(max-width: 600px)" srcset="assets/readme/film-poster.webp"><img src="assets/openhoop.webp" width="100%" alt="The app on an iPhone in dark mode as its history grows, one dot for each night. Day 1: Readiness counts the nights it still needs and HRV has no usual range yet. Day 9: the first Readiness score, and each night compared with your usual range. Week 5: a seven-day HRV trend against your normal. Year 1: after two nights with faster breathing and warmer skin, Readiness is low and What stood out says why; then sleep, a strength set with its rest timer, workouts found on their own, the alarm, widgets, the PDF report, the coach that stays off until you allow it, and the You and settings menu, where by default nothing leaves the phone. December: the year story, told from your own nights."></picture></a>

<sub>Every screen on this page comes from the demo band, with invented data.</sub>

## Why it is different

- **It shows its work.** Every score comes with its method and the studies behind it. Two ways to calculate something? Compare them on your own nights and pick one.
- **It says "I don't know".** When a night has too little data, you get the reason instead of a guess.
- **It compares you with you.** A night is set against your own earlier nights, not against other people.
- **It lets you hide the scores.** Stealth mode keeps recording while you find out how you feel first.
- **It gives your data back.** Encrypted on the phone, and you can take all of it out, down to your sleep stage for every 30 seconds.

### Checked against a sleep lab, misses included

The sleep stage model was run on 31 public nights that a sleep lab had scored, each time on a person it had not been trained on:

| | Sleep lab | OpenHoop |
| --- | ---: | ---: |
| Same stage, in 24,498 pieces of 30 seconds | | **74 %** |
| Deep sleep a night | 57 min | **70 min**, too much |

Those people wore another watch. On a WHOOP band the stages are still untested. [All results and where they fall short.](docs/metrics/sleep-stages.md)

[How each number is made](docs/metrics.md) · [The studies](docs/evidence.md) · [An experiment: typing on a keyboard throws off a watch's heart rate](docs/findings/typing-heart-rate.md)

> [!TIP]
> Want to follow where this goes? **Star the repository** to find it again, or choose **Watch → Custom → Releases** to hear about new versions. A star also helps other band owners find it.

## Try it without a band

**On your phone:** [install the app](docs/install.md) and choose the demo band.

**On a laptop:** a simulated band speaks the real protocol. With Git and Node 22.13, 24.3 or 26 and newer (not 23 or 25), this takes a minute or two:

```
git clone --depth 1 https://github.com/DarioDML/OpenHoop
cd OpenHoop
npm install
npm run openhoop -- sim --days 9 --db ./openhoop-data/demo.db
npm run openhoop -- days --last 4 --db ./openhoop-data/demo.db
```

```
Date        Readiness  Load  Sleep score  HRV ms  Resting HR       Slept
----------  ---------  ----  -----------  ------  ----------  ----------
2026-12-22          -  12.4           92      51          49  7 h 30 min
2026-12-23          -   3.9           91      52          50  7 h 15 min
2026-12-24         58   9.5           92      54          49  7 h 20 min
2026-12-25         40   0.0           93      52          50  8 h 17 min

Missing values and flags:
  2026-12-22  readiness: needs-history
  2026-12-23  readiness: needs-history
  2026-12-25  flag: partial-day
```

Readiness starts after seven complete nights, because it compares a night with your own earlier ones. Until then the table says why it is missing. The data is synthetic, and the database the command line writes is not encrypted.

More to try: `npm run openhoop -- triage --sim` holds a whole conversation with the simulated band, and [`decode`](docs/PROTOCOL.md#try-it-without-a-band) takes one Bluetooth frame apart. [All commands.](docs/building.md)

## Contribute

**Your first pull request is in that table.** It shows Load from 0 to 21, while the app shows 0 to 100. [Issue #331](https://github.com/DarioDML/OpenHoop/issues/331) says where to look and when it is done. No band needed.

| You like | Start here |
| --- | --- |
| TypeScript | [Good first issues](https://github.com/DarioDML/OpenHoop/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22), each with the files to change and a checklist |
| Bytes and Bluetooth | [Fields nobody has explained yet](docs/PROTOCOL.md#open-questions) |
| Screens and accessibility | [The app with its demo band](CONTRIBUTING.md#without-a-band) |
| Sleep or sports science | [Check a method and its sources](docs/evidence.md) |
| Trying things on real hardware | [Tell us how your band did](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml), [use the command line on macOS or Linux](https://github.com/DarioDML/OpenHoop/issues/327), or [help with the WHOOP 4.0](https://github.com/DarioDML/OpenHoop/issues/359) |
| None of these | [Donate band data](docs/donate-data.md) (it becomes public) or [support the project](docs/support.md) |

To run the tests of the packages and the command line, also without a band: `npm test`. The app has its own tests; [CONTRIBUTING.md](CONTRIBUTING.md) has every check. A question or an idea? [Start a discussion.](https://github.com/DarioDML/OpenHoop/discussions)

Thank you to everyone who sent code:

<a href="https://github.com/DarioDML/OpenHoop/graphs/contributors"><img src="https://contrib.rocks/image?repo=DarioDML/OpenHoop" alt="Profile pictures of the people who contributed code to OpenHoop"></a>

## Will my band work?

> [!WARNING]
> **Keep the official WHOOP app away from the band.** It can update the firmware without asking. On recent firmware (seen on 50.42, reported from 50.43 on) the band gives its history only while it holds a certificate signed by the vendor, and OpenHoop does not bypass that. Live heart rate keeps working. [More about the data lock.](docs/band.md#the-data-lock)

| Band or phone | State |
| --- | --- |
| WHOOP MG, firmware 50.43.2.0 | Works. This is the band OpenHoop is made with, and most checks were done on it |
| WHOOP 5.0 | On the one we tried, pairing, live heart rate, battery and a full history sync worked; later it stopped giving history. **More reports wanted** |
| A band whose certificate has run out | Live heart rate only, no history. [Why](docs/band.md#the-data-lock) |
| Other 5.0 and MG firmware | Not tried. **Reports wanted** |
| WHOOP 4.0 | Not supported yet. **[Help wanted](https://github.com/DarioDML/OpenHoop/issues/359)** from somebody who has one |
| WHOOP 3.0 and older | Not supported |
| Android 8.0 or later | Used every day on one phone. **Other phones wanted** |
| iPhone, iOS 16.4 or later | Pairing and syncing with the app open work on one real iPhone; background sync is still being tested. **Reports wanted** |
| Laptop command line | Windows. **macOS and Linux wanted**: not tried with a real band |
| No band | The demo band in the app and the simulated band on a laptop need no hardware |

[Tell us how yours does](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml), even if it never connected. [Which protocol facts were verified on the band, row by row.](docs/provenance.md)

## Install

| | |
| --- | --- |
| Android | [Install the APK](docs/install.md#android) |
| iPhone | [Sign and install the IPA yourself](docs/install.md#iphone) |
| No band yet | Choose the demo band in the app, or run the [simulated band on a laptop](#try-it-without-a-band) |

Nederlands: [OpenHoop installeren](docs/install.nl.md).

## What it does

- **Sleep:** sleep periods, need and debt, estimated stages, regularity, naps, corrections by hand
- **Night values:** HRV, resting heart rate, breathing rate, SpO₂, skin temperature, each against your own normal
- **Scores:** Readiness, Sleep score and Load, all 0 to 100
- **Training:** live and manual activities, GPS routes, strength sessions, detected workouts, heart rate zones
- **Health:** what stood out about a day, stress, VO₂ max, body age, cycle, symptoms, lab results, a PDF report
- **Band:** alarm and smart wake, live heart rate, raw ECG trace (MG), raw motion and optical data, settings
- **Around it:** journal, help with guided tours, coach with your own API key, widgets, Health Connect, Apple Health, Strava upload, background sync (on iPhone still being tested)
- **Your data:** in an encrypted database on the phone; a copy locked with your own passphrase that you can put back on a new phone; export whenever you like

Everything above is implemented: built into the app, with the code in [`apps/mobile`](apps/mobile/src) and [`packages`](packages). That does not mean it was tried on every band and phone; see [the table above](#will-my-band-work). Apple Health needs a paid Apple developer account.

**Experimental**, built but not yet shown to work where it matters:

- Background sync on iPhone ([code](apps/mobile/modules/smart-wake/ios))
- Smart wake on iPhone, never tried on a real iPhone ([code](apps/mobile/modules/smart-wake/ios))
- Skin temperature corrected with the second sensor, a calculation you can choose ([code](packages/analytics/src/temperature.ts))
- Laptop Bluetooth, run on Windows only ([code](packages/ble-node))

**Not yet:** an optional account with encrypted backup ([#28](https://github.com/DarioDML/OpenHoop/issues/28)) and a community plug-in ([#23](https://github.com/DarioDML/OpenHoop/issues/23)).

The [full list, with the known limits](docs/features.md).

OpenHoop has its own scores and does not reproduce the vendor's. Some constants of Load and Sleep score were fitted on one wearer, so they may suit you less well. Every value carries a level that says how it relates to the vendor's version, and shows the reason instead of a number when the data does not support one. [How each number is made.](docs/metrics.md)

<details>
<summary><b>OpenHoop next to the official app</b></summary>
<br>

| | OpenHoop | Official app |
| --- | --- | --- |
| Cost | Free, no paid tier | [A membership](https://www.whoop.com/us/en/membership/) |
| Without a membership | The app keeps working, but on recent firmware the band stops giving history when [its certificate runs out](docs/band.md#the-data-lock). Live heart rate stays | WHOOP [no longer collects, uploads or analyses your data](https://support.whoop.com/s/article/Canceling-Your-Membership?language=en_US) |
| Where the numbers are made | On your phone | With WHOOP, after an upload |
| Getting your data out | The whole database, one CSV per main table, or JSON, on the phone at any time | [CSV files by email](https://support.whoop.com/s/article/How-to-Export-Your-Data) |
| How a score is made | [Method, studies and source code](docs/metrics.md) | The vendor's own scores |
| Firmware updates for the band | Never | Yes |
| Bands it was tried on | Two | All of them |
| Install | An APK, or an IPA you sign yourself | App stores |

The scores are not the same and are not meant to be. If you want the vendor's scores, support and updates, the official app is the better choice.

</details>

## How it works

```mermaid
flowchart LR
  band["WHOOP 5.0 / MG"] -- Bluetooth --> core
  sim["Simulated band<br/>packages/sim"] --> core
  core["Session and sync<br/>packages/core"] <--> protocol["Frames and records<br/>packages/protocol"]
  core --> db[("Database<br/>on the device")]
  db --> analytics["Sleep, HRV, Readiness, Load<br/>packages/analytics"]
  analytics --> db
  db --> app["Phone app<br/>apps/mobile"]
  db --> cli["Command line<br/>apps/cli"]
```

The band gives each stretch of history once. OpenHoop therefore stores a stretch before it tells the band that it has it. The raw frames are kept too, so a better decoder can read them again; you can choose to remove older ones. In the app, anything from before the date you say the band became yours is never stored.

The parts that read bytes and compute scores have no dependencies, run without a phone and are tested without a band. [Architecture](docs/ARCHITECTURE.md) has the longer version.

## Privacy

Nothing leaves the phone unless you ask for it. There is no telemetry. Network access is off until you switch on one feature (update checks, coach, reading lab reports with Claude, maps or Strava), and then goes only to the fixed addresses that [PRIVACY.md](PRIVACY.md) lists for that feature. The database on the phone is encrypted; files you export are not, so keep those somewhere safe.

## Documentation

| For | Read |
| --- | --- |
| Using it | [Features](docs/features.md) · [Install](docs/install.md) · [The band](docs/band.md) · [Integrations](docs/integrations.md) · [Your own AI assistant](docs/ai-assistant.md) |
| Understanding the numbers | [Metrics](docs/metrics.md) · [Algorithms](docs/ALGORITHMS.md) · [Evidence](docs/evidence.md) · [Levels](docs/metrics/levels.md) |
| Building it | [Architecture](docs/ARCHITECTURE.md) · [Building](docs/building.md) · [Releasing](docs/releasing.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) |
| The protocol | [Protocol map](docs/PROTOCOL.md): how a frame is built and what is still unknown · [BLE protocol](docs/BLE_PROTOCOL.md): the developer reference for offsets, commands and sync · [Provenance](docs/provenance.md): the source and test status of every fact |
| The rules | [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Legal](LEGAL.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) |

## Stars

<a href="https://star-history.com/#DarioDML/OpenHoop&Date">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=DarioDML/OpenHoop&type=Date&theme=dark">
<img src="https://api.star-history.com/svg?repos=DarioDML/OpenHoop&type=Date" width="600" alt="Line chart of the number of GitHub stars of OpenHoop over time">
</picture>
</a>

## Not a medical device

OpenHoop does not diagnose, treat or monitor any condition, and it makes no rhythm classification and no blood pressure value. Its numbers are estimates from a consumer sensor and from models that have not been validated for clinical use. Do not use them for medical decisions.

## Licence

Code under `packages/` is [Apache-2.0](LICENSE-APACHE), code under `apps/` is [GPL-3.0-only](LICENSE-GPL); [LICENSE](LICENSE) explains the split. Third-party material keeps its own licence, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Independent project

OpenHoop is not affiliated with or endorsed by WHOOP, Inc. It lets you read a band you own, holds no vendor code, firmware or artwork, and uses no vendor account or server. [Where each protocol fact comes from](docs/provenance.md) is written down, and [Legal](LEGAL.md) explains the approach.

Created in [T3 Code](https://t3.codes).
