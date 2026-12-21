# OpenHoop Performance Audit Plan (Phase 2)

**Baseline commit (`master`):** `177515d8`  
**Frozen harness commit:** `07aa6b0f`  
**GitHub Actions baseline runs:**
- Packages 1d/20d (JIT, noise, `--jitless`, CPU profiles, golden identity) & Mobile Jest / bundle size: run `50804859536`
- Packages 365d initial JIT + CPU profiles: run `50425949898`
- Android release x86_64 APK (`app.openhoop.mobile.perf`, 20-day demo) & KVM API 34 emulator A-B-B-A BEFORE-vs-BEFORE: run `50415721153`

---

## 1. Profile-Grounded Root Causes (Ranked by Amdahl Impact)

### Priority 1 — Storage & Day Recompute Pipeline (`packages/core`)
**Measured BEFORE:**
- `recompute.all_20d`: `5,237.8 ms` JIT (±3.0%) / **`23,784.7 ms` `--jitless`**
- `recompute.all_365d`: **`151,914.6 ms` (151.9 s)** JIT
- `recompute.1d_on_20d_db`: `698.9 ms` JIT / **`2,642.9 ms` `--jitless`**
- `recompute.1d_on_365d_db`: `1,148.1 ms` JIT
- `store.samplesBetween_24h`: `122.3 ms` JIT vs raw SQLite scan floor `65.9 ms`
- `store.listDays_365d`: `26.78 ms` vs `0.061 ms` on 1d (`91.9%` self time in `parseDayRecord`)
- `ingest.bulk_insert_24h`: `207.5 ms` JIT / `241.8 ms` `--jitless`

**CPU Profile (`recompute_all_20d`, 32,017 samples):**
- `toSample` (`packages/core/src/store/store.ts`): **20.05%** self time (`+2.09% samplesBetween`, `+1.51% parseRr` = **23.65%**)
- SQLite `all()` (`packages/core/src/node/sqliteDriver.ts` + native `node:sqlite`): **22.92%**
- Garbage Collector: **6.84%**
- Total storage/row-conversion/GC overhead = **~53% of full recompute**!

**Root Causes & Planned Optimizations (bit-identical, `PRAGMA synchronous = FULL` preserved, zero version bumps):**
1. **Prepared statement cache in `openNodeDriver`** (`packages/core/src/node/sqliteDriver.ts`): cache `DatabaseSync.prepare(sql)` per statement string (bounded LRU, cleared on `close()`). Eliminates repeated SQLite SQL parsing/compilation on every query and bulk insert batch.
2. **Fast `parseRr` + direct `Sample` projection (`packages/core/src/store/store.ts` & `packages/core/src/pipeline.ts`)**:
   - Replace `text.split(',').map(Number)` in `parseRr` with a zero-regex integer digit scanner into a single `number[]` (reusing a frozen empty `EMPTY_RR` array for `text === ''` — avoids allocating an empty `[]` on every daytime/unworn row!).
   - Avoid allocating `SampleRow` → `Map<number, SampleRow[]>` → new `Sample` objects (`toBlock`) → new `Sample[]` (`readWindow`) copies in `pipeline.ts`.
   - Batch `replaceDay` + `replaceSleepStages` into a **single** transaction (or chunked transaction across days during multi-day recompute) instead of **2 separate `PRAGMA synchronous = FULL` transactions per day**, preserving full crash safety and atomicity!
   - Eliminate per-day `getDay(deviceId, key)` SQL + `JSON.parse` round-trip during `recomputeDays` by prefetching only existing manual workouts for the affected day range once before the loop.
   - Eliminate duplicate `mergedPeriods` (sleep detection + `withoutAwakeTails` + `withStillLeadIn`) per day in `pipeline.ts`, and eliminate `O(D^2)` history scans in `day/recovery.ts` (`calendarNights` ×2/day) and `day/sleepScores.ts` (`bankOf` `Map` + `Date.parse` every day), plus fuse `day/summary.ts` (4 passes → 1 pass) and eliminate duplicate `load` dose passes in `day/effort.ts`.
3. **Fast `listDays` (`packages/core/src/store/store.ts`)**:
   - `listDays_365d` spends **91.9%** in `parseDayRecord` + `withSleepSources` cloning every `DayRecord` and every `SleepPeriodRecord`. Skip cloning when every `period.source` is already populated (which is true for all records written by current code!).
4. **Missing SQLite indexes + fast `bulkInsert`**:
   - Add composite index on `events (device_id, event, t)` (with migration test on 365d DB!) if needed, and keep `bulkInsert` SQL string cached per column count / batch size.

---

### Priority 2 — Biometric Analytics Engines (`packages/analytics`, especially `--jitless` / Hermes!)
**Measured BEFORE:**
- `analytics.classifyStages_v3_8h`: `131.9 ms` JIT / **`1,382.3 ms` `--jitless`**
- `analytics.classifyStages_v2_8h`: `51.1 ms` JIT / **`402.5 ms` `--jitless`**
- `analytics.respiratoryRate_v1_8h` / `v2`: `8.6 / 9.8 ms` JIT / **`296.5 / 334.5 ms` `--jitless`**
- `analytics.nightlyHrv_v1_8h` / `v2`: `13.4 / 9.9 ms` JIT / **`107.8 / 84.1 ms` `--jitless`**
- `analytics.detectWorkouts_v2_24h`: `11.7 ms` JIT / `37.4 ms` `--jitless`
- `analytics.recoveryEvents_24h`: `4.0 ms` JIT / `46.2 ms` `--jitless`

**CPU Profile:**
- `finiteSorted` (`stageWindows.ts:windowMedian`): **5.67%** of full recompute!
- `median` (`workouts.ts`): **3.72%**
- `dftPowers` (`spectrum.ts`): **2.93%**
- `stageFeatures` / `epochSeries` / `emission`: **4.59%**

**Root Causes & Planned Optimizations (strict IEEE-754 bit-identity preserved!):**
1. **`stageWindows.ts`**:
   - Replace `O(E * w log w)` `windowMedian` (which calls `finiteSorted` → `.filter().sort()` on 241 floats for every epoch!) with a zero-allocation **sliding sorted `Float64Array` buffer** (binary-search delete leaving element + binary-search insert entering element). 100% bit-identical median!
   - Replace `O(E * w)` `windowMax` / `windowMin` with `O(E)` monotonic deque (eliminating 2 negated copy arrays in `windowMin`, carefully preserving `-0` edge semantics).
   - Fuse `windowMean` into a single prefix-sum pass (eliminating 4 temporary `Float64Array`s per call × 35+ calls/night, keeping exact prefix-sum subtraction order!).
2. **`stages.ts` & `stagesV3.ts` & `stageBeats.ts`**:
   - Cache `leadLag` prefix sums per signal/class in `stagesV3.ts` (eliminates 100+ redundant full-night prefix sum passes — 100% bit-identical!).
   - Deduplicate `windowMedian(hr, BASE_W, false)` between `stageFeatures.ts` and `stagesV3.ts`.
   - Unroll NN hidden layer dot products 4 hidden rows at a time with reused scratch `Float64Array`s (exact same `sum = bias; sum += w[i] * input[i]; return sum * weightUnit` order — 100% bit-identical!), removing ~30M `at()`/`??` calls and thousands of closures/arrays per night.
   - Single sort per epoch in `stagesV3.ts:motionInputs` (instead of 4 separate copies & sorts).
   - Pre-table `frequency(f)**2` and reuse scratch array in `stageBeats.ts:summarise()`.
3. **`respiratory.ts` & `hrv.ts` & `rr.ts` & `beatTiming.ts`**:
   - Precompute `den` once in `SpectralTables`, reuse `ys` scratch `Float64Array`, and pass `(times, rr, i, j)` bounds to `spectralPeak` instead of `.slice(i, j)` per window (eliminates ~960 array copies + 115k redundant `(m - xm)**2` ops/night).
   - In `hrv.ts` v1 (`nightlyHrv`): fuse `cleanRr` + `rmssd` into a single pass without intermediate array allocation.
   - In `rr.ts` (`cleanRrRelative`): use `Uint8Array` flags + fast 7-element median without extra allocations.
   - In `beatTiming.ts:addSegment`: precompute `cos`/`sin` flat tables & reuse `x` buffer (preserving exact `mean += run[from+i] / N` accumulation!).
4. **`series.ts`, `workouts.ts`, `hrr.ts`**:
   - Fast `Float64Array.sort()` or quickselect in `series.ts:median` (bit-identical `(lo + hi) / 2`!).
   - Replace linear `between()` `.filter()` over 86,400 samples in `workouts.ts` with `lowerBound` slice, and pass sliced range to `minuteCadence` in `briskShare`/`kindOf`.
   - In `hrr.ts`: use `Int32Array` for the 5 integer prefix sums and fuse directly from `rows` without 7 intermediate 86,400-element arrays (saving ~4.5 MB allocation per day!).

---

### Priority 3 — BLE Binary Framing, Reassembly & Packet Decoding (`packages/protocol` + `packages/core/src/sync.ts`)
**Measured BEFORE:**
- `ble.stream_reassemble_decode_8h`: `63.41 ms` JIT / **`256.42 ms` `--jitless`** (28,800 frames)
- `ble.decode_biometric_124b`: `5.95 ms` / 5,000 frames (840k/s JIT)
- `sync.1h_transfer_and_commit`: `40.61 ms` JIT / **`319.85 ms` `--jitless`** (sim physiology only `0.72 / 14.66 ms`)
- `sync.8h_transfer_and_commit`: `307.57 ms` JIT (sim physiology only `4.85 ms`)
- Physical WHOOP 5.0/MG BLE radio floor (strictly separated): ~22.3 s for 1h, ~178.6 s for 8h at ~20 KB/s GATT throughput.

**CPU Profile (`ble_stream_8h_x5`, 2,170 samples):**
- `Reassembler.feedEach` (`framing.ts`) + `concat` (`bytes.ts`): **27.19%**
- `decodeBiometric` + `readValue` + `spec` + `decodeDataRecord`: **~30%**
- `validateFrame` + `view` (`framing.ts`): **11.2%**

**Root Causes & Planned Optimizations (100% CRC16 + CRC32 validation kept, zero `SAMPLE_DECODER_VERSION` change!):**
1. **Zero-copy `Reassembler` (`packages/protocol/src/framing.ts`)**:
   - Growable internal `Uint8Array` ring/compacting buffer with read cursor (`head`/`tail`) instead of `concat(this.buf, chunk)` + trailing `buf.slice(pos)` on every 185 B / 241 B BLE notification.
   - Read header length via direct byte math (`buf[pos+2] | (buf[pos+3] << 8)`) instead of `new DataView` inside the scan loop.
   - Validate CRC16 & CRC32 in-place on `buf.subarray(pos, pos + total)` BEFORE copying out the accepted frame (and avoid `new DataView` allocation in `crc32` & `validateFrame` by reading 32-bit LE ints directly from `Uint8Array` bytes!).
2. **Direct compiled offsets in `decodeBiometric` & `decodeDataRecord` (`packages/protocol/src/records.ts`, `decode.ts`)**:
   - Pre-resolve schema field offsets/scales once at module load instead of ~19 `Map.get` lookups + closures + `try/catch` + 2× `ByteReader` per biometric packet!
   - Fix double `skin_temp_c` read in `decodeBiometric`.
3. **Sync pipeline (`packages/core/src/sync.ts`, `session.ts`, `chunkCodec.ts`)**:
   - Replace `EventQueue`'s `O(N)` `this.items.shift()` with head-index ring queue.
   - Avoid `[...this.packetListeners]` array copy on every frame in `Session.handleFrame`.
   - Avoid redundant `frame.slice()` in `ChunkBuilder.add` and empty `{ imu: [], optical: [] }` allocation in `addFrameKind` for biometric packets.

---

### Priority 4 — Exports, CSV/JSON Serialization & Backup/Restore (`packages/core`)
**Measured BEFORE:**
- `export.csv_all_20d`: `2,409 ms` JIT / `3,690 ms` `--jitless`
- `export.csv_all_365d`: **`61,170 ms` (61.2 s)** JIT
- `export.json_all_20d`: `3,474 ms` JIT / `4,860 ms` `--jitless`
- `export.zip_full_20d`: `4,216 ms` JIT / **`40,991 ms` `--jitless`**
- `backup.inspect_and_restore_20d`: `3,867 ms` JIT; `365d`: **`124,500 ms` (124.5 s)**

**Root Causes & Planned Optimizations (exact byte-for-byte export & backup integrity preserved):**
1. Add keyset pagination (`key` on primary key columns) to remaining large export tables (`sleep_stages`, `events`, `route_points`, `daily_metrics`, `sleeps`, `workouts`, `activities`, etc.) — eliminates `O(N^2)` `LIMIT ? OFFSET ?` scans!
2. Fast-path CSV `cell()` escaping (avoid 3 regex calls per cell on numbers & clean strings; pre-compile column accessors).
3. Eliminate `Object.fromEntries(spec.columns.map(...))` in `exportJsonParts` (serialize row JSON directly with a tight column loop — eliminates 1.7M objects + 18M tuple arrays on 20d!).
4. Fix `exportRowEstimate` to use split `(SELECT MIN(t)...), (SELECT MAX(t)...)` scalar subqueries like `sampleBounds`.
5. Optimize `backup.ts:matchVersion`: when `claimed > 0 && claimed <= SCHEMA_VERSION`, migrate `scratch` directly to `claimed` in ONE step instead of stepping `1..24` one version at a time!

---

### Priority 5 — Mobile Cold Start, Query Storms, Render Fan-Out & UI/Charts (`apps/mobile`)
**Measured BEFORE (Android API 34 KVM release APK + Mobile Jest):**
- `cold-start`: `firstFrameMs = 475.5 ms`, `wallMs = 3,755 ms` (±5%), **`cpu.js = 3,175 ms`** (±4%)
- `mobile.startOnce_sql_queries`: **61 sequential SQLite queries** before showing Today!
- `mobile.lookingBack_route_queries_365d`: **122 sequential N+1 route queries** (`open-looking-back`: `cpu.js = 470 ms`, `cpu.render = 360 ms`)
- `mobile.context_fanout_renders_per_patch`: **40 / 40 (100%)** subscribers re-render on a single unrelated settings patch (`tab-switches`: `gfx.jankyPct = 78.1%`, `views = 1,575`)
- `open-heart-rate`: `cpu.js = 615 ms`, `cpu.total = 1,560 ms`, `views = 1,698`
- `live-workout-20s`: `cpu.js = 85 ms` (**255 ms/min** vs `15 ms/min` idle = **17× idle JS CPU!**)

**Root Causes & Planned Optimizations (zero visual/behavioural changes, zero new deps):**
1. **Batch `startOnce()` settings read**: add `getSettings(keys)` (`SELECT key, value FROM settings WHERE key IN (...)`) to `@openhoop/core` `Store` to collapse ~25 individual `store.getSetting(...)` round-trips into **1 single SQLite query**, and defer non-critical secondary data loads (`labResults`, `cuffReadings`, `vendor`, `cycle`, `journalNotes`, `ecgRecordings`) until immediately after `ready: true` (or batch in one transaction) where safe without any screen flash!
2. **Eliminate N+1 `routeFor()` queries in Looking Back (`data/lookBack/loader.ts` + `packages/core/src/routes.ts`)**: add a single batch SQL query `listRouteDistances` / `listRoutesForActivities` returning route points/distances for all activities in **1 SQL query** instead of **122 sequential queries** on 365d!
3. **Fix `strength/live.tsx` timer re-render storm**: isolate the 1-second elapsed clock (`useNowMs`) and 500ms rest timer (`useRestTimer`) into small dedicated memoized child components (`ElapsedClock`, `RestTimerBar`), and stop the 500ms rest interval completely while `REST_IDLE`! Drops live workout JS CPU dramatically while keeping identical display!
4. **Memoize SVG charts & isolate scrub overlay (`LineChart.tsx`, `DualLineChart.tsx`, `HeartRateChart.tsx`, `BarChart.tsx`, `StageTrend.tsx`)**: wrap chart bodies in `React.memo` and `useMemo` for path/bar computation so scrubbing only updates the lightweight crosshair/label instead of rebuilding the full SVG path on every touch frame.
5. **Optimize `heart-rate.tsx` data loading**: batch `heartRateBetween`, `motionSeries`, and `spo2Between` via `Promise.all` into a single `setState` commit (eliminating 3 staggered full-screen re-renders per day navigation!) and compute SpO₂ windows efficiently.
6. **Incremental `refreshDays` & selector-based context slicing**: cache parsed `DayRecord`s in `controller.ts` or slice `AppDataContext` / memoize tab components so unrelated `patch()` calls don't re-render all mounted tabs.

---

## 2. Verification & Anti-Cheat Commitments
- Harness files (`scripts/perf/*`, `apps/mobile/scripts/perf/*`) are now **FROZEN**.
- Every optimization ships in a focused commit / `feature/...` PR branched from `master` with NO measurement code shipped.
- Every optimization must pass:
  1. `npm run lint && npm run typecheck && npm test` + mobile `tsc --noEmit && npx jest` (all in GitHub Actions)
  2. `scripts/perf/identity-check.ts --verify perf/golden-identity-before.json` (100% bit-exact!)
  3. `DAY_RECORD_VERSION === 26` and `SAMPLE_DECODER_VERSION === 4` unchanged
  4. `PRAGMA synchronous = FULL`, SQLCipher encryption, CRC16/CRC32 validation, command gate, and data-lock rules untouched
  5. Measurable improvement outside the 95% bootstrap noise band, with zero regressions on any other flow.
