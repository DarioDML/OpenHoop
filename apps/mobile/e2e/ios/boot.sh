#!/usr/bin/env bash
# Creates the simulator and starts it. Prints its id without waiting for the boot, so other work can go on.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
export DEVICE="${DEVICE:-iPhone 17 Pro}" APP_LOCALE="${APP_LOCALE:-en_US}" APP_LANGUAGE="${APP_LANGUAGE:-en}"

runtime=$(xcrun simctl list runtimes --json | python3 "$here/simulator.py" runtime)
type=$(xcrun simctl list devicetypes --json | python3 "$here/simulator.py" type "$DEVICE")
udid=$(xcrun simctl create openhoop-check "$type" "$runtime")
echo "Using $DEVICE on $runtime ($udid)" >&2
python3 "$here/prepare-device.py" "$udid" app.openhoop.mobile
xcrun simctl boot "$udid"
echo "$udid"
