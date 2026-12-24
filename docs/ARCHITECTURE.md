# Architecture

How OpenHoop is put together. It is one TypeScript codebase: portable packages that hold the logic, an Expo app for Android and iPhone, and a command-line tool. There is no OpenHoop server. The phone talks to the band, keeps the data, and works out the scores.

- [Packages](#packages)
- [From band to screen](#from-band-to-screen)
- [History sync](#history-sync)
- [Storage and encryption](#storage-and-encryption)
- [Syncing in the background](#syncing-in-the-background)
- [The simulated band](#the-simulated-band)

The wire format is in [BLE_PROTOCOL.md](BLE_PROTOCOL.md), the scoring mathematics in [ALGORITHMS.md](ALGORITHMS.md).

## Packages

| Path | Package | What it holds |
| --- | --- | --- |
| `packages/protocol` | `@openhoop/protocol` | Frames, commands, record decoders and encoders, the GATT table, and small type guards (`@openhoop/protocol/guards`) |
| `packages/analytics` | `@openhoop/analytics` | Pure calculations: sleep, HRV, Readiness, Load and more |
| `packages/core` | `@openhoop/core` | Session, history sync, live heart rate, the SQLite store, the engine that makes days out of readings, and the pipeline between the store and that engine |
| `packages/sim` | `@openhoop/sim` | A simulated band and synthetic history |
| `packages/ble-node` | `@openhoop/ble-node` | Laptop Bluetooth for Node |
| `apps/cli` | | The `openhoop` command line |
| `apps/mobile` | | The Android and iPhone app (its own npm project) |

An arrow means "depends on". `protocol` and `analytics` depend on nothing else in the repository.

```mermaid
flowchart TD
  mobile[apps/mobile] --> core
  mobile --> protocol
  mobile --> analytics
  mobile --> sim
  cli[apps/cli] --> core
  cli --> protocol
  cli --> analytics
  cli --> sim
  cli --> blenode[ble-node]
  blenode --> core
  blenode --> protocol
  sim --> core
  sim --> protocol
  core --> protocol
  core --> analytics
```

The packages must also run inside the app, so `eslint.config.js` refuses Node globals and Node imports in them. Node-only code sits behind `@openhoop/core/node` and in `ble-node`. The app is installed separately (`apps/mobile/package.json`) and reads the packages' source directly.

The boundary between the band and everything else is the `Transport` interface in `packages/core/src/transport.ts`: scan, connect, services, read, write, subscribe, bond and disconnect, and optionally reading the signal strength and choosing a fast or a slower link. Three things implement it: the app's Bluetooth layer (`apps/mobile/src/ble`), `ble-node`, and `SimBand`.

## From band to screen

```mermaid
flowchart LR
  band[(Band)] -->|notifications| transport[Transport]
  sim[SimBand] -.->|same interface| transport
  transport --> reassembler[Reassembler: frames and checksums]
  reassembler --> session[Session: decode and match replies]
  session --> sync[syncHistory]
  session --> live[recordHeartRate]
  sync --> store[(SQLite store)]
  live --> store
  store --> pipeline[recomputeDays]
  pipeline --> engine[Calculation engine]
  engine --> analytics[analytics functions]
  analytics --> engine
  engine --> pipeline
  pipeline --> store
  store --> controller[App controller]
  controller --> ui[Screens, widgets, notifications]
```

1. **Framing.** Each notify characteristic has its own `Reassembler`, which checks both checksums and resynchronises after damaged bytes.
2. **Decoding.** `Session` turns frames into packets (`decodeValidatedFrame`) and matches command replies.
3. **Storing.** A history sync stores each chunk's raw frames, the samples decoded from them, events, console lines and sync state together. The raw frames let a later decoder read old data again (`rebuildFromRaw`, `redecode.ts`) for as long as they are kept.
4. **Scoring.** `recomputeDays` (`packages/core/src/pipeline.ts`) reads the stored samples, hands them to the engine in `packages/core/src/engine` and writes the days that come out, starting from the earliest day that new data affects. The engine reads no store, clock, locale or time zone: all of that is passed in, and a test fails if it changes (`enginePurity.test.ts`). Each day also comes with a breakdown of what its Sleep, HRV, Readiness and Load are made of; `explainDays` returns it without storing anything, and no screen shows it yet. The sync paths of the app and the command line note that a calculation is owed before new data comes in (`recomputeOwed.ts`), so one that was cut off is finished by a later run. Which algorithm runs for each metric can be chosen; see [ALGORITHMS.md](ALGORITHMS.md).
5. **Showing.** The app's controller (`apps/mobile/src/data/controller.ts`) holds the state the screens read. Screens live in `apps/mobile/src/app` (Expo Router).

## History sync

The rule that matters: **store first, acknowledge second.** The band trims what has been acknowledged, so a record that should be kept is on disk before its chunk is acknowledged. Acknowledged does not mean that every record is on disk, though: records from before the owner date are left out on purpose, and a chunk that stays damaged is acknowledged after its readable records are stored (see below).

```mermaid
sequenceDiagram
  participant S as syncHistory
  participant B as Band
  participant D as Store
  S->>B: GET_DATA_RANGE
  B-->>S: pages behind
  S->>B: SEND_HISTORICAL_DATA
  loop each chunk
    B-->>S: HISTORY_START
    B-->>S: record, event and console frames
    B-->>S: HISTORY_END with end token
    alt nothing damaged and every record that arrived is stored
      S->>D: commitChunk (one transaction)
      D-->>S: committed
      S->>B: HISTORICAL_DATA_RESULT with end token
    else damaged, incomplete, or the commit failed
      S->>B: ABORT_HISTORICAL_TRANSMITS
      Note over S,B: not acknowledged, the band keeps the data
    end
  end
  B-->>S: HISTORY_COMPLETE
```

Start and end markers can be lost or repeated, so each connection keeps its own list of the records that arrived (`historyLedger.ts`), and that list decides. A damaged chunk is asked for again. One that fails in at least four syncs on at least three calendar dates is stored as far as it can be read and passed over. A failed commit stops the sync with the error. The rule, its known limits and lock detection are in [BLE_PROTOCOL.md](BLE_PROTOCOL.md#history-sync).

## Storage and encryption

`packages/core/src/store` defines the tables and migrations over a small SQL driver interface, so the same store runs on two engines.

| Where | Engine | Encrypted |
| --- | --- | --- |
| App | `expo-sqlite` built with SQLCipher (`apps/mobile/src/data/expoSqliteDriver.ts`) | Yes |
| CLI and tests | `node:sqlite` (`packages/core/src/node`) | **No** |

In the app, a random 32-byte key is made on first start and kept in the system's secure storage (`apps/mobile/src/data/appStore.ts`). If that key is missing or unreadable while there is a database, the app stops with an error instead of making a new one, which would lock the data for good. On iPhone it is readable after the first unlock and never leaves that phone, so a background run can open the database while the screen is locked.

Not encrypted: the database copy inside an export, raw recordings you start yourself, the small widget file and a settings file you make. Backups for moving to a new phone are encrypted with your passphrase. [PRIVACY.md](../PRIVACY.md) is the full list, including everything that can leave the phone. Network requests from the app pass one gate (`apps/mobile/src/net`) that refuses them unless the feature is switched on.

## Syncing in the background

The app also syncs when it is opened and the last data is older than 15 minutes. In the background, `BackgroundSyncRunner` (`apps/mobile/src/data/backgroundSync`) does one run: check that a sync makes sense (switched on, a paired band, not synced recently, not backing off after failures), check that the band can be reached, sync, then update widgets, notifications and the health export. The transfer gets 5 minutes and the whole run 500 s. How the run gets started differs.

```mermaid
flowchart TD
  subgraph android[Android]
    wm[WorkManager, about every 2 h] --> headless[Headless JavaScript task]
  end
  subgraph ios[iPhone]
    ble[Delayed Bluetooth connect request] --> wake[App is woken]
    refresh[BGAppRefreshTask] --> wake
  end
  headless --> runner[BackgroundSyncRunner]
  wake --> runner
  runner --> syncing[History sync and recompute]
  syncing --> settle[Widgets, notifications, health export]
```

- **Android** (`apps/mobile/modules/smart-wake/android`): a periodic WorkManager job that needs the battery not to be low. It is skipped in battery saver. Android decides when it really runs.
- **iPhone** (`apps/mobile/modules/smart-wake/ios`): iOS has no timed jobs an app can rely on. The app leaves a delayed connect request for the band with Core Bluetooth, and a `BGAppRefreshTask` puts it back if it got lost. iOS decides when either fires.

Treat background sync as best effort. On a real iPhone it is still being tested; see [support.md](support.md).

## The simulated band

`packages/sim` holds `SimBand`, a `Transport` that answers like a band: it speaks the same frames, keeps a ring of history pages, and produces synthetic physiology from a seed. It can also be locked, refuse bonding, run its clock wrong, drop an acknowledgement, corrupt notifications or disconnect mid-transfer.

It is what the tests, the app's demo mode and `npm run openhoop -- sim` run on. `@openhoop/sim/testing` (`packages/sim/src/testing`) adds replay and fuzz tools: seeded scenarios, a transport that damages, loses, repeats and delays frames, and recorded tapes, all run through the real reassembly, decoder, sync and store on a clock that never waits. `packages/sim/README.md` says what they check and which losses they leave out. It is a model built from the same understanding as the code, so it cannot show that a real band behaves this way.
