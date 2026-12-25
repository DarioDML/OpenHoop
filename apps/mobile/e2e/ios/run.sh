#!/usr/bin/env bash
set -euo pipefail

app="$1"
out="$2"
here="$(cd "$(dirname "$0")" && pwd)"
bundle=app.openhoop.mobile
export DEVICE="${DEVICE:-iPhone 17 Pro}" APPEARANCE="${APPEARANCE:-light}" APP_LOCALE="${APP_LOCALE:-en_US}"
export APP_LANGUAGE="${APP_LANGUAGE:-en}" TEXT_SIZE="${TEXT_SIZE:-large}" SUITE="${SUITE:-flows}"

mkdir -p "$out/screens" "$out/crashes"

udid="${SIMULATOR_UDID:-}"
[ -n "$udid" ] || udid=$("$BASH" "$here/boot.sh")
xcrun simctl bootstatus "$udid" -b >/dev/null
language=$(xcrun simctl spawn "$udid" defaults read .GlobalPreferences AppleLanguages | tr -d '() \n"')
locale=$(xcrun simctl spawn "$udid" defaults read .GlobalPreferences AppleLocale)
if [ "$language $locale" != "$APP_LANGUAGE $APP_LOCALE" ]; then
  echo "::error::The simulator runs in '$language $locale' instead of '$APP_LANGUAGE $APP_LOCALE'."
  exit 1
fi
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

# Waits, for a minute at most, until the simulator stops using every core.
settle() {
  for _ in $(seq 1 20); do
    [ "$(top -l 2 -s 1 -n 0 | awk '/^CPU usage/ { idle = int($7) } END { print idle }')" -ge 25 ] && return 0
    sleep 2
  done
}

maestro_once() {
  name="$1"
  shift
  # Without an Android SDK in sight, Maestro does not start adb and avdmanager to look for emulators.
  env -u ANDROID_HOME -u ANDROID_SDK_ROOT MAESTRO_DISABLE_UPDATE_CHECK=true \
    maestro --device "$udid" test --debug-output "$out/maestro-$name" --flatten-debug-output \
    --format junit --output "$out/$name.xml" -e APP_LANGUAGE="$APP_LANGUAGE" "$@"
}

prepare_retry() {
  echo "::warning::$1 failed and is tried once more: $(grep -o '<failure>[^<]*' "$out/$1.xml" 2>/dev/null | cut -c10-200)"
  mv "$out/maestro-$1" "$out/maestro-$1-first" 2>/dev/null || true
  xcrun simctl terminate "$udid" "$bundle" 2>/dev/null || true
  settle
}

# The hosted simulators lose taps and swipes when the machine is slow, so a flow gets a second try, with a warning.
maestro_run() {
  maestro_once "$@" && return 0
  prepare_retry "$1"
  maestro_once "$@"
}

session=0

# Runs the flows in order in one Maestro session, because every start of Maestro and its driver costs about a minute.
# The session stops at a failing flow. That flow gets its second try at once, in a new session that goes on with the rest.
# With "stop", a flow that fails twice also ends the suite.
maestro_flows() {
  local on_failure="$1" retried="" lost="" flow name passed
  shift
  while [ $# -gt 0 ]; do
    session=$((session + 1))
    printf 'executionOrder:\n  continueOnFailure: false\n  flowsOrder:\n' > "$out/session-$session.yaml"
    for flow in "$@"; do echo "    - $(basename "$flow" .yaml)" >> "$out/session-$session.yaml"; done
    maestro_once "session-$session" --config "$out/session-$session.yaml" ${flow_env[@]+"${flow_env[@]}"} "$@" || true
    passed=$(python3 "$here/session.py" "$out" "session-$session")
    shift "$passed"
    [ $# -gt 0 ] || break
    name=$(basename "$1" .yaml)
    if [ "$name" = "$retried" ]; then
      lost="$lost $name"
      [ "$on_failure" = continue ] || break
      shift
      continue
    fi
    retried="$name"
    prepare_retry "$name"
  done
  [ -z "$lost" ] || { echo "::error::Failed twice:$lost"; return 1; }
}

cd "$out/screens"
# shellcheck source=/dev/null
source "$here/suites/$SUITE.sh"
