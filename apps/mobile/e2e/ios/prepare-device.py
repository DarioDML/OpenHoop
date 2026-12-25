"""Writes what a new simulator must know before its first boot, so that it does not need a second one:
language, region, the approval to open the app's links, and the background services that stay off."""

import os
import plistlib
import sys
from pathlib import Path

udid, app_id = sys.argv[1:]
preferences = Path.home() / "Library/Developer/CoreSimulator/Devices" / udid / "data/Library/Preferences"
# launchd of the simulator reads its switched-off services here when it starts.
launchd = Path("/private/var/tmp") / f"com.apple.CoreSimulator.SimDevice.{udid}"
lines = (Path(__file__).parent / "quiet-services.txt").read_text().splitlines()
services = [line.strip() for line in lines if line.strip() and not line.startswith("#")]


def write(path: Path, values: dict[str, object]) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    path.write_bytes(plistlib.dumps(values))


write(preferences / ".GlobalPreferences.plist", {"AppleLanguages": [os.environ["APP_LANGUAGE"]], "AppleLocale": os.environ["APP_LOCALE"]})
write(
    preferences / "com.apple.launchservices.schemeapproval.plist",
    {"com.apple.CoreSimulator.CoreSimulatorBridge-->openhoop": app_id},
)
write(launchd / "disabled.plist", {service: True for service in services})
