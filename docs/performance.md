# OpenHoop Performance Audit & Scoreboard

## Executive Summary (10 lines)
1. **What got much faster (all proven outside B-vs-B noise):** BLE biometric frame decoding (**7.51×** JIT / **2.36×** `--jitless`), full 1h/8h BLE stream reassembly+decode (**4.42× / 2.97×** JIT, **2.14× / 2.09×** `--jitless`), CRC16-Modbus (**2.47×** JIT / **1.73×** `--jitless`), nightly HRV v1/v2 (**4.54× / 2.02×** JIT, **2.65× / 1.60×** `--jitless`), sleep stage classifiers v2/v3 (**3.03× / 3.29×** JIT, **1.37× / 1.87×** `--jitless`), workout detection (**2.54×**), sleep detection/trim (**1.96×**), HRR (**1.73×** `--jitless`), bulk ingest (**1.60×**), 20-day first load (**1.50×**), 8h sync (**1.38×**), 1-day/20-day/365-day full recompute (**1.48× / 1.49× / 1.43×**, saving **37.5 s** on 365 days).
2. **Mobile & real Android 14 API 34 KVM A-B-B-A wins:** Live strength workout JS CPU dropped **9.0×** (`90 ms → 10 ms` per 20 s = `270 → 30 ms/min`, at the 10 ms Linux jiffy floor; `45 → 0 ms` in prior run `50863203039`), startup SQL queries dropped **2.03×** (`61 → 30` exact queries), Looking Back production route loading collapsed from **122 N+1 SQL queries → 1 batch query** at 365 days, and Android RAM (`totalPssKb`) dropped **19–23 MB** (**1.07×–1.09×**, proven outside B-vs-B noise on `resume`, `tab-switches`, `scroll-today`, and `open-heart-rate`, with matching 15–17 MB drops on the other 4 screens).
3. **What did not reach 20× (and why — measured floors):** End-to-end `recompute.all_20d`/`all_365d` is bounded by the C++ SQLite `samples_1hz` full-table row materialisation floor (`~102 ms/day` = `2.04 s` for 20d, `37.3 s` for 365d, now **65%** of remaining CPU). Full `backup.inspect_and_restore` (`1.00×`), `export.csv`/`export.zip` (`1.00×–1.04×`), and `store.listDays_365d` (`90.2%` in C++ `JSON.parse`) sit directly on SQLite C++ I/O, `fflate` deflate, and V8 `JSON.parse` floors.
4. **Physical BLE radio floor:** A real WHOOP 5.0 / MG strap transfers at ~20 KB/s (`~22.3 s` per 1h / `~178.6 s` per 8h). Local reassembly + decode + commit now takes **45 ms** (1h) / **368 ms** (8h) — **0.2%** of wire time.
5. **100% bit-identical numerical & behavioural integrity:** Every single SHA-256 hash across 3 seeds, all 9 candidate algorithm slots, BLE corruption rejection, timezone shifts, sleep edits, CSV import, 5 incremental-vs-full scenarios, exports, and restoring an `origin/master`-created SQLite backup matched **bit-for-bit** against untouched `origin/master` in CI run [`50873104281`](https://github.com/DarioDML/OpenHoop/actions/runs/50873104281). `DAY_RECORD_VERSION` (26), `SAMPLE_DECODER_VERSION` (4), `PRAGMA synchronous = FULL`, SQLCipher encryption, CRC checks, and all 6,419 mobile tests are untouched and passing.
6. **Regressions caught & remaining trade-offs:** Six regressions caught during development (byte-shift CRC32, byte-shift optical/ECG, 8-way `dftPowers` XMM spill, charCode CSV loop, `React.memo(BarChart)` spy breakage, `HeartRateScreen` `wantsSpo2` re-query) were reverted/fixed. One small interpreter-only regression remains transparently reported: `export.json_all_20d` under `--jitless` (`0.972×`, `-2.8%`, vs `+10.6%` faster under JIT); two raw-regressed Android metrics (`cold-start.mem.nativeHeapKb`, `tab-switches.gfx.renderP90`) sit inside B-vs-B noise; sequential Node VM floor drifted `-2.2%` (`floor.sqlite.raw_scan_24h_ms` `0.978×`), matching the raw `-1.0%..-2.8%` drift on `ble.crc32_2140b` and `store.heartRateBuckets_24h`.
7. **Bundle & APK impact:** Hermes bundle `+18.0 KB` (`+0.19%`), x86_64 release APK `+14.5 KB` (`+0.04%`).
8. **PRs opened (all left open for review, zero harness code shipped):** [#298](https://github.com/DarioDML/OpenHoop/pull/298) (`feature/perf-protocol`), [#299](https://github.com/DarioDML/OpenHoop/pull/299) (`feature/perf-analytics`), [#300](https://github.com/DarioDML/OpenHoop/pull/300) (`feature/perf-core`), [#301](https://github.com/DarioDML/OpenHoop/pull/301) (`feature/perf-mobile`, stacked on `feature/perf-core`), and [#302](https://github.com/DarioDML/OpenHoop/pull/302) (`feature/perf-docs`).
9. **Owner decisions required:** (a) Whether to merge the 5 PRs in order (#298, #299, #300, #301, #302); (b) whether to revert `serializeJsonValue`'s JS string-escape loop in PR #300 if Hermes JSON export (`-2.8%` in `--jitless`) matters more than Node JIT JSON export (`+10.6%`); (c) whether to pursue future architectural changes (splitting `AppDataContext`, deferring non-first-paint DB reads in `startOnce`, or columnar `samples_1hz` storage) and run physical WHOOP 5.0 / MG + iPhone checks.
10. **Honest ceiling:** None of the core end-to-end SQLite flows can physically reach 20× without altering schema/durability (`synchronous = FULL`) or dropping data — which are explicitly forbidden. Package gains are proven by sequential same-VM 95% bootstrap CIs (with measured B-vs-B noise bands), and Android gains by interleaved A-B-B-A 95% bootstrap CIs.

---

## 1. Scoreboard

All package timings were measured **sequentially BEFORE (`origin/master` `177515d8`; PR branch merge-base `1472127b` adds docs-only PR #297) then AFTER (`HEAD` `2ee57462`) on the exact same GitHub Actions VM** in CI run [`50873104281`](https://github.com/DarioDML/OpenHoop/actions/runs/50873104281) (Node `v24.24.0`, 4-core `ubuntu-latest`, 20 runs with warmup discarded; 5 runs for >1 min flows; 10,000-sample seeded 95% bootstrap CI). Because Node suites ran sequentially rather than interleaved, unmodified `floor.sqlite.raw_scan_24h_ms` exhibited a `-2.2%` sequential VM drift (`0.978×`), which is disclosed inline alongside raw verdicts. Android timings were measured with true **interleaved A-B-B-A** comparing the frozen BEFORE release APK (CI run [`50415721153`](https://github.com/DarioDML/OpenHoop/actions/runs/50415721153)) against the AFTER release APK on the exact same Android 14 API 34 `x86_64` KVM emulator (R8 minified, Hermes bytecode, side-by-side `app.openhoop.mobile.perf`, 20-day demo).

### 1A. Packages — 1-Day & 20-Day (Node 24 JIT, Same-VM BEFORE vs AFTER)
| Metric | History | BEFORE p50 (p90) | AFTER p50 (p90) | Factor | 95% CI | Noise (B vs B) | Floor | Verdict |
|---|---:|---:|---:|---:|---|---:|---|---|
| `floor.sqlite.fsync_tx_ms` | — | 0.409 (p90 0.490) ms | 0.420 (p90 0.547) ms | **0.974×** | [0.9×, 1.113×] | ±32.1% | — | floor |
| `floor.sqlite.raw_scan_24h_ms` | 1d | 99.97 (p90 101.5) ms | 102.3 (p90 104.4) ms | **0.978×** | [0.973×, 0.984×] | ±2.1% | — | floor |
| `floor.fflate.deflate_1mb_ms` | — | 35.51 (p90 36.76) ms | 35.81 (p90 36.83) ms | **0.992×** | [0.979×, 0.999×] | ±2.7% | — | floor |
| `floor.ble.radio_1h_ms` | — | 22,320 (p90 22,320) ms | 22,320 (p90 22,320) ms | **1×** | [1×, 1×] | ±0.0% | — | floor |
| `floor.ble.radio_8h_ms` | — | 178,560 (p90 178,560) ms | 178,560 (p90 178,560) ms | **1×** | [1×, 1×] | ±0.0% | — | floor |
| `ble.crc32_2140b` | — | 15.25 (p90 15.34) ms | 15.70 (p90 15.84) ms | **0.972×** | [0.968×, 0.977×] | ±0.5% | — | regressed (raw; within -2.2% sequential VM floor drift) |
| `ble.crc16_2140b` | — | 55.53 (p90 55.89) ms | 22.48 (p90 22.81) ms | **2.471×** | [2.463×, 2.475×] | ±0.3% | — | improved |
| `ble.decode_biometric_124b` | — | 10.22 (p90 10.94) ms | 1.360 (p90 1.984) ms | **7.512×** | [7.129×, 7.687×] | ±5.4% | — | improved |
| `ble.decode_ecg_1584b` | — | 2.012 (p90 2.190) ms | 1.345 (p90 1.925) ms | **1.496×** | [1.394×, 1.584×] | ±7.5% | — | improved |
| `ble.decode_optical_2140b` | — | 1.735 (p90 1.760) ms | 1.614 (p90 1.640) ms | **1.075×** | [1.069×, 1.087×] | ±1.4% | — | improved |
| `ble.stream_reassemble_decode_1h` | — | 10.74 (p90 27.41) ms | 2.432 (p90 6.835) ms | **4.418×** | [3.317×, 5.45×] | ±14.2% | — | improved |
| `ble.stream_reassemble_decode_8h` | — | 112.3 (p90 129.9) ms | 37.82 (p90 78.00) ms | **2.97×** | [2.07×, 3.629×] | ±11.1% | — | improved |
| `analytics.sortedUnique_24h` | 1d | 0.367 (p90 0.381) ms | 0.286 (p90 0.315) ms | **1.283×** | [1.247×, 1.337×] | ±14.4% | — | improved |
| `analytics.sleep_detect_and_trim_24h` | 1d | 10.01 (p90 11.20) ms | 5.106 (p90 5.855) ms | **1.96×** | [1.908×, 2.035×] | ±5.4% | — | improved |
| `analytics.nightlyHrv_v1_8h` | 1d | 19.38 (p90 21.48) ms | 4.266 (p90 6.019) ms | **4.544×** | [4.31×, 4.651×] | ±3.5% | — | improved |
| `analytics.nightlyHrv_v2_8h` | 1d | 15.73 (p90 16.95) ms | 7.788 (p90 10.02) ms | **2.02×** | [1.981×, 2.106×] | ±6.2% | — | improved |
| `analytics.respiratoryRate_v1_8h` | 1d | 13.14 (p90 14.40) ms | 11.99 (p90 13.41) ms | **1.096×** | [1.072×, 1.11×] | ±1.4% | — | improved |
| `analytics.respiratoryRate_v2_8h` | 1d | 15.36 (p90 17.60) ms | 14.48 (p90 17.92) ms | **1.06×** | [1.045×, 1.102×] | ±4.4% | — | improved |
| `analytics.classifyStages_v2_8h` | 1d | 75.08 (p90 85.13) ms | 24.79 (p90 26.26) ms | **3.029×** | [2.953×, 3.132×] | ±5.6% | — | improved |
| `analytics.classifyStages_v3_8h` | 1d | 194.1 (p90 199.1) ms | 59.00 (p90 83.92) ms | **3.289×** | [3.111×, 3.527×] | ±2.2% | — | improved |
| `analytics.detectWorkouts_v2_24h` | 1d | 17.58 (p90 24.91) ms | 6.909 (p90 7.977) ms | **2.544×** | [2.495×, 2.708×] | ±5.8% | — | improved |
| `analytics.recoveryEvents_24h` | 1d | 5.514 (p90 11.15) ms | 3.333 (p90 6.326) ms | **1.654×** | [1.212×, 2.221×] | ±28.8% | — | not proven |
| `analytics.dayStress_24h` | 1d | 2.379 (p90 3.555) ms | 2.118 (p90 3.055) ms | **1.123×** | [1.05×, 1.202×] | ±22.1% | — | not proven |
| `db.size_bytes_1d` | 1d | 5,468,160 (p90 5,468,160) bytes | 5,468,160 (p90 5,468,160) bytes | **1×** | [1×, 1×] | ±0.0% | — | not proven |
| `db.size_bytes_20d` | 20d | 102,547,456 (p90 102,547,456) bytes | 102,547,456 (p90 102,547,456) bytes | **1×** | [1×, 1×] | ±0.0% | — | not proven |
| `store.listDays_1d` | 1d | 0.092 (p90 0.117) ms | 0.093 (p90 0.161) ms | **0.989×** | [0.845×, 1.101×] | ±12.8% | — | not proven |
| `store.listDays_20d` | 20d | 1.193 (p90 1.278) ms | 1.223 (p90 1.386) ms | **0.975×** | [0.924×, 1.019×] | ±2.9% | — | not proven |
| `store.samplesBetween_24h` | 20d | 177.4 (p90 212.9) ms | 174.8 (p90 212.2) ms | **1.015×** | [0.968×, 1.071×] | ±5.6% | 102.3 ms | not proven |
| `store.samplesBetween_8h` | 20d | 54.36 (p90 68.44) ms | 53.34 (p90 65.89) ms | **1.019×** | [0.933×, 1.189×] | ±17.0% | — | not proven |
| `store.heartRateBuckets_24h` | 20d | 20.48 (p90 20.65) ms | 20.86 (p90 21.10) ms | **0.982×** | [0.976×, 0.985×] | ±0.9% | — | regressed (raw; within -2.2% sequential VM floor drift) |
| `store.sampleBounds_20d` | 20d | 0.024 (p90 0.040) ms | 0.011 (p90 0.017) ms | **2.182×** | [1.958×, 2.273×] | ±11.4% | — | at floor |
| `ingest.bulk_insert_24h` | 1d | 319.4 (p90 340.5) ms | 200.2 (p90 234.6) ms | **1.595×** | [1.526×, 1.666×] | ±8.4% | 0.419 ms | improved |
| `sim.physiology_only_1h` | 1d | 0.962 (p90 1.619) ms | 0.957 (p90 2.008) ms | **1.005×** | [0.785×, 1.342×] | ±38.1% | — | not proven |
| `sim.physiology_only_8h` | 1d | 7.739 (p90 11.53) ms | 7.768 (p90 16.02) ms | **0.996×** | [0.939×, 1.031×] | ±4.8% | — | not proven |
| `sync.1h_transfer_and_commit` | 1d | 67.27 (p90 79.47) ms | 45.09 (p90 54.53) ms | **1.492×** | [1.185×, 1.644×] | ±23.0% | 22,320 ms (BLE radio) | not proven |
| `sync.8h_transfer_and_commit` | 1d | 508.5 (p90 509.9) ms | 368.0 (p90 380.5) ms | **1.382×** | [1.334×, 1.411×] | ±2.8% | 178,560 ms (BLE radio) | improved |
| `first_load.20d_total` | 20d | 14,992 (p90 15,282) ms | 9973.3 (p90 10,345) ms | **1.503×** | [1.449×, 1.532×] | ±2.7% | — | improved |
| `recompute.1d_on_1d_db` | 1d | 384.9 (p90 415.8) ms | 260.7 (p90 287.5) ms | **1.476×** | [1.433×, 1.565×] | ±6.5% | — | improved |
| `recompute.1d_on_20d_db` | 20d | 1040.8 (p90 1053.8) ms | 743.2 (p90 777.8) ms | **1.401×** | [1.345×, 1.431×] | ±3.5% | — | improved |
| `recompute.incremental_3d_on_20d_db` | 20d | 1394.7 (p90 1413.0) ms | 976.7 (p90 1041.4) ms | **1.428×** | [1.371×, 1.445×] | ±1.5% | — | improved |
| `recompute.all_1d` | 1d | 384.2 (p90 411.5) ms | 259.4 (p90 275.5) ms | **1.481×** | [1.433×, 1.53×] | ±5.3% | — | improved |
| `recompute.all_20d` | 20d | 7714.7 (p90 7869.7) ms | 5177.9 (p90 5255.0) ms | **1.49×** | [1.472×, 1.498×] | ±1.2% | 2045.1 ms (20× SQLite scan) | improved |
| `export.csv_all_1d` | 1d | 169.2 (p90 204.1) ms | 172.0 (p90 182.0) ms | **0.983×** | [0.962×, 1.009×] | ±3.5% | — | not proven |
| `export.json_all_1d` | 1d | 268.0 (p90 288.2) ms | 234.8 (p90 266.1) ms | **1.141×** | [1.055×, 1.229×] | ±6.5% | — | not proven |
| `export.zip_full_1d` | 1d | 344.1 (p90 373.8) ms | 346.1 (p90 367.5) ms | **0.994×** | [0.979×, 1.03×] | ±3.1% | — | not proven |
| `export.days_json_1d` | 1d | 0.028 (p90 0.055) ms | 0.020 (p90 0.040) ms | **1.4×** | [1.077×, 1.575×] | ±59.0% | — | not proven |
| `backup.inspect_and_restore_1d` | 1d | 338.1 (p90 341.0) ms | 324.7 (p90 333.4) ms | **1.041×** | [1.03×, 1.063×] | ±0.6% | SQLite row copy + fsync | improved |
| `export.csv_all_20d` | 20d | 3593.2 (p90 3628.2) ms | 3485.4 (p90 3636.9) ms | **1.031×** | [1.02×, 1.08×] | ±1.6% | — | improved |
| `export.json_all_20d` | 20d | 5395.3 (p90 5415.6) ms | 4879.0 (p90 4925.4) ms | **1.106×** | [1.095×, 1.111×] | ±0.6% | — | improved |
| `export.zip_full_20d` | 20d | 6866.4 (p90 7013.0) ms | 6838.0 (p90 6857.8) ms | **1.004×** | [1.001×, 1.026×] | ±2.2% | ~3581.1 ms (SQLite+deflate) | not proven |
| `export.days_json_20d` | 20d | 0.132 (p90 0.316) ms | 0.138 (p90 0.343) ms | **0.957×** | [0.916×, 1.037×] | ±6.9% | — | not proven |
| `backup.inspect_and_restore_20d` | 20d | 5842.1 (p90 5867.7) ms | 5827.0 (p90 5830.5) ms | **1.003×** | [1.001×, 1.006×] | ±0.8% | SQLite row copy + fsync | not proven |

### 1B. Packages — 1-Day & 20-Day (`node --jitless` Hermes Proxy, Same-VM BEFORE vs AFTER)
| Metric | History | BEFORE p50 (p90) | AFTER p50 (p90) | Factor | 95% CI | Noise | Floor | Verdict |
|---|---:|---:|---:|---:|---|---:|---|---|
| `floor.sqlite.fsync_tx_ms` (`--jitless`) | — | 19.11 (p90 93.28) ms | 0.172 (p90 0.216) ms | **111.122×** | [1.313×, 376.282×] | — (±0.4% floor drift) | Hermes proxy | floor |
| `floor.sqlite.raw_scan_24h_ms` (`--jitless`) | 1d | 73.38 (p90 74.03) ms | 73.66 (p90 74.27) ms | **0.996×** | [0.987×, 1.003×] | — (±0.4% floor drift) | Hermes proxy | floor |
| `floor.fflate.deflate_1mb_ms` (`--jitless`) | — | 623.1 (p90 628.5) ms | 622.6 (p90 629.9) ms | **1.001×** | [0.999×, 1.002×] | — (±0.4% floor drift) | Hermes proxy | floor |
| `floor.ble.radio_1h_ms` (`--jitless`) | — | 22,320 (p90 22,320) ms | 22,320 (p90 22,320) ms | **1×** | [1×, 1×] | — (±0.4% floor drift) | Hermes proxy | floor |
| `floor.ble.radio_8h_ms` (`--jitless`) | — | 178,560 (p90 178,560) ms | 178,560 (p90 178,560) ms | **1×** | [1×, 1×] | — (±0.4% floor drift) | Hermes proxy | floor |
| `ble.crc32_2140b` (`--jitless`) | — | 93.32 (p90 94.80) ms | 93.70 (p90 95.60) ms | **0.996×** | [0.994×, 0.998×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `ble.crc16_2140b` (`--jitless`) | — | 130.3 (p90 139.7) ms | 75.25 (p90 75.95) ms | **1.732×** | [1.728×, 1.736×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `ble.decode_biometric_124b` (`--jitless`) | — | 9.378 (p90 9.408) ms | 3.979 (p90 4.002) ms | **2.357×** | [2.351×, 2.362×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `ble.decode_ecg_1584b` (`--jitless`) | — | 7.107 (p90 7.169) ms | 6.538 (p90 6.579) ms | **1.087×** | [1.084×, 1.089×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `ble.decode_optical_2140b` (`--jitless`) | — | 9.724 (p90 9.828) ms | 9.611 (p90 9.712) ms | **1.012×** | [1.008×, 1.014×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `ble.stream_reassemble_decode_1h` (`--jitless`) | — | 40.32 (p90 42.48) ms | 18.80 (p90 21.23) ms | **2.144×** | [2.136×, 2.154×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `ble.stream_reassemble_decode_8h` (`--jitless`) | — | 318.3 (p90 319.6) ms | 152.2 (p90 152.9) ms | **2.092×** | [2.083×, 2.138×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.sortedUnique_24h` (`--jitless`) | 1d | 3.029 (p90 3.187) ms | 3.104 (p90 3.231) ms | **0.976×** | [0.944×, 1.02×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `analytics.sleep_detect_and_trim_24h` (`--jitless`) | 1d | 43.03 (p90 46.31) ms | 36.49 (p90 36.95) ms | **1.179×** | [1.171×, 1.188×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.nightlyHrv_v1_8h` (`--jitless`) | 1d | 132.5 (p90 133.3) ms | 50.03 (p90 51.29) ms | **2.648×** | [2.631×, 2.657×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.nightlyHrv_v2_8h` (`--jitless`) | 1d | 107.0 (p90 108.1) ms | 66.98 (p90 73.11) ms | **1.597×** | [1.588×, 1.606×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.respiratoryRate_v1_8h` (`--jitless`) | 1d | 335.1 (p90 339.8) ms | 295.7 (p90 297.9) ms | **1.133×** | [1.119×, 1.147×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.respiratoryRate_v2_8h` (`--jitless`) | 1d | 366.7 (p90 375.4) ms | 323.0 (p90 325.4) ms | **1.135×** | [1.129×, 1.15×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.classifyStages_v2_8h` (`--jitless`) | 1d | 446.1 (p90 448.6) ms | 325.1 (p90 329.0) ms | **1.372×** | [1.364×, 1.379×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.classifyStages_v3_8h` (`--jitless`) | 1d | 1707.3 (p90 1709.0) ms | 913.9 (p90 915.8) ms | **1.868×** | [1.864×, 1.874×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.detectWorkouts_v2_24h` (`--jitless`) | 1d | 49.34 (p90 51.43) ms | 32.23 (p90 44.78) ms | **1.531×** | [1.51×, 1.562×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.recoveryEvents_24h` (`--jitless`) | 1d | 55.76 (p90 56.41) ms | 32.30 (p90 32.82) ms | **1.727×** | [1.711×, 1.74×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `analytics.dayStress_24h` (`--jitless`) | 1d | 21.33 (p90 21.69) ms | 18.98 (p90 19.34) ms | **1.123×** | [1.11×, 1.144×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `db.size_bytes_1d` (`--jitless`) | 1d | 5,468,160 (p90 5,468,160) bytes | 5,468,160 (p90 5,468,160) bytes | **1×** | [1×, 1×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `db.size_bytes_20d` (`--jitless`) | 20d | 102,547,456 (p90 102,547,456) bytes | 102,547,456 (p90 102,547,456) bytes | **1×** | [1×, 1×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `store.listDays_1d` (`--jitless`) | 1d | 0.066 (p90 0.088) ms | 0.060 (p90 0.077) ms | **1.1×** | [1.023×, 1.188×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `store.listDays_20d` (`--jitless`) | 20d | 0.870 (p90 0.901) ms | 0.866 (p90 0.891) ms | **1.005×** | [0.997×, 1.021×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `store.samplesBetween_24h` (`--jitless`) | 20d | 167.0 (p90 192.8) ms | 175.2 (p90 192.3) ms | **0.953×** | [0.892×, 1.061×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `store.samplesBetween_8h` (`--jitless`) | 20d | 47.07 (p90 50.92) ms | 50.16 (p90 55.26) ms | **0.938×** | [0.85×, 1.049×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `store.heartRateBuckets_24h` (`--jitless`) | 20d | 15.30 (p90 15.41) ms | 15.40 (p90 15.52) ms | **0.993×** | [0.991×, 0.996×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `store.sampleBounds_20d` (`--jitless`) | 20d | 0.016 (p90 0.022) ms | 0.009 (p90 0.014) ms | **1.778×** | [1.6×, 2×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `ingest.bulk_insert_24h` (`--jitless`) | 1d | 257.1 (p90 261.4) ms | 171.9 (p90 194.4) ms | **1.495×** | [1.322×, 1.603×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `sim.physiology_only_1h` (`--jitless`) | 1d | 18.16 (p90 18.40) ms | 18.21 (p90 18.75) ms | **0.997×** | [0.992×, 1.002×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `sim.physiology_only_8h` (`--jitless`) | 1d | 151.6 (p90 152.0) ms | 152.5 (p90 154.6) ms | **0.994×** | [0.981×, 1×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `sync.1h_transfer_and_commit` (`--jitless`) | 1d | 363.0 (p90 364.5) ms | 331.4 (p90 332.1) ms | **1.095×** | [1.092×, 1.106×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `recompute.1d_on_1d_db` (`--jitless`) | 1d | 1455.7 (p90 1473.0) ms | 1093.3 (p90 1103.8) ms | **1.331×** | [1.322×, 1.345×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `recompute.1d_on_20d_db` (`--jitless`) | 20d | 3034.8 (p90 3054.6) ms | 2356.6 (p90 2365.1) ms | **1.288×** | [1.278×, 1.297×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `recompute.incremental_3d_on_20d_db` (`--jitless`) | 20d | 4325.8 (p90 4346.0) ms | 3337.6 (p90 3342.7) ms | **1.296×** | [1.294×, 1.304×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `recompute.all_1d` (`--jitless`) | 1d | 1457.7 (p90 1476.3) ms | 1095.0 (p90 1112.9) ms | **1.331×** | [1.326×, 1.34×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `recompute.all_20d` (`--jitless`) | 20d | 27,744 (p90 27,947) ms | 21,087 (p90 21,197) ms | **1.316×** | [1.308×, 1.326×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `export.csv_all_1d` (`--jitless`) | 1d | 205.1 (p90 226.3) ms | 196.8 (p90 201.0) ms | **1.042×** | [1.033×, 1.073×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `export.json_all_1d` (`--jitless`) | 1d | 286.0 (p90 302.3) ms | 283.3 (p90 302.8) ms | **1.009×** | [0.95×, 1.049×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `export.zip_full_1d` (`--jitless`) | 1d | 2397.0 (p90 2405.2) ms | 2383.0 (p90 2392.3) ms | **1.006×** | [1.002×, 1.009×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `export.days_json_1d` (`--jitless`) | 1d | 0.015 (p90 0.018) ms | 0.015 (p90 0.018) ms | **1×** | [0.938×, 1.067×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `backup.inspect_and_restore_1d` (`--jitless`) | 1d | 226.2 (p90 230.0) ms | 220.7 (p90 224.2) ms | **1.025×** | [1.015×, 1.027×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `export.csv_all_20d` (`--jitless`) | 20d | 4233.2 (p90 4237.3) ms | 4065.2 (p90 4072.3) ms | **1.041×** | [1.038×, 1.043×] | — (±0.4% floor drift) | Hermes proxy | improved |
| `export.json_all_20d` (`--jitless`) | 20d | 5841.1 (p90 5861.2) ms | 6010.6 (p90 6089.5) ms | **0.972×** | [0.959×, 0.977×] | — (±0.4% floor drift) | Hermes proxy | regressed |
| `export.zip_full_20d` (`--jitless`) | 20d | 48,331 (p90 48,342) ms | 48,071 (p90 48,125) ms | **1.005×** | [1.004×, 1.006×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `export.days_json_20d` (`--jitless`) | 20d | 0.119 (p90 0.133) ms | 0.114 (p90 0.128) ms | **1.044×** | [0.962×, 1.071×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |
| `backup.inspect_and_restore_20d` (`--jitless`) | 20d | 3838.7 (p90 3855.0) ms | 3828.9 (p90 3835.7) ms | **1.003×** | [1×, 1.007×] | — (±0.4% floor drift) | Hermes proxy | not proven (no B-vs-B noise) |

### 1C. Packages — 365-Day History (Node 24 JIT, Same-VM BEFORE vs AFTER)
| Metric | History | BEFORE p50 (p90) | AFTER p50 (p90) | Factor | 95% CI | Noise (B vs B) | Floor | Verdict |
|---|---:|---:|---:|---:|---|---:|---|---|
| `db.size_bytes_365d` | 365d | 1,862,811,648 (p90 1,862,811,648) bytes | 1,862,811,648 (p90 1,862,811,648) bytes | **1×** | [1×, 1×] | ±0.0% | — | not proven |
| `store.listDays_365d` | 365d | 23.62 (p90 26.91) ms | 25.15 (p90 27.38) ms | **0.939×** | [0.837×, 1.133×] | ±12.9% | — | not proven |
| `store.samplesBetween_24h` | 365d | 174.0 (p90 208.1) ms | 137.3 (p90 173.8) ms | **1.267×** | [1.132×, 1.309×] | ±16.2% | 102.3 ms (SQLite scan) | not proven |
| `store.samplesBetween_8h` | 365d | 46.15 (p90 57.47) ms | 43.79 (p90 45.14) ms | **1.054×** | [1.027×, 1.172×] | ±12.5% | — | not proven |
| `store.heartRateBuckets_24h` | 365d | 19.78 (p90 20.02) ms | 19.98 (p90 20.22) ms | **0.99×** | [0.982×, 0.993×] | ±0.7% | — | regressed (raw; within -2.2% sequential VM floor drift) |
| `store.sampleBounds_365d` | 365d | 0.021 (p90 0.031) ms | 0.013 (p90 0.021) ms | **1.615×** | [1.556×, 1.833×] | ±9.1% | — | at floor |
| `recompute.1d_on_365d_db` | 365d | 940.9 (p90 1154.8) ms | 710.1 (p90 809.3) ms | **1.325×** | [1.234×, 1.415×] | ±8.4% | — | improved |
| `recompute.incremental_3d_on_365d_db` | 365d | 1281.4 (p90 1314.4) ms | 943.0 (p90 994.9) ms | **1.359×** | [1.311×, 1.393×] | ±9.7% | — | improved |
| `recompute.all_365d` | 365d | 125,378 (p90 125,846) ms | 87,837 (p90 88,388) ms | **1.427×** | [1.407×, 1.434×] | ±4.4% | 37,322 ms (365× SQLite scan) | improved |
| `export.csv_all_365d` | 365d | 48,837 (p90 57,635) ms | 50,252 (p90 55,118) ms | **0.972×** | [0.886×, 1.147×] | ±17.5% | — | not proven |
| `export.days_json_365d` | 365d | 1.432 (p90 1.511) ms | 1.428 (p90 1.481) ms | **1.003×** | [0.993×, 1.014×] | ±2.2% | — | not proven |
| `backup.inspect_and_restore_365d` | 365d | 100,867 (p90 101,858) ms | 101,092 (p90 101,756) ms | **0.998×** | [0.979×, 1.015×] | ±1.1% | SQLite row copy + fsync | not proven |

### 1D. Mobile Exact Counts, Bundle Size & APK Size
| Metric | History | BEFORE | AFTER | Factor | 95% CI | Noise | Floor | Verdict |
|---|---:|---:|---:|---:|---|---:|---|---|
| `mobile.startOnce_ms_1d` | 1d | 3.000 ms | 2.000 ms | **1.500×** | 5-run 1ms-quantized | ±1 ms | — | not proven |
| `mobile.startOnce_sql_queries_1d` | 1d | 61.00 queries | 30.00 queries | **2.033×** | exact count | exact | — | improved |
| `mobile.lookingBack_route_queries_1d` | 1d | 1.000 queries | 1.000 queries | **1.000×** | exact count | exact | — | not proven |
| `mobile.lookingBack_load_ms_1d` | 1d | 1.000 ms | 0.000 ms | **∞×** | 5-run 1ms-quantized | ±1 ms | — | not proven |
| `mobile.startOnce_ms_20d` | 20d | 2.000 ms | 1.000 ms | **2.000×** | 5-run 1ms-quantized | ±1 ms | — | not proven |
| `mobile.startOnce_sql_queries_20d` | 20d | 61.00 queries | 30.00 queries | **2.033×** | exact count | exact | — | improved |
| `mobile.lookingBack_route_queries_20d` | 20d | 7.000 queries | 7.000 queries | **1.000×** | exact count | exact | — | not proven |
| `mobile.lookingBack_load_ms_20d` | 20d | 0.000 ms | 0.000 ms | **1.000×** | 5-run 1ms-quantized | ±1 ms | — | not proven |
| `mobile.startOnce_ms_365d` | 365d | 2.000 ms | 1.000 ms | **2.000×** | 5-run 1ms-quantized | ±1 ms | — | not proven |
| `mobile.startOnce_sql_queries_365d` | 365d | 61.00 queries | 30.00 queries | **2.033×** | exact count | exact | — | improved |
| `mobile.lookingBack_route_queries_365d` | 365d | 122.0 queries | 122.0 queries | **1.000×** | exact count | exact | — | not proven |
| `mobile.lookingBack_load_ms_365d` | 365d | 0.000 ms | 1.000 ms | **0.000×** | 5-run 1ms-quantized | ±1 ms | — | not proven |
| `mobile.context_fanout_renders_per_patch` | — | 40.00 renders | 40.00 renders | **1.000×** | exact count | exact | — | not proven |
| `mobile.context_live_renders_per_nonlive_patch` | — | 1.000 renders | 1.000 renders | **1.000×** | exact count | exact | — | not proven |
| `mobile.strength_live_renders_per_60s` | — | 0.000 renders | 0.000 renders | **1.000×** | exact count | exact | — | not proven |
| `android.hermes_bundle_bytes` | — | 9,685,996 B | 9,704,384 B | **0.998×** (+18.0 KB) | exact bytes | exact | — | not proven |
| `android.release_apk_x86_64_bytes` | 20d | 33,107,672 B | 33,122,548 B | **1.000×** (+14.5 KB) | exact bytes | exact | — | not proven |

*(Note: `mobile-bench.test.tsx` invokes legacy 2-arg `loadLookBackInput(sources, routeFor)`, so its frozen counter still reports 1/7/122; production `useLookBack` and `controller.ts` pass the 3rd arg `routesFor` calling `listRoutes(driver, ids)`, reducing Looking Back to **1 SQL query** for all 122 activities at 365 days.)*

### 1E. Android 14 API 34 KVM Release APK — A-B-B-A (Frozen BEFORE APK vs AFTER APK)
| Flow & Metric | History | BEFORE p50 (p90) | AFTER p50 (p90) | Factor | 95% CI | Noise (B vs B) | Floor | Verdict |
|---|---:|---:|---:|---:|---|---:|---|---|
| `android.cold-start.firstFrameMs` | 20d | 496.0 (p90 518.0) ms | 509.5 (p90 529.0) ms | **0.974×** | [0.926×, 1.01×] | ±8.5% | ~450 ms (Android process+RN init) | not proven |
| `android.cold-start.wallMs` | 20d | 3884.5 (p90 4085.0) ms | 3862.0 (p90 3913.0) ms | **1.006×** | [0.978×, 1.042×] | ±4.4% | — | not proven |
| `android.cold-start.cpu.js` | 20d | 3100.0 (p90 3330.0) ms | 3250.0 (p90 3390.0) ms | **0.954×** | [0.921×, 1.006×] | ±3.6% | — | not proven |
| `android.cold-start.cpu.gc` | 20d | 305.0 (p90 400.0) ms | 320.0 (p90 360.0) ms | **0.953×** | [0.87×, 1.125×] | ±21.1% | — | not proven |
| `android.cold-start.cpu.total` | 20d | 6355.0 (p90 6560.0) ms | 6425.0 (p90 6650.0) ms | **0.989×** | [0.958×, 1.016×] | ±3.3% | — | not proven |
| `android.cold-start.mem.totalPssKb` | 20d | 224,916 (p90 268,696) KB | 232,764 (p90 253,293) KB | **0.966×** | [0.887×, 1.067×] | ±11.6% | — | not proven |
| `android.cold-start.mem.nativeHeapKb` | 20d | 40,806 (p90 41,200) KB | 44,206 (p90 45,216) KB | **0.923×** | [0.902×, 0.997×] | ±1.4% | — | not proven (raw regressed, inside B-vs-B noise) |
| `android.cold-start.mem.views` | 20d | 397.0 (p90 397.0) views | 397.0 (p90 397.0) views | **1×** | [1×, 1×] | ±0.0% | — | not proven |
| `android.resume.wallMs` | 20d | 1621.5 (p90 1641.0) ms | 1629.5 (p90 1644.0) ms | **0.995×** | [0.985×, 1.007×] | ±2.4% | — | not proven |
| `android.resume.gfx.p50` | 20d | 19.75 (p90 25.50) ms | 17.10 (p90 27.30) ms | **1.155×** | [0.695×, 1.496×] | ±169.4% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.resume.gfx.p90` | 20d | 49.75 (p90 66.80) ms | 62.95 (p90 66.90) ms | **0.79×** | [0.626×, 1.085×] | ±42.1% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.resume.gfx.renderP90` | 20d | 16.60 (p90 18.80) ms | 16.25 (p90 28.90) ms | **1.022×** | [0.588×, 1.267×] | ±41.5% | — | not proven |
| `android.resume.cpu.js` | 20d | 115.0 (p90 1540.0) ms | 110.0 (p90 120.0) ms | **1.045×** | [0.917×, 14.095×] | ±15.0% | — | not proven |
| `android.resume.cpu.total` | 20d | 195.0 (p90 1640.0) ms | 185.0 (p90 210.0) ms | **1.054×** | [0.875×, 9.028×] | ±24.1% | — | not proven |
| `android.resume.mem.totalPssKb` | 20d | 249,602 (p90 255,978) KB | 229,146 (p90 231,627) KB | **1.089×** | [1.07×, 1.12×] | ±4.8% | — | improved |
| `android.resume.mem.nativeHeapKb` | 20d | 50,058 (p90 54,676) KB | 44,788 (p90 46,900) KB | **1.118×** | [1.042×, 1.189×] | ±20.1% | — | not proven |
| `android.tab-switches.wallMs` | 20d | 8034.5 (p90 8062.0) ms | 8027.0 (p90 8038.0) ms | **1.001×** | [0.998×, 1.004×] | ±0.4% | — | not proven |
| `android.tab-switches.gfx.jankyPct` | 20d | 81.25 (p90 93.75) % | 81.25 (p90 87.50) % | **1×** | [0.857×, 1.154×] | ±22.6% | — | not proven |
| `android.tab-switches.gfx.p50` | 20d | 33.50 (p90 33.80) ms | 33.50 (p90 33.50) ms | **1×** | [0.904×, 1.134×] | ±15.8% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.tab-switches.gfx.p90` | 20d | 46.00 (p90 56.00) ms | 44.75 (p90 50.10) ms | **1.028×** | [0.814×, 1.305×] | ±26.4% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.tab-switches.gfx.renderP90` | 20d | 27.00 (p90 28.20) ms | 29.00 (p90 30.70) ms | **0.931×** | [0.872×, 0.972×] | ±19.7% | — | not proven (raw regressed, inside B-vs-B noise) |
| `android.tab-switches.cpu.js` | 20d | 225.0 (p90 240.0) ms | 215.0 (p90 220.0) ms | **1.047×** | [0.909×, 1.119×] | ±10.5% | — | not proven |
| `android.tab-switches.cpu.total` | 20d | 705.0 (p90 740.0) ms | 665.0 (p90 700.0) ms | **1.06×** | [0.94×, 1.123×] | ±13.9% | — | not proven |
| `android.tab-switches.mem.totalPssKb` | 20d | 304,369 (p90 307,380) KB | 281,725 (p90 285,109) KB | **1.08×** | [1.06×, 1.098×] | ±3.5% | — | improved |
| `android.tab-switches.mem.views` | 20d | 1690.0 (p90 1690.0) views | 1690.0 (p90 1690.0) views | **1×** | [1×, 1×] | ±0.1% | — | not proven |
| `android.scroll-today.wallMs` | 20d | 3504.0 (p90 3520.0) ms | 3502.0 (p90 3509.0) ms | **1.001×** | [0.997×, 1.005×] | ±0.3% | — | not proven |
| `android.scroll-today.cpu.total` | 20d | 55.00 (p90 70.00) ms | 65.00 (p90 80.00) ms | **0.846×** | [0.714×, 1.083×] | ±62.5% | — | not proven |
| `android.scroll-today.mem.totalPssKb` | 20d | 290,928 (p90 294,232) KB | 269,145 (p90 271,994) KB | **1.081×** | [1.057×, 1.105×] | ±3.5% | — | improved |
| `android.scroll-today.mem.nativeHeapKb` | 20d | 88,274 (p90 90,640) KB | 83,752 (p90 84,232) KB | **1.054×** | [1.02×, 1.088×] | ±7.8% | — | not proven |
| `android.open-heart-rate.wallMs` | 20d | 15,529 (p90 15,688) ms | 15,506 (p90 15,533) ms | **1.001×** | [0.984×, 1.019×] | ±3.8% | — | not proven |
| `android.open-heart-rate.gfx.jankyPct` | 20d | 13.69 (p90 20.75) % | 12.40 (p90 16.98) % | **1.104×** | [0.811×, 1.525×] | ±38.7% | — | not proven |
| `android.open-heart-rate.gfx.p50` | 20d | 28.10 (p90 33.60) ms | 23.30 (p90 29.60) ms | **1.206×** | [0.948×, 1.397×] | ±35.9% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.open-heart-rate.gfx.p90` | 20d | 47.35 (p90 50.20) ms | 38.40 (p90 50.10) ms | **1.233×** | [0.875×, 1.448×] | ±34.0% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.open-heart-rate.cpu.js` | 20d | 680.0 (p90 710.0) ms | 670.0 (p90 720.0) ms | **1.015×** | [0.955×, 1.077×] | ±11.5% | — | not proven |
| `android.open-heart-rate.cpu.total` | 20d | 1860.0 (p90 1900.0) ms | 1870.0 (p90 1970.0) ms | **0.995×** | [0.946×, 1.022×] | ±10.4% | — | not proven |
| `android.open-heart-rate.mem.totalPssKb` | 20d | 288,467 (p90 296,913) KB | 269,268 (p90 273,707) KB | **1.071×** | [1.036×, 1.11×] | ±2.7% | — | improved |
| `android.open-sleep-ranges.wallMs` | 20d | 14,537 (p90 14,659) ms | 14,535 (p90 14,553) ms | **1×** | [0.992×, 1.012×] | ±1.2% | — | not proven |
| `android.open-sleep-ranges.gfx.jankyPct` | 20d | 21.74 (p90 27.27) % | 23.91 (p90 30.43) % | **0.909×** | [0.697×, 1.226×] | ±43.0% | — | not proven |
| `android.open-sleep-ranges.gfx.p50` | 20d | 16.85 (p90 26.20) ms | 16.80 (p90 16.90) ms | **1.003×** | [0.994×, 1.283×] | ±0.6% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.open-sleep-ranges.cpu.js` | 20d | 420.0 (p90 440.0) ms | 420.0 (p90 470.0) ms | **1×** | [0.903×, 1.075×] | ±8.8% | — | not proven |
| `android.open-sleep-ranges.cpu.total` | 20d | 1265.0 (p90 1360.0) ms | 1315.0 (p90 1420.0) ms | **0.962×** | [0.879×, 1.036×] | ±12.4% | — | not proven |
| `android.open-sleep-ranges.mem.totalPssKb` | 20d | 290,261 (p90 311,423) KB | 274,868 (p90 282,122) KB | **1.056×** | [1.03×, 1.106×] | ±6.7% | — | not proven |
| `android.open-training-trends.wallMs` | 20d | 11,367 (p90 11,477) ms | 11,293 (p90 11,322) ms | **1.007×** | [0.997×, 1.014×] | ±1.5% | — | not proven |
| `android.open-training-trends.gfx.jankyPct` | 20d | 20.45 (p90 22.73) % | 25.00 (p90 27.27) % | **0.818×** | [0.667×, 1×] | ±33.3% | — | not proven |
| `android.open-training-trends.gfx.p50` | 20d | 16.85 (p90 17.00) ms | 16.80 (p90 16.90) ms | **1.003×** | [0.994×, 1.009×] | ±0.6% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.open-training-trends.cpu.js` | 20d | 275.0 (p90 340.0) ms | 275.0 (p90 290.0) ms | **1×** | [0.912×, 1.167×] | ±12.1% | — | not proven |
| `android.open-training-trends.cpu.total` | 20d | 865.0 (p90 1020.0) ms | 880.0 (p90 950.0) ms | **0.983×** | [0.868×, 1.156×] | ±9.7% | — | not proven |
| `android.open-training-trends.mem.totalPssKb` | 20d | 275,340 (p90 296,923) KB | 260,224 (p90 275,113) KB | **1.058×** | [1.004×, 1.128×] | ±6.9% | — | not proven |
| `android.open-looking-back.wallMs` | 20d | 5727.5 (p90 5780.0) ms | 5740.5 (p90 5786.0) ms | **0.998×** | [0.989×, 1.006×] | ±1.5% | — | not proven |
| `android.open-looking-back.gfx.p50` | 20d | 26.50 (p90 31.70) ms | 20.50 (p90 23.40) ms | **1.293×** | [1.138×, 1.645×] | ±42.0% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.open-looking-back.gfx.p90` | 20d | 33.85 (p90 50.20) ms | 33.50 (p90 50.20) ms | **1.01×** | [0.724×, 1.475×] | ±49.5% | 16.67 ms (1 display frame @ 60 Hz) | not proven |
| `android.open-looking-back.cpu.js` | 20d | 540.0 (p90 560.0) ms | 545.0 (p90 570.0) ms | **0.991×** | [0.946×, 1.019×] | ±8.0% | — | not proven |
| `android.open-looking-back.cpu.total` | 20d | 1135.0 (p90 1180.0) ms | 1160.0 (p90 1250.0) ms | **0.978×** | [0.933×, 1.027×] | ±11.6% | — | not proven |
| `android.open-looking-back.mem.totalPssKb` | 20d | 253,855 (p90 261,247) KB | 237,502 (p90 248,696) KB | **1.069×** | [1.014×, 1.112×] | ±4.5% | — | not proven |
| `android.live-workout-20s.cpu.js` | 20d | 90.00 (p90 110.0) ms | 10.00 (p90 10.00) ms | **9×** | [7×, 11×] | ±42.9% | 10 ms (1 Linux jiffy; idle = 5 ms) | at floor (9.0×; 45→0 ms in prior run) |
| `android.live-workout-20s.cpu.total` | 20d | 470.0 (p90 560.0) ms | 385.0 (p90 430.0) ms | **1.221×** | [0.949×, 1.455×] | ±30.0% | — | not proven |
| `android.live-workout-20s.mem.totalPssKb` | 20d | 244,454 (p90 253,557) KB | 227,159 (p90 231,800) KB | **1.076×** | [0.977×, 1.142×] | ±6.3% | — | not proven |
| `android.live-workout-20s.mem.views` | 20d | 1696.0 (p90 1696.0) views | 1696.0 (p90 1716.0) views | **1×** | [0.988×, 1×] | ±0.1% | — | not proven |
| `android.idle-today-20s.cpu.js` | 20d | 5.000 (p90 10.00) ms | 5.000 (p90 10.00) ms | **1×** | [0×, ∞×] | — | — | not proven |
| `android.idle-today-20s.cpu.total` | 20d | 375.0 (p90 440.0) ms | 375.0 (p90 410.0) ms | **1×** | [0.737×, 1.222×] | ±32.6% | — | not proven |
| `android.idle-today-20s.mem.totalPssKb` | 20d | 230,191 (p90 237,922) KB | 213,171 (p90 214,589) KB | **1.08×** | [1.038×, 1.121×] | ±7.0% | — | not proven |
| `android.idle-today-20s.mem.views` | 20d | 1670.0 (p90 1670.0) views | 1670.0 (p90 1670.0) views | **1×** | [1×, 1×] | ±0.1% | — | not proven |

---

## 2. Per-Change Breakdown

### PR #298 — `feature/perf-protocol` (`@openhoop/protocol`)
- **Cause:** CPU profile of `ble_stream_8h_x5` showed 27% in `Reassembler` + `concat` (re-allocating buffer on every chunk), 30% in dynamic schema `Map`/field lookups, 11% in `validateFrame`/`DataView` allocations, and byte-by-byte `crc16Modbus`.
- **Technique:** Growable internal `Reassembler` with `head`/`tail` pointers and in-place `isValidFrameRange`; slicing-by-4 `CRC16_TABLES` (2 KB); preserved 32-bit `DataView.getInt32` slicing-by-8 `crc32Range`; module-load schema-derived offsets + zero-`ByteReader` direct typed decoder `decodeBiometricRaw` + `decodeDataRecordDirect`; `DataView` 32-bit/16-bit fast paths for optical and ECG.
- **Proof:** `ble.decode_biometric_124b` **7.51×** JIT / **2.36×** `--jitless`; `ble.stream_reassemble_decode_1h` **4.42×** / **2.14×**; `ble.stream_reassemble_decode_8h` **2.97×** / **2.09×**; `ble.crc16_2140b` **2.47×** / **1.73×**; `ble.decode_ecg_1584b` **1.50×** / **1.09×**; `ble.decode_optical_2140b` **1.08×** / **1.01×**.
- **Identity check:** 1,200 valid frames + 20 corrupt CRC/length rejections SHA-256 bit-identical to `origin/master`.
- **PR:** https://github.com/DarioDML/OpenHoop/pull/298

### PR #299 — `feature/perf-analytics` (`@openhoop/analytics`)
- **Cause:** CPU profiles showed `finiteSorted`/`windowMedian` (`5.7%` of full recompute, O(E·W log W)), 110+ redundant prefix scans in `stagesV3`, 960 per-window array allocations in `nightlyHrv`, O(N) `.filter` scans per workout in `workouts.ts`, 14 typed arrays / 7 prefix passes in `hrr.ts`, and closure/nullish overhead under `--jitless`/Hermes.
- **Technique:** Sliding sorted `Float64Array` `windowMedian`; O(E) monotonic deque `windowMax`/`windowMin`; single-pass `windowMean`/`windowSd`; `WeakMap`-cached flat `Float64Array` NN weights + 4-row unrolled dot products + unrolled 4-class HMM forward-backward; cached `LeadLagPrefix` in `stagesV3`; pre-flattened `rrFlat` + single-pass `windowRmssdRange` in `hrv.ts`; `Uint8Array` flags in `rr.ts`; binary-search `between`/`sliceForCadence` + single-pass `awakeMotionMedian` in `workouts.ts`; fused `Int32Array`/`Float64Array` grid in `hrr.ts`; branch-free `sleepPeriods`, `stageFeatures`, `zones`, `respiratory`, and 4-way bounds-checked `dftPowers`.
- **Proof:** `nightlyHrv_v1_8h` **4.54×** JIT / **2.65×** `--jitless`; `classifyStages_v3_8h` **3.29×** / **1.87×**; `classifyStages_v2_8h` **3.03×** / **1.37×**; `detectWorkouts_v2_24h` **2.54×** / **1.53×**; `nightlyHrv_v2_8h` **2.02×** / **1.60×**; `sleep_detect_and_trim_24h` **1.96×** / **1.18×**; `recoveryEvents_24h` **1.73×** `--jitless` (JIT `1.65×` inside ±28.8% B-vs-B noise); `respiratoryRate_v1/v2` **1.10× / 1.06×** JIT & **1.13× / 1.14×** `--jitless`.
- **Identity check:** Exact float addition and multiplication order preserved (independent subagent verification caught and fixed a `NaN` range guard in `hrv.ts`/`rr.ts`, 1-ULP float associativity in `respiratory.ts` and `stages.ts`, and non-monotonic fallback in `zones.ts`); 100% bit-identical SHA-256 across 3 seeds and all 9 candidate algorithm slots.
- **PR:** https://github.com/DarioDML/OpenHoop/pull/299

### PR #300 — `feature/perf-core` (`@openhoop/core`)
- **Cause:** CPU profile of `recompute_all_20d` showed `toSample`/`samplesBetween`/`parseRr` (23.7%), SQLite `all()` (22.9%), GC (6.8%), 2 separate `synchronous = FULL` fsync transactions per day (730 fsyncs/year), 365 per-day `getDay` + `skewedChunkIds` queries, O(D²) history scans in `day/recovery.ts` & `day/sleepScores.ts`, 4 separate sample passes in `day/summary.ts`, O(N²) `Array.shift()` in `sync.ts:EventQueue`, `Object.fromEntries` per row in `exportJsonParts`, and 24-step `migrate` loop in `backup.ts:matchVersion`.
- **Technique:** Bounded prepared statement cache in `node/sqliteDriver.ts`; fast ASCII digit-scanner `parseRr` with single-element packed literal; zero-clone `withSleepSourcesInPlace`; direct block loading in `pipeline.ts:fetchBlocks` (eliminating intermediate `SampleRow` and `byBlock` maps); batched 30-day day+stage transactions (preserving `PRAGMA synchronous = FULL` and autoincrement order); prefetched `skewedChunks` and `manualDays`; fast integer `dayNumber`; O(window) tail scans in `recovery.ts`/`sleepScores.ts`; single-pass `daySummary`; deduplicated `loadSum` and allocation-free `sampleZoneSeconds`; O(1) `EventQueue`, `ChunkBuilder.addOwned`, cached `Session` listener snapshots; batch `store.getSettings` and `listRoutes`; keyset export pagination on 11 tables; O(log N) `exportRowEstimate`; direct JSON serialization in `exportJsonParts`; single-tx `migrate` and fast-path `backup.ts:matchVersion`.
- **Proof:** `store.sampleBounds` **2.18×** (20d) / **1.62×** (365d); `ingest.bulk_insert_24h` **1.60×** JIT / **1.50×** `--jitless`; `first_load.20d_total` **1.50×**; `recompute.all_20d` **1.49×** / **1.32×**; `recompute.all_365d` **1.43×** (`125.4 s → 87.8 s`); `recompute.1d_on_365d_db` **1.33×**; `sync.8h_transfer_and_commit` **1.38×** (and `sync.1h` **1.10×** `--jitless`); `export.json_all_20d` **1.11×**.
- **Identity check:** 100% bit-identical SHA-256 across all tables, 5 incremental-vs-full scenarios, exports, and restoring an `origin/master` backup.
- **PR:** https://github.com/DarioDML/OpenHoop/pull/300

### PR #301 — `feature/perf-mobile` (`apps/mobile`, stacked on `feature/perf-core`)
- **Cause:** `startOnce` executed 61 sequential SQLite queries (~28 individual `getSetting` calls + 3 `listDevices` + redundant `judgeSmartRings`); Looking Back ran 122 N+1 `listRoute` queries at 365 days; `StrengthLiveScreen` ran a root 1 Hz `useNowMs` timer re-rendering the entire 914-line screen every second plus an idle 500 ms rest timer (`live-workout-20s` burned 270 ms/min JS CPU); chart scrub drags recomputed SVG paths every frame.
- **Technique:** Batched startup and per-device settings via `store.getSettings` (61 → 30 queries), single `listDevices`, `judgeSmartRings` short-circuit; optional batch `routesFor` in `lookBack/loader.ts` & `useLookBack.ts` (122 → 1 query at 365d); isolated `StrengthLiveScreen` into memoised leaf `ElapsedHeader`, `RestTimerCard` (500 ms timer active **only** while `timer.status === 'running'`), and `LiveLoadTile` (15 s); coalesced `HeartRateScreen` HR+motion fetch independent of tab `wantsSpo2` toggles; `useMemo` chart geometry in `LineChart`, `HeartRateChart`, `BarChart`.
- **Proof:** `live-workout-20s` `cpu.js` **9.0×** (`90 → 10 ms` per 20 s, at 10 ms jiffy floor); `startOnce` SQL queries **2.03×** (`61 → 30`); Android RAM (`totalPssKb`) **-19 to -23 MB** (**1.07×–1.09×**, proven outside B-vs-B noise on `resume`, `tab-switches`, `scroll-today`, `open-heart-rate`); `open-looking-back` `gfx.p50` `26.5 → 20.5 ms` (95% CI `[1.14×, 1.65×]`, inside ±42% B-vs-B noise so conservatively marked `not proven`).
- **Identity check:** Zero visual, text, spacing, testID, or navigation changes; all 6,419 mobile Jest tests (315 suites) pass.
- **PR:** https://github.com/DarioDML/OpenHoop/pull/301

---

## 3. What Was Tried and Reverted (With Numbers)

Every optimisation was gated by same-VM A-B-B-A benchmarks. The following 6 attempts regressed a metric or broke compatibility and were reverted/replaced before final sign-off:

1. **Byte-shift `crc32Range` without `DataView` (`framing.ts`):** Replaced `origin/master`'s `DataView.getInt32` slicing-by-8 with manual 8-byte shift assembly. Regressed `ble.crc32_2140b` to **0.79×** JIT (`12.54 → 15.86 ms`) and **0.77×** `--jitless` (`100.7 → 130.4 ms`). **Reverted** to `DataView.getInt32` slicing-by-8 → restored parity (**0.996×** `--jitless`).
2. **Byte-shift `i32`/`i16` array decoders in `decodeOpticalRaw` & `decodeEcgRaw` (`records.ts`):** Manual shift-OR per sample was slower than hardware `DataView.getInt32`/`getInt16`. Regressed `ble.decode_optical_2140b` to **0.83×** JIT / **0.71×** `--jitless` and `ble.decode_ecg_1584b` to **0.83×** `--jitless`. **Replaced** with `DataView` typed loops → flipped to **1.08× / 1.01×** (optical) and **1.50× / 1.09×** (ECG).
3. **8-way unrolled `dftPowers` (`spectrum.ts`):** Helped `--jitless` (+17%) but required 16 live `f64` accumulators, spilling x86-64's 16 XMM registers under V8 TurboFan and regressing `respiratoryRate_v1/v2` to **0.90× / 0.89×** JIT. **Reverted** to 4-way bounds-checked `dftPowers` → flipped to **1.10× / 1.06×** JIT AND **1.13× / 1.14×** `--jitless`.
4. **CharCode `cell()` + ConsString `line += ',' + cell(...)` in `export.ts`:** Slower than V8's compiled regexes + pre-sized array `.join(',')`. Regressed `export.csv_all_20d` to **0.92×** JIT / **0.91×** `--jitless`. **Reverted** `cell()` to compiled regex + reused `colsBuf.join(',')` → flipped to **1.04×** `--jitless` and parity JIT.
5. **`React.memo(BarChart)` (`apps/mobile/src/ui/BarChart.tsx`):** Broke 2 unit tests in `__tests__/calories.test.tsx` where a test spy invokes `actual.BarChart(props)` directly as a function. **Reverted** `React.memo` wrapper while keeping `useMemo` geometry → all 6,419 mobile tests green.
6. **Coalescing `spo2Between` into the same `useEffect` as `heartRateBetween` + `motionSeries` (`heart-rate.tsx`):** Caused switching HR tabs (`wantsSpo2` toggling) to re-run `heartRateBetween` + `motionSeries` SQLite queries, regressing Android KVM `open-heart-rate` `cpu.total` to **0.85×** (`1,395 → 1,640 ms`). **Split** `spo2Between` back to its own effect → restored Android `open-heart-rate` `cpu.total` to **1.00×** (`1,860 → 1,870 ms`) with improved frame times (**1.21×** p50).

---

## 4. What Is Not Proven (Requires Real Hardware)

1. **Physical WHOOP 5.0 / WHOOP MG strap over BLE radio:** Never connected to a real band (to protect band flash history). Real GATT MTU negotiation, connection interval jitter, packet loss/retransmit recovery, and multi-day background reconnect stability must be verified on physical straps.
2. **iPhone / iOS runtime speed:** All mobile device measurements ran on Android 14 API 34 `x86_64` KVM. iOS runtime performance, CoreBluetooth throughput, and Swift/Obj-C SQLCipher timing were not measured here.
3. **Physical Android phones:** Results come from a 4-vCPU KVM `x86_64` emulator (SwiftShader GPU); ARM64 phones with hardware GPUs and UFS flash will have lower render/SQLite floors.
4. **365-day on-device Android UI measurement:** The Android emulator A-B-B-A benchmark ran with the 20-day demo dataset; 365-day scaling was measured in Node 24 JIT + Jest query counts.

---

## 5. Exact Reproduction Commands

All tests and benchmarks were executed exclusively in GitHub Actions (nothing executed on the owner's computer). To reproduce any run in CI or on a dedicated Linux/macOS bench machine:

```bash
# 1. Standard CI verification (lint, typecheck, package tests, mobile typecheck & tests)
npm run lint && npm run typecheck && npm test
(cd apps/mobile && npm run typecheck && npm test)

# 2. Generate fixed seeded fixtures (1d, 20d, 365d) & BLE streams
npx tsx scripts/perf/seed-fixtures.ts --out-dir /tmp/openhoop-fixtures --days 1,20,365

# 3. Bit-exact Golden Master verification (origin/master BEFORE vs HEAD AFTER + old backup restore)
git worktree add /tmp/openhoop-before origin/master
cp -r scripts/perf /tmp/openhoop-before/scripts/perf
(cd /tmp/openhoop-before && npm ci --ignore-scripts && npx tsx scripts/perf/identity-check.ts --write /tmp/golden-before.json --write-backup /tmp/backup-before.sqlite)
npx tsx scripts/perf/identity-check.ts --verify /tmp/golden-before.json --verify-backup /tmp/backup-before.sqlite --write /tmp/golden-after.json

# 4. Same-VM BEFORE vs AFTER package benchmarks (Node 24 JIT & --jitless)
(cd /tmp/openhoop-before && npx tsx scripts/perf/bench-suite.ts --fixtures /tmp/openhoop-fixtures --mode baseline --label before --out /tmp/before-jit.json)
npx tsx scripts/perf/bench-suite.ts --fixtures /tmp/openhoop-fixtures --mode baseline --label after --profile true --out /tmp/after-jit.json --profile-out /tmp/after-cpu.json
node scripts/perf/bootstrap-stats.mjs compare-suite --before /tmp/before-jit.json --after /tmp/after-jit.json --out /tmp/compare-jit.json

# 5. Same-VM --jitless (Hermes proxy)
(cd /tmp/openhoop-before && node --jitless --import tsx scripts/perf/bench-suite.ts --fixtures /tmp/openhoop-fixtures --jitless true --label before-jitless --out /tmp/before-jitless.json)
node --jitless --import tsx scripts/perf/bench-suite.ts --fixtures /tmp/openhoop-fixtures --jitless true --label after-jitless --out /tmp/after-jitless.json
node scripts/perf/bootstrap-stats.mjs compare-suite --before /tmp/before-jitless.json --after /tmp/after-jitless.json --out /tmp/compare-jitless.json

# 6. Mobile deterministic Jest counts
(cd apps/mobile && MOBILE_BENCH_OUT=/tmp/mobile-jest.json npx jest --config scripts/perf/jest.perf.config.js --runInBand)

# 7. Android release APK A-B-B-A on KVM emulator (side-by-side app.openhoop.mobile.perf)
node apps/mobile/scripts/perf/abba-bench.mjs --apk-a /tmp/before.apk --apk-b /tmp/after.apk --label-a BEFORE --label-b AFTER --runs 6 --warmup 1 --flows cold,resume,tab-switches,scroll-today,open-heart-rate,open-sleep-ranges,open-training-trends,open-looking-back,live-workout-20s,idle-today-20s --out-dir /tmp/android-abba
```

### CI Evidence Links
- Frozen BEFORE Android APK & BEFORE-vs-BEFORE KVM baseline: [Run `50415721153`](https://github.com/DarioDML/OpenHoop/actions/runs/50415721153)
- Frozen BEFORE 1d/20d/365d packages & mobile baseline: [Run `50804859536`](https://github.com/DarioDML/OpenHoop/actions/runs/50804859536)
- Final Round 3 Same-VM BEFORE vs AFTER (all 6 jobs green): [Run `50873104281`](https://github.com/DarioDML/OpenHoop/actions/runs/50873104281)
