# @openhoop/sim

A simulated band that speaks the real protocol, with fault injection. It is a `Transport`, so everything above it runs unchanged: tests, the laptop command line and the demo band in the app.

```
npm run openhoop -- sim --days 3 --db ./openhoop-data/demo.db
npm run openhoop -- days --db ./openhoop-data/demo.db
```

`physiology.ts` makes the heart, motion and sleep of an invented wearer from a seed. Nothing in here comes from a real person.

## Replay and fuzz tests

`src/testing` (import it as `@openhoop/sim/testing`) replays invented history through the real reassembly, decoder, sync and store, on a clock that never waits.

- `buildScenario(name, seed)` makes a full night, a night with wake windows, a hard training session, a gap with the band off, or several days at once. The same seed gives the same bytes.
- `ChaosTransport` spoils the link: damaged, duplicated and late frames, noise, odd notification sizes, lost writes and lost connections.
- `recordTape` and `TapeTransport` keep what went over a link as text and play it back.
- `damageOverDays.test.ts` lets the band keep damaged records for several days, on a band that sends a chunk again on request and on one that then repeats only its end (`chunkOncePerLink`).
- `markerFaults.test.ts` damages, repeats, loses, delays and moves forward single frames, most of all the start and end markers, at every place of a short transfer (`ChaosPlan.faults`), with and without a lock check first and with several syncs on one connection. Whenever the band is told that it may erase a chunk, every record that arrived intact must be in the store, and a record that never did must be recorded as passed over.

Some losses cannot be noticed, so the tests leave them out:

- The first end of a chunk overtakes its last records, and they come only after the acknowledgement or never because the link drops. A pause after every end would catch some of these, but it would make every sync slower.
- A record comes damaged, and the band then sends the chunk again without that record, with a start and an end and nothing damaged. A damaged frame does not say which record it was. Only a repeat without any record is refused.
- An earlier sync stored a chunk that lacked a record without anyone noticing, the acknowledgement did not reach the band, and the next copy brings that record damaged. The chunk counts as stored, so it is acknowledged again.
- A sync breaks off before it stored the chunk, and the copy on the next connection lacks one of the records that had arrived, unnoticed. A sync that breaks off stores no readings, because the band sends them again.

Three cases lose nothing, but nothing more is acknowledged until the next connection:

- A record of an erased chunk arrives late, and the record numbers leave open which chunk it belongs to. When they are clear, the record is stored and the next chunk goes on.
- The band sends more than 50,000 records while no sync reads them. This bounds the memory.
- In a chunk of more than 20,000 records, a record comes again later than the stored part after its own. Only the keys of the previous stored part are remembered, so it is counted twice. If that makes the stored parts count more records than the chunk has, and this copy is not acknowledged, a later copy without the repeat is refused.

The fuzz tests run with fixed seeds as part of `npx vitest run`. A failure prints its seed and the command to run only that one.

| Variable | What it does |
| --- | --- |
| `OPENHOOP_FUZZ_SEED=7` | runs seed 7 alone |
| `OPENHOOP_FUZZ_RUNS=10` | runs ten times as many seeds |
| `OPENHOOP_FUZZ_REPORT=1` | prints what the sync fuzz did to the link (with `--reporter=verbose`) |

Uses `protocol` and `core`. Licence: Apache-2.0.
