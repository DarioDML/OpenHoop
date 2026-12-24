# BLE protocol

The developer reference: the services, offsets, commands, sync rules and errors as `packages/protocol` and `packages/core` implement them. For an introduction, a frame taken apart byte by byte, how to try it without a band and the open questions, start with [PROTOCOL.md](PROTOCOL.md).

This page describes what the code does, not everything a band can do. Where each fact comes from, and whether it was checked on real hardware, is in [provenance.md](provenance.md). Most of it was not. What has been run on which band is in [band.md](band.md).

Multi-byte integers are little-endian, except the 18-bit samples of the raw ECG record. "Frame offset" means the byte position counted from the start marker.

## GATT services and characteristics

Defined as `GATT` in `packages/protocol/src/gatt.ts`.

| Name in `GATT` | UUID | Direction | Use |
| --- | --- | --- | --- |
| `service` | `fd4b0001-cce1-4033-93ce-002d5875f58a` | | Band service; scanning looks for it |
| `cmdToStrap` | `fd4b0002-cce1-4033-93ce-002d5875f58a` | write | Commands to the band |
| `cmdFromStrap` | `fd4b0003-cce1-4033-93ce-002d5875f58a` | notify | Command responses |
| `eventsFromStrap` | `fd4b0004-cce1-4033-93ce-002d5875f58a` | notify | Events |
| `dataFromStrap` | `fd4b0005-cce1-4033-93ce-002d5875f58a` | notify | Records, history metadata |
| `heartRateService`, `heartRateMeasurement` | `180d`, `2a37` | notify | Standard Bluetooth heart rate |
| `deviceInformationService` | `180a`, with `2a26` firmware, `2a25` serial, `2a24` model | read | Standard device information |
| `batteryService`, `batteryLevel` | `180f`, `2a19` | read | Standard battery level |

The short UUIDs are standard 16-bit Bluetooth UUIDs written in full in the code. `Session` subscribes to the three band notify characteristics and feeds each through its own reassembler. The schema also lists a `fd4b0007` characteristic, which `GATT` does not expose.

*Provenance: from the reference schema and community projects; [provenance.md](provenance.md) records the UUIDs as not verified on own hardware.*

## Frame format

Implemented in `packages/protocol/src/framing.ts` (`wrapFrame`, `validateFrame`, `Reassembler`), with the two checksums in `crc.ts` next to it.

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 1 | Start marker `0xAA` |
| 1 | 1 | Format `0x01` |
| 2 | 2 | Declared length: frame length minus 8 |
| 4 | 1 | Destination |
| 5 | 1 | Source |
| 6 | 2 | CRC16-Modbus of bytes 0 to 5 (reflected polynomial `0xA001`, initial value `0xFFFF`) |
| 8 | n | Body, zero-padded to a multiple of 4 |
| end − 4 | 4 | CRC32 (the zlib polynomial) of the body from offset 8 up to here |

A valid frame is at least 16 bytes, has a declared length that matches the received length, and a padded body whose length is a multiple of 4 (`(declared − 4) % 4 == 0`). `wrapFrame` defaults to destination `0x01`, source `0x00`; `buildCommand` uses destination `0x00`, source `0x01`.

The upper limit of 4096 bytes is a rule of `Reassembler`, which every frame from the band passes. `validateFrame` does not enforce it and accepts a longer frame that is otherwise valid, up to the 65,540 bytes that the 16-bit length field allows.

A frame may arrive split over several notifications, or several frames in one. `Reassembler` keeps a buffer per characteristic, looks for `AA 01`, and checks the length and both checksums. When a candidate fails, it moves on one byte and counts the skipped bytes in `discardedBytes`. A candidate that is still incomplete but whose header checksum is wrong fails at once, so a damaged length does not hold back the frames behind it. A frame that was cut off after a good header is given up with `skipCut`.

*Provenance: reference schema and findings, checked there against donated captures; not verified on own hardware.*

## Commands

A command body is packet type `35`, a sequence byte, the command number, then the arguments (`buildCommand` in `packages/protocol/src/commands.ts`).

`GET_HELLO` is taken apart byte by byte in [PROTOCOL.md](PROTOCOL.md#a-frame); it is also the golden vector in `packages/protocol/test/commands.test.ts`.

### Command classes

Every command number has a class. `buildCommand` refuses what the class does not allow, so a mistake cannot send a destructive command.

| Class | What `buildCommand` needs | Numbers |
| --- | --- | --- |
| `read` | nothing | 2, 7, 11, 26, 34, 35, 40, 42, 44, 62, 67, 76, 80, 84, 98, 115, 116, 117, 118, 121, 128, 132, 141, 145, 147, 151 |
| `session` | nothing | 1, 3, 20, 22, 23, 96, 97, 126, 127, 160 |
| `write` | `confirmWrite: true` | 10, 14, 16, 19, 48, 63, 66, 68, 69, 79, 81, 82, 105, 106, 107, 108, 122, 123, 124, 125, 131, 139, 146, 153, 154 |
| `dangerous` | `confirmDangerous` set to the command's name | 25, 29, 32, 33, 39, 41, 43, 52, 53, 61, 77, 99, 100, 119, 120, 140 |
| `forbidden` | never built (`ForbiddenCommandError`) | every number not listed above, which includes firmware loading |

A missing confirmation throws `ConfirmationRequiredError`. The split is OpenHoop's own design, not a protocol fact.

### Commands in use

These are the commands that `packages/core`, the CLI or the app send. Bodies are built in `packages/protocol/src/requests.ts`.

| Command | Number | Arguments | Purpose |
| --- | --- | --- | --- |
| `GET_HELLO` | 145 | `[1]`, or `[3]` for lock status | Identity, firmware, clock, battery |
| `GET_DATA_RANGE` | 34 | `[0]` | History ring pages |
| `SEND_HISTORICAL_DATA` | 22 | `[0]` | Start a history transfer |
| `HISTORICAL_DATA_RESULT` | 23 | `[1]` + 8-byte end token | Acknowledge a stored chunk (`historyAck`) |
| `ABORT_HISTORICAL_TRANSMITS` | 20 | `[0]` | Stop a transfer |
| `ENTER_HIGH_FREQ_SYNC` / `EXIT_HIGH_FREQ_SYNC` | 96 / 97 | `[2][u16 period s][u16 duration s]` (period 61 to 65535, duration 1 to 28799) / none | High-frequency sync |
| `GET_BATTERY_LEVEL` | 26 | none | Battery percentage |
| `GET_CLOCK_DEPRECATED` | 11 | none | Read the band clock |
| `SET_CLOCK_DEPRECATED` | 10 | `[u32 unix s][u32 1/32768 s]` | Set the band clock |
| `TOGGLE_REALTIME_HR` | 3 | `[1]` or `[0]` | Live heart rate stream |
| `TOGGLE_GENERIC_HR_PROFILE` | 14 | `[1]` or `[0]` | Standard heart rate broadcast |
| `SET_ALARM_TIME` | 66 | `[4][slot 1-6][u32 unix s][u16 1/32768 s][8 effects][u16 effect loops][u8 pattern loops][u8 duration s][0]` | Arm an alarm |
| `GET_ALARM_TIME` | 67 | `[4][slot]` | Read an alarm |
| `RUN_ALARM` / `DISABLE_ALARM` | 68 / 69 | `[2][slot]`, or `0xFF` for all | Play or clear an alarm |
| `RUN_HAPTIC_PATTERN_MAVERICK` | 19 | `[1][8 effects][u16 0][u8 loops ≤ 6]` | Buzz |
| `STOP_HAPTICS` | 122 | `[1]` | Stop a buzz |
| `SELECT_WRIST` | 123 | `[1][1 right, 2 left]` | ECG wrist side (MG) |
| `TOGGLE_LABRADOR_FILTERED` / `_RAW_SAVE` / `_DATA_GENERATION` | 139 / 125 / 124 | `[1][on]`; generation takes stop 1, start 2, restart 3 | ECG recording (MG) |
| `TOGGLE_IMU_MODE` / `TOGGLE_OPTICAL_MODE` | 106 / 108 | `[1][on]` | Live raw streams |
| `START_RAW_DATA` / `STOP_RAW_DATA` | 81 / 82 | `[2][u32 ms, 10 to 86400000]` / `[1]` | Save raw records to history |
| `GET_ADVERTISING_NAME` / `SET_ADVERTISING_NAME` | 141 / 140 | `[1]` / `[1][length][UTF-8, 1 to 15 bytes]` | Band name |
| `START_DEVICE_CONFIG_KEY_EXCHANGE`, `SEND_NEXT_DEVICE_CONFIG`, `GET_DEVICE_CONFIG_VALUE` | 115, 116, 121 | `[1]`; value read adds a 32-byte key | Read device config |
| `START_FF_KEY_EXCHANGE`, `SEND_NEXT_FF`, `GET_FF_VALUE` | 117, 118, 128 | as above | Read feature flags |
| `SET_DEVICE_CONFIG_VALUE` / `SET_FF_VALUE` | 119 / 120 | `[1][key, 32 bytes][value, 32 bytes]` | Write config (dangerous class) |

Checked on an MG for some of these (haptics, alarms, raw streams, ECG, config, names, clock reads), not for others (including the clock writes and the hello frame). Read the matching row in [provenance.md](provenance.md) before relying on one.

### Command responses

Packet type `36`, handled by `decodeValidatedFrame` and `Session`.

| Frame offset | Field |
| --- | --- |
| 8 | Packet type 36 |
| 9 | Response sequence |
| 10 | Command |
| 11 | Sequence of the request it answers |
| 12 | Result: 0 failure, 1 success, 2 pending, 3 unsupported |
| 13 | Body |

`Session` matches a response to its request by command and request sequence. A pending result restarts the timer; success resolves the request; any other result rejects it with `CommandFailedError`. Bodies are only decoded on success. The default timeout is 5 s (`CommandTimeoutError`), and `helloTimeoutMs` can give the first command longer. Sequence numbers wrap after 255. *Not verified on own hardware.*

### Response bodies

Offsets here are inside the body (frame offset 13 is body offset 0).

**`GET_HELLO`** (145): revision `u8`@0, battery in tenths of a percent `u32`@1, charging `u8`@5, clock `u32`@6, hardware version 4 bytes @79, board id `u32`@87, firmware major, minor, patch `u8`@91–93 and build `u32`@94, signal processing version `u8`@98–100, heart rate broadcast `u8`@101, on wrist `u8`@102. From revision 3 also lock flags `u8`@103 (`0x40` locked, `0x80` lock state not set up) and certificate seconds `u32`@107. A serial number sits at offset 14 and is never decoded. Most of these fields come from the owner's specifications; which were checked on an MG is listed per field in provenance.md.

**`GET_DATA_RANGE`** (34, at least 65 bytes): read page `u32`@5, write page @9, trim page @13, write wrap @17, total pages @21, clock of the newest page @57. Clock values 0 and `0xFFFFFFFF` mean no clock. The backlog is `write − trim`, or `total − trim + write` after a wrap, and unknown when the pages are not consistent. *Not verified on own hardware.*

**Others:** `GET_CLOCK` `[rev][u32 unix s]@1[u16]@5`; `GET_CLOCK_DEPRECATED` `[u32 unix s][u16 ticks]`; `GET_BATTERY_LEVEL` `u32` percent; `START_RAW_DATA` `[rev][u32 ms]`; `GET_ADVERTISING_NAME` length@2, name from 3; config and flag value replies `[rev][key, 32 bytes][value]`.

## Packet types

The body starts with the packet type at frame offset 8; [PROTOCOL.md](PROTOCOL.md#packet-types) names them all. `decodeValidatedFrame` returns `commandResponse` (36), `realtimeHr` (40), `record` (43 and 47), `event` (48), `metadata` (49), `console` (50), `packEvent` (54) and `unknown` for any other type. A history sync stores unknown frames too.

### Realtime heart rate (40)

Clock `u32`@10, heart rate `u8`@16, R-R count `u8`@17, then R-R intervals as `u16` milliseconds from @18 (at most 64; zeros are skipped). *Not verified on own hardware.*

### Events (48 and 54)

| Offset | Field |
| --- | --- |
| 10 | Event number `u8` |
| 12 | Clock `u32` |
| 16 | Sub-second `u16` |
| 18 | Payload length `u16` |
| 20 | Payload |

Event names come from `packages/protocol/src/schema/whoop5_protocol.json`, both the reference names and OpenHoop's own for unnamed ones. An unknown number is named `UNKNOWN_<n>`. Decoded payloads include:

- **3, battery level:** state of charge `u16`@1 in tenths of a percent, voltage `u16`@5 in millivolts.
- **63, fuel gauge:** current `i16`@1 and average `i16`@3 in 0.01 mA, ambient `u16`@5 and cell `u16`@7 in 0.1 °C, remaining capacity `u16`@9 in 0.1 mAh.
- **Own events** (boot, charger, reboot, wear detection): `packages/protocol/src/bandEvents.ts`.
- **Pack events (54)** use their own event numbers. Event 2 carries the charge `u16`@1 in tenths of a percent. Event 20 (32 bytes) carries hardware family @1, serial @2–17, hardware version @24, firmware @25–28, colourway @29 and charge @30.

*Provenance: the event envelope is from community sources and not verified on own hardware; the pack events and several own events were checked on an MG with one battery pack.*

### Console log (50)

Sequence `u8`@9, clock `u32`@12, payload length `u16`@18, payload from 20. The first payload byte is `0x01`, so the text starts at offset 21; trailing zeros are trimmed. *Not verified on own hardware.*

### History metadata (49)

Type `u8`@10 (1 start, 2 end, 3 complete), clock `u32`@11, sub-second `u16`@15. An end carries an 8-byte end token at offset 21, which the acknowledgement returns unchanged. *Not verified on own hardware.*

## Records

Packet 43 and 47 share a header (schema `data_record_header`):

| Offset | Field |
| --- | --- |
| 8 | Packet type, 43 or 47 |
| 9 | Layout number |
| 10 | Marker byte |
| 11 | Record index `u32` |
| 15 | Clock `u32` |
| 19 | Sub-second `u16` |

Each known layout has one frame length, listed with its content under [record layouts](PROTOCOL.md#record-layouts) and in `RECORD_LENGTHS`. A frame of another length decodes as `unknown` with reason `length`; an unlisted layout with reason `layout`. In both cases a history sync still stores the frame.

The decoders in `records.ts` check that the bytes are there before they read them, either read by read (`ByteReader` in `bytes.ts`, which stops before the CRC32) or once for a whole range, after which `uncheckedReads.ts` reads it. A field that does not fit makes the record `unknown` with reason `length`.

### R18, the biometric summary

| Offset | Field | Notes |
| --- | --- | --- |
| 22 | Heart rate `u8` | beats per minute |
| 23 | R-R count `u8` | at most 4 are read |
| 24 | R-R intervals `u16` | milliseconds, not 1/1024 s |
| 40 | Signal clarity `u8` | inferred by OpenHoop, not documented elsewhere |
| 41 | Dynamic acceleration `f32` | g |
| 45, 49, 53 | Gravity x, y, z `f32` | g |
| 57 | Step counter `u16` | |
| 63 | Activity class `u8` | 0 still, 1 walk, 2 run |
| 69 | Second temperature `i16` | tenths of °C, valid 0 to 60 |
| 73 | Skin temperature `u16` | hundredths of °C, valid 20 to 45 |
| 81 | State bits `u8` | bits 4–5: 0 wake, 1 still, 2 sleep, 3 up |
| 82 | SpO2 byte `u8` | valid as a percentage from 70 to 100; other values are status codes |

*Verified on own hardware only for the second temperature's values and the signal clarity byte on one MG; the other R18 fields are not.*

Example, built with the repository's encoder (all values invented):

```ts
encodeBiometric({ recordIndex: 7, unixS: 1735689600, heartRate: 54, rrMs: [1100, 1120],
  stepCounter: 12, skinTempC: 33.5, spo2Byte82: 97, bandState: 'SLEEP' })
```

The result is a 124-byte frame. Its first 28 bytes:

```text
aa 01 74 00 01 00 3f b1  2f 12 80 07 00 00 00 80
85 74 67 00 00 00 36 02  4c 04 60 04
```

`2f 12` is packet 47, layout 18. `07 00 00 00` is record 7. `80 85 74 67` is 1735689600. At offset 22, `36` is 54 bpm, `02` is two R-R intervals, and `4c 04` and `60 04` are 1100 and 1120 ms. Further on, offset 73 holds `16 0d` (33.50 °C), offset 81 `20` (sleep) and offset 82 `61` (97).

### Other layouts

- **R16** (raw ECG, big-endian samples): quality `u8`@21, state bits @22, sample count `u16`@32, up to 500 samples of 3 bytes from @34 (18-bit two's complement), lead count @1534, lead I from @1535, lead Q from @1557 (up to 11 `i16` each).
- **R17** (filtered ECG): the same status bytes, up to 100 `i16` samples from @34.
- **R20** (optical): five blocks starting at 26, 448, 870, 1292 and 1714; relative to a block: count `u8`@0 (at most 50), source and drive for two LEDs @1–6, two detectors with range and offset @7–20, `i32` samples from @21 and @221.
- **R21** (motion): rate `u8`@22, accelerometer count `u16`@24, gyroscope count `u16`@630, `i16` axes from 28, 228, 428 and 640, 840, 1040 (at most 100 each). Gyroscope `-32768` means invalid. The scales used are 1/4096 g and 1/16.384 °/s per step.
- **R22** (queued): inner version `u8`@21; only version 9 is unpacked, as a `u32` start @31, 49 `i16` differences from @35 and a channel @141.
- **R26** (compact optical): burst counter `u16`@21, start `u32`@23, 24 `i16` differences from @27, on-wrist byte @81, acceptance byte @82.

*R16, R17, R20 to R22 and R26 come from community sources; OpenHoop has checked the live R20, R21 and R17 streams and the R26 cadence on an MG, not every field.*

## History sync

`syncHistory` in `packages/core/src/sync.ts`. The order (ask, receive a chunk, store it, only then acknowledge) is in [PROTOCOL.md](PROTOCOL.md#how-history-is-read). In detail:

- It needs a device with an owner start time (`OwnerSinceRequiredError` otherwise).
- With the default `strict` clock policy, it stops with `clock` unless the band clock is within 120 s of the phone. A band clock that restarted near zero would otherwise date new records before the owner start time.
- When the app sets a clock that had restarted, it first notes how far off it was (`clockRestart.ts`). Records dated in that stretch are moved to their real time, but only when an earlier sync read the band to its end under this owner date and the order of the records proves they are the owner's. Otherwise they are discarded.
- It reads `GET_DATA_RANGE` first. If no pages are behind, the sync is complete.
- A commit holds the raw frames, decoded samples, events and sync state, including the end token, in one transaction. If it fails, the transfer is aborted and that chunk is not acknowledged, so the band keeps the data.

### When a chunk may be acknowledged

The band erases what is acknowledged, and its start and end markers can be lost, repeated or late like any other frame. So the markers do not decide what was received. Each connection keeps one list of the history records (packet 47) that arrived intact since its first history request and are not stored yet (`packages/core/src/historyLedger.ts`).

A chunk is acknowledged only when every record that arrived is stored and nothing was damaged. A record that is left out on purpose, such as one from before the owner date, counts as dealt with. The exceptions are a chunk that stays damaged (below) and a repeated end of a chunk that is already stored or acknowledged.

- A copy of a chunk is not taken as whole when its start was missed, when bytes were damaged since the copy began, or when the list holds a record that the copy did not bring. It is asked for again.
- When a chunk is asked for again, a late copy of an end marker can cut it short. An end is then trusted only after the link has been quiet. If more records arrive while a chunk is being stored, it is not acknowledged yet either.
- A chunk longer than 10,000 records is stored in parts. The parts leave the sync state alone, so the next sync asks for the same chunk, and only its end decides about the acknowledgement.
- A sync that breaks off stores the events and console lines it has not stored yet, not the unfinished readings, because the band sends them again. If that write fails, the result carries `storeError`.

Records dated before the owner start time are not stored (`strict` policy). A chunk made only of such records is acknowledged without being stored; `discardedBeforeOwner` counts them.

A record dated more than 120 s ahead of the phone gets no reading. Its raw frame is kept when the band was read to its end before under this owner date; otherwise it is discarded and counted the same way.

A stored chunk is its frames, each prefixed with a `u32` length, compressed with raw DEFLATE, with a SHA-256 of the uncompressed bytes (`packages/core/src/store/chunkCodec.ts`). Reading it back verifies the hash (`ChunkIntegrityError`). A rebuild from raw data passes over a damaged chunk and leaves the rows that came from it as they are.

### When things go wrong

| Situation | What happens | Result |
| --- | --- | --- |
| A chunk arrives damaged or incomplete | Abort, wait for the link to be quiet (2 s, at most 10 s), request again; no acknowledgement | After 3 such copies see below; `corrupt` after 20 re-requests in one sync |
| `HISTORY_END` without a matching start | The end of a chunk acknowledged on this connection is acknowledged again. The end of the last chunk that was stored is acknowledged after storing what has arrived since. Otherwise request again | `pending` after 3, unless the same chunk had arrived damaged |
| No frame for 15 s | Inside a chunk, first give up on a frame whose end never came and read what follows it; otherwise abort. Events alone put this off only inside a chunk, and at most to eight times as long | `idle` |
| No frame at all and the band says it is locked, or has data-lock firmware (50.43 or later) | | `locked` |
| Band says its lock state is not set up | | `idle` with `lockUninitialized` |
| More than 50,000 records received and not stored | Abort; nothing more is acknowledged on this connection | `corrupt` |
| Disconnect | | `disconnect` |
| Stopped by the caller | Abort | `abort` |

Events and console lines can arrive on their own, so a re-request carries them over to the next attempt.

**A chunk that stays damaged** (`damagedHistory.ts`). After 3 damaged copies in one sync, or when a damaged copy is followed only by the chunk's end, the sync counts against that end token and stops with `corrupt`. Once the same token has failed in at least 4 syncs on at least 3 different calendar dates (UTC), the intact records are stored, taken from the earlier copies too, the chunk is acknowledged and the sync goes on; Diagnostics counts the passed-over part. The two limits are OpenHoop's own, and no band has shown permanent damage yet; see [band.md](band.md#history-that-arrives-damaged).

**Known limits.** Some losses cannot be noticed, so the tests leave them out:

- The first end of a chunk overtakes its last records, and they come only after the acknowledgement or never because the link drops. A pause after every end would catch some of these, but it would make every sync slower.
- A record comes damaged, and the band then sends the chunk again without that record, with a start and an end and nothing damaged. A damaged frame does not say which record it was. Only a repeat without any record is refused.
- An earlier sync stored a chunk that lacked a record without anyone noticing, the acknowledgement did not reach the band, and the next copy brings that record damaged. The chunk counts as stored, so it is acknowledged again.
- A sync breaks off before it stored the chunk, and the copy on the next connection lacks one of the records that had arrived, unnoticed. A sync that breaks off stores no readings, because the band sends them again.

Three cases lose nothing, but nothing more is acknowledged until the next connection:

- A record of an erased chunk arrives late, and the record numbers leave open which chunk it belongs to. When they are clear, the record is stored and the next chunk goes on.
- The band sends more than 50,000 records while no sync reads them. This bounds the memory.
- In a chunk of more than 20,000 records, a record comes again later than the stored part after its own. Only the keys of the previous stored part are remembered, so it is counted twice. If that makes the stored parts count more records than the chunk has, and this copy is not acknowledged, a later copy without the repeat is refused.

The sync also counts the records the band numbered that never arrived (`recordGaps.ts`). The count is for information only.

`probeLock` (`packages/core/src/lockProbe.ts`) tells whether history is being withheld without acknowledging anything: it reads the lock status and data range. If pages are behind, or the band does not say how many, it asks for history and aborts once the first chunk has come. Only when no pages are behind does it try live heart rate instead; history that was asked for and does not come is not followed by a heart rate check. A chunk that arrived undamaged, with every record that came, is handed to the next sync, because the band may not send it again on the same connection. Its waits are 8 s for history, 6 s for heart rate and 10 s for the end of a chunk. It reports `open`, `locked` or `no-data`.

*Provenance: metadata and acknowledgement layouts are not verified on own hardware. The silence of a locked band after a history request was captured on an MG.*

## Live heart rate

`recordHeartRate` in `packages/core/src/live.ts`.

- It listens on the standard `2a37` characteristic. When a session is passed, it also turns on the band's own stream (`TOGGLE_REALTIME_HR`, packet 40) and turns it off afterwards.
- If no heart rate has come from either source after 6 s, the band's heart rate broadcast (`TOGGLE_GENERIC_HR_PROFILE`) is switched on for this run only. Without a session there is only the standard characteristic, and the wait is 3 s. Once packet 40 arrives, a silent standard characteristic does not switch it on. The caller has to pass `broadcast` for this.
- Whichever source sends first is used. Readings are gathered into one-second rows with source `hrm` and written at most every 10 s. A failed write is tried again with the next batch, and at most 21,600 seconds wait in memory. When the link is lost, the app tries to start the stream again, first after 5 s, then doubling up to 60 s.

`parseHeartRateMeasurement` (`hrm.ts`) reads the flags byte (`0x01` 16-bit heart rate, `0x08` energy field, `0x10` R-R present) and reads R-R values as milliseconds. The Bluetooth specification says 1/1024 s; the reference project's captures say otherwise for this band. *Not verified on own hardware.*

## Errors

| Error | When |
| --- | --- |
| `FrameError` | `validateFrame` rejects a frame |
| `ByteBoundsError` (a `RangeError`) | A read in `bytes.ts` reaches past the end. `readUint8`, `readUint16LE`, `readUint32LE` and `readSlice` return the same fields as a result instead of throwing |
| `ForbiddenCommandError`, `ConfirmationRequiredError` | `buildCommand` refuses a command |
| `CommandTimeoutError`, `CommandFailedError`, `DisconnectedError` | A request gets no answer, a failure answer, or the link drops |
| `ChunkIntegrityError` | A stored chunk does not match its hash |
| `OwnerSinceRequiredError` | A sync without an owner start time |

`Session.integrityErrors` counts skipped bytes plus frames that could not be decoded. The history sync uses it to spot damage.

To try any of this without a band, see [PROTOCOL.md](PROTOCOL.md#try-it-without-a-band) and [the simulated band](ARCHITECTURE.md#the-simulated-band).
