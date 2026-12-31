# Contributing

Thanks for looking. Reports from real bands help most, code is welcome, and a question is fine too.

## With a band

- **Say how it went.** A [band report](https://github.com/DarioDML/OpenHoop/issues/new?template=band-report.yml) helps even when nothing worked. Another firmware, another phone and a 5.0 are worth the most.
- **Run `triage` on macOS or Linux.** Only Windows was tried. The command reads and changes nothing on the band: `npm run openhoop -- triage --share`. Paste only the safe-to-post block it prints at the end. Do not paste the rest of its output or the snapshot file it saves: they hold the serial number, address and name of your band.
- **Answer an open question.** [The protocol map](docs/PROTOCOL.md#open-questions) lists the bytes and events nobody has explained, and how to report one without giving away your own data.
- **Donate data.** [Donate your data](docs/donate-data.md) explains what goes in, what the app takes out, and that the result is public health data linked to your GitHub account.

## Without a band

The simulated band speaks the same protocol, so all of this works on a laptop:

- **Screens, texts and accessibility** in `apps/mobile`, with the demo band.
- **Scores and their tests** in `packages/analytics`: plain functions from samples to numbers.
- **Exports and imports** in `packages/core`.
- **The command line** in `apps/cli`.
- **The simulated band itself** in `packages/sim`. Its nights are almost alike, and real ones are not.
- **Documentation.** If you got stuck, that is a bug in the text.

## Where does my change go?

| Your change | Goes in |
| --- | --- |
| Bytes on the wire: frames, commands, records, events | `packages/protocol` |
| How a number is computed from samples | `packages/analytics` |
| Storage, sync, the session with the band, export, which readings and earlier days make a day (`src/engine`) | `packages/core` |
| The simulated band | `packages/sim` |
| Bluetooth on a laptop | `packages/ble-node` |
| The laptop command line | `apps/cli` |
| Screens, Bluetooth on the phone, widgets, Health Connect and Apple Health | `apps/mobile` |

Dependencies point one way. `protocol` and `analytics` depend on nothing in the repository; `core` uses both; `sim` and `ble-node` use `core` and `protocol`; the apps sit on top. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) shows how data moves through them, [docs/ALGORITHMS.md](docs/ALGORITHMS.md) how the scores are computed, and [docs/BLE_PROTOCOL.md](docs/BLE_PROTOCOL.md) what goes over Bluetooth.

## Ground rules

- **Never invent a number.** When the data does not support a value, return the reason and show it.
- **Say where a method comes from.** A new or changed method gets a row in [docs/evidence.md](docs/evidence.md) with how deeply you read the source. Own design is fine; call it that.
- **Say where a protocol fact comes from.** Add it to [docs/provenance.md](docs/provenance.md) with its source, and say whether you saw it on your own band. Facts are welcome. Someone else's code is not, unless its licence allows it and the notice is added.
- **Keep the command gate closed.** Commands that write firmware or touch certificates cannot be built in the code, and that stays so. OpenHoop never captures, replays or forges the vendor's certificate.
- **No health data in the repository.** It is public, and so is the edit history of every pull request and issue. Tests, fixtures, docs, commits and pull requests use invented, round values only. Never your own, not even one number read off a screenshot.
- **No network by default.** A new request needs its own switch, a fixed https address in the gate (`apps/mobile/src/net`), and a paragraph in [PRIVACY.md](PRIVACY.md).
- **Bump the version that fits.** `SAMPLE_DECODER_VERSION` when the same frames are stored differently, `DAY_RECORD_VERSION` when a day record gains or changes a value (`packages/core/src/versions.ts`), so stored data is recomputed once.
- **Nothing gets lost.** [docs/coverage.md](docs/coverage.md) lists every value and where it is shown; a test checks it.
- Every text exists in English and Dutch. Layouts hold on a 360 dp wide screen with larger text.

## Setting up

You need Git and Node 22.13 or a later 22, 24.3 or a later 24, or 26 and newer. Expo does not support Node 23 or 25. `.nvmrc` names the version CI uses (`nvm use` picks it up). Building the Android app also needs JDK 17. [docs/building.md](docs/building.md) has the other commands. In short:

```
npm install && npm test
cd apps/mobile && npm install && npm test
```

The app is its own npm project and reads the packages by path, so install the root first. The second line is only needed for the phone app. Running the app itself needs the Android SDK, or a Mac with Xcode.

You do not need a band: the simulated band speaks the same protocol, and the app has a demo band.

## Before you open a pull request

```
npm run lint && npm run typecheck && npm test
cd apps/mobile && npx expo customize tsconfig.json && npm run typecheck && npm test
```

On GitHub's runners the package tests take about 6 minutes in total and the app tests about 6 minutes, each split over parallel jobs. One computer runs them in one go and can take longer. Both start several workers; if tests time out or the computer runs out of memory, use fewer: `npm test -- --maxWorkers=2` for the packages, `npm test -- --maxWorkers=2` in `apps/mobile` for the app.

Only documentation changed? Then you can leave these to the checks on the pull request. `npx expo customize tsconfig.json` makes the list of screens that the typecheck compares links with; without it a wrong link passes on your computer and fails on the pull request. If it changes `tsconfig.json`, leave that change out of your commit.

## Tests

The packages and the command line are tested with Vitest (`packages/*/test`, `apps/cli/test`), the app with Jest (`apps/mobile/__tests__`). One file or folder: add its path, as in `npm test -- packages/protocol` from the repository root, or `npm test -- __tests__/<file>` from `apps/mobile` for the app. A fix comes with a test that fails without it. Use the simulated band (`packages/sim`) rather than hand-made bytes where you can, and remember that it cannot show what a real band does.

A change to reassembly, decoding or history sync also has to pass the replay and fuzz tests in `packages/sim`. They use fixed seeds and run with `npx vitest run`; a failure prints its seed and the command that runs only that one. `packages/sim/README.md` describes them.

## Commits and pull requests

- One topic per pull request, branched from `master` as `feature/...` or `fix/...`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org) and say why.
- Say what changed, what you checked and what you did not. For protocol changes, say on which band and firmware.
- TypeScript is strict: no `any`, no non-null assertions, and no type assertions other than `as const`. Prove a type with a guard, narrowing or a generic. Lint enforces this in the sources under `packages/` and `apps/`; `eslint.config.js` lists the few files that are exempt.

## Reporting

- A bug or a number that looks wrong: [open an issue](https://github.com/DarioDML/OpenHoop/issues/new/choose). Issues are public: leave out health values and serial numbers.
- A security problem: see [SECURITY.md](SECURITY.md).
- A change in how something works for users: open an issue first, so nobody builds the wrong thing.

## Licence

By contributing you agree that your work is licensed as the directory it goes in: Apache-2.0 under `packages/`, GPL-3.0-only under `apps/`.
