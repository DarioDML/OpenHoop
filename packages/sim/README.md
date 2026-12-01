# @openhoop/sim

A simulated band that speaks the real protocol, with fault injection. It is a `Transport`, so everything above it runs unchanged: tests, the laptop command line and the demo band in the app.

```
npm run openhoop -- sim --days 3 --db ./openhoop-data/demo.db
npm run openhoop -- days --db ./openhoop-data/demo.db
```

`physiology.ts` makes the heart, motion and sleep of an invented wearer from a seed. Nothing in here comes from a real person.

Uses `protocol` and `core`. Licence: Apache-2.0.
