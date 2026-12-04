# Releasing

1. Bump `expo.version` in `apps/mobile/app.json` and add a `## <version> (<date>)` section to `CHANGELOG.md` in a PR, then run `npm run changelog` in `apps/mobile` so the app ships the same text for its "What's new" sheet (a test fails when the two differ). Merge the PR. The Android `versionCode` and iOS `buildNumber` are derived from it in `app.config.ts` (`1.2.3` becomes `1002003`), so every release installs over the previous one.
2. Tag the merge commit on `master` as `v<version>` (or `v<version>-rc.1`) and push the tag. Only admins can create `v*` tags, and tags cannot be moved or deleted.
3. The tag run checks that the tag matches `app.json` and is on `master`, reruns CI, and builds an **unsigned** APK. Signing happens in a separate job in the `release` environment, which waits for your approval and is the only place the key exists.
4. The release gets the APK, the IPA, `SHA256SUMS.txt` and a build-provenance attestation (`gh attestation verify <file> --repo DarioDML/OpenHoop`). Its notes are the version's section of `CHANGELOG.md`, followed by the install and checksum lines; the app shows the part before `<!-- install -->` on its Update screen. The guard stops the release when that section is missing.

Put the signing key in the `release` environment as secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Then set the repository variable `ANDROID_SIGNING_CERT_SHA256` to the certificate fingerprint (`keytool -list -v -keystore <file>`). Releases refuse to publish until it is set, and fail if the APK was signed with any other key. To rehearse a release without publishing, start **App builds** from the Actions tab with **release dry run** checked: it runs the whole path and signs with a throwaway key. The IPA needs no secrets: every iPhone user signs it with their own Apple ID.

A Dutch runbook for the first day with a real band is in [dag-1.md](dag-1.md).
