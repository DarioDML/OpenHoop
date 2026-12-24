# Pull Request Artifacts

OpenHoop publishes structured verification reports, privacy/i18n/schema audits, full physiological score & benchmark diffs, and Android/iOS visual galleries directly to GitHub's **Pull Request Artifacts** tab instead of burying them in workflow zip files or scattering them across PR comments.

## Enable the GitHub feature preview

Pull Request Artifacts are in public preview on GitHub.com and are opt-in per account:

1. Click your profile picture in the upper-right corner of GitHub.com.
2. Open **Feature preview**.
3. Find **Pull Request Artifacts** and click **Enable**.

Once enabled, every pull request shows an **Artifacts** tab alongside Conversation, Commits, Checks, and Files changed.

## What is published automatically

Every artifact is tied to the PR's head commit (`commit_oid`) and updated in place under a stable name, so GitHub preserves full version history across pushes without creating duplicates.

| Artifact name | Type | Workflow | When it runs | What it shows |
| --- | --- | --- | --- | --- |
| `ci-verification` | `embedded_html` (5 tabs) | `CI` | Every PR (even on failure) | **1. Tests & Checks**: merged Vitest (3 shards) & Jest (2 shards) counts, failing assertion stacks, ESLint/TypeScript failure logs, slowest test files. **2. Privacy & Permissions**: network-gate scan outside `apps/mobile/src/net/`, `FEATURE_HOSTS` allowlist, native permissions/entitlements snapshot. **3. i18n (EN/NL)**: parity across all 30 EN/NL translation pairs (missing keys, orphan keys, empty strings, `{placeholder}` mismatches). **4. Mobile Bundles**: Metro/Hermes Android & iOS bundle sizes and largest assets. **5. PR Impact, Deps & Schema**: `+additions / -deletions`, untested source file alerts, added/updated/removed npm dependencies, package dependency-graph & dual-license compliance, DB `SCHEMA_VERSION`, and `app.json` vs `CHANGELOG.md` status. |
| `analytics-impact` | `embedded_html` (4 tabs) | `CI` | Only when `packages/protocol`, `packages/analytics`, `packages/core`, `packages/sim`, the snapshot script or `ci.yml` change | Deterministic 10-day simulated-band scoring diff (**base vs PR head**) across 28 `DayRecord` metrics: Core scores & vitals (Readiness, Load, Sleep, Asleep, HRV, RHR, Resp, SpO₂, Skin Temp & deviation), Sleep architecture (In Bed, Need, Debt, Consistency, Regularity, HR Dip, Wake/Light/Deep/REM stages), Readiness drivers & Activity/Stress/Wear, plus **base vs head Vitest benchmarks** flagging >10% latency regressions or speedups. The head's snapshot script also runs on the base commit; when that fails, the report and a workflow warning say the values were not compared. A benchmark that fails raises a warning too. |
| `android-build` | Markdown (`generic`) + attached PNG | `App builds` | PRs changing mobile native/build setup | Main & Buzz add-on APK sizes, per-ABI native lib breakdown, largest APK entries, manifest permission audit (`check-apk-permissions.sh`) + full declared APK permission lists, Gradle unit tests, React Native JS warnings & startup highlights from `logcat.txt`, and the Android API 34 emulator launch screenshot (plus crash logs if it failed). |
| `ios-widgets` | Markdown (`generic`) + attached PNGs | `App builds` | PRs that run the iOS check | All 42 SwiftUI-rendered widgets (Small & Large iPhone × Light & Dark, Stale & Missing states, plus Lock Screen circular/rectangular) arranged side-by-side. |
| `ios-simulator` | Markdown (`generic`) + attached PNGs | `App builds` | PRs that run `smoke` or `full-ios` | Maestro JUnit suite summaries, BLE mock-sync telemetry (`band.log`), all ~25 unsigned IPA sideloading/privacy/entitlement checks (`check-ipa.py` when built), failure/crash diagnostics, diff-aware side-by-side Light (EN, large) vs Dark (NL, small, XXL) screenshots for routes modified by the PR, core screens, and labeled contact-sheet grids covering all 177 routes on `full-ios` within GitHub's 50-attachment limit. |

## Security & fork pull requests

- Build and test jobs in `ci.yml`, `apps.yml`, and `ios.yml` keep read-only `contents: read` permissions.
- For same-repo PRs, only the isolated final `pr-artifacts` job receives write permissions (`pull-requests: write` in `ci.yml`; `contents: write` + `pull-requests: write` in `apps.yml` for `gh-pr-artifact` screenshot upload grants).
- For external **fork PRs**, the inline publish jobs skip cleanly, and `.github/workflows/pr-artifacts-fork.yml` (`workflow_run`) publishes the exact same artifacts from trusted default-branch code after verifying the open PR's `head.sha` and `head.repo.full_name` — never executing fork code with write permissions.
- Publishing is non-blocking (`continue-on-error: true`), so a preview API outage never prevents merging.

## Local preview and ad-hoc publishing

Every audit and generator can be run locally with `--dry-run --out <dir>` to inspect the generated HTML or Markdown without calling GitHub:

```sh
# Run the OpenHoop privacy, i18n, dependency & schema audit locally
npm run pr-artifact -- audit

# Preview the full 28-metric deterministic 10-day simulated snapshot & HTML report
npx tsx scripts/pr-artifacts/sim-snapshot.ts --days 10 --seed 42 --out ./tmp-head.json
npm run pr-artifact -- analytics --head ./tmp-head.json --dry-run --out ./tmp-artifacts

# Publish a custom Markdown walkthrough or interactive HTML report to a PR
npm run pr-artifact -- publish ./my-report.md --pr 293 --name walkthrough --attach ./before.png --attach ./after.png
npm run pr-artifact -- publish ./my-dashboard.html --pr 293 --name custom-dashboard
```

For interactive management (`list`, `view`, `edit`, `delete`, version restore) from your terminal or an AI agent, install GitHub's official CLI extension:

```sh
gh extension install github/gh-pr-artifact
```
