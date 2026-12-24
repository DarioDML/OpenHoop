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

One loss cannot be noticed, so the tests leave it out: when the first end of a chunk overtakes its last records, and they come only after the acknowledgement or never because the link drops. A pause after every end would catch some of these, but it would make every sync slower.

The fuzz tests run with fixed seeds as part of `npx vitest run`. A failure prints its seed and the command to run only that one.

| Variable | What it does |
| --- | --- |
| `OPENHOOP_FUZZ_SEED=7` | runs seed 7 alone |
| `OPENHOOP_FUZZ_RUNS=10` | runs ten times as many seeds |
| `OPENHOOP_FUZZ_REPORT=1` | prints what the sync fuzz did to the link (with `--reporter=verbose`) |

Uses `protocol` and `core`. Licence: Apache-2.0.
