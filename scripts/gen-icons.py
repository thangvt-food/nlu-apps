#!/usr/bin/env python3
"""Sinh bộ icon Tauri từ một PNG gốc 512×512.

Chạy:  python3 scripts/gen-icons.py [đường-dẫn-PNG-gốc]
Tạo ra src-tauri/icons/ đầy đủ png + ico (Windows) + icns (macOS).
ICNS dựng trực tiếp từ PNG nên không cần `iconutil`/`sips` của macOS.
"""

from __future__ import annotations

import io
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ICON_DIR = ROOT / "src-tauri" / "icons"

# tên file → kích thước pixel
PNG_TARGETS = {
    "32x32.png": 32,
    "64x64.png": 64,
    "128x128.png": 128,
    "128x128@2x.png": 256,
    "256x256.png": 256,
    "512x512.png": 512,
    "icon.png": 512,
}

# Phân loại ICNS của Apple → kích thước pixel (loại "icNN" nhúng PNG)
ICNS_TARGETS = {
    "icp4": 16,
    "icp5": 32,
    "icp6": 64,
    "ic07": 128,
    "ic08": 256,
    "ic09": 512,
    "ic10": 1024,
}


def load_master(source: Path) -> Image.Image:
    image = Image.open(source).convert("RGBA")
    if image.size[0] < 512:
        image = image.resize((512, 512), Image.LANCZOS)
    return image


def square(image: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    scale = size / max(image.size)
    resized = image.resize(
        (max(1, round(image.size[0] * scale)), max(1, round(image.size[1] * scale))),
        Image.LANCZOS,
    )
    canvas.paste(resized, ((size - resized.size[0]) // 2, (size - resized.size[1]) // 2), resized)
    return canvas


def png_bytes(image: Image.Image, size: int) -> bytes:
    buffer = io.BytesIO()
    square(image, size).save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


def write_icns(image: Image.Image, path: Path) -> None:
    entries = [(code, png_bytes(image, size)) for code, size in ICNS_TARGETS.items()]
    total = 8 + sum(8 + len(payload) for _, payload in entries)
    with path.open("wb") as handle:
        handle.write(b"icns" + struct.pack(">I", total))
        for code, payload in entries:
            handle.write(code.encode("ascii") + struct.pack(">I", len(payload) + 8) + payload)


def main() -> int:
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "assets" / "app-icon.png"
    if not source.is_file():
        print(f"Không thấy PNG gốc: {source}", file=sys.stderr)
        return 1

    ICON_DIR.mkdir(parents=True, exist_ok=True)
    image = load_master(source)

    for name, size in PNG_TARGETS.items():
        (ICON_DIR / name).write_bytes(png_bytes(image, size))

    sizes = [16, 32, 48, 64, 128, 256]
    square(image, 256).save(ICON_DIR / "icon.ico", format="ICO", sizes=[(s, s) for s in sizes])
    write_icns(image, ICON_DIR / "icon.icns")

    print(f"Đã sinh icon vào {ICON_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
