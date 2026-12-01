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

Dependencies point one way. `protocol` and `analytics` depend on nothing in the repository; `core` uses both; `sim` and `ble-node` use `core` and `protocol`; the apps sit on top.

## Ground rules

- **Never invent a number.** When the data does not support a value, return the reason and show it.
- **Say where a method comes from.** A new or changed method gets a row in [docs/evidence.md](docs/evidence.md) with how deeply you read the source. Own design is fine; call it that.
- **Say where a protocol fact comes from.** Add it to [docs/provenance.md](docs/provenance.md) with its source, and say whether you saw it on your own band. Facts are welcome. Someone else's code is not, unless its licence allows it and the notice is added.
- **Keep the command gate closed.** Commands that write firmware or touch certificates cannot be built in the code, and that stays so. OpenHoop never captures, replays or forges the vendor's certificate.
- **No health data in the repository.** Tests, fixtures, commits and pull requests use invented, round values only. Never your own.
- **No network by default.** A new request needs its own switch, a fixed https address in the gate (`apps/mobile/src/net`), and a paragraph in [PRIVACY.md](PRIVACY.md).
- **Bump the version that fits.** `SAMPLE_DECODER_VERSION` when the same frames are stored differently, `DAY_RECORD_VERSION` when a day record gains or changes a value (`packages/core/src/versions.ts`), so stored data is recomputed once.
- **Nothing gets lost.** [docs/coverage.md](docs/coverage.md) lists every value and where it is shown; a test checks it.
- Every text exists in English and Dutch. Layouts hold on a 360 dp wide screen with larger text.

## Setting up

[docs/building.md](docs/building.md) has the commands. In short:

```
npm install && npm test
cd apps/mobile && npm install && npx jest
```

You do not need a band: the simulated band speaks the same protocol, and the app has a demo band.

## Before you open a pull request

```
npm run lint && npm run typecheck && npm test
cd apps/mobile && npm run typecheck && npm test
```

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
