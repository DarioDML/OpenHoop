# OpenHoop End-to-End Performance Audit — Eindrapport

- **Audit-branch (met harness & ruwe metingen):** `perf/openhoop-audit-20x` (eindcommit `2ee57462`, CI run [`50873104281`](https://github.com/DarioDML/OpenHoop/actions/runs/50873104281))
- **Baseline (`BEFORE`):** `origin/master` (`177515d8`, v0.5.2) + bevroren BEFORE release APK uit CI run [`50415721153`](https://github.com/DarioDML/OpenHoop/actions/runs/50415721153)
- **Uitvoering:** 100% in GitHub Actions (0 tests/builds op de machine van de gebruiker)
- **Geopende productie-PR's (zonder meetcode, alle open gelaten voor review):**
  1. [PR #298](https://github.com/DarioDML/OpenHoop/pull/298) — `feature/perf-protocol` (`@openhoop/protocol`)
  2. [PR #299](https://github.com/DarioDML/OpenHoop/pull/299) — `feature/perf-analytics` (`@openhoop/analytics`)
  3. [PR #300](https://github.com/DarioDML/OpenHoop/pull/300) — `feature/perf-core` (`@openhoop/core`)
  4. [PR #301](https://github.com/DarioDML/OpenHoop/pull/301) — `feature/perf-mobile` (`apps/mobile`, gestackt op `feature/perf-core`)
  5. [PR #302](https://github.com/DarioDML/OpenHoop/pull/302) — `feature/perf-docs` (`docs/performance.md`)

---

## 1. Before vs. After Vergelijkingstabel (Same-VM & Android A-B-B-A)

Volledige tabellen voor 1d, 20d, 365d, `--jitless` (Hermes-proxy) en Android 14 API 34 KVM (inclusief alle ongewijzigde floors en raw-regressed rijen) staan in [`docs/performance.md`](../docs/performance.md). Node-pakketmetingen liepen sequentieel BEFORE→AFTER op dezelfde VM (ongewijzigde SQLite-scan floor toonde `-2.2%` sequentiële VM-drift); Android-metingen liepen geïnterleaved **A-B-B-A**. Samenvatting van de voornaamste gemeten paden:

| Metriek | Before (p50) | After (p50) | Versnelling | 95% CI | Geheugen- / Floor-impact | Meetmethode |
|---|---:|---:|---:|---|---|---|
| `ble.decode_biometric_124b` (JIT / `--jitless`) | 10.22 / 9.38 ms | 1.36 / 3.98 ms | **7.51× / 2.36×** | [7.13×, 7.69×] / [2.35×, 2.36×] | 0 `ByteReader`/`DataView` allocs/frame | Same-VM CI Node 24 |
| `ble.stream_reassemble_decode_1h` (JIT / `--jitless`) | 10.75 / 40.32 ms | 2.43 / 18.80 ms | **4.42× / 2.14×** | [3.32×, 5.45×] / [2.14×, 2.15×] | Zero-copy ring `Reassembler`; BLE-radio floor = 22.3 s | Same-VM CI Node 24 |
| `ble.stream_reassemble_decode_8h` (JIT / `--jitless`) | 112.3 / 318.3 ms | 37.8 / 152.2 ms | **2.97× / 2.09×** | [2.07×, 3.63×] / [2.08×, 2.14×] | BLE-radio floor = 178.6 s | Same-VM CI Node 24 |
| `ble.crc16_2140b` (JIT / `--jitless`) | 55.53 / 130.3 ms | 22.48 / 75.25 ms | **2.47× / 1.73×** | [2.46×, 2.48×] / [1.73×, 1.74×] | 2 KB slicing-by-4 tabel | Same-VM CI Node 24 |
| `analytics.nightlyHrv_v1_8h` (JIT / `--jitless`) | 19.38 / 132.5 ms | 4.27 / 50.03 ms | **4.54× / 2.65×** | [4.31×, 4.65×] / [2.63×, 2.66×] | 960 per-window array allocs verwijderd | Same-VM CI Node 24 |
| `analytics.classifyStages_v3_8h` (JIT / `--jitless`) | 194.1 / 1707 ms | 59.0 / 913.9 ms | **3.29× / 1.87×** | [3.11×, 3.53×] / [1.86×, 1.87×] | 110+ redundante prefix-passes weg; flat NN | Same-VM CI Node 24 |
| `analytics.classifyStages_v2_8h` (JIT / `--jitless`) | 75.08 / 446.1 ms | 24.79 / 325.1 ms | **3.03× / 1.37×** | [2.95×, 3.13×] / [1.36×, 1.38×] | Sliding median + monotonic max/min | Same-VM CI Node 24 |
| `analytics.detectWorkouts_v2_24h` (JIT / `--jitless`) | 17.58 / 49.34 ms | 6.91 / 32.23 ms | **2.54× / 1.53×** | [2.50×, 2.71×] / [1.51×, 1.56×] | Binary search + single-pass `Float64Array` | Same-VM CI Node 24 |
| `analytics.sleep_detect_and_trim_24h` | 10.01 / 43.03 ms | 5.11 / 36.49 ms | **1.96× / 1.18×** | [1.91×, 2.04×] / [1.17×, 1.19×] | Branch-free loops + `Float64Array` | Same-VM CI Node 24 |
| `analytics.recoveryEvents_24h` | 5.51 / 55.76 ms | 3.33 / 32.30 ms | **1.65×** *(JIT: not proven vs ±28.8% noise)* / **1.73×** (`--jitless`) | [1.21×, 2.22×] / [1.71×, 1.74×] | 68% minder grid-geheugen (7 i.p.v. 14 arrays) | Same-VM CI Node 24 |
| `ingest.bulk_insert_24h` | 319.4 / 257.1 ms | 200.2 / 171.9 ms | **1.60× / 1.50×** | [1.53×, 1.67×] / [1.32×, 1.60×] | Prepared statement cache + flat params | Same-VM CI Node 24 |
| `sync.1h / 8h_transfer_and_commit` | 67.3 / 508.5 ms | 45.1 / 368.0 ms | **1.49×** *(1h JIT: not proven vs ±23% noise)* / **1.38×** (8h) | [1.19×, 1.64×] / [1.33×, 1.41×] | O(1) EventQueue; 0.2% van BLE-radiotijd | Same-VM CI Node 24 |
| `first_load.20d_total` | 14,992 ms | 9,973 ms | **1.50×** | [1.45×, 1.53×] | -5.0 s op 20-daagse bulk-ingest+recompute | Same-VM CI Node 24 |
| `recompute.all_20d` (JIT / `--jitless`) | 7,715 / 27,744 ms | 5,178 / 21,087 ms | **1.49× / 1.32×** | [1.47×, 1.50×] / [1.31×, 1.33×] | 65% resterende tijd = C++ SQLite row scan floor (~2.0 s) | Same-VM CI Node 24 |
| `recompute.all_365d` (JIT) | 125,378 ms | 87,837 ms | **1.43×** | [1.41×, 1.43×] | **-37.5 s**; SQLite scan floor = ~37.3 s | Same-VM CI Node 24 |
| `store.sampleBounds` (20d / 365d) | 0.024 / 0.021 ms | 0.011 / 0.013 ms | **2.18× / 1.62×** | [1.96×, 2.27×] / [1.56×, 1.83×] | At floor (~11 µs) | Same-VM CI Node 24 |
| `mobile.startOnce_sql_queries` | 61 queries | 30 queries | **2.03×** | exact count | -31 SQL roundtrips bij cold start | Jest counting driver |
| `Looking Back` route queries (365d productiepad) | 122 queries | 1 query | **122×** | exact count | Batch `listRoutes` via `routesFor` | SQL query count |
| `android.live-workout-20s` `cpu.js` | 90 ms (270 ms/m) | 10 ms (30 ms/m) | **9.0×** | [7.0×, 11.0×] | **At floor** (1 Linux jiffy; idle = 5 ms) | Android 14 KVM A-B-B-A |
| `android.open-looking-back` `gfx.p50` | 26.5 ms | 20.5 ms | **1.29×** *(not proven vs ±42% noise)* | [1.14×, 1.65×] | -16.4 MB RAM (`totalPssKb`) | Android 14 KVM A-B-B-A |
| `android.*.mem.totalPssKb` (4 proven schermen: resume/tabs/scroll/HR) | 250–304 MB | 229–282 MB | **1.07×–1.09×** | [1.04×, 1.12×] | **-19 tot -23 MB RAM** buiten B-vs-B noise | Android 14 KVM A-B-B-A |

---

## 2. Reproduceerbare Commando's

Zie Sectie 5 van [`docs/performance.md`](../docs/performance.md) voor de volledige kopieerbare commando's voor:
- CI verificatie (`npm run lint && npm run typecheck && npm test` + `apps/mobile`)
- Live Golden Master vergelijking tussen `origin/master` en `HEAD` inclusief `--verify-backup`
- Same-VM `origin/master` vs `HEAD` JIT, `--jitless` en 365d benchmarks + `bootstrap-stats.mjs`
- Android KVM release APK A-B-B-A met `abba-bench.mjs`

---

## 3. Overzicht van Alle Wijzigingen & Veiligheidsgarantie

1. **PR #298 (`feature/perf-protocol`):** Zero-copy `Reassembler`, slicing-by-4 CRC16-Modbus, 32-bit `DataView` CRC32, directe schema-gedreven biometric/optical/ECG decoders. Alle frame-lengtechecks, CRC16-headervalidaties, CRC32-bodyvalidaties en `whoop5_protocol.json`-schemawaarden zijn 100% ongewijzigd.
2. **PR #299 (`feature/perf-analytics`):** Sliding/monotonic windows, voorgecompileerde platte NN-gewichten (`WeakMap`), gecachete `LeadLagPrefix`, single-pass HRV/RR/workouts/HRR/sleep/stageFeatures en 4-way `dftPowers`. Elke sommatie behoudt exact dezelfde links-naar-rechts floating-point volgorde; geen enkele sample wordt overgeslagen of benaderd.
3. **PR #300 (`feature/perf-core`):** Prepared statement cache, snelle `parseRr`, zero-clone `parseDayRecord`, directe `fetchBlocks`, gebatchte 30-dagen transacties, O(window) `recovery`/`sleepScores`, single-pass `daySummary`, O(1) sync `EventQueue`, `getSettings`/`listRoutes` batch-queries, keyset export-paginering, O(log N) `exportRowEstimate`, en snelle `backup.ts:matchVersion`. `PRAGMA synchronous = FULL`, SQLCipher-encryptie, chunk-commit vóór history-ACK, command-gate, data-lock en `openStrictDriver` transactieregels zijn 100% behouden.
4. **PR #301 (`feature/perf-mobile`):** Geïsoleerde `StrengthLiveScreen` timer-componenten (geen full-screen 1 Hz re-renders en geen idle 500 ms interval), gebatchte `startOnce` settings, batch `routesFor` in Looking Back, samengevoegde `HeartRateScreen` HR+motion query zonder tab-regressie, en `useMemo` chart-geometrie. Nul visuele, tekst- of navigatiewijzigingen.

---

## 4. Numeriek & Functioneel Verificatiebewijs (Fase 0 Checklist)

Alle onderstaande controles zijn groen in GitHub Actions run [`50873104281`](https://github.com/DarioDML/OpenHoop/actions/runs/50873104281):
- [x] `npm run lint` — 0 errors, 0 warnings
- [x] `npm run typecheck` — pass
- [x] `npm test` (protocol, analytics, core, sim, cli) — 100% pass
- [x] `apps/mobile`: `npx tsc --noEmit` & `npx jest` — **6,419 / 6,419 tests (315 suites, 4 snapshots)** pass
- [x] Golden Master bit-identieke verificatie (`origin/master` vs `HEAD`): **100% identiek** op 1.200 BLE-pakketten + 20 corrupte frame-rejecties, 3 seeds (`20261219`, `1337`, `42`), alle 9 kandidaat-algoritmeslots, gaten/ontbrekende dag, tijdzonewissel (`+01:00 → -05:00`), sleep edits, CSV-import, 1h `SimBand`-sync, 5 incrementeel-vs-volledige herberekeningen, CSV/JSON/Days-JSON exports
- [x] Backward-compatible backup restore: SQLite-backup aangemaakt door onaangepaste `origin/master` succesvol geïnspecteerd en bit-identiek hersteld door `HEAD`
- [x] `DAY_RECORD_VERSION === 26` en `SAMPLE_DECODER_VERSION === 4` ongewijzigd
- [x] Geen enkele productie-PR bevat meet-, benchmark- of workflowbestanden

---

## 5. Vervolgstappen met Fysieke WHOOP 5.0 / WHOOP MG Strap & iOS

1. **Echte BLE-sync & MTU-onderhandeling:** Verbind een echte WHOOP 5.0 en WHOOP MG met een debug/staging build van de 4 PR's op een fysieke Android-telefoon en iPhone; controleer multi-chunk 24h/7d bulk-sync, disconnect/reconnect halverwege een chunk en bevestig dat een chunk pas ge-ACK'd wordt na commit.
2. **Langdurige background-sync, smart wake & alarmen:** Test 24u+ achtergrond-sync, smart wake venster, widgets en live hartslag tijdens een echte krachttraining.
3. **Visuele regressiecontrole:** Vergelijk screenshots van `StrengthLive`, `HeartRate`, `Sleep`, `Trends` en `Looking Back` in light/dark mode, Nederlands/Engels en grote systeemtekst.
4. **iOS-meting:** Meet op een fysieke iPhone (Xcode Instruments / MetricKit), aangezien iOS-snelheid niet op Linux GitHub Actions gemeten kon worden.
