#!/usr/bin/env python3
"""Nén ảnh chibi (sinh bằng ImageGen) thành asset WebP cho hub Trò chơi.

Ảnh gốc nằm ngoài repo (mặc định `vibe_images/`), chỉ có `.webp` trong `ui/assets/`
được commit — binary Tauri nhúng toàn bộ `ui/` nên mỗi byte đều tính.

Chạy:  python3 scripts/make-game-art.py [--src vibe_images] [--cast-zoom 1.0] [--dry-run]

- cast-9: lưới 3×3, cắt đúng một phần tư → 9 avatar 128px.
- hero-*: ảnh nền cho thẻ trò chơi (640×480, đủ nét ở DPR 2).
- win-cheer / stage-lab: ảnh chúc mừng và phông sân khấu.

Nền navy của ảnh gốc được đổi sang tím sẫm gần --md-surface, phần bo góc/mờ dần
do CSS đảm nhận nên ảnh để nguyên hình chữ nhật.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "ui" / "assets"

CAST_GRID = 3
CAST_SIDE = 128
HERO_SIDE = (640, 480)
WIN_SIDE = (512, 512)
STAGE_SIDE = (1200, 686)

# Nền navy của ảnh gốc → nền tím sẫm ăn khớp --md-surface của app.
BG_FROM = (10, 17, 38)
BG_TO = (26, 22, 40)
BG_TOL = 46

CAST = [f"cast-{i}.webp" for i in range(1, CAST_GRID * CAST_GRID + 1)]
HEROES = ["hero-wheel", "hero-groups", "hero-tasks", "hero-draw"]
SINGLES = {"win-cheer": WIN_SIDE, "stage-lab": STAGE_SIDE}


def latest(src: Path, prefix: str) -> Path:
    hits = sorted(src.glob(f"{prefix}*"), key=lambda p: p.stat().st_mtime)
    if not hits:
        sys.exit(f"không tìm thấy ảnh gốc cho {prefix} trong {src}")
    return hits[-1]


def grade_bg(im: Image.Image) -> Image.Image:
    """Đổi màu nền gần BG_FROM thành BG_TO, giữ nguyên nhân vật."""
    base = im.convert("RGB")
    flat = ImageChops.difference(base, Image.new("RGB", base.size, BG_FROM)).convert("L")
    mask = flat.point(lambda p: 255 if p <= BG_TOL else 0).filter(ImageFilter.GaussianBlur(3))
    tinted = Image.new("RGB", base.size, BG_TO)
    return Image.composite(tinted, base, mask).convert("RGBA")


def fit(im: Image.Image, box: tuple[int, int]) -> Image.Image:
    """Cover-crop về đúng tỉ lệ box rồi hạ độ phân giải."""
    w, h = im.size
    target = box[0] / box[1]
    if w / h > target:
        nw = int(h * target)
        im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    elif w / h < target:
        nh = int(w / target)
        im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    return im.resize(box, Image.LANCZOS)


def save(im: Image.Image, name: str, dry: bool) -> int:
    buf = Path("/tmp") / name
    if not dry:
        buf = OUT_DIR / name
    im.save(buf, "WEBP", quality=82, method=6)
    return buf.stat().st_size


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="vibe_images")
    ap.add_argument("--cast-zoom", type=float, default=1.0, help="phóng to ô cast (>1 = cắt sát hơn)")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    src = Path(args.src)
    if not src.is_absolute():
        src = ROOT / src
    if not src.is_dir():
        sys.exit(f"không có thư mục ảnh gốc {src}")

    if not args.dry_run:
        OUT_DIR.mkdir(parents=True, exist_ok=True)

    total = 0

    sheet = Image.open(latest(src, "cast-9")).convert("RGB")
    cell = sheet.width // CAST_GRID
    for i in range(CAST_GRID * CAST_GRID):
        cx = (i % CAST_GRID + 0.5) * cell
        cy = (i // CAST_GRID + 0.5) * cell
        half = cell / 2 / args.cast_zoom
        tile = sheet.crop((int(cx - half), int(cy - half), int(cx + half), int(cy + half)))
        tile = grade_bg(tile).resize((CAST_SIDE, CAST_SIDE), Image.LANCZOS)
        total += save(tile, CAST[i], args.dry_run)

    for name in HEROES:
        im = grade_bg(Image.open(latest(src, name)))
        total += save(fit(im, HERO_SIDE), f"{name}.webp", args.dry_run)

    for name, box in SINGLES.items():
        im = grade_bg(Image.open(latest(src, name)))
        total += save(fit(im, box), f"{name}.webp", args.dry_run)

    print(f"{len(CAST) + len(HEROES) + len(SINGLES)} tệp → {total / 1024:.0f} KB vào {OUT_DIR}")


if __name__ == "__main__":
    main()
