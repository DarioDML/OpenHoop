# Releasing

1. Bump `expo.version` in `apps/mobile/app.json` and add a `## <version> (<date>)` section to `CHANGELOG.md` in a PR, then run `npm run changelog` in `apps/mobile` so the app ships the same text for its "What's new" sheet (a test fails when the two differ). Merge the PR. The Android `versionCode` and iOS `buildNumber` are derived from it in `app.config.ts` (`1.2.3` becomes `1002003`), so every release installs over the previous one.
2. Tag the merge commit on `master` as `v<version>` (or `v<version>-rc.1`) and push the tag. Only admins can create `v*` tags, and tags cannot be moved or deleted.
3. The tag run checks that the tag matches `app.json` and is on `master`, reruns CI, and builds two **unsigned** APKs: OpenHoop and its add-on OpenHoop Buzz. Signing happens in a separate job in the `release` environment, which waits for your approval and is the only place the key exists.
4. The release gets both APKs, the IPA, `SHA256SUMS.txt` and a build-provenance attestation (`gh attestation verify <file> --repo DarioDML/OpenHoop`). Its notes are the version's section of `CHANGELOG.md`, followed by the install and checksum lines; the app shows the part before `<!-- install -->` on its Update screen. The guard stops the release when that section is missing.
5. When the tag run succeeds, **SideStore source** reads the release's IPA and publishes `source.json` to GitHub Pages, so SideStore and AltStore offer the update. Release candidates (`v1.2.3-rc.1`) are skipped; run the workflow by hand with that tag to publish one.
6. Before you announce the release, open **You & settings > Notifications > Phone buzzes on the band** on a phone that runs the new version and install the add-on from there. Google Play Protect can block an app with notification access, and only a phone shows that.

WHEN the add-on in `apps/mobile/buzz-addon` changes, raise its `versionCode` in `build.gradle` and `BUZZ_VERSION_CODE` in `src/data/phoneBuzzInstall.ts` to the same number, or phones keep the old one.

Put the signing key in the `release` environment as secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Then set the repository variable `ANDROID_SIGNING_CERT_SHA256` to the certificate fingerprint (`keytool -list -v -keystore <file>`). Releases refuse to publish until it is set, and fail if either APK was signed with any other key. To rehearse a release without publishing, start **App builds** from the Actions tab with **release dry run** checked: it runs the whole path and signs with a throwaway key. The IPA needs no secrets: every iPhone user signs it with their own Apple ID.

A Dutch runbook for the first day with a real band is in [dag-1.md](dag-1.md).
