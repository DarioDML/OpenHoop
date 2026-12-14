#!/usr/bin/env bash
# Keeps notification access out of OpenHoop itself and everything but the buzz link out of its add-on.
# Usage: check-apk-permissions.sh <openhoop.apk> <buzz.apk>
set -euo pipefail

openhoop="$1"
buzz="$2"
allowed='app.openhoop.permission.BUZZ'
aapt2="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/aapt2"
failed=0

expect_package() {
  local found
  found=$("$aapt2" dump packagename "$1" | tr -d '\r')
  if [ "$found" != "$2" ]; then
    echo "::error::$1 is $found, not $2."
    failed=1
  fi
}

expect_package "$openhoop" app.openhoop.mobile
expect_package "$buzz" app.openhoop.buzz

manifest=$("$aapt2" dump xmltree --file AndroidManifest.xml "$openhoop")
if [ -z "$manifest" ]; then
  echo "::error::Could not read the manifest of $openhoop."
  failed=1
fi
for banned in BIND_NOTIFICATION_LISTENER_SERVICE QUERY_ALL_PACKAGES; do
  if [[ "$manifest" == *"$banned"* ]]; then
    echo "::error::OpenHoop's manifest contains $banned."
    failed=1
  fi
done

permissions=$("$aapt2" dump permissions "$buzz" | tr -d '\r' | sed -nE "s/^(uses-)?permission.*: (name=')?([^' ]+).*/\3/p" | sort -u)
if [ "$permissions" != "$allowed" ]; then
  echo "::error::The add-on may only use $allowed, but it declares: ${permissions:-nothing}."
  failed=1
fi

[ "$failed" -eq 0 ] && echo "Both manifests hold only the permissions they should."
exit "$failed"
