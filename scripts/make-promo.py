#!/usr/bin/env python3
"""
Dựng video promo 1920x1080 cho NLU Hub từ ảnh mockup trong docs/screenshots.
Chỉ dùng Python (PIL + numpy) + ffmpeg; nhạc nền được tổng hợp bằng numpy.

Cách chạy:
    python3 scripts/make-promo.py stills          # xuất vài khung hình xem trước
    python3 scripts/make-promo.py render          # xuất video + poster
"""
import math
import os
import random
import subprocess
import sys
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "docs", "screenshots")
OUT_DIR = os.path.join(ROOT, "docs", "promo")
PREVIEW_DIR = "/tmp/promo-preview"

W, H, FPS, DUR = 1920, 1080, 30, 30.0

# Palette — khớp Material 3 Expressive của app
LAV = (208, 188, 255)
LAV_SOFT = (234, 221, 255)
PINK = (239, 184, 200)
MINT = (185, 244, 208)
WHITE = (247, 244, 252)
MUTED = (182, 174, 198)
DIM = (139, 132, 155)
INK = (38, 24, 64)
ORB_PURPLE = (126, 92, 214)

FONT_DIR = os.path.expanduser("~/.local/share/fonts/buildco")
F_EB = os.path.join(FONT_DIR, "BeVietnamPro-ExtraBold.ttf")
F_B = os.path.join(FONT_DIR, "BeVietnamPro-Bold.ttf")
F_SB = os.path.join(FONT_DIR, "BeVietnamPro-SemiBold.ttf")
F_M = os.path.join(FONT_DIR, "BeVietnamPro-Medium.ttf")
F_R = os.path.join(FONT_DIR, "BeVietnamPro-Regular.ttf")

SCENES = [
    ("intro", 0.0, 3.6),
    ("overview", 3.6, 8.4),
    ("tkb", 8.4, 13.0),
    ("grades", 13.0, 17.6),
    ("ecosystem", 17.6, 22.0),
    ("design", 22.0, 25.6),
    ("end", 25.6, 30.0),
]


# ----------------------------- Easing helpers -----------------------------
def clamp01(v):
    return max(0.0, min(1.0, v))


def ease_out(v):
    v = clamp01(v)
    return 1 - (1 - v) ** 3


def ease_in_out(v):
    v = clamp01(v)
    return v * v * (3 - 2 * v)


def smooth(v):
    v = clamp01(v)
    return v * v * (3 - 2 * v)


def lerp(a, b, t):
    return a + (b - a) * t


# ----------------------------- Image helpers -----------------------------
def text_img(text, fpath, size, fill, tracking=0.0, pad=0):
    f = ImageFont.truetype(fpath, size)
    asc, desc = f.getmetrics()
    if tracking <= 0:
        width = int(math.ceil(f.getlength(text)))
        im = Image.new("RGBA", (width + pad * 2, asc + desc + pad * 2), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((pad, pad), text, font=f, fill=fill)
        return np.array(im)
    widths = [f.getlength(ch) for ch in text]
    total = sum(widths) + tracking * max(0, len(text) - 1)
    im = Image.new("RGBA", (int(math.ceil(total)) + pad * 2, asc + desc + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    x = float(pad)
    for ch, w in zip(text, widths):
        d.text((x, pad), ch, font=f, fill=fill)
        x += w + tracking
    return np.array(im)


def spans_img(spans, fpath, size, tracking=0.0):
    parts = [text_img(text, fpath, size, fill, tracking) for text, fill in spans]
    height = max(p.shape[0] for p in parts)
    width = sum(p.shape[1] for p in parts)
    canvas = np.zeros((height, width, 4), dtype=np.uint8)
    x = 0
    for part in parts:
        h, w = part.shape[:2]
        canvas[0:h, x : x + w] = part
        x += w
    return canvas


def add_glow(sprite, color, blur=18, spread=44, strength=0.55):
    src = Image.fromarray(sprite, "RGBA")
    w = sprite.shape[1] + spread * 2
    h = sprite.shape[0] + spread * 2
    alpha = Image.new("L", (w, h), 0)
    alpha.paste(src.getchannel("A"), (spread, spread))
    glow_mask = alpha.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: int(v * strength))
    base = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    glow = Image.new("RGBA", (w, h), color + (0,))
    glow.putalpha(glow_mask)
    base.alpha_composite(glow)
    base.alpha_composite(src, (spread, spread))
    return np.array(base), spread


def make_pill(text, size=26, fpath=F_SB, color=WHITE, dot=None, pad_x=26, pad_y=13, tracking=0.0, bg_alpha=18):
    if tracking:
        t = text_img(text, fpath, size, color, tracking)
    else:
        t = text_img(text, fpath, size, color)
    th, tw = t.shape[:2]
    dot_w = 24 if dot else 0
    w = tw + pad_x * 2 + dot_w
    h = th + pad_y * 2
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=h // 2, fill=(255, 255, 255, bg_alpha), outline=(255, 255, 255, 42), width=2)
    if dot:
        dd = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
        ImageDraw.Draw(dd).ellipse((0, 0, 15, 15), fill=dot + (255,))
        img.alpha_composite(dd, (pad_x - 6, (h - 16) // 2))
    img.alpha_composite(Image.fromarray(t, "RGBA"), (pad_x + dot_w - 2, pad_y))
    return np.array(img)


def make_card(path, width, radius=24, glow=LAV, shadow_blur=32):
    shot = Image.open(path).convert("RGB")
    h = int(round(shot.height * width / shot.width))
    shot = shot.resize((width, h), Image.LANCZOS)
    mask = Image.new("L", (width, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, width - 1, h - 1), radius=radius, fill=255)
    card = Image.new("RGBA", (width, h), (0, 0, 0, 0))
    card.paste(shot, (0, 0), mask)
    border = Image.new("RGBA", (width, h), (0, 0, 0, 0))
    ImageDraw.Draw(border).rounded_rectangle((1, 1, width - 2, h - 2), radius=radius - 1, outline=(255, 255, 255, 60), width=2)
    card.alpha_composite(border)

    pad = shadow_blur + 70
    canvas = Image.new("RGBA", (width + pad * 2, h + pad * 2), (0, 0, 0, 0))
    gmask = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(gmask).rounded_rectangle((pad, pad + 14, pad + width, pad + h + 14), radius=radius, fill=130)
    gmask = gmask.filter(ImageFilter.GaussianBlur(shadow_blur + 18))
    glow_layer = Image.new("RGBA", canvas.size, glow + (0,))
    glow_layer.putalpha(gmask.point(lambda v: int(v * 0.34)))
    canvas.alpha_composite(glow_layer)

    smask = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(smask).rounded_rectangle((pad + 8, pad + 26, pad + width - 8, pad + h + 26), radius=radius, fill=215)
    smask = smask.filter(ImageFilter.GaussianBlur(shadow_blur))
    shadow_layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    shadow_layer.putalpha(smask.point(lambda v: int(v * 0.62)))
    canvas.alpha_composite(shadow_layer)
    canvas.alpha_composite(card, (pad, pad))
    return {"arr": np.array(canvas), "pad": pad, "w": width, "h": h}


def make_brand_mark(size):
    ss = 4
    s = size * ss
    c1 = np.array([208, 188, 255], dtype=np.float32)
    c2 = np.array([239, 160, 200], dtype=np.float32)
    t = (np.linspace(0, 1, s)[:, None] + np.linspace(0, 1, s)[None, :]) / 2
    grad = (c1[None, None, :] * (1 - t[..., None]) + c2[None, None, :] * t[..., None]).astype(np.uint8)
    sq = Image.fromarray(grad, "RGB").convert("RGBA")
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * 0.27), fill=255)
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    im.paste(sq, (0, 0), mask)
    d = ImageDraw.Draw(im)
    ink = (40, 24, 70, 255)

    def P(x, y):
        return (int(x * s), int(y * s))

    # mũ tốt nghiệp: đỉnh thoi + thân + tua
    d.polygon([P(0.5, 0.22), P(0.84, 0.39), P(0.5, 0.56), P(0.16, 0.39)], fill=ink)
    d.polygon([P(0.27, 0.48), P(0.73, 0.48), P(0.68, 0.66), P(0.5, 0.74), P(0.32, 0.66)], fill=ink)
    # khoảng hở nhỏ để thân mũ tách khỏi đỉnh thoi
    d.line([P(0.30, 0.47), P(0.70, 0.47)], fill=(255, 255, 255, 0), width=0)
    d.line([P(0.84, 0.39), P(0.84, 0.61)], fill=ink, width=max(2, int(0.026 * s)))
    d.ellipse((int(0.812 * s), int(0.585 * s), int(0.868 * s), int(0.641 * s)), fill=ink)
    return im.resize((size, size), Image.LANCZOS)


# ----------------------------- Background -----------------------------
def make_background_base():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    t = (xx / W) * 0.35 + (yy / H) * 0.65
    top = np.array([12, 10, 19], dtype=np.float32)
    bot = np.array([24, 18, 40], dtype=np.float32)
    base = top[None, None, :] * (1 - t[..., None]) + bot[None, None, :] * t[..., None]
    cx, cy = W * 0.5, H * 0.42
    r = np.sqrt(((xx - cx) / (W * 0.72)) ** 2 + ((yy - cy) / (H * 0.72)) ** 2)
    glow = np.clip(1 - r, 0, 1) ** 2
    base += glow[..., None] * np.array([30, 20, 60], dtype=np.float32)[None, None, :]
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")


def make_orb(color, size, peak):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    c = size / 2
    r = np.sqrt((xx - c) ** 2 + (yy - c) ** 2) / c
    a = np.clip(1 - r, 0, 1) ** 2.3 * peak
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[..., 0] = color[0]
    arr[..., 1] = color[1]
    arr[..., 2] = color[2]
    arr[..., 3] = a.astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def make_grid_overlay():
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    step = 64
    for x in range(0, W, step):
        d.line([(x, 0), (x, H)], fill=(255, 255, 255, 7), width=1)
    for y in range(0, H, step):
        d.line([(0, y), (W, y)], fill=(255, 255, 255, 7), width=1)
    for x in range(0, W, step * 2):
        for y in range(0, H, step * 2):
            d.point((x, y), fill=(208, 188, 255, 28))
    return im


def make_vignette():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    nx = (xx - W / 2) / (W / 2)
    ny = (yy - H / 2) / (H / 2)
    r = np.sqrt(nx**2 + ny**2)
    a = np.clip((r - 0.55) / 0.75, 0, 1) ** 1.6 * 150
    arr = np.zeros((H, W, 4), dtype=np.uint8)
    arr[..., 3] = a.astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def make_streak():
    w, h = 520, 1700
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    band = np.exp(-((xx - w / 2) ** 2) / (2 * (w * 0.16) ** 2))
    fade_y = np.clip(1 - np.abs((yy - h / 2) / (h / 2)), 0, 1) ** 1.4
    alpha = (band * fade_y * 26).astype(np.uint8)
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[..., 0] = 225
    arr[..., 1] = 208
    arr[..., 2] = 255
    arr[..., 3] = alpha
    im = Image.fromarray(arr, "RGBA")
    return im.rotate(-24, expand=True, resample=Image.BICUBIC)


def make_dot(color, radius=4, alpha=170):
    radius = int(round(radius))
    size = radius * 2 + 10
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((size // 2 - radius - 2, size // 2 - radius - 2, size // 2 + radius + 2, size // 2 + radius + 2), fill=color + (int(alpha * 0.35),))
    glow = glow.filter(ImageFilter.GaussianBlur(3))
    im.alpha_composite(glow)
    ImageDraw.Draw(im).ellipse((size // 2 - radius, size // 2 - radius, size // 2 + radius, size // 2 + radius), fill=color + (alpha,))
    return im


BG_BASE = make_background_base()
GRID = make_grid_overlay()
VIGNETTE = make_vignette()
STREAK = make_streak()
ORBS = [
    (make_orb(LAV, 1100, 62), 0.28, 0.16, 0.06, 0.047, 0.41),
    (make_orb(PINK, 980, 44), 0.78, 0.84, 0.05, 0.039, 1.73),
    (make_orb(ORB_PURPLE, 1240, 72), 0.52, 0.62, 0.04, 0.033, 2.61),
]
PARTICLES = []
random.seed(7)
for _ in range(46):
    PARTICLES.append(
        (
            random.uniform(0, W),
            random.uniform(0, H),
            random.uniform(2, 4.2),
            random.uniform(6, 22),
            random.uniform(0, math.tau),
            random.choice([WHITE, LAV, PINK]),
            random.uniform(0.65, 0.92),
        )
    )
DOT_SPRITES = {}


def dot_sprite(color, radius):
    key = (color, round(radius, 1))
    if key not in DOT_SPRITES:
        DOT_SPRITES[key] = make_dot(color, radius)
    return DOT_SPRITES[key]


def blit(frame, sprite, x, y, alpha=1.0):
    if alpha <= 0.004:
        return
    h, w = sprite.shape[:2]
    x = int(round(x))
    y = int(round(y))
    x0 = max(0, x)
    y0 = max(0, y)
    x1 = min(W, x + w)
    y1 = min(H, y + h)
    if x1 <= x0 or y1 <= y0:
        return
    sp = sprite[y0 - y : y1 - y, x0 - x : x1 - x].astype(np.float32)
    a = sp[..., 3:4] * (alpha / 255.0)
    roi = frame[y0:y1, x0:x1].astype(np.float32)
    roi = roi * (1.0 - a) + sp[..., :3] * a
    frame[y0:y1, x0:x1] = roi.astype(np.uint8)


def blit_centered(frame, sprite, cx, cy, alpha=1.0):
    blit(frame, sprite, cx - sprite.shape[1] / 2, cy - sprite.shape[0] / 2, alpha)


def blit_card(frame, card, x, y, alpha=1.0):
    blit(frame, card["arr"], x - card["pad"], y - card["pad"], alpha)


def draw_background(t):
    bg = BG_BASE.copy()
    for orb, fx, fy, amp, speed, phase in ORBS:
        ox = fx * W + math.sin(t * speed * 2.2 + phase) * amp * W
        oy = fy * H + math.cos(t * speed * 1.7 + phase * 1.3) * amp * H
        bg.paste(orb, (int(ox - orb.width / 2), int(oy - orb.height / 2)), orb)
    bg.paste(GRID, (0, 0), GRID)
    for px, py, r, speed, phase, color, twinkle in PARTICLES:
        yy = (py - t * speed) % (H + 40) - 20
        xx = px + math.sin(t * 0.35 + phase) * 18
        pulse = 0.45 + 0.55 * (0.5 + 0.5 * math.sin(t * 1.4 + phase))
        sprite = dot_sprite(color, r)
        bg.paste(sprite, (int(xx - sprite.width / 2), int(yy - sprite.height / 2)), sprite.point(lambda v: int(v * pulse * twinkle)))
    bg.paste(VIGNETTE, (0, 0), VIGNETTE)
    frame = np.asarray(bg, dtype=np.uint8).copy()
    # vệt sáng quét chéo mỗi ~7.5 giây
    cycle = (t % 7.5) / 7.5
    if cycle < 0.55:
        p = ease_in_out(cycle / 0.55)
        sx = lerp(-900, W + 500, p)
        blit(frame, np.array(STREAK), sx, -200, 0.9)
    return frame


# ----------------------------- Prebuilt assets -----------------------------
CACHE = {}


def build_scene_assets(name):
    if name in CACHE:
        return CACHE[name]
    data = {}
    if name == "intro":
        mark = make_brand_mark(196)
        ring = Image.new("RGBA", (760, 760), (0, 0, 0, 0))
        d = ImageDraw.Draw(ring)
        d.ellipse((70, 70, 690, 690), outline=LAV + (36,), width=2)
        d.ellipse((128, 128, 632, 632), outline=PINK + (22,), width=2)
        ring_glow = Image.new("RGBA", (760, 760), (0, 0, 0, 0))
        ImageDraw.Draw(ring_glow).ellipse((190, 190, 570, 570), fill=LAV + (70,))
        ring_glow = ring_glow.filter(ImageFilter.GaussianBlur(70))
        ring_glow.alpha_composite(ring)
        data["ring"] = np.array(ring_glow)
        data["mark"] = np.array(mark)
        mark_glow = Image.new("RGBA", (520, 520), (0, 0, 0, 0))
        ImageDraw.Draw(mark_glow).rounded_rectangle((110, 110, 410, 410), radius=82, fill=LAV + (130,))
        mark_glow = mark_glow.filter(ImageFilter.GaussianBlur(55))
        data["mark_glow"] = np.array(mark_glow)
        title = spans_img([("NLU ", WHITE), ("Hub", LAV)], F_EB, 176)
        data["title"], data["title_pad"] = add_glow(title, LAV, blur=22, spread=40, strength=0.38)
        data["subtitle"] = text_img("Học kỳ của bạn, gọn trong một ứng dụng.", F_M, 44, LAV_SOFT)
        data["pills"] = [
            make_pill("Rust + Tauri 2", 26, F_SB, WHITE, dot=LAV),
            make_pill("Windows · macOS · Linux", 26, F_SB, WHITE, dot=PINK),
            make_pill("Miễn phí · Mã nguồn mở", 26, F_SB, WHITE, dot=MINT),
        ]
        data["foot"] = text_img("v0.1.0", F_M, 24, DIM, tracking=3)

    elif name == "overview":
        data["eyebrow"] = make_pill("01 · TỔNG QUAN", 24, F_SB, LAV, pad_x=20, pad_y=10, tracking=2)
        l1 = text_img("Mọi thứ về học kỳ,", F_EB, 72, WHITE)
        l2 = spans_img([("ngay khi ", WHITE), ("mở app", LAV)], F_EB, 72)
        data["h1"], data["h1_pad"] = add_glow(l1, LAV, blur=16, spread=24, strength=0.22)
        data["h2"], data["h2_pad"] = add_glow(l2, PINK, blur=16, spread=24, strength=0.25)
        data["d1"] = text_img("Thời khóa biểu, bảng điểm, học phí, điểm rèn luyện", F_R, 30, MUTED)
        data["d2"] = text_img("và mọi tiện ích học vụ — trong một cửa sổ native.", F_R, 30, MUTED)
        data["bullets"] = [
            make_pill("Lớp tiếp theo & lịch hôm nay", 26, F_SB, WHITE, dot=LAV),
            make_pill("Học vụ · học phí · điểm rèn luyện", 26, F_SB, WHITE, dot=MINT),
            make_pill("Thi sắp tới & bảng điểm tích luỹ", 26, F_SB, WHITE, dot=PINK),
        ]
        data["card"] = make_card(os.path.join(SHOTS, "home.png"), 900, glow=LAV)
        data["chip1"] = make_pill("Học vụ & học phí", 26, F_SB, WHITE, dot=LAV)
        data["chip2"] = make_pill("Lớp tiếp theo · 07:00 – 09:30", 26, F_SB, WHITE, dot=MINT)

    elif name == "tkb":
        data["eyebrow"] = make_pill("02 · THỜI KHÓA BIỂU", 24, F_SB, PINK, pad_x=20, pad_y=10, tracking=2)
        data["h1"] = text_img("Lưới tuần &", F_EB, 68, WHITE)
        data["h2"] = text_img("danh sách", F_EB, 68, WHITE)
        acc, acc_pad = add_glow(text_img("mượt như native", F_EB, 68, LAV), PINK, blur=16, spread=24, strength=0.25)
        data["h3"], data["h3_pad"] = acc, acc_pad
        data["d1"] = text_img("Chuyển tuần trượt theo hướng, dải tuần", F_R, 29, MUTED)
        data["d2"] = text_img("tự cuộn theo tuần đang chọn.", F_R, 29, MUTED)
        data["bullets"] = [
            make_pill("Alt+M đổi Lưới / Danh sách", 25, F_SB, WHITE, dot=PINK),
            make_pill("Xuất file .ics đồng bộ lịch", 25, F_SB, WHITE, dot=MINT),
            make_pill("Chạm ripple · phím tắt Alt+1…8", 25, F_SB, WHITE, dot=LAV),
        ]
        data["card"] = make_card(os.path.join(SHOTS, "tkb-grid.png"), 1000, glow=PINK)
        data["chip"] = make_pill("Tuần 4 · 21/12 – 27/12", 26, F_SB, WHITE, dot=LAV)

    elif name == "grades":
        data["eyebrow"] = make_pill("03 · KẾT QUẢ & KỲ THI", 24, F_SB, MINT, pad_x=20, pad_y=10, tracking=2)
        data["h"] = spans_img([("Điểm số rõ ràng. ", WHITE), ("Kỳ thi không bỏ sót.", LAV)], F_EB, 62)
        data["h"], data["h_pad"] = add_glow(data["h"], LAV, blur=16, spread=24, strength=0.22)
        data["grades"] = make_card(os.path.join(SHOTS, "grades.png"), 900, glow=LAV)
        data["exams"] = make_card(os.path.join(SHOTS, "exams.png"), 900, glow=MINT)
        data["chip1"] = make_pill("ĐTB tích luỹ · thang 10 & hệ 4", 25, F_SB, WHITE, dot=LAV)
        data["chip2"] = make_pill("Đếm ngược ngày thi", 25, F_SB, WHITE, dot=MINT)

    elif name == "ecosystem":
        data["eyebrow"] = make_pill("04 · TRỌN BỘ HỌC VỤ", 24, F_SB, LAV, pad_x=20, pad_y=10, tracking=2)
        data["h1"] = text_img("Một app.", F_EB, 84, WHITE)
        acc, acc_pad = add_glow(text_img("Cả học kỳ.", F_EB, 84, LAV), PINK, blur=18, spread=26, strength=0.26)
        data["h2"], data["h2_pad"] = acc, acc_pad
        data["d1"] = text_img("Đăng ký môn, khảo sát, rèn luyện,", F_R, 29, MUTED)
        data["d2"] = text_img("học phí, CTĐT và dịch vụ NLS.", F_R, 29, MUTED)
        data["card"] = make_card(os.path.join(SHOTS, "dang-ky-mon.png"), 880, glow=MINT)
        data["pills"] = [
            make_pill("Đăng ký môn", 26, F_SB, WHITE, dot=LAV),
            make_pill("Khảo sát giảng viên", 26, F_SB, WHITE, dot=PINK),
            make_pill("Điểm rèn luyện DRL", 26, F_SB, WHITE, dot=MINT),
            make_pill("Học phí & CTĐT", 26, F_SB, WHITE, dot=LAV),
            make_pill("Việc làm · Nhà trọ · NLS", 26, F_SB, WHITE, dot=PINK),
            make_pill("Thông báo · Góp ý", 26, F_SB, WHITE, dot=MINT),
        ]
        # chia 2 cột cố định
        data["pill_pos"] = [(0, 0), (0, 74), (0, 148), (342, 0), (342, 74), (342, 148)]

    elif name == "design":
        data["eyebrow"] = make_pill("05 · TRẢI NGHIỆM", 24, F_SB, PINK, pad_x=20, pad_y=10, tracking=2)
        data["h"], data["h_pad"] = add_glow(text_img("Mượt. Gọn. Đúng chất native.", F_EB, 82, WHITE), LAV, blur=18, spread=26, strength=0.25)
        data["sub"] = text_img("Material 3 Expressive · Rust + Tauri 2", F_M, 34, LAV_SOFT)
        data["card1"] = make_card(os.path.join(SHOTS, "tkb-grid.png"), 860, glow=LAV)
        data["card2"] = make_card(os.path.join(SHOTS, "dang-ky-mon.png"), 860, glow=PINK)
        data["chips"] = [
            make_pill("Ripple & phản hồi chạm", 25, F_SB, WHITE, dot=LAV),
            make_pill("Chuyển cảnh shared-axis", 25, F_SB, WHITE, dot=PINK),
            make_pill("Bàn phím là công dân hạng nhất", 25, F_SB, WHITE, dot=MINT),
        ]

    elif name == "end":
        data["mark"] = np.array(make_brand_mark(168))
        mark_glow = Image.new("RGBA", (520, 520), (0, 0, 0, 0))
        ImageDraw.Draw(mark_glow).rounded_rectangle((110, 110, 410, 410), radius=76, fill=LAV + (140,))
        mark_glow = mark_glow.filter(ImageFilter.GaussianBlur(60))
        data["mark_glow"] = np.array(mark_glow)
        title = spans_img([("NLU ", WHITE), ("Hub", LAV)], F_EB, 148)
        data["title"], data["title_pad"] = add_glow(title, LAV, blur=20, spread=36, strength=0.36)
        data["tag"] = text_img("Học kỳ của bạn, gọn trong một ứng dụng.", F_M, 42, LAV_SOFT)
        url = text_img("github.com/thangvt-food/nlu-apps", F_SB, 34, WHITE)
        data["url"] = make_pill("github.com/thangvt-food/nlu-apps", 32, F_SB, WHITE, dot=LAV, pad_x=32, pad_y=18)
        data["chips"] = [
            make_pill("Windows", 25, F_SB, WHITE, dot=LAV),
            make_pill("macOS", 25, F_SB, WHITE, dot=PINK),
            make_pill("Linux", 25, F_SB, WHITE, dot=MINT),
        ]
        data["ver"] = text_img("v0.1.0 · Miễn phí · Mã nguồn mở", F_M, 26, MUTED)

    CACHE[name] = data
    return data


# ----------------------------- Scene renderers -----------------------------
def scene_env(lt, dur):
    inn = smooth(lt / 0.32)
    out = 1.0 - smooth((lt - (dur - 0.34)) / 0.34)
    return inn * out


def draw_scene_intro(frame, lt, dur):
    a = build_scene_assets("intro")
    env = scene_env(lt, dur)
    if env <= 0:
        return
    cx, cy = W / 2, 330
    p_mark = ease_out((lt - 0.05) / 0.65)
    pulse = 0.85 + 0.15 * math.sin(lt * 2.2)
    blit_centered(frame, a["mark_glow"], cx, cy, env * p_mark * pulse)
    blit_centered(frame, a["ring"], cx, cy + 6, env * p_mark * 0.9)
    blit_centered(frame, a["mark"], cx, cy + (1 - p_mark) * 26, env * p_mark)

    p_title = ease_out((lt - 0.28) / 0.65)
    tx = a["title"].shape[1] / 2 - a["title_pad"]
    ty = 540 + (1 - p_title) * 28 - a["title_pad"]
    blit(frame, a["title"], W / 2 - a["title"].shape[1] / 2, ty, env * p_title)

    p_sub = ease_out((lt - 0.5) / 0.65)
    sub = a["subtitle"]
    blit(frame, sub, (W - sub.shape[1]) / 2, 748 + (1 - p_sub) * 22, env * p_sub)

    # hàng pill
    pills = a["pills"]
    gap = 18
    total = sum(p.shape[1] for p in pills) + gap * (len(pills) - 1)
    x = (W - total) / 2
    for i, pill in enumerate(pills):
        p = ease_out((lt - 0.72 - i * 0.1) / 0.55)
        blit(frame, pill, x, 848 + (1 - p) * 18, env * p)
        x += pill.shape[1] + gap

    p_foot = ease_out((lt - 1.15) / 0.6)
    foot = a["foot"]
    blit(frame, foot, (W - foot.shape[1]) / 2, 938, env * p_foot * 0.85)


def draw_scene_overview(frame, lt, dur):
    a = build_scene_assets("overview")
    env = scene_env(lt, dur)
    if env <= 0:
        return
    pad = a["h1_pad"]
    x_text = 132
    # eyebrow
    p = ease_out((lt - 0.05) / 0.5)
    e = a["eyebrow"]
    blit(frame, e, x_text - 10, 200 + (1 - p) * 14, env * p)
    # heading
    p = ease_out((lt - 0.16) / 0.65)
    blit(frame, a["h1"], x_text - pad, 274 + (1 - p) * 30 - pad, env * p)
    p = ease_out((lt - 0.28) / 0.65)
    blit(frame, a["h2"], x_text - pad, 372 + (1 - p) * 30 - pad, env * p)
    # description
    p = ease_out((lt - 0.42) / 0.6)
    blit(frame, a["d1"], x_text, 520 + (1 - p) * 18, env * p)
    blit(frame, a["d2"], x_text, 564 + (1 - p) * 18, env * p)
    # bullets
    y = 668
    for i, b in enumerate(a["bullets"]):
        p = ease_out((lt - 0.55 - i * 0.1) / 0.55)
        blit(frame, b, x_text - 12, y + (1 - p) * 16, env * p)
        y += b.shape[0] + 14

    # card phải
    card = a["card"]
    p = ease_out((lt - 0.22) / 0.8)
    bob = math.sin(lt * 0.9) * 5
    cx = 884 - (1 - p) * 70
    cy = 252 + (1 - p) * 40 + bob
    blit_card(frame, card, cx, cy, env * p)

    # chip nổi
    p = ease_out((lt - 0.72) / 0.5)
    c1 = a["chip1"]
    blit(frame, c1, 1392, 196 + (1 - p) * 16 + math.sin(lt * 1.1 + 1) * 4, env * p)
    p = ease_out((lt - 0.88) / 0.5)
    c2 = a["chip2"]
    blit(frame, c2, 770, 792 + (1 - p) * 16 + math.sin(lt * 1.0 + 2) * 4, env * p)


def draw_scene_tkb(frame, lt, dur):
    a = build_scene_assets("tkb")
    env = scene_env(lt, dur)
    if env <= 0:
        return
    # card trái
    p = ease_out((lt - 0.1) / 0.8)
    card = a["card"]
    bob = math.sin(lt * 0.9 + 0.6) * 5
    blit_card(frame, card, 76 + (1 - p) * 70, 250 + (1 - p) * 36 + bob, env * p)

    # text block phải
    x_text = 1216
    p = ease_out((lt - 0.18) / 0.5)
    blit(frame, a["eyebrow"], x_text - 10, 210 + (1 - p) * 14, env * p)
    p = ease_out((lt - 0.26) / 0.6)
    blit(frame, a["h1"], x_text, 286 + (1 - p) * 28, env * p)
    p = ease_out((lt - 0.36) / 0.6)
    blit(frame, a["h2"], x_text, 366 + (1 - p) * 28, env * p)
    p = ease_out((lt - 0.48) / 0.6)
    blit(frame, a["h3"], x_text - a["h3_pad"], 446 + (1 - p) * 28 - a["h3_pad"], env * p)
    p = ease_out((lt - 0.58) / 0.6)
    blit(frame, a["d1"], x_text, 576 + (1 - p) * 18, env * p)
    blit(frame, a["d2"], x_text, 620 + (1 - p) * 18, env * p)
    y = 718
    for i, b in enumerate(a["bullets"]):
        p = ease_out((lt - 0.7 - i * 0.1) / 0.55)
        blit(frame, b, x_text - 12, y + (1 - p) * 16, env * p)
        y += b.shape[0] + 14

    # chip nổi trên card
    p = ease_out((lt - 0.78) / 0.5)
    chip = a["chip"]
    blit(frame, chip, 780, 188 + (1 - p) * 16 + math.sin(lt * 1.05 + 0.4) * 4, env * p)


def draw_scene_grades(frame, lt, dur):
    a = build_scene_assets("grades")
    env = scene_env(lt, dur)
    if env <= 0:
        return
    e = a["eyebrow"]
    p = ease_out((lt - 0.05) / 0.5)
    blit(frame, e, (W - e.shape[1]) / 2, 84 + (1 - p) * 12, env * p)
    h = a["h"]
    pad = a["h_pad"]
    p = ease_out((lt - 0.15) / 0.65)
    blit(frame, h, (W - h.shape[1]) / 2 + pad, 146 + (1 - p) * 26 - pad, env * p)

    # hai card chồng lệch
    p = ease_out((lt - 0.3) / 0.85)
    bob2 = math.sin(lt * 0.8 + 1.4) * 5
    blit_card(frame, a["exams"], 880 + (1 - p) * 110, 368 + (1 - p) * 60 + bob2, env * p)
    p = ease_out((lt - 0.42) / 0.85)
    bob1 = math.sin(lt * 0.85 + 0.2) * 5
    blit_card(frame, a["grades"], 150 - (1 - p) * 90, 326 + (1 - p) * 60 + bob1, env * p)

    p = ease_out((lt - 0.95) / 0.5)
    blit(frame, a["chip1"], 64, 250 + (1 - p) * 14 + math.sin(lt * 1.0) * 4, env * p)
    p = ease_out((lt - 1.08) / 0.5)
    blit(frame, a["chip2"], 1560, 782 + (1 - p) * 14 + math.sin(lt * 1.05 + 1.2) * 4, env * p)


def draw_scene_ecosystem(frame, lt, dur):
    a = build_scene_assets("ecosystem")
    env = scene_env(lt, dur)
    if env <= 0:
        return
    x = 128
    p = ease_out((lt - 0.05) / 0.5)
    blit(frame, a["eyebrow"], x - 10, 150 + (1 - p) * 14, env * p)
    p = ease_out((lt - 0.15) / 0.6)
    blit(frame, a["h1"], x, 226 + (1 - p) * 26, env * p)
    p = ease_out((lt - 0.27) / 0.6)
    blit(frame, a["h2"], x - a["h2_pad"], 316 + (1 - p) * 26 - a["h2_pad"], env * p)
    p = ease_out((lt - 0.4) / 0.6)
    blit(frame, a["d1"], x, 446 + (1 - p) * 16, env * p)
    blit(frame, a["d2"], x, 490 + (1 - p) * 16, env * p)

    # pill 2 cột dưới bên trái
    px0, py0 = x - 10, 562
    for i, pill in enumerate(a["pills"]):
        dx, dy = a["pill_pos"][i]
        p = ease_out((lt - 0.58 - i * 0.085) / 0.55)
        blit(frame, pill, px0 + dx, py0 + dy + (1 - p) * 18, env * p)

    # card phải
    p = ease_out((lt - 0.22) / 0.85)
    bob = math.sin(lt * 0.9 + 0.9) * 5
    blit_card(frame, a["card"], 892 + (1 - p) * 80, 258 + (1 - p) * 40 + bob, env * p)


def draw_scene_design(frame, lt, dur):
    a = build_scene_assets("design")
    env = scene_env(lt, dur)
    if env <= 0:
        return
    e = a["eyebrow"]
    p = ease_out((lt - 0.04) / 0.5)
    blit(frame, e, (W - e.shape[1]) / 2, 76 + (1 - p) * 12, env * p)
    h = a["h"]
    pad = a["h_pad"]
    p = ease_out((lt - 0.14) / 0.65)
    blit(frame, h, (W - h.shape[1]) / 2 + pad, 138 + (1 - p) * 24 - pad, env * p)
    sub = a["sub"]
    p = ease_out((lt - 0.28) / 0.6)
    blit(frame, sub, (W - sub.shape[1]) / 2, 260 + (1 - p) * 16, env * p)

    # hai card trôi ngang chậm, lệch nhau
    p = ease_out((lt - 0.34) / 0.9)
    drift = (lt - 0.3) * 16
    blit_card(frame, a["card1"], 146 - 60 + drift, 336 + (1 - p) * 46, env * p * 0.97)
    blit_card(frame, a["card2"], 1012 + 60 - drift * 0.75, 408 + (1 - p) * 46, env * p * 0.97)

    # chips dưới
    chips = a["chips"]
    gap = 18
    total = sum(c.shape[1] for c in chips) + gap * (len(chips) - 1)
    x = (W - total) / 2
    for i, chip in enumerate(chips):
        p = ease_out((lt - 0.7 - i * 0.1) / 0.55)
        blit(frame, chip, x, 914 + (1 - p) * 16, env * p)
        x += chip.shape[1] + gap


def draw_scene_end(frame, lt, dur):
    a = build_scene_assets("end")
    env = scene_env(lt, min(dur, 4.4))
    if env <= 0:
        return
    cx, cy = W / 2, 276
    p = ease_out((lt - 0.05) / 0.65)
    pulse = 0.85 + 0.15 * math.sin(lt * 2.2)
    blit_centered(frame, a["mark_glow"], cx, cy, env * p * pulse)
    blit_centered(frame, a["mark"], cx, cy + (1 - p) * 22, env * p)

    title = a["title"]
    pad = a["title_pad"]
    p = ease_out((lt - 0.22) / 0.65)
    blit(frame, title, (W - title.shape[1]) / 2, 458 + (1 - p) * 26 - pad, env * p)

    p = ease_out((lt - 0.42) / 0.6)
    tag = a["tag"]
    blit(frame, tag, (W - tag.shape[1]) / 2, 648 + (1 - p) * 18, env * p)

    p = ease_out((lt - 0.62) / 0.6)
    url = a["url"]
    blit(frame, url, (W - url.shape[1]) / 2, 746 + (1 - p) * 16, env * p)

    chips = a["chips"]
    gap = 16
    total = sum(c.shape[1] for c in chips) + gap * (len(chips) - 1)
    x = (W - total) / 2
    for i, chip in enumerate(chips):
        p = ease_out((lt - 0.8 - i * 0.09) / 0.5)
        blit(frame, chip, x, 856 + (1 - p) * 14, env * p)
        x += chip.shape[1] + gap

    p = ease_out((lt - 1.0) / 0.6)
    ver = a["ver"]
    blit(frame, ver, (W - ver.shape[1]) / 2, 944, env * p * 0.9)


SCENE_FUNCS = {
    "intro": draw_scene_intro,
    "overview": draw_scene_overview,
    "tkb": draw_scene_tkb,
    "grades": draw_scene_grades,
    "ecosystem": draw_scene_ecosystem,
    "design": draw_scene_design,
    "end": draw_scene_end,
}


def render_frame(t):
    frame = draw_background(t)
    for name, start, end in SCENES:
        if start <= t < end:
            lt = t - start
            SCENE_FUNCS[name](frame, lt, end - start)
        elif name == "end" and t >= end:
            SCENE_FUNCS[name](frame, t - start, 4.4)
    return frame


# ----------------------------- Music synth -----------------------------
def write_music(path):
    sr = 48000
    n = int(sr * DUR)
    tt = np.arange(n, dtype=np.float32) / sr
    stereo = np.zeros((2, n), dtype=np.float32)

    def place(sig, start_sec, pan=0.0, gain=1.0):
        i0 = int(start_sec * sr)
        if i0 >= n:
            return
        i1 = min(n, i0 + len(sig))
        seg = sig[: i1 - i0] * gain
        left = math.sqrt((1 - pan) / 2)
        right = math.sqrt((1 + pan) / 2)
        stereo[0, i0:i1] += seg * left
        stereo[1, i0:i1] += seg * right

    def midi(m):
        return 440.0 * 2 ** ((m - 69) / 12)

    bpm = 96.0
    beat = 60.0 / bpm
    bar = beat * 4

    chords = [
        ([47, 54, 57, 61, 62], 35),  # Bm9 (B2 F#3 A3 C#4 D4), bass B1
        ([43, 50, 54, 59, 62], 31),  # Gmaj7, bass G1
        ([50, 57, 64, 66, 69], 38),  # Dadd9, bass D2
        ([45, 52, 55, 62, 64], 33),  # A7sus4, bass A1
    ]
    arp_patterns = [
        [0, 2, 4, 3, 1, 4, 2, 3],
        [0, 1, 3, 4, 2, 3, 1, 4],
        [1, 3, 4, 2, 0, 4, 2, 3],
        [0, 2, 3, 4, 1, 2, 4, 3],
    ]

    # pad: chord every bar with slow attack/release
    for bar_idx in range(int(DUR / bar) + 1):
        chord, bass = chords[bar_idx % len(chords)]
        start = bar_idx * bar
        dur_c = bar + 1.4
        m = int(sr * dur_c)
        tloc = np.arange(m, dtype=np.float32) / sr
        env = np.clip(tloc / 0.9, 0, 1) * np.clip((dur_c - tloc) / 1.1, 0, 1)
        env = env ** 1.5
        pad = np.zeros(m, dtype=np.float32)
        for note in chord:
            f0 = midi(note)
            for det, amp in ((-0.11, 0.5), (0.0, 1.0), (0.13, 0.45)):
                ph = 2 * math.pi * (f0 + det) * tloc + random.uniform(0, math.tau)
                pad += amp * np.sin(ph)
                pad += 0.18 * amp * np.sin(2 * ph + 0.6)
        pad = pad / (len(chord) * 3.0)
        # lfo nhẹ
        lfo = 0.85 + 0.15 * np.sin(2 * math.pi * 0.12 * tloc + bar_idx)
        place((pad * env * lfo).astype(np.float32), start, pan=math.sin(bar_idx * 1.3) * 0.25, gain=0.20 * 0.55)

        # bass pulse theo phách
        for b in range(4):
            bs = start + b * beat
            if bs >= DUR:
                break
            blen = int(sr * beat * 0.95)
            tb = np.arange(blen, dtype=np.float32) / sr
            f = midi(bass)
            benv = np.clip(tb / 0.02, 0, 1) * np.exp(-tb / 0.32)
            bass_sig = (np.sin(2 * math.pi * f * tb) + 0.25 * np.sin(2 * math.pi * 2 * f * tb)).astype(np.float32)
            place(bass_sig * benv, bs, pan=0.0, gain=0.19 * (1.0 if b in (0, 2) else 0.65))

        # arp mỗi 1/2 phách
        for step in range(8):
            note = chord[arp_patterns[bar_idx % 4][step] % len(chord)] + 24
            f = midi(note)
            alen = int(sr * 0.55)
            ta = np.arange(alen, dtype=np.float32) / sr
            aenv = np.clip(ta / 0.008, 0, 1) * np.exp(-ta / 0.16)
            sig = (np.sin(2 * math.pi * f * ta) + 0.32 * np.sin(2 * math.pi * 2 * f * ta) + 0.12 * np.sin(2 * math.pi * 3 * f * ta)).astype(np.float32)
            apos = start + step * (beat / 2) + 0.012
            if apos < DUR:
                place(sig * aenv, apos, pan=(-0.45 if step % 2 == 0 else 0.45), gain=0.095 * (1.0 if step % 4 == 0 else 0.72))

        # hi-hat nhẹ ở nhịp lệch
        for b in range(4):
            hs = start + b * beat + beat / 2
            if hs >= DUR:
                break
            hlen = int(sr * 0.05)
            th = np.arange(hlen, dtype=np.float32) / sr
            noise = np.random.default_rng(int(hs * 1000)).standard_normal(hlen).astype(np.float32)
            noise = np.diff(noise, prepend=0)  # lọc thô thành cao tần
            henv = np.exp(-th / 0.018)
            place(noise * henv, hs, pan=0.2 if b % 2 else -0.2, gain=0.025)

    # shimmer cao nhẹ
    hlen = int(sr * DUR)
    tsh = np.arange(hlen, dtype=np.float32) / sr
    sh = np.zeros(hlen, dtype=np.float32)
    for f, amp, lfo_f in ((midi(78), 0.5, 0.08), (midi(83), 0.35, 0.11), (midi(86), 0.28, 0.065)):
        sh += amp * np.sin(2 * math.pi * f * tsh + np.sin(2 * math.pi * lfo_f * tsh) * 0.8)
    sh *= 0.5 + 0.5 * np.sin(2 * math.pi * 0.05 * tsh)
    envelope = np.clip(tsh / 2.5, 0, 1) * np.clip((DUR - tsh) / 2.0, 0, 1)
    stereo[0] += sh * envelope * 0.016
    stereo[1] += np.roll(sh, 300) * envelope * 0.016

    # whoosh tại các điểm chuyển cảnh
    for name, start, end in SCENES:
        if start <= 0:
            continue
        wlen = int(sr * 0.9)
        tw = np.arange(wlen, dtype=np.float32) / sr
        bulge = np.exp(-((tw - 0.45) / 0.22) ** 2)
        rng = np.random.default_rng(int(start * 97) + 13)
        noise = rng.standard_normal(wlen).astype(np.float32)
        # lọc band thô
        kernel = np.ones(24, dtype=np.float32) / 24
        smooth_noise = np.convolve(noise, kernel, mode="same")
        airy = noise - smooth_noise
        whoosh = (airy * bulge).astype(np.float32)
        place(whoosh, start - 0.45, pan=0.0, gain=0.085)

    # fade in/out tổng thể
    fade_in = np.clip(tt / 0.6, 0, 1)
    fade_out = np.clip((DUR - tt) / 1.6, 0, 1)
    master = fade_in * fade_out
    stereo *= master[None, :]

    peak = float(np.max(np.abs(stereo))) or 1.0
    stereo = stereo / peak * 0.82
    pcm = (stereo.T * 32767.0).astype(np.int16)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


# ----------------------------- Entrypoints -----------------------------
def save_still(t, path):
    frame = render_frame(t)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(frame, "RGB").save(path)


def cmd_stills():
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    for t in (1.7, 6.2, 10.8, 15.4, 20.0, 23.9, 27.9):
        path = os.path.join(PREVIEW_DIR, f"frame_{t:04.1f}.png")
        save_still(t, path)
        print("still", path)


def cmd_render():
    os.makedirs(OUT_DIR, exist_ok=True)
    music_path = os.path.join(OUT_DIR, "promo-music.wav")
    print("Synthesising music…")
    write_music(music_path)
    video_path = os.path.join(OUT_DIR, "nlu-hub-promo-1080p.mp4")
    total_frames = int(DUR * FPS)
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", music_path,
        "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", "-shortest",
        video_path,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(total_frames):
        frame = render_frame(i / FPS)
        proc.stdin.write(frame.tobytes())
        if i % 90 == 0:
            print(f"frame {i}/{total_frames}", flush=True)
    proc.stdin.close()
    code = proc.wait()
    print("ffmpeg exit", code)
    # poster từ khung Overview
    poster = render_frame(6.2)
    Image.fromarray(poster, "RGB").save(os.path.join(OUT_DIR, "poster.png"))
    if code == 0:
        os.remove(music_path)
        print("done:", video_path)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "stills"
    if mode == "stills":
        cmd_stills()
    elif mode == "render":
        cmd_render()
    else:
        print("usage: make-promo.py [stills|render]")
