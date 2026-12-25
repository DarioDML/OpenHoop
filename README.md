<div align="center">

<picture><source media="(max-width: 600px)" srcset="assets/readme/hero-phone.webp"><img src="assets/readme/hero.webp" width="100%" alt="Every night, on your phone. Open source, for WHOOP 5.0 and MG. A row of dots, one for each night, runs into a phone with the Today screen: Sleep score 90, Readiness 16, Load 13 and a short morning brief."></picture>

# OpenHoop

A free app for Android and iPhone that reads your WHOOP 5.0 or MG band over Bluetooth.
It works out your sleep, recovery and training on the phone itself. No account, no server.

[![CI](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml)
[![Stars](https://img.shields.io/github/stars/DarioDML/OpenHoop?color=3557B7)](https://github.com/DarioDML/OpenHoop/stargazers)
[![Licence: Apache-2.0 and GPL-3.0](https://img.shields.io/badge/licence-Apache--2.0%20%2B%20GPL--3.0-3557B7)](#licence)

**[Install](#install)** · **[Which band?](#which-band-do-i-need)** · **[Contribute](#contribute)** · **[Documentation](#documentation)**

</div>

> [!NOTE]
> OpenHoop is young and was tried on two bands so far. Thinking of buying one? [Read this first.](docs/buying.md)

## What you get

<picture><source media="(max-width: 600px)" srcset="assets/readme/screens-phone.webp"><img src="assets/readme/screens.webp" width="100%" alt="Four screens of the app. HRV: 58 ms, inside the usual range of 51 to 60. What stood out: breathing rate and skin temperature were higher than on your own days. Sleep: 90 of 100, with the time asleep and the time needed. Looking back: 349 days measured this year, month by month."></picture>

- **Your night.** How long and how well you slept, and how ready you are for the day.
- **Your normal.** What was different from your own earlier nights.
- **Your training.** Load for the day, workouts, GPS routes and strength sessions.
- **The how.** Open any score to see how it was made. With too little data you get the reason, not a guess.
- **Your data.** Encrypted on your phone and yours to export. Nothing goes online until you allow it.

[All features](docs/features.md) · [Watch the film](assets/openhoop.webp) (under a minute, 12.7 MB)

<sub>The screens show a demo band with invented data.</sub>

<a id="does-it-work-with-my-band"></a>
<a id="will-my-band-work"></a>

## Which band do I need?

| You have | What to do |
| --- | --- |
| A WHOOP 5.0 or MG | [Install the app](#install) and try it |
| No band, and you want one | Read the [buying guide](docs/buying.md) before you pay |
| No band, just curious | Install the app and choose the demo band |
| A WHOOP 4.0 or older | Not supported. [You can help with the 4.0](https://github.com/DarioDML/OpenHoop/issues/359) |

**One thing to know first.** On recent firmware (the band's own software), a band only shares your nights while it holds a valid certificate from WHOOP. WHOOP's app renews it for members. OpenHoop cannot renew it and does not bypass it. Without it you keep live heart rate, but get no new sleep, heart rate variability (HRV) or Readiness.

[What we tried, band by band](docs/band.md#what-was-tried) · [Tell us how yours does](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml)

## Install

- **Android 8 or later:** [install the APK](docs/install.md#android)
- **iPhone, iOS 16.4 or later:** [sign and install the app yourself](docs/install.md#iphone). Syncing in the background is still being tested.

OpenHoop is not in the app stores. Nederlands: [OpenHoop installeren](docs/install.nl.md).

<a id="help-out"></a>
<a id="try-it-without-a-band"></a>

## Contribute

You do not need a band. This runs a simulated one on your laptop and shows its last four days, with Git and Node 22.13, 24.3 or 26:

```
git clone https://github.com/DarioDML/OpenHoop
cd OpenHoop
npm install
npm run openhoop -- sim --days 9 --db ./openhoop-data/demo.db
npm run openhoop -- days --last 4 --db ./openhoop-data/demo.db
```

**A good first change:** the Load column you just saw goes from 0 to 21, while the app shows 0 to 100. [Issue #331](https://github.com/DarioDML/OpenHoop/issues/331) explains how to fix that.

| You like | Start here |
| --- | --- |
| Code | [Good first issues](https://github.com/DarioDML/OpenHoop/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22), and [the app with its demo band](CONTRIBUTING.md#without-a-band) |
| Bytes and Bluetooth | [Fields nobody has explained yet](docs/PROTOCOL.md#open-questions) |
| Sleep or sports science | [Check a method and its sources](docs/evidence.md) |
| Testing, no code | [Report how your band does](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml) or [donate band data](docs/donate-data.md) (it becomes public) |

[CONTRIBUTING.md](CONTRIBUTING.md) has the rest. Questions and ideas are welcome in [Discussions](https://github.com/DarioDML/OpenHoop/discussions).

Thank you to everyone who sent code:

<a href="https://github.com/DarioDML/OpenHoop/graphs/contributors"><img src="https://contrib.rocks/image?repo=DarioDML/OpenHoop" alt="Profile pictures of the people who contributed code to OpenHoop"></a>

## Documentation

- **Using it:** [Features](docs/features.md) · [Buying a band](docs/buying.md) · [Install](docs/install.md) · [The band](docs/band.md) · [Integrations](docs/integrations.md) · [Your own AI assistant](docs/ai-assistant.md)
- **The numbers:** [How each number is made](docs/metrics.md) · [The studies](docs/evidence.md) · [Sleep stages against a sleep lab](docs/metrics/sleep-stages.md) · [Algorithms](docs/ALGORITHMS.md) · [Levels](docs/metrics/levels.md) · [Typing and heart rate](docs/findings/typing-heart-rate.md)
- **Building it:** [Architecture](docs/ARCHITECTURE.md) · [Building](docs/building.md) · [Protocol map](docs/PROTOCOL.md) · [BLE protocol](docs/BLE_PROTOCOL.md) · [Provenance](docs/provenance.md) · [Releasing](docs/releasing.md) · [Changelog](CHANGELOG.md)
- **The rules:** [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Legal](LEGAL.md) · [Support the project](docs/support.md)

## Not a medical device

OpenHoop does not diagnose, treat or monitor any condition. Its numbers are estimates from a consumer sensor. They are OpenHoop's own scores, not WHOOP's. Do not use them for medical decisions.

## Licence

Code under `packages/` is [Apache-2.0](LICENSE-APACHE), code under `apps/` is [GPL-3.0-only](LICENSE-GPL); [LICENSE](LICENSE) explains the split. Third-party material keeps its own licence, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

OpenHoop is an independent project, not affiliated with or endorsed by WHOOP, Inc. Created in [T3 Code](https://t3.codes).
