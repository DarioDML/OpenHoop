<div align="center">

<picture><source media="(max-width: 600px)" srcset="assets/readme/hero-phone.webp"><img src="assets/readme/hero.webp" width="100%" alt="OpenHoop, for WHOOP 5.0 and MG. The Today screen shows a Sleep score of 90, Readiness of 16 and Load of 13, and a morning brief that says you slept 7 h 46 min of the 8 h 41 min you needed."></picture>

# OpenHoop

A free app for Android and iPhone that reads your WHOOP 5.0 or MG band over Bluetooth.
Your phone works out your sleep, readiness and training itself. No account, no subscription, and your data stays on your phone.

[![CI](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/DarioDML/OpenHoop/actions/workflows/ci.yml)
[![Stars](https://img.shields.io/github/stars/DarioDML/OpenHoop?color=3557B7)](https://github.com/DarioDML/OpenHoop/stargazers)
[![Licence: Apache-2.0 and GPL-3.0](https://img.shields.io/badge/licence-Apache--2.0%20%2B%20GPL--3.0-3557B7)](#licence)

**[Install](#install)** · **[Which band?](#which-band-do-i-need)** · **[Contribute](#contribute)** · **[Documentation](#documentation)**

</div>

## What you get

<picture><source media="(max-width: 600px)" srcset="assets/readme/screens-phone.webp"><img src="assets/readme/screens.webp" width="100%" alt="Four screens of the app. HRV: 58 ms, inside the usual range of 51 to 60. What stood out: breathing rate and skin temperature were higher than on your own days. Sleep score: 90 out of 100, for a night from 23:03 to 06:58. Looking back: 349 days measured this year, month by month."></picture>

- **Sleep and readiness.** How long and how well you slept, and how ready you are for the day.
- **Compared with you.** What was different from your own earlier nights.
- **Training.** Load for the day, workouts, GPS routes and strength sessions.
- **Shows its work.** Tap any score to see how it was made. Too little data gives you the reason, not a guess.
- **Your data.** OpenHoop encrypts its database on your phone. Online features are off by default, each with its own switch; files you export are not encrypted, so keep them safe.

The sleep stages were checked against a sleep lab: 74 % agreement on 31 people wearing another watch, with too much deep sleep, and untested on a WHOOP band. [Full results.](docs/metrics/sleep-stages.md)

[All features](docs/features.md) · [Watch the demo](assets/openhoop.webp) (under a minute, about 13 MB)

<sub>The screens show a demo band with invented data.</sub>

<a id="does-it-work-with-my-band"></a>
<a id="will-my-band-work"></a>

## Which band do I need?

**Already wear a WHOOP 5.0 or MG? [Install the app](#install) — it is free.** First, two things that are true for every band:

> [!IMPORTANT]
> **One app per band.** A band hands each stretch of history to one app only. If you want to keep your history in WHOOP's app, keep syncing there and try OpenHoop with the demo band, because the two apps take readings away from each other. WHOOP's app can also update the firmware on its own; OpenHoop never does.
>
> **The data lock.** On recent firmware a band only shares your nights while it holds a valid certificate (a digital pass) from WHOOP. Members report that WHOOP's app renews it. OpenHoop cannot renew it and does not bypass it. Live heart rate keeps working, but without new overnight readings there is no new sleep, heart rate variability (HRV) or Readiness. [More about the data lock.](docs/band.md#the-data-lock)

| You have | What to do |
| --- | --- |
| A 5.0 or MG, and you do not use WHOOP's app | [Install OpenHoop](#install). It is free |
| A 5.0 or MG, and you want to keep your WHOOP history | Keep WHOOP's app for syncing, and try OpenHoop's demo band |
| No band, just curious | Install the app and choose the demo band. No hardware needed |
| Buying a band for OpenHoop | [Read the buying guide first](docs/buying.md): the firmware can catch you out |
| A WHOOP 4.0 or older | Not supported. [Help is wanted](https://github.com/DarioDML/OpenHoop/issues/359) |

[What we tried, band by band](docs/band.md#what-was-tried) · [Tell us how yours does](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml)

## Install

- **Android 8 or later:** [download and install the app](docs/install.md#android).
- **iPhone, iOS 16.4 or later:** [sign and install the app yourself](docs/install.md#iphone) with a computer. Syncing in the background is still being tested.

OpenHoop is not in the app stores. Nederlands: [OpenHoop installeren](docs/install.nl.md).

**Is OpenHoop useful to you?** [Give it a star on GitHub](https://github.com/DarioDML/OpenHoop). It helps other people with a band find it.

<a id="help-out"></a>
<a id="try-it-without-a-band"></a>

## Contribute

OpenHoop is a TypeScript monorepo: zero-dependency protocol and analytics packages, an Expo app for Android and iPhone, and a command line. You do not need a band. With Git and Node 22.13+, 24.3+ or 26+ (not 23 or 25), this runs a simulated band on your laptop and prints its last four days:

```
git clone https://github.com/DarioDML/OpenHoop
cd OpenHoop
npm install
npm run openhoop -- sim --days 9 --db ./openhoop-data/demo.db
npm run openhoop -- days --last 4 --db ./openhoop-data/demo.db
```

The `days` table shows Load as a whole number from 0 to 100, just like the app. Add `--json` to see the stored value on the model’s 0 to 21 scale. For example, a simulated Load of 10.5 appears as 50 in the table. A dash under Readiness is normal until there are seven earlier complete nights.

| You like | Start here |
| --- | --- |
| Code | [Good first issues](https://github.com/DarioDML/OpenHoop/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22), and [the app with its demo band](CONTRIBUTING.md#without-a-band) |
| Bytes and Bluetooth | [Fields nobody has explained yet](docs/PROTOCOL.md#open-questions) |
| Sleep or sports science | [Check a method and its sources](docs/evidence.md) |
| Testing, no code | [Report how your band does](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml), [help test the command line on macOS or Linux](https://github.com/DarioDML/OpenHoop/issues/327), or [donate band data](docs/donate-data.md) (it becomes public) |

[CONTRIBUTING.md](CONTRIBUTING.md) has the rest. Questions and ideas are welcome in [Discussions](https://github.com/DarioDML/OpenHoop/discussions), or you can [support the project](docs/support.md).

Thank you to everyone who sent code:

<a href="https://github.com/DarioDML/OpenHoop/graphs/contributors"><img src="https://contrib.rocks/image?repo=DarioDML/OpenHoop" alt="Profile pictures of the people who contributed code to OpenHoop"></a>

## Documentation

- **Using it:** [Features](docs/features.md) · [Buying a band](docs/buying.md) · [Install](docs/install.md) · [The band](docs/band.md) · [Integrations](docs/integrations.md) · [Your own AI assistant](docs/ai-assistant.md)
- **The numbers:** [How each number is made](docs/metrics.md) · [The studies](docs/evidence.md) · [Sleep stages against a sleep lab](docs/metrics/sleep-stages.md) · [Typing and heart rate](docs/findings/typing-heart-rate.md)
- **Building it:** [Architecture](docs/ARCHITECTURE.md) · [Building](docs/building.md) · [Protocol map](docs/PROTOCOL.md) · [Provenance](docs/provenance.md) · [Changelog](CHANGELOG.md)
- **The rules:** [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Legal](LEGAL.md)

## Not a medical device

OpenHoop does not diagnose, treat or monitor any condition, and makes no heart-rhythm verdict and no blood pressure value. Its numbers are estimates from a consumer sensor and from models not validated for clinical use. They are OpenHoop's own scores, not WHOOP's. Do not use them for medical decisions.

## Licence

Code under `packages/` is [Apache-2.0](LICENSE-APACHE), code under `apps/` is [GPL-3.0-only](LICENSE-GPL); [LICENSE](LICENSE) explains the split. Third-party material keeps its own licence, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

OpenHoop is an independent project, not affiliated with or endorsed by WHOOP, Inc. Created in [T3 Code](https://t3.codes).
