# Contributing

Thanks for looking. Reports from real bands help most, code is welcome, and a question is fine too.

## Where does my change go?

| Your change | Goes in |
| --- | --- |
| Bytes on the wire: frames, commands, records, events | `packages/protocol` |
| How a number is computed from samples | `packages/analytics` |
| Storage, sync, the session with the band, export, recomputing days | `packages/core` |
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

You need Git and Node 22.13 or newer. CI runs on Node 24. [docs/building.md](docs/building.md) has the other commands. In short:

```
npm install && npm test
cd apps/mobile && npm install && npm test
```

The app is its own npm project and reads the packages by path, so install the root first.

You do not need a band: the simulated band speaks the same protocol, and the app has a demo band.

## Before you open a pull request

In the root, for the packages and the command line:

```
npm run lint
npm run typecheck
npm test
```

In `apps/mobile`:

```
npx expo customize tsconfig.json
npx tsc --noEmit
npm test
```

The first line generates Expo Router's route types, as CI does, so that the type check catches a link to a screen that does not exist. Without it the check passes locally and fails on the pull request. If it changes `tsconfig.json`, leave that change out of your commit.

## Tests

The packages and the command line are tested with Vitest (`packages/*/test`, `apps/cli/test`), the app with Jest (`apps/mobile/__tests__`). One file or folder: add its path, as in `npm test -- packages/protocol`. A fix comes with a test that fails without it. Use the simulated band (`packages/sim`) rather than hand-made bytes where you can, and remember that it cannot show what a real band does.

## Commits and pull requests

- One topic per pull request, branched from `master` as `feature/...` or `fix/...`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org) and say why.
- Say what changed, what you checked and what you did not. For protocol changes, say on which band and firmware.
- TypeScript is strict: no `any`, no non-null assertions.

## Reporting

- A bug or a number that looks wrong: [open an issue](https://github.com/DarioDML/OpenHoop/issues/new/choose). Leave out health values and serial numbers you do not want to be public.
- A security problem: see [SECURITY.md](SECURITY.md).
- A change in how something works for users: open an issue first, so nobody builds the wrong thing.

## Licence

By contributing you agree that your work is licensed as the directory it goes in: Apache-2.0 under `packages/`, GPL-3.0-only under `apps/`.
