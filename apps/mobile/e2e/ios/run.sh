#!/usr/bin/env bash
set -euo pipefail

app="$1"
out="$2"
here="$(cd "$(dirname "$0")" && pwd)"
bundle=app.openhoop.mobile
export DEVICE="${DEVICE:-iPhone 17 Pro}" APPEARANCE="${APPEARANCE:-light}" APP_LOCALE="${APP_LOCALE:-en_US}"
export APP_LANGUAGE="${APP_LANGUAGE:-en}" TEXT_SIZE="${TEXT_SIZE:-large}" SUITE="${SUITE:-flows}"

mkdir -p "$out/screens" "$out/crashes"

runtime=$(xcrun simctl list runtimes --json | python3 "$here/simulator.py" runtime)
type=$(xcrun simctl list devicetypes --json | python3 "$here/simulator.py" type "$DEVICE")
udid=$(xcrun simctl create openhoop-check "$type" "$runtime")
echo "Using $DEVICE on $runtime ($udid)"

boot() {
  xcrun simctl boot "$udid"
  xcrun simctl bootstatus "$udid" -b >/dev/null
}

boot
xcrun simctl spawn "$udid" defaults write .GlobalPreferences AppleLanguages -array "$APP_LANGUAGE"
xcrun simctl spawn "$udid" defaults write .GlobalPreferences AppleLocale -string "$APP_LOCALE"
xcrun simctl spawn "$udid" defaults write com.apple.launchservices.schemeapproval "com.apple.CoreSimulator.CoreSimulatorBridge-->openhoop" -string "$bundle"
xcrun simctl shutdown "$udid"
boot
xcrun simctl ui "$udid" appearance "$APPEARANCE"
xcrun simctl ui "$udid" content_size "$TEXT_SIZE"
xcrun simctl status_bar "$udid" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 || true

xcrun simctl install "$udid" "$app"
xcrun simctl spawn "$udid" log stream --style compact --predicate 'process == "OpenHoop"' > "$out/app.log" 2>&1 &
log_pid=$!
touch "$out/started"

finish() {
  status=$?
  kill "$log_pid" 2>/dev/null || true
  xcrun simctl io "$udid" screenshot "$out/last.png" >/dev/null 2>&1 || true
  find "$HOME/Library/Logs/DiagnosticReports" -iname 'OpenHoop*' -newer "$out/started" -exec cp {} "$out/crashes/" \; 2>/dev/null || true
  if [ -n "$(ls -A "$out/crashes")" ]; then
    echo "::error::OpenHoop crashed on the simulator. The reports are in the artifact."
    head -c 6000 "$out"/crashes/* || true
    status=1
  fi
  exit "$status"
}
trap finish EXIT

settle() {
  for _ in $(seq 1 12); do
    [ "$(sysctl -n vm.loadavg | awk '{print int($2)}')" -lt 8 ] && return 0
    sleep 10
  done
}

maestro_once() {
  name="$1"
  shift
  maestro --device "$udid" test --debug-output "$out/maestro-$name" --flatten-debug-output \
    --format junit --output "$out/$name.xml" -e APP_LANGUAGE="$APP_LANGUAGE" "$@"
}

# The hosted simulators lose taps and swipes when the machine is slow, so a flow gets a second try, with a warning.
maestro_run() {
  maestro_once "$@" && return 0
  echo "::warning::$1 failed and is tried once more: $(grep -o '<failure>[^<]*' "$out/$1.xml" 2>/dev/null | cut -c10-200)"
  mv "$out/maestro-$1" "$out/maestro-$1-first" 2>/dev/null || true
  xcrun simctl terminate "$udid" "$bundle" 2>/dev/null || true
  settle
  maestro_once "$@"
}

settle
cd "$out/screens"
# shellcheck source=/dev/null
source "$here/suites/$SUITE.sh"
