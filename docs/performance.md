# OpenHoop Performance Audit & Scoreboard

## Summary (10 Lines)
1. **Status:** Phase 0–2 complete — frozen benchmark harness, bit-exact golden-master identity suite, BEFORE baselines, noise bands, floors, and CPU profiles captured exclusively in GitHub Actions (zero local tests). Phase 3 optimizations in progress.
2. **Baseline commit:** `177515d8` (`master`, v0.5.2 + PR artifacts CI). Harness commit: `07aa6b0f`.
3. **Biggest package bottlenecks (BEFORE):** `recompute.all_20d` takes `5,238 ms` JIT / `23,785 ms` `--jitless` (`recompute.all_365d` = `151.9 s`); 53% of CPU is `toSample` + SQLite reads + GC, plus `windowMedian` sorts, `stagesV3` NN loops, and `workouts.ts` scans.
4. **Biggest storage/export bottlenecks (BEFORE):** `listDays_365d` spends `91.9%` in `parseDayRecord`; `export.csv_all_365d` = `61.2 s`; `export.zip_full_20d` = `41.0 s` `--jitless`; `backup.inspect_and_restore_365d` = `124.5 s`; `365d` DB = `1.86 GB`.
5. **Biggest BLE bottlenecks (BEFORE):** `ble.stream_reassemble_decode_8h` = `63.4 ms` JIT / `256.4 ms` `--jitless` (`27%` in `Reassembler` buffer copies/slices, `30%` in dynamic schema lookups); `sync.8h_transfer_and_commit` = `307.6 ms` (sim physiology only `4.8 ms`).
6. **Biggest mobile bottlenecks (BEFORE, Android API 34 KVM release APK `33.11 MB`, Hermes bundle `9.69 MB`):** `cold-start` = `3,755 ms` wall (`cpu.js = 3,175 ms`, `61` sequential SQLite queries in `startOnce`); `Looking Back` fires `122` N+1 route queries at 365d; `AppDataContext` re-renders `40/40` subscribers per patch; `live-workout-20s` burns `17×` idle JS CPU (`255 ms/min` vs `15 ms/min`).
7. **Hard floors measured:** SQLite `synchronous=FULL` fsync tx = `0.29 ms`; raw SQLite 24h scan = `65.9 ms`; `fflate` 1 MB deflate = `20.1 ms` JIT / `581 ms` `--jitless`; Android process start `firstFrameMs` = `475.5 ms`; physical WHOOP BLE GATT radio floor = `~22.3 s` (1h) / `~178.6 s` (8h) at `~20 KB/s` (strictly separated from local compute).
8. **Integrity:** Golden-master bit-exact digest (`perf/golden-identity-before.json`) pinned across BLE framing/CRC, 3 seeds, all 9 candidate calculation slots, gaps, timezone shift, sleep edits, CSV import, SimBand sync, incremental-vs-full recompute, exports, and backup/restore.
9. **What is not proven yet:** Real WHOOP 5.0 / MG physical BLE radio, iOS hardware (no physical iPhone), and AFTER combined measurements (pending Phase 3–4).
10. **Owner decisions:** None yet — any user-visible trade-off will go into a separate PR labelled `owner decision`.

---

## Scoreboard (BEFORE Baseline — AFTER Pending Phase 3–4)

> Environment (GitHub Actions `ubuntu-latest`): Node `v24.24.0`, AMD EPYC 7763 (4 vCPU, 16.8 GB RAM), Linux 7.0.0.  
> Android Emulator (GitHub Actions KVM): `sdk_gphone64_x86_64`, Android 14 (API 34), release APK (`app.openhoop.mobile.perf`, R8 minified, Hermes bytecode, 20-day demo).  
> Noise = half-width of 95% bootstrap CI on BEFORE-vs-BEFORE runs.

### Packages & Core (Node 24 JIT & `node --jitless`)

| Metric | History | BEFORE (JIT p50) | BEFORE (`--jitless` p50) | Noise (±%) | Floor | AFTER | Factor (95% CI) | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `ble.crc32_2140b` (10k/2k ops) | — | 10.09 ms | 82.28 ms | ±1.2% | — | pending | — | baseline |
| `ble.crc16_2140b` (10k/2k ops) | — | 37.90 ms | 102.42 ms | ±0.7% | — | pending | — | baseline |
| `ble.decode_biometric_124b` (5k/1k) | — | 5.95 ms | 7.83 ms | ±2.3% | — | pending | — | baseline |
| `ble.decode_ecg_1584b` (1k/200) | — | 1.21 ms | 7.10 ms | ±15.2% | — | pending | — | baseline |
| `ble.decode_optical_2140b` (1k/200) | — | 1.12 ms | 8.53 ms | ±0.9% | — | pending | — | baseline |
| `ble.stream_reassemble_decode_1h` | 1h | 7.01 ms | 33.59 ms | ±5.1% | 22,320 ms radio* | pending | — | baseline |
| `ble.stream_reassemble_decode_8h` | 8h | 63.41 ms | 256.42 ms | ±5.6% | 178,560 ms radio* | pending | — | baseline |
| `sync.1h_transfer_and_commit` (sim: 0.72 ms) | 1h | 40.61 ms | 319.85 ms | ±17.9% | 0.29 ms/tx | pending | — | baseline |
| `sync.8h_transfer_and_commit` (sim: 4.85 ms) | 8h | 307.57 ms | — | ±2.4% | 0.29 ms/tx | pending | — | baseline |
| `ingest.bulk_insert_24h` (86,400 rows) | 1d | 207.50 ms | 241.80 ms | ±7.6% | 0.29 ms fsync | pending | — | baseline |
| `first_load.20d_total` (seed/sync/recomp) | 20d | 9,666.0 ms | — | ±2.5% | — | pending | — | baseline |
| `analytics.sortedUnique_24h` | 1d | 0.14 ms | 2.19 ms | ±5.2% | — | pending | — | baseline |
| `analytics.sleep_detect_and_trim_24h` | 1d | 6.65 ms | 35.52 ms | ±10.2% | — | pending | — | baseline |
| `analytics.nightlyHrv_v1_8h` | 1d | 13.41 ms | 107.80 ms | ±3.3% | — | pending | — | baseline |
| `analytics.nightlyHrv_v2_8h` | 1d | 9.90 ms | 84.10 ms | ±19.3% | — | pending | — | baseline |
| `analytics.respiratoryRate_v1_8h` | 1d | 8.58 ms | 296.45 ms | ±1.6% | — | pending | — | baseline |
| `analytics.respiratoryRate_v2_8h` | 1d | 9.79 ms | 334.45 ms | ±10.4% | — | pending | — | baseline |
| `analytics.classifyStages_v2_8h` | 1d | 51.13 ms | 402.50 ms | ±5.6% | — | pending | — | baseline |
| `analytics.classifyStages_v3_8h` | 1d | 131.86 ms | 1,382.26 ms | ±3.2% | — | pending | — | baseline |
| `analytics.detectWorkouts_v2_24h` | 1d | 11.72 ms | 37.40 ms | ±14.0% | — | pending | — | baseline |
| `analytics.recoveryEvents_24h` | 1d | 4.01 ms | 46.19 ms | ±51.7% | — | pending | — | baseline |
| `analytics.dayStress_24h` | 1d | 1.37 ms | 16.43 ms | ±29.4% | — | pending | — | baseline |
| `recompute.1d_on_1d_db` | 1d | 251.99 ms | 1,236.29 ms | ±7.5% | ~65.9 ms scan | pending | — | baseline |
| `recompute.1d_on_20d_db` | 20d | 698.90 ms | 2,642.94 ms | ±5.4% | ~65.9 ms scan | pending | — | baseline |
| `recompute.1d_on_365d_db` | 365d | 1,148.15 ms | — | TBD | ~65.9 ms scan | pending | — | baseline |
| `recompute.incremental_3d_on_20d_db` | 20d | 985.39 ms | 3,803.90 ms | ±5.6% | ~198 ms scan | pending | — | baseline |
| `recompute.incremental_3d_on_365d_db` | 365d | 1,549.30 ms | — | TBD | ~198 ms scan | pending | — | baseline |
| `recompute.all_1d` | 1d | 268.83 ms | 1,272.79 ms | ±6.9% | ~65.9 ms scan | pending | — | baseline |
| `recompute.all_20d` | 20d | 5,237.77 ms | 23,784.72 ms | ±3.0% | ~1,318 ms scan | pending | — | baseline |
| `recompute.all_365d` | 365d | 151,914.56 ms | — | TBD | ~24,061 ms scan | pending | — | baseline |
| `store.listDays_1d` | 1d | 0.061 ms | 0.067 ms | ±13.0% | — | pending | — | baseline |
| `store.listDays_20d` | 20d | 0.802 ms | 0.811 ms | ±3.3% | — | pending | — | baseline |
| `store.listDays_365d` | 365d | 26.78 ms | — | TBD | — | pending | — | baseline |
| `store.samplesBetween_24h` | 20d | 122.30 ms | 161.54 ms | ±14.9% | 65.92 ms | pending | — | baseline |
| `store.heartRateBuckets_24h` | 20d | 13.30 ms | 14.08 ms | ±2.2% | SQL floor | pending | — | baseline |
| `export.csv_all_1d` | 1d | 114.63 ms | 178.01 ms | ±6.3% | ~65.9 ms scan | pending | — | baseline |
| `export.csv_all_20d` | 20d | 2,409.18 ms | 3,689.75 ms | ±5.5% | ~1,318 ms scan | pending | — | baseline |
| `export.csv_all_365d` | 365d | 61,170.34 ms | — | TBD | ~24,061 ms scan | pending | — | baseline |
| `export.json_all_20d` | 20d | 3,474.43 ms | 4,860.32 ms | ±8.1% | ~1,318 ms scan | pending | — | baseline |
| `export.zip_full_20d` | 20d | 4,216.27 ms | 40,991.07 ms | ±6.2% | fflate deflate | pending | — | baseline |
| `export.days_json_365d` | 365d | 1.91 ms | — | TBD | — | pending | — | baseline |
| `backup.inspect_and_restore_1d` | 1d | 213.48 ms | 220.99 ms | ±6.3% | SQLite I/O | pending | — | baseline |
| `backup.inspect_and_restore_20d` | 20d | 3,866.83 ms | 3,921.23 ms | ±6.3% | SQLite I/O | pending | — | baseline |
| `backup.inspect_and_restore_365d` | 365d | 124,499.93 ms | — | TBD | SQLite I/O | pending | — | baseline |
| `db.size_bytes` (1d / 20d / 365d) | 1/20/365d | 5.47 / 102.55 / 1,862.81 MB | — | 0% | — | pending | — | baseline |

*\*Physical BLE radio floor (`~20 KB/s` over WHOOP GATT MTU 185–244 B) is strictly separate from local decoding/ingest time.*

### Mobile App (Android API 34 KVM Release APK + Exact Counts)

| Metric | History | BEFORE (p50) | Noise (±%) | Floor | AFTER | Factor (95% CI) | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `cold-start` `firstFrameMs` | 20d | 475.5 ms | ±9% | ~450 ms Android proc | pending | — | baseline |
| `cold-start` `wallMs` (to Today) | 20d | 3,755 ms | ±5% | ~475 ms proc | pending | — | baseline |
| `cold-start` `cpu.js` | 20d | 3,175 ms | ±4% | — | pending | — | baseline |
| `resume` `wallMs` / `cpu.js` | 20d | 1,612 / 95 ms | ±2% / ±18% | — | pending | — | baseline |
| `tab-switches` `cpu.js` / `jankyPct` | 20d | 205 ms / 78.1% | ±10% / ±29% | 16.7 ms frame | pending | — | baseline |
| `scroll-today` `gfx.jankyPct` / `cpu.js` | 20d | 0% / 0 ms | ±0% | 0% | pending | — | baseline |
| `open-heart-rate` `cpu.js` / `cpu.total` | 20d | 615 / 1,560 ms | ±13% / ±10% | — | pending | — | baseline |
| `open-sleep-ranges` `cpu.js` / `jankyPct` | 20d | 405 ms / 23.5% | ±9% / ±43% | 16.7 ms frame | pending | — | baseline |
| `open-training-trends` `cpu.js` / `jankyPct` | 20d | 250 ms / 20.0% | ±14% / ±50% | 16.7 ms frame | pending | — | baseline |
| `open-looking-back` `cpu.js` / `cpu.render` | 20d | 470 / 360 ms | ±9% / ±14% | — | pending | — | baseline |
| `live-workout-20s` `cpu.js` (per min) | 20d | 85 ms (255 ms/min) | ±43% | ~15 ms/min idle | pending | — | baseline |
| `idle-today-20s` `cpu.js` / `jankyPct` | 20d | 5 ms / 0% | ±0% | ~0 ms | pending | — | baseline |
| `startOnce` SQL query count (1/20/365d) | 1/20/365d | 61 / 61 / 61 queries | exact | — | pending | — | baseline |
| `Looking Back` route SQL queries (1/20/365d) | 1/20/365d | 1 / 7 / 122 queries | exact | 1 query | pending | — | baseline |
| `AppDataContext` fan-out renders/patch | — | 40 / 40 renders | exact | 1 render | pending | — | baseline |
| Hermes JS bundle size (`.hbc`) | — | 9,685,996 B (9.69 MB) | exact | — | pending | — | baseline |
| Release APK size (`x86_64`) | — | 33,107,672 B (33.11 MB) | exact | — | pending | — | baseline |

---

## Per-Change Log
*(Populated iteratively during Phase 3 as each PR is verified in GitHub Actions.)*

---

## Tried and Reverted
*(Populated if any optimization does not beat noise or fails identity.)*

---

## What Is Not Proven
- **Physical WHOOP 5.0 / WHOOP MG strap:** BLE radio throughput, MTU negotiation (185 B vs 244 B), connection interval jitter, GATT notification drops, background reconnects, and real battery/thermal behavior require a physical strap (never tested with a real band here to protect user history).
- **iPhone / iOS speed:** No physical iPhone is available; iOS functional checks run on GitHub-hosted macOS simulators (`.github/workflows/ios.yml`), which do not measure real iOS device performance.
- **Physical Android phones:** Android numbers are measured on GitHub Actions `sdk_gphone64_x86_64` Android 14 (API 34) KVM emulator and are strictly compared A-B-B-A on the same emulator environment; real ARM64 phones will differ in absolute ms.

---

## Commands to Repeat
All measurements run in GitHub Actions via `.github/workflows/perf-bench.yml` on branch `perf/openhoop-audit-20x`:

```bash
# 1. Generate deterministic 1d/20d/365d SQLite fixtures & BLE streams (seed 20261219)
npx tsx scripts/perf/seed-fixtures.ts --out-dir /tmp/fixtures --days 1,20,365

# 2. Verify bit-exact golden-master identity
npx tsx scripts/perf/identity-check.ts --verify perf/golden-identity-before.json

# 3. Run package benchmark suite (Node 24 JIT, CPU profile, and --jitless)
npx tsx scripts/perf/bench-suite.ts --fixtures /tmp/fixtures --profile true --out perf/out-jit.json --profile-out perf/out-cpu.json
node --jitless --import tsx scripts/perf/bench-suite.ts --fixtures /tmp/fixtures --jitless true --out perf/out-jitless.json

# 4. Compare BEFORE vs AFTER with 95% bootstrap CIs and noise band
node scripts/perf/bootstrap-stats.mjs compare-suite --before perf/baseline-before.json --after perf/out-jit.json --noise perf/before-1d-20d/noise-jit-1d-20d.json

# 5. Run mobile Jest exact-count benchmark
cd apps/mobile && MOBILE_BENCH_OUT=/tmp/mobile-jest.json npx jest --config scripts/perf/jest.perf.config.js --runInBand

# 6. Run Android A-B-B-A emulator benchmark (side-by-side app.openhoop.mobile.perf)
node apps/mobile/scripts/perf/abba-bench.mjs --apk-a before.apk --apk-b after.apk --runs 6 --warmup 1 --out-dir /tmp/android-abba
```
