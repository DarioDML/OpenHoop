# @openhoop/core

Everything between the bytes and the screen: the session with the band, history sync, the database, the day pipeline, export.

- `transport.ts` is the interface a Bluetooth library has to fill: scan, connect, read, write, subscribe, bond.
- `session.ts` and `sync.ts` talk to the band. History is written to the database before it is acknowledged, so a crash does not lose a record. Records from before the wearer had the band are acknowledged and not stored.
- `lockProbe.ts` finds out whether a band gives its history, by looking at what it does.
- `store/` holds the schema and its migrations. Raw frames are kept unless the user asks otherwise, so a later decoder or calculation can be applied to old days.
- `pipeline.ts` and `day/` turn samples into day records. Bump `DAY_RECORD_VERSION` in `versions.ts` when a day record gains or changes a value.
- `node/` is the SQLite driver for Node; the app has its own.

Uses `protocol` and `analytics`. Licence: Apache-2.0.
