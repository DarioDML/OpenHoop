"""Checks the unsigned IPA: what it contains, what it asks for and what a sideloading tool will find in it."""

import json
import os
import plistlib
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HERMES_MAGIC = bytes.fromhex("c61fbc03c103191f")
NEEDED_TEXTS = {
    "NSBluetoothAlwaysUsageDescription",
    "NSCameraUsageDescription",
    "NSHealthShareUsageDescription",
    "NSHealthUpdateUsageDescription",
    "NSLocationWhenInUseUsageDescription",
    "NSMicrophoneUsageDescription",
    "NSSpeechRecognitionUsageDescription",
}
APP_GROUPS = "com.apple.security.application-groups"
HEALTHKIT = "com.apple.developer.healthkit"

problems = []


def check(ok, text):
    print(f"{'ok  ' if ok else 'FAIL'} {text}")
    if not ok:
        problems.append(text)


def read_plist(path):
    with open(path, "rb") as f:
        return plistlib.load(f)


def entitlements(path):
    out = subprocess.run(["codesign", "-d", "--entitlements", "-", "--xml", path], capture_output=True, check=False)
    return plistlib.loads(out.stdout) if out.stdout.strip() else {}


def strings_table(path):
    out = subprocess.run(["plutil", "-convert", "json", "-o", "-", path], capture_output=True, check=False)
    return json.loads(out.stdout) if out.returncode == 0 else {}


def main(ipa):
    with open(os.path.join(ROOT, "app.json"), encoding="utf-8") as f:
        expo = json.load(f)["expo"]
    bundle_id = expo["ios"]["bundleIdentifier"]

    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(["unzip", "-q", ipa, "-d", folder], check=True)
        app = os.path.join(folder, "Payload", "OpenHoop.app")
        check(os.path.isdir(app), "the IPA holds Payload/OpenHoop.app")
        info = read_plist(os.path.join(app, "Info.plist"))

        check(info["CFBundleIdentifier"] == bundle_id, f"bundle id is {bundle_id}")
        check(info["CFBundleShortVersionString"] == expo["version"], f"version is {expo['version']}")
        check(info["CFBundleSupportedPlatforms"] == ["iPhoneOS"], "it is a device build")
        check(float(info["MinimumOSVersion"]) <= 16.4, f"it installs from iOS {info['MinimumOSVersion']}")
        check(info.get("UIBackgroundModes") == ["bluetooth-central", "location", "fetch"], "the only background modes are Bluetooth, route recording and background refresh")
        texts = {key for key in info if key.endswith("UsageDescription")}
        check(texts == NEEDED_TEXTS, f"permission texts: {sorted(texts ^ NEEDED_TEXTS) or 'exactly the ones needed'}")
        check(all(info[key].strip() for key in texts), "no permission text is empty")
        check(not info.get("NSAppTransportSecurity", {}).get("NSAllowsArbitraryLoads", False), "plain http is not allowed")
        schemes = {s for entry in info.get("CFBundleURLTypes", []) for s in entry.get("CFBundleURLSchemes", [])}
        check(expo["scheme"] in schemes, "the app answers to its link scheme")
        for language in ("en", "nl"):
            path = os.path.join(app, f"{language}.lproj", "InfoPlist.strings")
            table = strings_table(path) if os.path.exists(path) else {}
            check(NEEDED_TEXTS <= set(table), f"permission texts are translated ({language})")

        check(os.path.exists(os.path.join(app, "PrivacyInfo.xcprivacy")), "a privacy manifest is included")
        with open(os.path.join(app, "main.jsbundle"), "rb") as f:
            check(f.read(8) == HERMES_MAGIC, "the JavaScript is Hermes bytecode")
        archs = subprocess.run(["lipo", "-archs", os.path.join(app, "OpenHoop")], capture_output=True, text=True, check=True).stdout.split()
        check(archs == ["arm64"], f"the app is built for {' '.join(archs)}")

        granted = entitlements(app)
        check(granted.get(HEALTHKIT) is True, "a signing tool finds the Apple Health entitlement")
        check(granted.get(APP_GROUPS) == expo["ios"]["entitlements"][APP_GROUPS], "a signing tool finds the app group")
        check("aps-environment" not in granted, "it asks for no push entitlement, which a free Apple ID cannot sign")
        extra = set(granted) - {HEALTHKIT, APP_GROUPS}
        check(not extra, f"no other entitlements: {sorted(extra) or 'none'}")

        widgets = os.path.join(app, "PlugIns", "OpenHoopWidgets.appex")
        check(os.path.isdir(widgets), "the widget extension is embedded")
        winfo = read_plist(os.path.join(widgets, "Info.plist"))
        check(winfo["CFBundleIdentifier"].startswith(bundle_id + "."), f"extension id is {winfo['CFBundleIdentifier']}")
        check(winfo["CFBundleVersion"] == info["CFBundleVersion"], "extension and app share a build number")
        check(winfo["CFBundleShortVersionString"] == info["CFBundleShortVersionString"], "extension and app share a version")
        check(winfo["NSExtension"]["NSExtensionPointIdentifier"] == "com.apple.widgetkit-extension", "it is a widget extension")
        check(all(os.path.exists(os.path.join(widgets, name)) for name in winfo["UIAppFonts"]), "the widget font is included")
        check(entitlements(widgets).get(APP_GROUPS) == granted.get(APP_GROUPS), "widgets and app share the app group")

        verified = subprocess.run(["codesign", "--verify", "--deep", "--strict", app], capture_output=True, text=True, check=False)
        check(verified.returncode == 0, f"the ad-hoc signature is complete {verified.stderr.strip()}")

    print(f"IPA size: {os.path.getsize(ipa) / 1e6:.1f} MB, {len(zipfile.ZipFile(ipa).infolist())} files")
    if problems:
        print(f"::error::{len(problems)} IPA check(s) failed: {'; '.join(problems)}")
        sys.exit(1)


main(sys.argv[1])
