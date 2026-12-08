"""Writes the SideStore / AltStore source for one release, with the permissions read from the IPA itself.

SideStore refuses to install an app whose entitlements or privacy texts differ from what the source declares,
so they come from the code signature and Info.plist inside the IPA instead of from app.json.
"""

import argparse
import json
import os
import plistlib
import re
import struct
import sys
import zipfile
from dataclasses import dataclass, field
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE_ID = "app.openhoop.mobile.source"
TINT = "#3557B7"
DESCRIPTION = (
    "OpenHoop reads your own WHOOP 5.0 / MG band on your own phone. Sleep, HRV, readiness and load are worked out "
    "on the device. No account, no server, no subscription."
)
SIDESTORE_IGNORES = {"application-identifier", "com.apple.developer.team-identifier"}

FAT_MAGIC = 0xCAFEBABE
FAT_MAGIC_64 = 0xCAFEBABF
MH_MAGIC_64 = 0xFEEDFACF
LC_CODE_SIGNATURE = 0x1D
SUPERBLOB_MAGIC = 0xFADE0CC0
ENTITLEMENTS_SLOT = 5
ENTITLEMENTS_MAGIC = 0xFADE7171


class SourceError(Exception):
    pass


@dataclass
class Bundle:
    info: dict[str, object]
    entitlements: dict[str, object]


@dataclass
class Permissions:
    entitlements: list[str] = field(default_factory=list)
    privacy: dict[str, str] = field(default_factory=dict)


def slices(binary: bytes) -> list[bytes]:
    (magic,) = struct.unpack_from(">I", binary, 0)
    if magic not in (FAT_MAGIC, FAT_MAGIC_64):
        return [binary]
    (count,) = struct.unpack_from(">I", binary, 4)
    found: list[bytes] = []
    for index in range(count):
        if magic == FAT_MAGIC:
            _, _, offset, size, _ = struct.unpack_from(">iiIII", binary, 8 + index * 20)
        else:
            _, _, offset, size, _, _ = struct.unpack_from(">iiQQII", binary, 8 + index * 32)
        found.append(binary[offset : offset + size])
    return found


def slice_entitlements(macho: bytes) -> dict[str, object]:
    (magic,) = struct.unpack_from("<I", macho, 0)
    if magic != MH_MAGIC_64:
        raise SourceError(f"not a 64-bit Mach-O (magic {magic:#x})")
    ncmds = struct.unpack_from("<I", macho, 16)[0]
    offset = 32
    for _ in range(ncmds):
        cmd, size = struct.unpack_from("<II", macho, offset)
        if cmd == LC_CODE_SIGNATURE:
            dataoff, datasize = struct.unpack_from("<II", macho, offset + 8)
            return superblob_entitlements(macho[dataoff : dataoff + datasize])
        offset += size
    return {}


def superblob_entitlements(blob: bytes) -> dict[str, object]:
    magic, _, count = struct.unpack_from(">III", blob, 0)
    if magic != SUPERBLOB_MAGIC:
        raise SourceError("the code signature is not a SuperBlob")
    for index in range(count):
        slot, offset = struct.unpack_from(">II", blob, 12 + index * 8)
        if slot != ENTITLEMENTS_SLOT:
            continue
        inner_magic, length = struct.unpack_from(">II", blob, offset)
        if inner_magic != ENTITLEMENTS_MAGIC:
            raise SourceError("the entitlements slot holds an unexpected blob")
        parsed = plistlib.loads(blob[offset + 8 : offset + length])
        if not isinstance(parsed, dict):
            raise SourceError("the entitlements are not a dictionary")
        return parsed
    return {}


def binary_entitlements(binary: bytes) -> dict[str, object]:
    merged: dict[str, object] = {}
    for part in slices(binary):
        merged.update(slice_entitlements(part))
    return merged


def load_dict(data: bytes, what: str) -> dict[str, object]:
    parsed = plistlib.loads(data)
    if not isinstance(parsed, dict):
        raise SourceError(f"{what} is not a dictionary")
    return parsed


def text(info: dict[str, object], key: str) -> str:
    value = info.get(key)
    if not isinstance(value, str) or not value.strip():
        raise SourceError(f"Info.plist has no {key}")
    return value


def read_bundles(ipa: zipfile.ZipFile) -> tuple[Bundle, list[Bundle]]:
    names = ipa.namelist()
    apps = sorted({m.group(1) for n in names if (m := re.match(r"^(Payload/[^/]+\.app/)Info\.plist$", n))})
    if len(apps) != 1:
        raise SourceError(f"expected one app in Payload/, found {len(apps)}")
    app_dir = apps[0]
    bundle_dirs = [app_dir] + sorted(
        {m.group(1) for n in names if (m := re.match(rf"^({re.escape(app_dir)}PlugIns/[^/]+\.appex/)Info\.plist$", n))}
    )
    bundles: list[Bundle] = []
    for folder in bundle_dirs:
        info = load_dict(ipa.read(folder + "Info.plist"), f"{folder}Info.plist")
        executable = text(info, "CFBundleExecutable")
        bundles.append(Bundle(info, binary_entitlements(ipa.read(folder + executable))))
    return bundles[0], bundles[1:]


def permissions(app: Bundle, extensions: list[Bundle]) -> Permissions:
    keys: set[str] = set()
    privacy: dict[str, str] = {}
    for bundle in [app, *extensions]:
        keys.update(k for k in bundle.entitlements if k not in SIDESTORE_IGNORES)
        for key, value in bundle.info.items():
            if key.endswith("UsageDescription") and isinstance(value, str) and key not in privacy:
                privacy[key] = value.strip()
    return Permissions(sorted(keys), dict(sorted(privacy.items())))


def plain_notes(markdown: str) -> str:
    lines: list[str] = []
    for line in markdown.strip().splitlines():
        line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", line).replace("**", "").replace("`", "")
        if line.startswith("#"):
            line = line.lstrip("#").strip()
        elif line.startswith("- "):
            line = "• " + line[2:]
        lines.append(line.rstrip())
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def build_source(args: argparse.Namespace) -> dict[str, object]:
    with open(os.path.join(ROOT, "app.json"), encoding="utf-8") as f:
        expo = json.load(f)["expo"]
    bundle_id = expo["ios"]["bundleIdentifier"]
    with zipfile.ZipFile(args.ipa) as ipa:
        app, extensions = read_bundles(ipa)

    version = text(app.info, "CFBundleShortVersionString")
    build = text(app.info, "CFBundleVersion")
    if text(app.info, "CFBundleIdentifier") != bundle_id:
        raise SourceError(f"the IPA's bundle id is {app.info['CFBundleIdentifier']}, app.json says {bundle_id}")
    if version != args.version:
        raise SourceError(f"the IPA is version {version}, the tag says {args.version}")
    datetime.fromisoformat(args.date.replace("Z", "+00:00"))

    with open(args.notes, encoding="utf-8") as f:
        notes = plain_notes(f.read())
    size = os.path.getsize(args.ipa)
    site = args.site_url.rstrip("/")
    icon = f"{site}/icon.png"
    perms = permissions(app, extensions)
    entry: dict[str, object] = {
        "version": version,
        "buildVersion": build,
        "date": args.date,
        "localizedDescription": notes,
        "downloadURL": args.download_url,
        "size": size,
        "minOSVersion": text(app.info, "MinimumOSVersion"),
    }
    return {
        "name": "OpenHoop",
        "identifier": SOURCE_ID,
        "subtitle": "Your own band, on your own phone.",
        "description": DESCRIPTION,
        "iconURL": icon,
        "website": args.website,
        "tintColor": TINT,
        "apps": [
            {
                "name": text(app.info, "CFBundleDisplayName") if "CFBundleDisplayName" in app.info else "OpenHoop",
                "bundleIdentifier": bundle_id,
                "developerName": "OpenHoop contributors",
                "subtitle": "Sleep, HRV, readiness and load from your band.",
                "localizedDescription": DESCRIPTION,
                "iconURL": icon,
                "tintColor": TINT,
                "category": "lifestyle",
                "screenshots": [],
                "versions": [entry],
                "appPermissions": {"entitlements": perms.entitlements, "privacy": perms.privacy},
                "version": version,
                "versionDate": args.date,
                "versionDescription": notes,
                "downloadURL": args.download_url,
                "size": size,
            }
        ],
        "news": [],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ipa", required=True)
    parser.add_argument("--version", required=True, help="the release version without the v, e.g. 0.2.1")
    parser.add_argument("--date", required=True, help="the release date, ISO 8601")
    parser.add_argument("--notes", required=True, help="a file with the CHANGELOG section for this version")
    parser.add_argument("--download-url", required=True)
    parser.add_argument("--site-url", required=True, help="where source.json and icon.png are published")
    parser.add_argument("--website", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    try:
        source = build_source(args)
    except (SourceError, zipfile.BadZipFile, KeyError, struct.error, ValueError) as error:
        print(f"::error::Cannot write the SideStore source: {error}", file=sys.stderr)
        return 1
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(source, f, indent=2, ensure_ascii=False)
        f.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
