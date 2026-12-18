"""Stitches a list of PNG screenshots into labeled contact-sheet PNGs.

Used by OpenHoop's PR Artifacts generator so full iOS runs (177+ routes) stay well
within GitHub's 50-attachment limit while keeping every single screen visually inspectable.

Usage:
  python3 contact-sheet.py --out-dir <dir> --prefix <name> [--cols 5] [--rows 4] [--thumb-w 260] <manifest.json>

Manifest JSON format:
  [{"path": "/abs/img.png", "label": "today"}]
"""

import argparse
import json
import math
import os
import subprocess
import sys


def build_with_pillow(items, out_dir, prefix, cols, rows, thumb_w):
    from PIL import Image, ImageDraw, ImageFont

    per_sheet = cols * rows
    sheets = []
    pad = 14
    label_h = 26
    bg = (18, 22, 28)
    card_bg = (28, 34, 43)
    border = (54, 64, 78)
    fg = (232, 238, 246)
    font = ImageFont.load_default()

    for sheet_idx in range(math.ceil(len(items) / per_sheet)):
        chunk = items[sheet_idx * per_sheet : (sheet_idx + 1) * per_sheet]
        thumbs = []
        max_h = 120
        for item in chunk:
            try:
                with Image.open(item["path"]) as im:
                    im = im.convert("RGB")
                    scale = thumb_w / max(1, im.width)
                    h = max(60, int(round(im.height * scale)))
                    resized = im.resize((thumb_w, h), Image.Resampling.LANCZOS)
                    thumbs.append((resized, item["label"]))
                    if h > max_h:
                        max_h = h
            except Exception:
                continue

        if not thumbs:
            continue

        actual_rows = math.ceil(len(thumbs) / cols)
        cell_w = thumb_w + pad
        cell_h = max_h + label_h + pad
        canvas_w = pad + cols * cell_w
        canvas_h = pad + actual_rows * cell_h

        canvas = Image.new("RGB", (canvas_w, canvas_h), bg)
        draw = ImageDraw.Draw(canvas)

        for idx, (img, label) in enumerate(thumbs):
            r = idx // cols
            c = idx % cols
            x = pad + c * cell_w
            y = pad + r * cell_h
            draw.rounded_rectangle(
                [x - 2, y - 2, x + thumb_w + 2, y + max_h + label_h],
                radius=8,
                fill=card_bg,
                outline=border,
                width=1,
            )
            y_img = y + (max_h - img.height) // 2
            canvas.paste(img, (x, y_img))
            short_label = label if len(label) <= 34 else label[:31] + "..."
            draw.text((x + 6, y + max_h + 6), short_label, fill=fg, font=font)

        out_path = os.path.join(out_dir, f"{prefix}-{sheet_idx + 1:02d}.png")
        canvas.save(out_path, format="PNG", optimize=True)
        sheets.append(
            {
                "path": out_path,
                "count": len(thumbs),
                "labels": [label for _, label in thumbs],
            }
        )

    return sheets


def build_with_ffmpeg(items, out_dir, prefix, cols, rows, thumb_w):
    per_sheet = cols * rows
    sheets = []
    for sheet_idx in range(math.ceil(len(items) / per_sheet)):
        chunk = [i for i in items[sheet_idx * per_sheet : (sheet_idx + 1) * per_sheet] if os.path.isfile(i["path"])]
        if not chunk:
            continue
        actual_rows = math.ceil(len(chunk) / cols)
        inputs = []
        filters = []
        for idx, item in enumerate(chunk):
            inputs.extend(["-i", item["path"]])
            filters.append(f"[{idx}:v]scale={thumb_w}:-2:flags=lanczos[v{idx}]")
        concat = "".join(f"[v{i}]" for i in range(len(chunk)))
        out_path = os.path.join(out_dir, f"{prefix}-{sheet_idx + 1:02d}.png")
        vf = ";".join(filters) + f";{concat}xstack=inputs={len(chunk)}:layout="
        # Simpler tile filter using concat if sizes match, otherwise skip gracefully
        cmd = [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            *inputs,
            "-filter_complex",
            f"{';'.join(filters)};{concat}concat=n={len(chunk)}:v=1:a=0,tile={cols}x{actual_rows}:padding=10:margin=10:color=0x12161c",
            "-frames:v",
            "1",
            out_path,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if res.returncode == 0 and os.path.isfile(out_path):
            sheets.append(
                {
                    "path": out_path,
                    "count": len(chunk),
                    "labels": [item["label"] for item in chunk],
                }
            )
    return sheets


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest")
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--prefix", default="sheet")
    parser.add_argument("--cols", type=int, default=5)
    parser.add_argument("--rows", type=int, default=4)
    parser.add_argument("--thumb-w", type=int, default=260)
    args = parser.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    with open(args.manifest, encoding="utf-8") as f:
        items = json.load(f)

    existing = [item for item in items if os.path.isfile(item.get("path", ""))]
    if not existing:
        print("[]")
        return

    try:
        sheets = build_with_pillow(existing, args.out_dir, args.prefix, args.cols, args.rows, args.thumb_w)
    except ImportError:
        sheets = build_with_ffmpeg(existing, args.out_dir, args.prefix, args.cols, args.rows, args.thumb_w)

    print(json.dumps(sheets))


if __name__ == "__main__":
    main()
