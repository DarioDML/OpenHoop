import json
import sys


def newest_runtime(listing):
    runtimes = [r for r in listing["runtimes"] if r["isAvailable"] and r["platform"] == "iOS"]
    if not runtimes:
        sys.exit("this runner has no iOS simulator runtime")
    return max(runtimes, key=lambda r: [int(n) for n in r["version"].split(".")])["identifier"]


def device_type(listing, name):
    for entry in listing["devicetypes"]:
        if entry["name"] == name:
            return entry["identifier"]
    sys.exit(f"this runner has no simulator type called {name}")


listing = json.load(sys.stdin)
print(newest_runtime(listing) if sys.argv[1] == "runtime" else device_type(listing, sys.argv[2]))
