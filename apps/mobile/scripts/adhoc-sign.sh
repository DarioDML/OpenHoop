#!/usr/bin/env bash
# Ad-hoc signs a device build so that sideloading tools find its entitlements when they sign it again.
set -euo pipefail

app="$1"
ios="$2"

if [ -d "$app/Frameworks" ]; then
  find "$app/Frameworks" -maxdepth 1 \( -name '*.framework' -o -name '*.dylib' \) -print0 |
    xargs -0 -n 1 codesign --force --sign - --timestamp=none
fi
codesign --force --sign - --timestamp=none --entitlements "$ios/OpenHoopWidgets/OpenHoopWidgets.entitlements" "$app/PlugIns/OpenHoopWidgets.appex"
codesign --force --sign - --timestamp=none --entitlements "$ios/OpenHoop/OpenHoop.entitlements" "$app"
