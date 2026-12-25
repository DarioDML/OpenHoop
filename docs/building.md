# Building

## Run it

You need Node 22.13 or a later 22, 24.3 or a later 24, or 26 and newer; Expo does not support 23 or 25. `.nvmrc` names the version CI uses. The Android app also needs JDK 17.

```
npm install
npm test
npm run openhoop -- sim --days 3 --db ./openhoop-data/demo.db
npm run openhoop -- days --db ./openhoop-data/demo.db
```

The `sim` command fills a database from the simulated band. The `days` command prints the day records: readiness, load, sleep, HRV and resting heart rate.

Run `npm run openhoop -- help` for the other commands: `triage`, `live`, `sync`, `recompute`, `compare`, `export`, `decode`, `profile`. Commands that use Bluetooth from a laptop were run against a WHOOP 5.0 on Windows; on macOS and Linux they are not tested yet. Add `--sim` to use the simulated band instead.

The phone app is an Expo app for Android and iOS. To run it from source on Android (it needs the Android SDK and an emulator or a device, and it is a development build, not Expo Go):

```
cd apps/mobile && npm install && npx expo run:android
```

On a Mac with Xcode, `npx expo run:ios` does the same for iOS. The app can use the real band or a built-in demo band.

## Package map

| Path | What it is |
| --- | --- |
| `packages/protocol` | Bluetooth frame format, decoders, encoders, command table and the safety lock on commands. No dependencies. |
| `packages/analytics` | Pure functions from samples to nightly values and scores. |
| `packages/core` | Transport and storage interfaces, session, lock detection, sync engine, database schema, pipeline, export. |
| `packages/sim` | A simulated band that speaks the real protocol, with fault injection. |
| `packages/ble-node` | Bluetooth transport for Node on a laptop. Run against a real band on Windows only. |
| `apps/cli` | The laptop workbench: `npm run openhoop`. |
| `apps/mobile` | The Expo app for Android and iOS. |

Dependencies point one way: `protocol` and `analytics` depend on nothing here, `core` uses both, `sim` and `ble-node` use `core` and `protocol`, and the apps sit on top. [Architecture](ARCHITECTURE.md) shows the data flow.

## Automatic builds

`CI` (`.github/workflows/ci.yml`) runs on every pull request and is the only check a merge waits for. A pull request runs only the parts its files can affect (`scripts/ci/affected.mjs`); the `Packages and CLI` and `Mobile app` checks pass when every part passed or was not needed. On pull requests, both `CI` and `App builds` also publish interactive verification reports, scoring diffs, and Android/iOS screenshot galleries directly to GitHub's **Pull Request Artifacts** tab — see [Pull Request Artifacts](pr-artifacts.md).

The `App builds` workflow (`.github/workflows/apps.yml`) builds the Android APK and runs the iOS check (`.github/workflows/ios.yml`, see [How iOS is checked](#how-ios-is-checked)). How much it does depends on why it runs:

| When | Android | iOS |
| --- | --- | --- |
| Pull request that changes the native setup | arm64 + x86_64 APK, launched on an emulator | short check: launch the demo and open every tab |
| Such a pull request labelled `full-ios` (for any other branch, start a manual run on it) | same | every suite |
| Merge to `master` that changes the app or `packages/` | arm64 dev APK, no emulator | none |
| Every night at 02:17 UTC, if `master` changed since the last nightly run that passed | arm64 + x86_64 APK, launched on an emulator | every suite |
| Manual run from the Actions tab | arm64 + x86_64 APK, launched on an emulator | every suite (untick **full_ios** for the short check), plus the unsigned IPA |
| `v*` tag | arm64 + armeabi-v7a, signed with the release key | every suite, plus the unsigned IPA |

To install the newest dev APK from `master` on a phone:

```sh
gh run download --repo DarioDML/OpenHoop --name openhoop-android \
  "$(gh run list --repo DarioDML/OpenHoop --workflow apps.yml --branch master --event push --status success --limit 1 --json databaseId --jq '.[0].databaseId')"
adb install -r OpenHoop-android.apk
```

Every APK except a release's is signed with the public debug key: fine for testing, but anyone could sign an update for it. It cannot update an install of a release APK, and the other way round. The app reads its own signing key: only an app signed with the release key offers to update itself, any other links to the release page. For releases and installing on a phone, see [Releasing](releasing.md) and [Install](install.md).

## How iOS is checked

The app is used on one real iPhone, which is not at hand for every change. So iOS is checked on a GitHub-hosted Mac:

- Every screen is opened on a large and a small simulated iPhone, light and dark, in English and Dutch, with normal and larger text. The run fails when a screen does not exist, the app crashes or a permission is missing. The screenshots are kept with the run.
- Flows are tapped through: the demo band, quick actions, sheets, keyboards, notifications, sharing, the swipe back, Apple Health permission and sync, and the self-test, which reads a lab report as text and as a scan.
- A simulator has no Bluetooth. A second build therefore replaces CoreBluetooth under the Bluetooth library with Nordic's CoreBluetoothMock, and the simulated band of `packages/sim` answers over a local socket. The run pairs, reads the band's settings, syncs its history and writes the result to Apple Health. The app's own code and the Bluetooth library are the real ones.
- The IPA is checked for its version, permissions, translations, entitlements, widget extension and signature.

What this cannot show: Apple's Bluetooth radio, the pairing dialog, how long iOS lets the app run at night, and signing with a real Apple ID.

### The film

The film on the [features page](features.md) is filmed on the same simulated iPhone, in dark mode, with the demo band. It shows the app at four lengths of history: day 1, day 9, week 5 and one year.

1. On a throwaway branch, build one simulator app per stage with `EXPO_PUBLIC_DEMO_HISTORY_DAYS` set to 1, 9, 36 and 365. Raise the demo's history limit (`demoHistory.ts`, `MAX_DEMO_BACKLOG_DAYS`) for the long ones, and the simulated band's memory (`RING_PAGES` in `packages/sim/src/ring.ts`, about 21 days) so it can hold them. A year takes about three hours to load on the runner, so raise the Maestro waits in `start.yaml` and the job's `timeout-minutes` too. Open the year story early in `lookBack/types.ts` when filming before 27 December. The simulated band's nights are almost alike, so a year of them looks flat and any change pushes Readiness to the floor. For the film, give `packages/sim/src/physiology.ts` a life: night-to-night spread, later weekend nights, a slow gain in fitness, a flu week, a holiday, a few nights of jet lag, and the start of a cold in the last two nights, so Today and What stood out have something to say.
2. In `.github/workflows/ios.yml` on that branch, add one `check` matrix entry per stage with `suite: video` and `appearance: dark`, point `run.sh` at that stage's app, and pass the stage to the run step as `VIDEO_STAGE` (`d01`, `d09`, `d36` or `d365`). The simulated band lives on UTC+1 and wakes around 07:00: set the runner's clock to that zone (`sudo ln -sf /usr/share/zoneinfo/Europe/Brussels /etc/localtime`) and start the run after about 06:45 UTC, so every stage opens on a finished night. `e2e/ios/suites/video.sh` films each scene in `e2e/ios/video/scenes` whose name starts with the stage. The clips come with the run's artifact, under `video/`. Keep the `screens-large` entry, also dark, on the long app: step 3 uses its screenshots.
3. Put the clips in one folder and run `node apps/mobile/e2e/ios/video/prepare.mjs <clips> <screens>` with ffmpeg and ffprobe on the path. `<screens>` holds the dark screenshots of the `screens` suite on a large iPhone, for the features the film shows without filming them. It takes a still of each screen, and stitches each filmed scroll into one tall page, so the film can scroll it smoothly. The frame times are listed at the top of the script. It writes to `e2e/ios/video/film/assets` and `film/work`, which git ignores.
4. The film is a [HyperFrames](https://hyperframes.heygen.com) composition, `e2e/ios/video/film/index.html`: captions, timing, taps and transitions are in its script. In that folder, `npx hyperframes@0.10.45 snapshot --at 4,12` shows single frames and `npx hyperframes@0.10.45 render -o openhoop.mp4` renders it (Node 22.19 or newer, with network access for GSAP; set `HYPERFRAMES_NO_TELEMETRY=1` to send no usage counters). The animation is that render as WebP: `ffmpeg -i openhoop.mp4 -vf fps=15,scale=960:-2:flags=lanczos -c:v libwebp_anim -q:v 90 -compression_level 6 -preset picture -loop 0 assets/openhoop.webp`. Keep the quality near 90: lower settings break the dark, soft background into blocks and bands.

Delete the throwaway branch afterwards. The shipped app keeps its one-day demo.
