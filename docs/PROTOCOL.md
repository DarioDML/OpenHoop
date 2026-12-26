# The protocol, and what we do not know yet

For anyone who wants to read a WHOOP 5.0 or MG band over Bluetooth, or help work out what its bytes mean. This page shows how a frame is built, what OpenHoop decodes, and which questions are open. Those carry the tag **[HELP WANTED]**. If you are writing code against the protocol, the developer reference with every offset, command and sync rule as the code has them is [BLE_PROTOCOL.md](BLE_PROTOCOL.md).

This page is the map. The territory is in three places:

| Where | What it holds |
| --- | --- |
| [`whoop5_protocol.json`](../packages/protocol/src/schema/whoop5_protocol.json) | Every offset, type, scale and name the decoder uses, each with a tag for its source |
| [`packages/protocol/src`](../packages/protocol/src) | The code that reads that file: frames, commands, records, events |
| [Provenance](provenance.md) | The source of every fact, and whether it was seen on our own band |

The facts come from other open-source projects, from an analysis of the official app that one of those projects published, from specifications given to us, and from captures of our own band. The tags keep these apart.

Where this page and the code disagree, the code is right. Please report it.

All numbers in a frame are little-endian, except the 18-bit samples of the raw ECG record. Offsets count from the first byte of the frame, unless the text says otherwise.

## Try it without a band

You need Node 22.13 or newer and the repository ([Building](building.md)). To take a frame apart, give it to `decode`:

```
npm run openhoop -- decode aa0108000001e67123019101363e5c8d
```

It prints:

```
#1  COMMAND to band: seq 1, GET_HELLO (145), class read, args 01
```

`decode` also takes a file with one hex frame per line; text after `#` is ignored. More frames to play with are in [`golden.json`](../packages/protocol/test/golden.json): they are made up, with the values they must decode to next to them.

To see a whole conversation with a simulated band, run:

```
npm run openhoop -- triage --sim
```

## Bluetooth services

| Characteristic | UUID | Direction |
| --- | --- | --- |
| Service | `fd4b0001-cce1-4033-93ce-002d5875f58a` | |
| Commands | `fd4b0002-…` | to the band |
| Command replies | `fd4b0003-…` | from the band |
| Events | `fd4b0004-…` | from the band |
| Data: history and live streams | `fd4b0005-…` | from the band |
| Heart rate, the Bluetooth standard | `0x2A37` in service `0x180D` | from the band |

OpenHoop also reads the standard device information (`0x180A`) and battery (`0x180F`) services. The heart rate characteristic reports beat intervals in milliseconds, although the Bluetooth specification says 1/1024 s.

## A frame

The frame from the example, byte by byte:

| Offset | Bytes | Meaning |
| --- | --- | --- |
| 0 | `aa` | Start of a frame |
| 1 | `01` | Format 1 |
| 2 | `08 00` | Length of the whole frame minus 8 |
| 4 | `00` | Destination |
| 5 | `01` | Source |
| 6 | `e6 71` | CRC16-Modbus over bytes 0 to 5 |
| 8 | `23` | Packet type 35, a command |
| 9 | `01` | Sequence number |
| 10 | `91` | Command 145, `GET_HELLO` |
| 11 | `01` | Argument: revision 1 |
| 12 | `36 3e 5c 8d` | CRC32 over byte 8 up to here |

The part between the two checksums is padded with zeros to a multiple of 4. One frame can arrive in several notifications; `Reassembler` in [`framing.ts`](../packages/protocol/src/framing.ts) puts it together and skips damaged bytes.

## Packet types

| Type | Name | Decoded |
| --- | --- | --- |
| 35 | Command, to the band | Built by `buildCommand`; the `decode` command names it |
| 36 | Command reply | Yes |
| 40 | Live heart rate | Yes |
| 43 | Live sensor record | Yes, see the record layouts |
| 47 | History record | Yes, see the record layouts |
| 48 | Event | The envelope always, the content of some events |
| 49 | History start, end and complete | Yes |
| 50 | Console text of the band | Yes |
| 54 | Battery pack event | The envelope always, the content of events 2 and 20 |
| 37, 38, 51, 52, 53, 55, 56 | Known by name only | No **[HELP WANTED]** |

## Record layouts

Byte 9 of a type 43 or 47 packet says which layout follows. A layout has one fixed length; any other length is refused.

| Layout | Bytes | What it holds | Seen on our own band |
| --- | --- | --- | --- |
| 16 | 1584 | Raw ECG (MG) | No |
| 17 | 240 | Filtered ECG (MG), about 100 samples a second | Yes |
| 18 | 124 | One second of heart rate, beat intervals, steps, temperature, movement and state | In part |
| 20 | 2140 | Optical samples in 5 blocks | Yes, live |
| 21 | 1244 | Accelerometer and gyroscope, up to 100 samples per axis | Yes, live |
| 22 | 188 | A queued channel; only inner version 9 is read | No |
| 26 | 88 | A second of optical signal, 25 samples | Yes |

## How history is read

1. The app asks what the band holds (`GET_DATA_RANGE`, 34) and then for its history (`SEND_HISTORICAL_DATA`, 22).
2. The band sends a start marker, records, and an end marker with an 8-byte token.
3. OpenHoop writes the whole chunk to its database.
4. Only then does it send the token back (`HISTORICAL_DATA_RESULT`, 23). The band may now delete that chunk.
5. Steps 2 to 4 repeat until the band says the history is complete.

Step 3 comes before step 4 because the band hands out each stretch once. A client that acknowledges first and then crashes has lost that data. The code is in [`sync.ts`](../packages/core/src/sync.ts).

## Commands

[`commands.ts`](../packages/protocol/src/commands.ts) puts every command in one of five classes:

| Class | Rule |
| --- | --- |
| Read, session | Sent when needed |
| Write | Needs a confirmation in the code |
| Dangerous | Needs the command's own name as confirmation |
| Forbidden | Cannot be built. This holds firmware loading, certificates and every number not in the table |

## Open questions

A good answer says what you did with the band, which bytes changed and how often you saw it. "I saw this once" is a fine start, if you say so. Read [what you can post](#what-you-can-post) first.

### Bytes nobody has named **[HELP WANTED]**

- **Layout 18**, the record behind almost every number: bytes 21, 32 to 35, 38, 39, 65 to 68, 83 to 105, 110 to 112 and 117 to 119.
- **Layout 18, named but not used:** `hr_flags` (36), `alt_heart_rate` (37), `cadence_raw` (59), `hw_step_counter` (61), `sw_override` (64), `temp_aux2_c` (71), three status words (75, 77, 79), four optical values (106 to 109) and a float (113). Do they mean what their names say?
- **Layout 22:** what the inner versions other than 9 hold.
- **Events**, counted from the start of the event's content (frame byte 20): the content of event 116 and event 124; bytes 4 to 7 of event 110; event 112 apart from the reboot reason; the number at 24 in event 62; and bytes 15, 17, 18, 21 and 26 of event 120, and its state 4.

### Meanings we inferred **[HELP WANTED]**

| Question | What we have | What would settle it |
| --- | --- | --- |
| Is byte 40 of layout 18 the quality of the heart-rate signal? | On one MG it stays near 255 in quiet sleep and drops with movement | A second band, or a chest strap worn beside it |
| What does the second temperature sensor (byte 69) measure? | Believable values, below or near the skin sensor | The band in a known, changing temperature |
| Which light colour is which optical block of layout 20? | Guessed from drive strength, baseline and pulse | Someone who can measure the LEDs |
| Is the gyroscope scale 1/16.384 °/s per step? | Community convention | A turn of a known angle at a steady speed |
| Which of the two temperatures in event 63 is the battery cell? | Names from a specification we were given | A capture in which only one of them can change |

### Facts with one band behind them **[HELP WANTED]**

Our own checks come from one MG on firmware 50.43.2.0 and a WHOOP 5.0. Many rows in [Provenance](provenance.md) still say "no" under "Verified on own hardware". Useful are:

- Any row, checked on another firmware or on a 5.0.
- The feature flags and settings your band lists. The schema names 16 flags and 7 settings; our MG returned 19 and 8.
- The body of the clock commands 10 and 146, and of commands 3 and 160.
- `triage` from a laptop with macOS or Linux. Only Windows was tried.

### WHOOP 4.0 **[HELP WANTED]**

It uses another Bluetooth service and another frame header. `packages/protocol/src/whoop4Framing.ts` builds, checks and reassembles its frames, and OpenHoop recognises the band by its service and stops before pairing. Nothing reads its history yet, and none of it was checked on a band: we do not have one. [Issue #359](https://github.com/DarioDML/OpenHoop/issues/359) has what is known and the steps.

### Outside this project

- **The data lock.** OpenHoop does not work around it and takes no contributions that capture, replay or forge a certificate. [What the lock does](band.md#the-data-lock) is documented.
- **Vendor material.** No code, firmware, or files from the vendor's app.

## Report a finding

1. In the app, go to **You & settings → Developer options → Raw data** and tap **Record raw session**. Stay on that screen: leaving it stops the recording. Do one thing at a time with the band, and note the time.
2. Stop the recording and tap **Export sessions**. Keep the exported file to yourself: it holds your serial number and health data.
3. Find the few bytes that show your finding, and check them against the next section.
4. Open a [protocol finding](https://github.com/DarioDML/OpenHoop/issues/new?template=protocol-finding.yml).

If you add the fact to the code yourself, put it in the schema with its source, add a row to [Provenance](provenance.md), and add a test on made-up bytes.

### What you can post

Issues are public. Post your description in words, and only the bytes in question with their offsets. Never post a whole frame, a line of the exported file, or the output of `triage`.

These hold something that identifies you or says something about your health. Do not post their values at all; describe them ("goes up by one each time"):

| Frame | Why |
| --- | --- |
| Commands and replies 35, 76, 77, 140, 141, 145 and 151 | They can hold the serial number or the name of the band |
| Events 61, 62 and 109, and every battery pack event except 2 | Serial numbers and Bluetooth addresses |
| Types 40, 43 and 47, and heart rate from `0x2A37` | Your heart rate, sleep and movement |
| Events 63 and 120 | Temperatures; event 120 also holds heart rate and a sleep flag |
| Console text | Lines can name the band, its serial number or address, or your heart rate |
| Any packet type or event OpenHoop does not decode | Nobody knows yet what it holds |

If a finding needs real sensor data, there is [Donate your data](donate-data.md). The app takes out serial numbers and addresses, but the donation is still public: health data with real dates, linked to your GitHub account, free for anyone to use. Read that page before you decide.
