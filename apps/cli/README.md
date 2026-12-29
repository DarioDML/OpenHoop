# OpenHoop on the command line

The laptop workbench: `npm run openhoop -- <command>` from the repository root.

| Command | What it does |
| --- | --- |
| `triage` | Reads the firmware and whether the band gives its history. Add `--share` for a short block that is safe to post |
| `live` | Live heart rate over the standard profile |
| `sync` | Syncs the band's history into a database |
| `sim` | Fills a database from the simulated band |
| `days` | Prints day records. Add `--wide` for breathing rate, blood oxygen, skin temperature, sleep stages and steps |
| `recompute` | Computes the days again from stored data |
| `compare` | Compares each calculation with an imported official export |
| `export` | Writes the database and CSV files; with `--days` only your days, as `openhoop_days.json` |
| `decode`, `profile` | Decode frames, set the profile |

`npm run openhoop -- help` explains the options. The database of the command line is not encrypted; keep it somewhere safe.

Licence: GPL-3.0-only.
