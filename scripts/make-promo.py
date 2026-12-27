#!/usr/bin/env python3
"""
Video promo NLU Hub v2 — 1920x1080 30fps.
- Ảnh sản phẩm chuẩn hoá vẽ bởi scripts/make-shots.py (docs/promo/shots)
- Voiceover tiếng Việt + phụ đề khớp từng từ (docs/promo/voice, scripts/make-voice.py)
- Nhạc nền + hiệu ứng âm thanh tổng hợp bằng numpy
- Camera pan/zoom, callout bám theo UI, chuyển cảnh, dialog xác nhận...

Lệnh:
  python3 scripts/make-promo.py terms    # in timeline + mốc anchor
  python3 scripts/make-promo.py stills   # xuất vài khung hình kiểm tra
  python3 scripts/make-promo.py render   # render đầy đủ -> docs/promo/nlu-hub-promo-1080p.mp4
"""
import json
import math
import os
import re
import subprocess
import sys
import unicodedata
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT_DIR = os.path.join(ROOT, "docs", "promo", "shots")
VOICE_DIR = os.environ.get("PROMO_VOICE_DIR") or os.path.join(ROOT, "docs", "promo", "voice")
OUT_MP4 = os.path.join(ROOT, "docs", "promo", "nlu-hub-promo-1080p.mp4")
OUT_POSTER = os.path.join(ROOT, "docs", "promo", "poster.png")
TMP = "/tmp/promo-v2"
STILLS = os.path.join(TMP, "stills")

W, H, FPS = 1920, 1080, 30
WIN_X, WIN_Y, WIN_W, WIN_H = 310, 92, 1300, 812
SR = 48000

# palette
LAV = (208, 188, 255)
LAV_SOFT = (234, 221, 255)
ON_LAV = (56, 30, 114)
LAV_CONT = (79, 55, 139)
PINK = (239, 184, 200)
PINK_CONT = (99, 59, 72)
ON_PINK = (255, 216, 228)
OK = (168, 240, 192)
OK_BG = (29, 70, 48)
WARN = (255, 208, 138)
WARN_BG = (75, 52, 21)
TEXT = (241, 236, 247)
TEXT2 = (198, 190, 212)
MUTED = (158, 151, 172)
DIM = (112, 105, 124)
CARD = (30, 28, 38)
CARD2 = (40, 37, 49)
STROKE = (66, 61, 80)
TEAL_CONT = (0, 79, 82)
ON_TEAL = (184, 241, 242)
GREEN_CONT = (0, 82, 51)
ON_GREEN = (185, 244, 208)
BLUE_CONT = (0, 74, 119)
ON_BLUE = (204, 229, 255)

FD = os.path.expanduser("~/.local/share/fonts/buildco")
F_EB = os.path.join(FD, "BeVietnamPro-ExtraBold.ttf")
F_B = os.path.join(FD, "BeVietnamPro-Bold.ttf")
F_SB = os.path.join(FD, "BeVietnamPro-SemiBold.ttf")
F_M = os.path.join(FD, "BeVietnamPro-Medium.ttf")
F_R = os.path.join(FD, "BeVietnamPro-Regular.ttf")

_FONTS = {}


def F(path, size):
    k = (path, size)
    if k not in _FONTS:
        _FONTS[k] = ImageFont.truetype(path, size)
    return _FONTS[k]


def clamp(x, a=0.0, b=1.0):
    return a if x < a else (b if x > b else x)


def smooth(x):
    x = clamp(x)
    return x * x * (3 - 2 * x)


def ease_out(x):
    x = clamp(x)
    return 1 - (1 - x) ** 3


def ease_out_back(x):
    x = clamp(x)
    c1 = 1.70158
    c3 = c1 + 1
    return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2


def lerp(a, b, u):
    return a + (b - a) * u


# ----------------------------- TIMELINE -----------------------------------

def norm(s):
    s = s.lower().replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def probe_dur(path):
    return float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path
    ]).decode().strip())


ORDER = ["hook", "reveal", "overview", "tkb", "grades", "dkmh", "hocvu", "eval", "services", "tech", "cta"]
CHAPTERS = {
    "overview": "01 · TỔNG QUAN",
    "tkb": "02 · THỜI KHOÁ BIỂU",
    "grades": "03 · BẢNG ĐIỂM & LỊCH THI",
    "dkmh": "04 · ĐĂNG KÝ MÔN",
    "hocvu": "05 · HỌC VỤ",
    "eval": "06 · ĐÁNH GIÁ",
    "services": "07 · DỊCH VỤ",
    "tech": "08 · CÔNG NGHỆ",
}
LEAD = 0.30
TAIL = 0.42

TIMING = json.load(open(os.path.join(VOICE_DIR, "timing.json"), encoding="utf-8"))
SCENES = []
WORDS = {}
_cursor = 0.0
for key in ORDER:
    vdur = probe_dur(os.path.join(VOICE_DIR, f"{key}.mp3"))
    lead = 0.22 if key == "hook" else LEAD
    tail = TAIL + (1.75 if key == "cta" else (0.15 if key == "hook" else 0.0))
    dur = lead + vdur + tail
    sc = {
        "key": key, "start": _cursor, "dur": dur, "end": _cursor + dur,
        "voice_start": _cursor + lead, "voice_end": _cursor + lead + vdur,
        "vdur": vdur, "lead": lead, "chapter": CHAPTERS.get(key),
    }
    SCENES.append(sc)
    ws = []
    for w in TIMING["lines"][key]["words"]:
        ws.append({
            "text": w["text"],
            "t0": sc["voice_start"] + w["offset"],
            "t1": sc["voice_start"] + w["offset"] + w["duration"],
        })
    WORDS[key] = ws
    _cursor += dur
TOTAL = _cursor
SCENE_BY_KEY = {s["key"]: s for s in SCENES}


def anchor_global(key, phrase, occ=0):
    toks = norm(phrase).split()
    ws = WORDS[key]
    nw = [norm(w["text"]) for w in ws]
    target = " ".join(toks)
    hits = []
    for i in range(len(nw)):
        acc = ""
        for j in range(i, min(len(nw), i + len(toks) + 3)):
            acc = (acc + " " + nw[j]).strip()
            if acc == target:
                hits.append(i)
                break
            if not target.startswith(acc):
                break
    if len(hits) > occ:
        return ws[hits[occ]]["t0"]
    joined = "".join(nw)
    needle = "".join(toks)
    pos = -1
    for o in range(occ + 1):
        pos = joined.find(needle, pos + 1)
        if pos < 0:
            break
    if pos >= 0:
        acc = 0
        for i, t in enumerate(nw):
            acc += len(t)
            if acc > pos:
                return ws[i]["t0"]
    return None


def LT(sc, phrase, occ=0, after=0.0, default_pos=0.5):
    g = anchor_global(sc["key"], phrase, occ)
    if g is None:
        print(f"  [anchor!] {sc['key']}: không thấy {phrase!r} -> fallback {default_pos:.2f}")
        g = sc["voice_start"] + sc["vdur"] * default_pos
    return g - sc["start"] + after


def LT_ANY(sc, phrases, occ=0, after=0.0, default_pos=0.5):
    for ph in phrases:
        g = anchor_global(sc["key"], ph, occ)
        if g is not None:
            return g - sc["start"] + after
    print(f"  [anchor!] {sc['key']}: không thấy {phrases!r} -> fallback {default_pos:.2f}")
    return sc["voice_start"] + sc["vdur"] * default_pos - sc["start"] + after


# ----------------------------- ASSETS -------------------------------------

_SHOT_CACHE = {}
SPRITES = {}


def shot(name):
    if name not in _SHOT_CACHE:
        _SHOT_CACHE[name] = Image.open(os.path.join(SHOT_DIR, f"{name}.png")).convert("RGB")
    return _SHOT_CACHE[name]


def make_bg():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    base = np.array([16, 14, 22], np.float32)[None, None, :] * np.ones((H, W, 1), np.float32)
    r1 = np.sqrt(((xx - W * 0.84) / (W * 0.52)) ** 2 + ((yy + H * 0.05) / (H * 0.58)) ** 2)
    base += (np.clip(1 - r1, 0, 1) ** 2.5)[..., None] * np.array([44, 31, 84], np.float32)
    r2 = np.sqrt(((xx + W * 0.04) / (W * 0.48)) ** 2 + ((yy - H * 1.02) / (H * 0.58)) ** 2)
    base += (np.clip(1 - r2, 0, 1) ** 2.5)[..., None] * np.array([56, 30, 56], np.float32)
    rv = np.sqrt(((xx - W / 2) / (W * 0.66)) ** 2 + ((yy - H / 2) / (H * 0.66)) ** 2)
    base *= (1 - 0.30 * np.clip(rv - 0.35, 0, 1))[..., None]
    for gy in range(30, H, 46):
        for gx in range(30, W, 46):
            base[gy - 1:gy + 2, gx - 1:gx + 2] += np.array([12, 11, 16], np.float32)
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")


BG_BASE = make_bg()

_rng = np.random.default_rng(7)
PARTICLES = [{
    "x": float(_rng.uniform(20, W - 20)), "y0": float(_rng.uniform(0, H)),
    "r": float(_rng.uniform(1.4, 3.2)), "sp": float(_rng.uniform(8, 26)),
    "ph": float(_rng.uniform(0, 6.28)), "amp": float(_rng.uniform(10, 26)),
    "tone": LAV if _rng.random() < 0.55 else PINK, "a": float(_rng.uniform(26, 70)),
} for _ in range(44)]


def draw_particles(frame, tg, d=None):
    if d is None:
        d = ImageDraw.Draw(frame, "RGBA")
    for p in PARTICLES:
        y = (p["y0"] - tg * p["sp"]) % H
        x = p["x"] + p["amp"] * math.sin(tg * 0.35 + p["ph"])
        a = int(p["a"] * (0.6 + 0.4 * math.sin(tg * 0.8 + p["ph"])))
        d.ellipse((x - p["r"], y - p["r"], x + p["r"], y + p["r"]), fill=p["tone"] + (max(0, a),))


def make_window_assets():
    pad = 90
    sw, sh = WIN_W + pad * 2, WIN_H + pad * 2
    sh_mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(sh_mask).rounded_rectangle((pad, pad + 16, pad + WIN_W, pad + WIN_H + 16), radius=34, fill=190)
    sh_mask = sh_mask.filter(ImageFilter.GaussianBlur(34))
    shadow = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    shadow.putalpha(sh_mask)
    mask = Image.new("L", (WIN_W, WIN_H), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, WIN_W - 1, WIN_H - 1), radius=28, fill=255)
    return shadow, mask, pad


WIN_SHADOW, WIN_MASK, WIN_SHADOW_PAD = make_window_assets()


def rich_sprite(parts, font, pad=8):
    key = ("txt", tuple(parts), getattr(font, "path", ""), font.size, pad)
    if key in SPRITES:
        return SPRITES[key]
    widths = [font.getlength(t) for t, _ in parts]
    asc, desc = font.getmetrics()
    total = int(math.ceil(sum(widths)))
    img = Image.new("RGBA", (total + pad * 2, asc + desc + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    x = pad
    for (t, col), wv in zip(parts, widths):
        d.text((x, pad), t, font=font, fill=tuple(col) + (255,), anchor="la")
        x += wv
    SPRITES[key] = img
    return img


def paste_sprite(frame, sprite, cx, cy, scale=1.0, alpha=1.0):
    img = sprite
    if scale != 1.0:
        img = img.resize((max(1, int(round(img.width * scale))), max(1, int(round(img.height * scale)))), Image.LANCZOS)
    if alpha < 0.995:
        img = img.copy()
        a = img.getchannel("A").point(lambda v: int(v * clamp(alpha)))
        img.putalpha(a)
    frame.paste(img, (int(round(cx - img.width / 2)), int(round(cy - img.height / 2))), img)


def pill_sprite(text, fg, bg, size=30, fpath=F_SB, pad_x=30, pad_y=15, dot=None, border=None, outline_w=2):
    key = ("pill", text, fg, bg, size, fpath, pad_x, pad_y, dot, border, outline_w)
    if key in SPRITES:
        return SPRITES[key]
    f = F(fpath, size)
    asc, desc = f.getmetrics()
    h = asc + desc + pad_y * 2 - 4
    w = int(math.ceil(f.getlength(text))) + pad_x * 2 + (26 if dot else 0)
    img = Image.new("RGBA", (w + 8, h + 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((4, 4, 4 + w, 4 + h), radius=h // 2, fill=tuple(bg) + (255,),
                        outline=tuple(border or bg) + (255,), width=outline_w)
    tx = 4 + pad_x
    if dot:
        d.ellipse((tx - 2, 4 + h / 2 - 7, tx + 12, 4 + h / 2 + 7), fill=tuple(dot) + (255,))
        tx += 26
    d.text((tx, 4 + h / 2 - 1), text, font=f, fill=tuple(fg) + (255,), anchor="lm")
    SPRITES[key] = img
    return img


def mark_sprite(size):
    key = ("mark", size)
    if key in SPRITES:
        return SPRITES[key]
    S = size * 2
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    u = np.clip(xx / S * 0.62 + yy / S * 0.38, 0, 1)[..., None]
    c0 = np.array(LAV, np.float32)
    c1 = np.array(PINK, np.float32)
    arr = np.zeros((S, S, 4), np.uint8)
    arr[..., :3] = (c0[None, None, :] * (1 - u) + c1[None, None, :] * u).astype(np.uint8)
    arr[..., 3] = 255
    grad = Image.fromarray(arr, "RGBA")
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.29), fill=255)
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    cx = cy = S / 2
    h = S * 0.215
    col = ON_LAV + (255,)
    d.polygon([(cx, cy - h * 1.05), (cx + h * 1.18, cy - h * 0.40), (cx, cy + h * 0.22), (cx - h * 1.18, cy - h * 0.40)], fill=col)
    d.polygon([(cx - h * 0.64, cy - h * 0.10), (cx + h * 0.64, cy - h * 0.10), (cx + h * 0.46, cy + h * 0.58),
               (cx, cy + h * 0.86), (cx - h * 0.46, cy + h * 0.58)], fill=col)
    d.line((cx + h * 0.98, cy - h * 0.36, cx + h * 0.98, cy + h * 0.50), fill=col, width=max(2, int(S * 0.034)))
    d.ellipse((cx + h * 0.98 - S * 0.03, cy + h * 0.50 - S * 0.03, cx + h * 0.98 + S * 0.03, cy + h * 0.50 + S * 0.03), fill=col)
    out = img.resize((size, size), Image.LANCZOS)
    SPRITES[key] = out
    return out


def float_card(name, w, h, angle, alpha=255):
    key = ("fcard", name, w, h, angle, alpha)
    if key in SPRITES:
        return SPRITES[key]
    card = shot(name).resize((w, h), Image.LANCZOS).convert("RGBA")
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=18, fill=255)
    card.putalpha(mask)
    bd = ImageDraw.Draw(card)
    bd.rounded_rectangle((1, 1, w - 2, h - 2), radius=18, outline=(255, 255, 255, 60), width=2)
    pad = 64
    cw, ch = w + pad * 2, h + pad * 2
    sh = Image.new("L", (cw, ch), 0)
    ImageDraw.Draw(sh).rounded_rectangle((pad, pad + 10, pad + w, pad + h + 10), radius=18, fill=185)
    sh = sh.filter(ImageFilter.GaussianBlur(24))
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    canvas.putalpha(sh)
    canvas.alpha_composite(card, (pad, pad))
    if angle:
        canvas = canvas.rotate(angle, resample=Image.BICUBIC, expand=True)
    if alpha != 255:
        a = canvas.getchannel("A").point(lambda v: v * alpha // 255)
        canvas.putalpha(a)
    SPRITES[key] = canvas
    return canvas


def draw_icon_flat(d, name, cx, cy, s, color, width=3):
    h = s / 2
    if name == "check":
        d.line((cx - h * 0.75, cy, cx - h * 0.12, cy + h * 0.55), fill=color, width=width)
        d.line((cx - h * 0.12, cy + h * 0.55, cx + h * 0.85, cy - h * 0.5), fill=color, width=width)
    elif name == "star":
        pts = []
        for i in range(10):
            ang = -math.pi / 2 + i * math.pi / 5
            rad = h if i % 2 == 0 else h * 0.44
            pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
        d.polygon(pts, fill=color)
    elif name == "calendar":
        d.rounded_rectangle((cx - h, cy - h * 0.85, cx + h, cy + h), radius=5, outline=color, width=width)
        d.line((cx - h + 2, cy - h * 0.25, cx + h - 2, cy - h * 0.25), fill=color, width=width)
        d.line((cx - h * 0.45, cy - h * 1.1, cx - h * 0.45, cy - h * 0.55), fill=color, width=width)
        d.line((cx + h * 0.45, cy - h * 1.1, cx + h * 0.45, cy - h * 0.55), fill=color, width=width)
    elif name == "doc":
        d.rounded_rectangle((cx - h * 0.8, cy - h, cx + h * 0.8, cy + h), radius=4, outline=color, width=width)
        for i, wv in enumerate((0.8, 0.55, 0.8)):
            yy = cy - h * 0.25 + i * h * 0.38
            d.line((cx - h * 0.45, yy, cx - h * 0.45 + h * 0.9 * wv, yy), fill=color, width=width)
    elif name == "exam":
        d.rounded_rectangle((cx - h * 0.82, cy - h * 0.85, cx + h * 0.82, cy + h), radius=4, outline=color, width=width)
        d.line((cx - h * 0.35, cy + h * 0.15, cx - h * 0.08, cy + h * 0.42), fill=color, width=width)
        d.line((cx - h * 0.08, cy + h * 0.42, cx + h * 0.42, cy - h * 0.18), fill=color, width=width)
    elif name == "book":
        d.rounded_rectangle((cx - h * 0.85, cy - h * 0.85, cx + h * 0.85, cy + h * 0.85), radius=4, outline=color, width=width)
        d.line((cx - h * 0.35, cy - h * 0.85, cx - h * 0.35, cy + h * 0.85), fill=color, width=width)
        d.line((cx - h * 0.05, cy - h * 0.2, cx + h * 0.45, cy - h * 0.2), fill=color, width=width)
    elif name == "wallet":
        d.rounded_rectangle((cx - h, cy - h * 0.65, cx + h, cy + h * 0.75), radius=5, outline=color, width=width)
        d.line((cx - h, cy - h * 0.05, cx + h, cy - h * 0.05), fill=color, width=width)
    elif name == "bolt":
        d.polygon([(cx + h * 0.15, cy - h), (cx - h * 0.7, cy + h * 0.12), (cx - h * 0.05, cy + h * 0.12),
                   (cx - h * 0.2, cy + h), (cx + h * 0.7, cy - h * 0.15), (cx + h * 0.05, cy - h * 0.15)], fill=color)
    elif name == "lock":
        d.rounded_rectangle((cx - h * 0.75, cy - h * 0.1, cx + h * 0.75, cy + h * 0.85), radius=5, fill=color)
        d.arc((cx - h * 0.48, cy - h * 0.92, cx + h * 0.48, cy + h * 0.15), 180, 360, fill=color, width=width)
    elif name == "offline":
        d.ellipse((cx - h, cy - h, cx + h, cy + h), outline=color, width=width)
        d.line((cx - h * 0.5, cy - h * 0.5, cx + h * 0.5, cy + h * 0.5), fill=color, width=width)
        d.line((cx + h * 0.5, cy - h * 0.5, cx - h * 0.5, cy + h * 0.5), fill=color, width=width)
    elif name == "code":
        d.line((cx - h * 0.35, cy - h * 0.55, cx - h * 0.95, cy), fill=color, width=width)
        d.line((cx - h * 0.95, cy, cx - h * 0.35, cy + h * 0.55), fill=color, width=width)
        d.line((cx + h * 0.35, cy - h * 0.55, cx + h * 0.95, cy), fill=color, width=width)
        d.line((cx + h * 0.95, cy, cx + h * 0.35, cy + h * 0.55), fill=color, width=width)
        d.line((cx + h * 0.15, cy - h * 0.85, cx - h * 0.15, cy + h * 0.85), fill=color, width=width)


# ----------------------------- WINDOW HELPERS -----------------------------

def cam_at(keys, t):
    if t <= keys[0][0]:
        return keys[0][1:]
    for i in range(len(keys) - 1):
        t0, z0, x0, y0 = keys[i]
        t1, z1, x1, y1 = keys[i + 1]
        if t <= t1:
            u = smooth((t - t0) / (t1 - t0)) if t1 > t0 else 1.0
            return (lerp(z0, z1, u), lerp(x0, x1, u), lerp(y0, y1, u))
    return keys[-1][1:]


def cam_keys(start, events, end_time, end_target=None, move_dur=0.46):
    keys = [(0.0, *start)]
    cur = tuple(start)
    last_arrive = 0.0
    for (t, z, fx, fy) in events:
        target = (z, fx, fy)
        arrive = max(t - 0.02, last_arrive + 0.16)
        start_move = max(keys[-1][0] + 0.05, arrive - move_dur, last_arrive + 0.12)
        if start_move > keys[-1][0] + 0.02:
            keys.append((start_move, *cur))
        arrive = max(arrive, keys[-1][0] + 0.08)
        keys.append((arrive, *target))
        cur = target
        last_arrive = arrive
    end_t = max(end_time, keys[-1][0] + 0.05)
    keys.append((end_t, *(tuple(end_target) if end_target else cur)))
    return keys


def cam_geom(cam):
    z, fx, fy = cam
    z = max(1.0001, z)
    fw = 1680.0 / z
    fh = 1050.0 / z
    cx = min(max(fx * 1680.0, fw / 2), 1680.0 - fw / 2)
    cy = min(max(fy * 1050.0, fh / 2), 1050.0 - fh / 2)
    return cx - fw / 2, cy - fh / 2, fw, fh


def crop_shot(name, cam):
    x0, y0, fw, fh = cam_geom(cam)
    return shot(name).resize((WIN_W, WIN_H), Image.BILINEAR, box=(x0, y0, x0 + fw, y0 + fh))


def map_shot(cam, sx, sy):
    x0, y0, fw, fh = cam_geom(cam)
    return WIN_X + (sx - x0) / fw * WIN_W, WIN_Y + (sy - y0) / fh * WIN_H


def paste_window(frame, content):
    frame.paste(WIN_SHADOW, (WIN_X - WIN_SHADOW_PAD, WIN_Y - WIN_SHADOW_PAD - 6), WIN_SHADOW)
    frame.paste(content, (WIN_X, WIN_Y), WIN_MASK)
    d = ImageDraw.Draw(frame, "RGBA")
    d.rounded_rectangle((WIN_X, WIN_Y, WIN_X + WIN_W - 1, WIN_Y + WIN_H - 1), radius=28, outline=(255, 255, 255, 42), width=2)
    d.line((WIN_X + 30, WIN_Y + 1, WIN_X + WIN_W - 30, WIN_Y + 1), fill=(255, 255, 255, 70), width=2)


def co(t, label, sx, sy, dx, dy, tone=LAV, space="shot"):
    return (t, label, space, sx, sy, dx, dy, tone)


def draw_callout(frame, x, y, label, age, remaining, dx, dy, tone, tg):
    a = clamp(age / 0.18)
    if remaining < 0.16:
        a = min(a, clamp(remaining / 0.16))
    if a <= 0.01:
        return
    d = ImageDraw.Draw(frame, "RGBA")
    d.ellipse((x - 25, y - 25, x + 25, y + 25), outline=tone + (int(235 * a),), width=4)
    for k in range(2):
        ph = ((tg * 0.85 + k * 0.5) % 1.0)
        rr = 25 + 46 * ph
        aa = int(150 * (1 - ph) * a)
        if aa > 2:
            d.ellipse((x - rr, y - rr, x + rr, y + rr), outline=tone + (aa,), width=3)
    d.ellipse((x - 6, y - 6, x + 6, y + 6), fill=tone + (int(255 * a),))
    f = F(F_B, 30)
    w = int(f.getlength(label)) + 58
    h = 58
    ease = ease_out(clamp(age / 0.24))
    px = x + dx
    py = y + dy + 16 * (1 - ease)
    px = min(max(px, 30), W - 30 - w)
    py = min(max(py, 82), 918 - h)
    qx = min(max(x, px), px + w)
    qy = min(max(y, py), py + h)
    d.line((x, y, qx, qy), fill=tone + (int(140 * a),), width=3)
    d.rounded_rectangle((px, py, px + w, py + h), radius=29, fill=(27, 24, 35, int(244 * a)),
                        outline=tone + (int(195 * a),), width=2)
    d.ellipse((px + 17, py + h / 2 - 7, px + 31, py + h / 2 + 7), fill=tone + (int(255 * a),))
    d.text((px + 43, py + h / 2 - 1), label, font=f, fill=(246, 243, 251, int(255 * a)), anchor="lm")


def active_callout(callouts, t):
    for i, c in enumerate(callouts):
        t_next = callouts[i + 1][0] if i + 1 < len(callouts) else 1e9
        if c[0] <= t < t_next:
            return c, t - c[0], t_next - t
    return None


def draw_active_callouts(frame, callouts, t, cam_lookup, tg, cut=None):
    ac = active_callout(callouts, t)
    if not ac:
        return
    c, age, remaining = ac
    if cut is not None and t >= cut and c[0] < cut:
        return
    if cut is not None and t < cut and c[0] >= cut:
        return
    t_show, label, space, ax, ay, dx, dy, tone = c
    cam = cam_lookup(c)
    if space == "shot":
        x, y = map_shot(cam, ax, ay)
    else:
        x, y = ax, ay
    draw_callout(frame, x, y, label, age, remaining, dx, dy, tone, tg)


# ----------------------------- CAPTIONS -----------------------------------

BRAND_HL = {"nlu", "hub", "rust", "tauri", "windows", "macos", "linux", "github", "google", "calendar", "native", "offline", "ic", "ics", "nls", "online", "mac", "os"}


def caption_color(word):
    if any(ch.isdigit() for ch in word):
        return WARN
    if norm(word) in BRAND_HL:
        return LAV
    return (246, 243, 250)


def build_caption_groups(key):
    ws = WORDS[key]
    groups = []
    cur = []
    for w in ws:
        cur.append(w)
        joined = " ".join(x["text"] for x in cur)
        endp = w["text"].endswith((",", ".", "?", "!", ";", ":"))
        if len(cur) >= 5 or len(joined) >= 34 or (endp and (len(cur) >= 3 or len(joined) >= 14)):
            groups.append(cur)
            cur = []
    if cur:
        groups.append(cur)
    out = []
    for i, g in enumerate(groups):
        start = g[0]["t0"] - 0.06
        end = groups[i + 1][0]["t0"] - 0.06 if i + 1 < len(groups) else g[-1]["t1"] + 0.30
        out.append({"start": start, "end": end, "words": g})
    return out


CAP_GROUPS = {k: build_caption_groups(k) for k in ORDER}


def draw_captions(frame, key, tg):
    group = None
    for g in CAP_GROUPS[key]:
        if g["start"] <= tg < g["end"]:
            group = g
            break
    if not group:
        return
    a = min(clamp((tg - group["start"]) / 0.07), clamp((group["end"] - tg) / 0.07))
    if a <= 0.01:
        return
    f = F(F_B, 42)
    words = group["words"]
    space = f.getlength(" ") + 6
    limit = 1580
    lines, cur, width = [], [], 0.0
    for w in words:
        ww = f.getlength(w["text"])
        add = ww if not cur else space + ww
        if cur and width + add > limit:
            lines.append(cur)
            cur, width, add = [], 0.0, ww
        cur.append(w)
        width += add
    if cur:
        lines.append(cur)

    def lw(line):
        return sum(f.getlength(x["text"]) for x in line) + space * (len(line) - 1)

    maxw = max(lw(l) for l in lines)
    line_h = 54
    pill_h = (74 if len(lines) == 1 else 130) + 8
    cy = 1002 if len(lines) == 1 else 992
    pill_w = maxw + 96
    d = ImageDraw.Draw(frame, "RGBA")
    d.rounded_rectangle((W / 2 - pill_w / 2, cy - pill_h / 2, W / 2 + pill_w / 2, cy + pill_h / 2),
                        radius=pill_h / 2, fill=(10, 8, 15, int(208 * a)), outline=(255, 255, 255, int(26 * a)), width=1)
    y = cy - len(lines) * line_h / 2
    for line in lines:
        x = W / 2 - lw(line) / 2
        for w in line:
            col = caption_color(w["text"])
            d.text((x, y + line_h / 2), w["text"], font=f, fill=col + (int(255 * a),), anchor="lm")
            x += f.getlength(w["text"]) + space
        y += line_h


def draw_header(frame, sc):
    if not sc.get("chapter"):
        return
    d = ImageDraw.Draw(frame, "RGBA")
    m = mark_sprite(30)
    frame.paste(m, (60, 32), m)
    d.text((102, 47), "NLU Hub", font=F(F_B, 24), fill=(214, 207, 226, 235), anchor="lm")
    if sc.get("chapter"):
        label = sc["chapter"]
        f = F(F_SB, 21)
        w = int(f.getlength(label))
        d.text((W - 64, 47), label, font=f, fill=(174, 166, 190, 235), anchor="rm")
        d.ellipse((W - 64 - w - 26, 42, W - 64 - w - 14, 54), fill=LAV + (255,))


def draw_progress(frame, tg):
    d = ImageDraw.Draw(frame, "RGBA")
    x0, x1 = 60, W - 60
    y = 1071
    gap = 6
    n = len(SCENES)
    usable = x1 - x0 - gap * (n - 1)
    x = x0
    for sc in SCENES:
        wseg = usable * (sc["dur"] / TOTAL)
        d.rounded_rectangle((x, y, x + wseg, y + 4), radius=2, fill=(255, 255, 255, 34))
        frac = clamp((tg - sc["start"]) / sc["dur"])
        if frac > 0:
            d.rounded_rectangle((x, y, x + max(4, wseg * frac), y + 4), radius=2, fill=LAV + (215,))
        x += wseg + gap


# ----------------------------- SCENES -------------------------------------

def scene_hook(frame, sc, t, tg):
    d = ImageDraw.Draw(frame, "RGBA")
    tMoi = LT(sc, "mỗi kỳ học", default_pos=0.04)
    tTab = LT(sc, "bao nhiêu tab", after=-0.22, default_pos=0.20)
    tLich = LT(sc, "lịch học", default_pos=0.46)
    tDiem = LT(sc, "điểm", default_pos=0.60)
    tHocPhi = LT(sc, "học phí", default_pos=0.74)
    tQuen = LT(sc, "quên mất", default_pos=0.88)

    for qx, qy, qs in ((430, 620, 190), (1480, 600, 220), (900, 150, 120)):
        sp = rich_sprite([("?", (255, 255, 255))], F(F_EB, qs))
        paste_sprite(frame, sp, qx, qy, 1.0, alpha=0.055)

    ka = clamp((t - tMoi + 0.15) / 0.3)
    if ka > 0:
        d.text((W / 2, 212), "MỖI KỲ HỌC, BẠN PHẢI MỞ", font=F(F_SB, 30), fill=(214, 206, 228, int(235 * ka)), anchor="mm")

    if t >= tTab:
        age = t - tTab
        sp = rich_sprite([("MỞ BAO NHIÊU ", TEXT), ("TAB?", PINK)], F(F_EB, 118))
        scale = 0.86 + 0.14 * ease_out_back(clamp(age / 0.34))
        paste_sprite(frame, sp, W / 2, 348, scale, clamp(age / 0.12))

    if t >= tQuen:
        age = t - tQuen
        sp = rich_sprite([("QUÊN MẤT?", WARN)], F(F_EB, 100))
        scale = 0.82 + 0.18 * ease_out_back(clamp(age / 0.3))
        paste_sprite(frame, sp, W / 2, 520, scale, clamp(age / 0.1))
        d.text((W / 2, 600), "LỊCH HỌC  ·  ĐIỂM  ·  HỌC PHÍ  ·  LỊCH THI", font=F(F_SB, 24),
               fill=(170, 162, 188, int(220 * clamp(age / 0.3))), anchor="mm")

    cards = [
        ("Lịch học", "calendar", LAV_CONT, LAV_SOFT, 218, 462, -7, tLich, 0.0),
        ("Lịch thi", "exam", BLUE_CONT, ON_BLUE, 1704, 470, 6, tLich + 0.22, 1.3),
        ("Bảng điểm", "doc", GREEN_CONT, ON_GREEN, 250, 762, 4, tDiem, 2.0),
        ("Rèn luyện", "star", PINK_CONT, ON_PINK, 1668, 762, -5, tDiem + 0.18, 0.8),
        ("Học phí", "wallet", WARN_BG, WARN, 640, 866, -3, tHocPhi, 2.6),
        ("Đăng ký môn", "book", TEAL_CONT, ON_TEAL, 1290, 866, 3, tHocPhi + 0.18, 1.6),
    ]
    for label, ic, bg, fg, cx, cy, ang, trig, ph in cards:
        if t < trig:
            continue
        age = t - trig
        key = ("hcard", label, ic, bg, fg, ang)
        if key not in SPRITES:
            w, h = 336, 148
            pad = 36
            cw, chh = w + pad * 2, h + pad * 2
            shm = Image.new("L", (cw, chh), 0)
            ImageDraw.Draw(shm).rounded_rectangle((pad, pad + 8, pad + w, pad + h + 8), radius=26, fill=170)
            shm = shm.filter(ImageFilter.GaussianBlur(18))
            canvas = Image.new("RGBA", (cw, chh), (0, 0, 0, 0))
            canvas.putalpha(shm)
            cd = ImageDraw.Draw(canvas)
            cd.rounded_rectangle((pad, pad, pad + w, pad + h), radius=26, fill=(33, 30, 43, 255), outline=(82, 76, 100, 255), width=2)
            cd.rounded_rectangle((pad + 20, pad + 28, pad + 94, pad + 102), radius=22, fill=bg + (255,))
            draw_icon_flat(cd, ic, pad + 57, pad + 65, 17, fg + (255,), 3)
            cd.text((pad + 114, pad + 42), label, font=F(F_SB, 29), fill=(240, 234, 246, 255), anchor="la")
            cd.text((pad + 114, pad + 84), "tab đang mở", font=F(F_M, 17), fill=(152, 145, 168, 255), anchor="la")
            cd.line((pad + w - 38, pad + 26, pad + w - 24, pad + 40), fill=(160, 152, 176, 255), width=2)
            cd.line((pad + w - 24, pad + 26, pad + w - 38, pad + 40), fill=(160, 152, 176, 255), width=2)
            SPRITES[key] = canvas.rotate(ang, resample=Image.BICUBIC, expand=True)
        sp = SPRITES[key]
        scale = 0.72 + 0.28 * ease_out_back(clamp(age / 0.32))
        jitter = math.sin(tg * 34 + ph * 3) * 4 * clamp((t - tQuen) / 0.4) if t >= tQuen else 0.0
        bob = math.sin(tg * 1.4 + ph * 2.2) * 5
        paste_sprite(frame, sp, cx + jitter, cy + bob, scale, clamp(age / 0.12))


def scene_reveal(frame, sc, t, tg):
    tBrand = LT_ANY(sc, ["nlu hub", "nlu"], default_pos=0.10)
    tApp = LT(sc, "ứng dụng", default_pos=0.25)
    tGon = LT(sc, "gọn", default_pos=0.68)
    tNhanh = LT(sc, "nhanh", default_pos=0.76)
    tMuot = LT(sc, "mượt", default_pos=0.85)
    d = ImageDraw.Draw(frame, "RGBA")

    lc = float_card("home", 430, 269, -8, alpha=48)
    rc = float_card("tkb", 430, 269, 7, alpha=48)
    frame.paste(lc, (-55, 468 + int(10 * math.sin(tg * 0.9))), lc)
    frame.paste(rc, (1495, 438 + int(10 * math.sin(tg * 0.8 + 1.2))), rc)

    for k in range(3):
        ph = (t * 0.32 + k / 3.0) % 1.0
        rr = 150 + 330 * ph
        aa = int(64 * (1 - ph))
        if aa > 1:
            d.ellipse((960 - rr, 320 - rr * 0.7, 960 + rr, 320 + rr * 0.7), outline=LAV + (aa,), width=2)

    if t >= tBrand - 0.1:
        S = 520
        yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
        r = np.sqrt((xx - S / 2) ** 2 + (yy - S / 2) ** 2) / (S / 2)
        al = (np.clip(1 - r, 0, 1) ** 2.4 * 110).astype(np.uint8)
        glow = np.zeros((S, S, 4), np.uint8)
        glow[..., 0], glow[..., 1], glow[..., 2] = LAV
        glow[..., 3] = al
        gimg = Image.fromarray(glow, "RGBA")
        frame.paste(gimg, (960 - S // 2, 330 - S // 2), gimg)

    if t >= tBrand:
        age = t - tBrand
        scale = 0.55 + 0.45 * ease_out_back(clamp(age / 0.42))
        paste_sprite(frame, mark_sprite(176), 960, 330, scale, clamp(age / 0.12))

    if t >= tBrand + 0.06:
        age = t - tBrand - 0.06
        ease = ease_out(clamp(age / 0.38))
        sp = rich_sprite([("NLU ", (244, 240, 255)), ("Hub", PINK)], F(F_EB, 126))
        paste_sprite(frame, sp, 960, 516 + int(26 * (1 - ease)), 1.0, clamp(age / 0.22))

    if t >= tApp - 0.06:
        age = t - (tApp - 0.06)
        ease = ease_out(clamp(age / 0.38))
        d.text((W / 2, 612 + int(14 * (1 - ease))), "Ứng dụng desktop cho sinh viên Đại học Nông Lâm TP.HCM",
               font=F(F_M, 35), fill=TEXT2 + (int(240 * clamp(age / 0.25)),), anchor="mm")

    chips = [("Gọn.", LAV_SOFT, LAV_CONT, tGon), ("Nhanh.", ON_PINK, PINK_CONT, tNhanh), ("Mượt như ứng dụng gốc.", OK, OK_BG, tMuot)]
    spr = [pill_sprite(lbl, fg, bg, size=33, fpath=F_B, pad_x=36, pad_y=16, dot=fg) for lbl, fg, bg, _ in chips]
    gap = 18
    total_w = sum(s.width for s in spr) + gap * (len(spr) - 1)
    x = W / 2 - total_w / 2
    for (lbl, fg, bg, trig), s in zip(chips, spr):
        cx = x + s.width / 2
        if t >= trig:
            age = t - trig
            paste_sprite(frame, s, cx, 752, 0.72 + 0.28 * ease_out_back(clamp(age / 0.3)), clamp(age / 0.1))
        x += s.width + gap

    if t >= tMuot + 0.1:
        a = clamp((t - tMuot - 0.1) / 0.35)
        d.text((W / 2, 862), "Rust + Tauri 2   ·   Windows · macOS · Linux   ·   Mã nguồn mở",
               font=F(F_M, 24), fill=(150, 143, 168, int(230 * a)), anchor="mm")


def scene_overview(frame, sc, t, tg):
    t1 = LT(sc, "lớp sắp tới", default_pos=0.12)
    t2 = LT(sc, "lịch hôm nay", default_pos=0.26)
    t3 = LT_ANY(sc, ["điểm tích luỹ", "điểm tích lũy"], default_pos=0.40)
    t4 = LT(sc, "điểm rèn luyện", default_pos=0.52)
    t5 = LT(sc, "học phí còn nợ", default_pos=0.66)
    t6 = LT(sc, "tất cả", default_pos=0.88)
    keys = cam_keys((1.07, 0.5, 0.5), [
        (t1, 1.40, 0.36, 0.41), (t2, 1.40, 0.36, 0.63), (t3, 1.50, 0.24, 0.20),
        (t4, 1.42, 0.72, 0.37), (t5, 1.58, 0.79, 0.31), (t6, 1.20, 0.50, 0.50),
    ], sc["dur"] - 0.35, (1.06, 0.5, 0.5))
    cam = cam_at(keys, t)
    paste_window(frame, crop_shot("home", cam))
    callouts = [
        co(t1, "Lớp sắp tới", 170, 336, 46, -92),
        co(t2, "Lịch hôm nay", 170, 590, 46, -92),
        co(t3, "ĐTB tích luỹ", 220, 203, 46, -92),
        co(t4, "Điểm rèn luyện", 1048, 336, 46, -92),
        co(t5, "Học phí còn nợ", 1520, 340, -250, -102, WARN),
        co(t6, "Tất cả trong một màn hình", 968, 540, 46, -98, LAV, "frame"),
    ]
    draw_active_callouts(frame, callouts, t, lambda c: cam, tg)


def scene_tkb(frame, sc, t, tg):
    t1 = LT(sc, "lưới tuần", default_pos=0.12)
    t2 = LT(sc, "chuyển tuần", default_pos=0.30)
    t3 = LT(sc, "tự cuộn", default_pos=0.46)
    t4 = LT_ANY(sc, ["xuất tệp", "xuất file"], default_pos=0.68)
    t5 = LT_ANY(sc, ["google calendar", "google"], default_pos=0.84)
    keys = cam_keys((1.07, 0.5, 0.5), [
        (t1, 1.30, 0.50, 0.55), (t2, 1.58, 0.38, 0.17), (t3, 1.72, 0.55, 0.17), (t4, 1.70, 0.86, 0.17),
    ], sc["dur"] - 0.35, (1.07, 0.5, 0.5))
    cam = cam_at(keys, t)
    paste_window(frame, crop_shot("tkb", cam))

    if t >= t4 + 0.18:
        age = t - (t4 + 0.18)
        ease = ease_out(clamp(age / 0.35))
        tw_, th_ = 440, 92
        tx = WIN_X + WIN_W - tw_ - 26 + int(46 * (1 - ease))
        ty = WIN_Y + WIN_H - th_ - 26
        d = ImageDraw.Draw(frame, "RGBA")
        a = clamp(age / 0.2)
        d.rounded_rectangle((tx, ty, tx + tw_, ty + th_), radius=24, fill=(34, 31, 44, int(248 * a)),
                            outline=LAV + (int(210 * a),), width=2)
        d.ellipse((tx + 22, ty + 22, tx + 70, ty + 70), fill=OK_BG + (int(255 * a),))
        draw_icon_flat(d, "check", tx + 46, ty + 46, 13, OK + (int(255 * a),), 3)
        d.text((tx + 86, ty + 32), "lich-hoc.ics đã sẵn sàng", font=F(F_SB, 25), fill=TEXT + (int(255 * a),), anchor="lm")
        d.text((tx + 86, ty + 62), "Đồng bộ Google Calendar", font=F(F_M, 20), fill=MUTED + (int(255 * a),), anchor="lm")

    callouts = [
        co(t1, "Lưới tuần / Danh sách", 840, 640, 50, -110),
        co(t2, "Chuyển tuần mượt mà", 611, 145, -30, -96),
        co(t3, "Tự cuộn tới tuần đang chọn", 902, 145, -130, -96),
        co(t4, "Xuất file .ics", 1500, 145, -80, -96),
        co(t5, "Đồng bộ Google Calendar", WIN_X + WIN_W - 440 - 26 + 46, WIN_Y + WIN_H - 92 - 26 + 46, -300, -92, LAV, "frame"),
    ]
    draw_active_callouts(frame, callouts, t, lambda c: cam, tg)


def scene_grades(frame, sc, t, tg):
    t1 = LT(sc, "bảng điểm", default_pos=0.06)
    t2 = LT(sc, "thang mười", default_pos=0.32)
    tSw = LT(sc, "lịch thi", default_pos=0.50) - 0.14
    t3 = LT(sc, "đếm ngược", default_pos=0.62)
    t4 = LT(sc, "bỏ sót", default_pos=0.86)
    ak = cam_keys((1.07, 0.5, 0.5), [
        (t1, 1.32, 0.50, 0.42), (t2, 1.50, 0.26, 0.19), (tSw + 0.20, 1.10, 0.50, 0.50),
    ], tSw + 0.46, (1.10, 0.5, 0.5))
    push_d = 0.38
    b_start = (1.08, 0.50, 0.47)
    bk = cam_keys(b_start, [
        (tSw + push_d, *b_start),
        (t3, 1.14, 0.50, 0.46), (t4 + 0.05, 1.14, 0.50, 0.50),
    ], sc["dur"] - 0.35, (1.06, 0.5, 0.5))
    cam_a = cam_at(ak, t)
    cam_b = cam_at(bk, t)
    if t < tSw:
        content = crop_shot("grades", cam_a)
    elif t >= tSw + push_d:
        content = crop_shot("exams", cam_b)
    else:
        p = smooth((t - tSw) / push_d)
        ca = crop_shot("grades", cam_a)
        cb = crop_shot("exams", cam_b)
        content = Image.new("RGB", (WIN_W, WIN_H))
        content.paste(ca, (-int(p * WIN_W), 0))
        content.paste(cb, (WIN_W - int(p * WIN_W), 0))
    paste_window(frame, content)
    callouts = [
        co(t1, "Từng học kỳ · từng đầu điểm", 300, 506, 46, -96),
        co(t2, "Thang 10 & hệ 4", 250, 198, 46, -92),
        co(t3, "Đếm ngược từng môn", 1510, 498, -430, -104),
        co(t4, "Không bỏ sót kỳ thi nào", 1510, 602, -470, -104),
    ]
    draw_active_callouts(frame, callouts, t, lambda c: cam_b if c[0] >= tSw else cam_a, tg, cut=tSw)


def confirm_dialog_sprite():
    key = "confirm_dialog"
    if key in SPRITES:
        return SPRITES[key]
    w, h = 600, 320
    pad = 60
    cw, ch = w + pad * 2, h + pad * 2
    shm = Image.new("L", (cw, ch), 0)
    ImageDraw.Draw(shm).rounded_rectangle((pad, pad + 14, pad + w, pad + h + 14), radius=30, fill=190)
    shm = shm.filter(ImageFilter.GaussianBlur(28))
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    canvas.putalpha(shm)
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle((pad, pad, pad + w, pad + h), radius=30, fill=(34, 31, 44, 255), outline=(86, 79, 105, 255), width=2)
    d.ellipse((pad + 34, pad + 32, pad + 90, pad + 88), fill=LAV_CONT + (255,))
    draw_icon_flat(d, "book", pad + 62, pad + 60, 14, LAV_SOFT + (255,), 3)
    d.text((pad + 108, pad + 42), "Xác nhận đăng ký?", font=F(F_B, 34), fill=TEXT + (255,), anchor="la")
    d.text((pad + 108, pad + 84), "Hoá sinh thực phẩm · Nhóm 01/01", font=F(F_M, 22), fill=LAV_SOFT + (255,), anchor="la")
    d.text((pad + 36, pad + 130), "Thao tác ghi danh sẽ được gửi tới cổng DKMH.", font=F(F_M, 21), fill=MUTED + (255,), anchor="la")
    d.line((pad + 36, pad + 190, pad + w - 36, pad + 190), fill=(64, 59, 78, 255), width=1)
    by = pad + h - 38 - 52
    bx2 = pad + w - 36 - 158
    d.rounded_rectangle((bx2, by, bx2 + 158, by + 52), radius=26, fill=LAV + (255,))
    d.text((bx2 + 79, by + 25), "Đăng ký", font=F(F_B, 22), fill=ON_LAV + (255,), anchor="mm")
    bx1 = bx2 - 14 - 118
    d.rounded_rectangle((bx1, by, bx1 + 118, by + 52), radius=26, fill=CARD2 + (255,), outline=STROKE + (255,), width=2)
    d.text((bx1 + 59, by + 25), "Huỷ", font=F(F_M, 22), fill=TEXT + (255,), anchor="mm")
    SPRITES[key] = canvas
    return canvas


def scene_dkmh(frame, sc, t, tg):
    t1 = LT(sc, "đăng ký môn", default_pos=0.04)
    t2 = LT_ANY(sc, ["nhóm tổ", "sĩ số"], default_pos=0.24)
    t3 = LT(sc, "ghi danh", default_pos=0.55)
    t4 = LT(sc, "xác nhận", default_pos=0.82)
    keys = cam_keys((1.07, 0.5, 0.5), [
        (t1, 1.40, 0.42, 0.16), (t2, 1.38, 0.445, 0.68), (t3, 1.56, 0.88, 0.74), (t4 - 0.12, 1.28, 0.50, 0.52),
    ], sc["dur"] - 0.35, (1.06, 0.5, 0.5))
    cam = cam_at(keys, t)
    paste_window(frame, crop_shot("dkmh", cam))

    if t >= t4 - 0.06:
        age = t - (t4 - 0.06)
        ease = ease_out(clamp(age / 0.3))
        sp = confirm_dialog_sprite()
        paste_sprite(frame, sp, 960, 476 + int(26 * (1 - ease)), 1.0, clamp(age / 0.16))
        pul = 0.55 + 0.45 * math.sin(tg * 5.0)
        d = ImageDraw.Draw(frame, "RGBA")
        d.rounded_rectangle((1121, 541, 1289, 603), radius=32,
                            outline=LAV + (int(130 + 90 * pul * clamp(age / 0.25)),), width=3)

    callouts = [
        co(t1, "Đăng ký ngay trong app", 160, 151, 46, 82),
        co(t2, "Nhóm tổ · sĩ số · lịch học", 1165, 654, -350, -100),
        co(t3, "Ghi danh / Huỷ một cú nhấp", 1570, 806, -330, -100),
        co(t4, "Xác nhận rõ ràng", 722, 376, 36, -94, LAV, "frame"),
    ]
    draw_active_callouts(frame, callouts, t, lambda c: cam, tg)


def scene_hocvu(frame, sc, t, tg):
    t1 = LT(sc, "học phí", default_pos=0.08)
    tCT = LT(sc, "chương trình", default_pos=0.26)
    tMQ = LT(sc, "môn tiên quyết", default_pos=0.40)
    tTB = LT(sc, "thông báo", default_pos=0.52)
    tLL = LT(sc, "lý lịch", default_pos=0.62)
    tGY = LT(sc, "góp ý", default_pos=0.71)
    tEnd = LT_ANY(sc, ["mục học vụ", "học vụ"], default_pos=0.88)
    keys = cam_keys((1.07, 0.5, 0.5), [
        (t1, 1.32, 0.50, 0.58), (tCT - 0.04, 1.60, 0.36, 0.14), (tEnd - 0.06, 1.12, 0.50, 0.50),
    ], sc["dur"] - 0.32, (1.05, 0.5, 0.5))
    cam = cam_at(keys, t)
    paste_window(frame, crop_shot("hocvu", cam))

    tab_edges = [(138, 254), (254, 346), (346, 518), (518, 650), (650, 754), (754, 844)]
    idx = -1
    if t1 <= t < tCT:
        idx = 0
    elif tCT <= t < tMQ:
        idx = 1
    elif tMQ <= t < tTB:
        idx = 2
    elif tTB <= t < tLL:
        idx = 3
    elif tLL <= t < tGY:
        idx = 4
    elif tGY <= t < tEnd:
        idx = 5
    if idx >= 0:
        x0, x1 = tab_edges[idx]
        fx0, fy0 = map_shot(cam, x0, 123)
        fx1, fy1 = map_shot(cam, x1, 167)
        d = ImageDraw.Draw(frame, "RGBA")
        pul = 0.5 + 0.5 * math.sin(tg * 5.2)
        d.rounded_rectangle((fx0 + 2, fy0 + 2, fx1 - 2, fy1 - 2), radius=22,
                            fill=(208, 188, 255, int(26 + 18 * pul)), outline=LAV + (int(150 + 80 * pul),), width=3)

    callouts = [
        co(t1, "Học phí từng kỳ", 300, 603, 46, -100),
        co(tCT, "Chương trình đào tạo", 300, 145, 26, -100),
        co(tMQ, "Môn tiên quyết", 432, 145, -24, -100),
        co(tTB, "Thông báo", 584, 145, -30, -100),
        co(tLL, "Lý lịch", 702, 145, -10, -100),
        co(tGY, "Gửi góp ý", 799, 145, -40, -100),
        co(tEnd, "Tất tần tật trong Học vụ", 968, 528, 46, -98, LAV, "frame"),
    ]
    draw_active_callouts(frame, callouts, t, lambda c: cam, tg)


def scene_eval(frame, sc, t, tg):
    t1 = LT(sc, "khảo sát", default_pos=0.06)
    t2 = LT(sc, "tự động", default_pos=0.20)
    t3 = LT(sc, "hàng loạt", occ=0, default_pos=0.38)
    tSw = LT(sc, "điểm rèn luyện", default_pos=0.56) - 0.14
    t4 = LT(sc, "công cụ", default_pos=0.72)
    t5 = LT(sc, "hàng loạt", occ=1, default_pos=0.88)
    ak = cam_keys((1.07, 0.5, 0.5), [
        (t1, 1.32, 0.30, 0.52), (t2, 1.36, 0.74, 0.52), (t3, 1.50, 0.72, 0.72), (tSw + 0.20, 1.08, 0.50, 0.50),
    ], tSw + 0.46, (1.08, 0.5, 0.5))
    push_d = 0.38
    b_start = (1.08, 0.42, 0.56)
    bk = cam_keys(b_start, [
        (tSw + push_d, *b_start),
        (t4, 1.36, 0.36, 0.62), (t5, 1.36, 0.78, 0.62),
    ], sc["dur"] - 0.35, (1.06, 0.5, 0.5))
    cam_a = cam_at(ak, t)
    cam_b = cam_at(bk, t)
    if t < tSw:
        content = crop_shot("eval", cam_a)
    elif t >= tSw + push_d:
        content = crop_shot("drl", cam_b)
    else:
        p = smooth((t - tSw) / push_d)
        ca = crop_shot("eval", cam_a)
        cb = crop_shot("drl", cam_b)
        content = Image.new("RGB", (WIN_W, WIN_H))
        content.paste(ca, (-int(p * WIN_W), 0))
        content.paste(cb, (WIN_W - int(p * WIN_W), 0))
    paste_window(frame, content)
    callouts = [
        co(t1, "Khảo sát giảng viên", 215, 581, 46, -100),
        co(t2, "Cấu hình tự động", 1180, 499, 46, -100),
        co(t3, "Gửi hàng loạt phiếu", 1200, 841, -130, -104),
        co(t4, "Tính điểm & nhập hàng loạt", 186, 457, 46, -100),
        co(t5, "Nhật ký & tạm dừng", 1380, 588, -250, -100),
    ]
    draw_active_callouts(frame, callouts, t, lambda c: cam_b if c[0] >= tSw else cam_a, tg, cut=tSw)


def scene_services(frame, sc, t, tg):
    tVL = LT(sc, "việc làm", default_pos=0.06)
    tNT = LT(sc, "nhà trọ", default_pos=0.16)
    tDTL = LT(sc, "đồ thất lạc", default_pos=0.28)
    tGPLX = LT_ANY(sc, ["giấy phép lái xe", "lái xe"], default_pos=0.42)
    tNLS = LT_ANY(sc, ["nls online", "nls", "online"], default_pos=0.60)
    tLink = LT_ANY(sc, ["đường dẫn", "đường link"], default_pos=0.88)
    keys = cam_keys((1.07, 0.5, 0.5), [
        (tVL, 1.48, 0.185, 0.60), (tNT, 1.48, 0.185, 0.34), (tDTL, 1.48, 0.415, 0.60),
        (tGPLX, 1.48, 0.642, 0.60), (tNLS, 1.46, 0.42, 0.20), (tLink, 1.10, 0.50, 0.50),
    ], sc["dur"] - 0.30, (1.05, 0.5, 0.5))
    cam = cam_at(keys, t)
    paste_window(frame, crop_shot("services", cam))
    callouts = [
        co(tVL, "Việc làm · 171 tin", 188, 572, 50, -96),
        co(tNT, "Nhà trọ · 24 tin", 188, 284, 50, -96),
        co(tDTL, "Đồ thất lạc · 51 vật", 573, 572, 50, -96),
        co(tGPLX, "Thi GPLX 2 bánh", 957, 572, 50, -96),
        co(tNLS, "NLS Online · mở trong app", 164, 161, 50, 86),
        co(tLink, "8 dịch vụ · một nơi", 968, 528, 46, -98, LAV, "frame"),
    ]
    draw_active_callouts(frame, callouts, t, lambda c: cam, tg)


def scene_tech(frame, sc, t, tg):
    tRust = LT(sc, "rust", default_pos=0.03)
    tTauri = LT(sc, "tauri", default_pos=0.12)
    tNhe = LT(sc, "nhẹ", default_pos=0.28)
    tBMat = LT(sc, "bảo mật", default_pos=0.38)
    tDem = LT(sc, "bộ nhớ đệm", default_pos=0.48)
    tMienPhi = LT(sc, "miễn phí", default_pos=0.64)
    tMaNguon = LT(sc, "mã nguồn mở", default_pos=0.72)
    tWin = LT(sc, "windows", default_pos=0.82)
    tMac = LT_ANY(sc, ["macos", "mac os", "mac"], default_pos=0.88)
    tLinux = LT(sc, "linux", default_pos=0.94)
    d = ImageDraw.Draw(frame, "RGBA")

    ka = clamp(t / 0.45)
    d.text((140, 138), "CÔNG NGHỆ  ·  KIẾN TRÚC NATIVE", font=F(F_SB, 24), fill=LAV + (int(235 * ka),), anchor="la")

    def appear(text, fnt, col, x, y, trig, slide=34):
        if t < trig:
            return
        u = ease_out(clamp((t - trig) / 0.4))
        a = int(255 * clamp((t - trig) / 0.22))
        d.text((x + int(slide * (1 - u)), y), text, font=fnt, fill=col + (a,), anchor="la")

    appear("Rust", F(F_EB, 148), (240, 236, 255), 132, 178, tRust)
    appear("+ Tauri 2", F(F_EB, 124), PINK, 132, 330, tTauri)
    if t >= tTauri + 0.2:
        a = clamp((t - tTauri - 0.2) / 0.35)
        d.text((140, 492), "Lõi native Rust, giao diện WebView gọn nhẹ.", font=F(F_M, 30), fill=TEXT2 + (int(235 * a),), anchor="la")

    feats = [
        ("bolt", LAV_CONT, LAV_SOFT, "Nhẹ & nhanh", "Binary ~6.5 MB · bật là chạy", tNhe),
        ("lock", PINK_CONT, ON_PINK, "Bảo mật", "Rust core · phiên lưu chuẩn 0600", tBMat),
        ("offline", TEAL_CONT, ON_TEAL, "Bộ nhớ đệm offline", "Xem TKB, điểm, học phí khi mất mạng", tDem),
        ("code", GREEN_CONT, ON_GREEN, "Miễn phí · Mã nguồn mở", "GitHub: thangvt-food/nlu-apps", tMienPhi - 0.04),
    ]
    for i, (ic, ibg, ifg, title, sub, trig) in enumerate(feats):
        if t < trig:
            continue
        col = i % 2
        row = i // 2
        x = 140 + col * 430
        y = 566 + row * 142
        w, h = 412, 122
        age = t - trig
        u = ease_out(clamp(age / 0.36))
        a = clamp(age / 0.22)
        oy = int(18 * (1 - u))
        d.rounded_rectangle((x, y + oy, x + w, y + h + oy), radius=24, fill=(32, 29, 42, int(248 * a)),
                            outline=(76, 70, 94, int(255 * a)), width=2)
        d.rounded_rectangle((x + 22, y + oy + 32, x + 78, y + oy + 88), radius=18, fill=ibg + (int(255 * a),))
        draw_icon_flat(d, ic, x + 50, y + oy + 60, 15, ifg + (int(255 * a),), 3)
        d.text((x + 94, y + oy + 28), title, font=F(F_SB, 25), fill=TEXT + (int(255 * a),), anchor="la")
        d.text((x + 94, y + oy + 66), sub, font=F(F_M, 17), fill=MUTED + (int(255 * a),), anchor="la")

    appear_cards = clamp((t - 0.05) / 0.45)
    if appear_cards > 0:
        e = ease_out(appear_cards)
        off = int(50 * (1 - e))
        sp1 = float_card("tkb", 572, 357, -5)
        sp2 = float_card("home", 470, 294, 3.5)
        frame.paste(sp1, (int(1432 - sp1.width / 2 + off), int(336 + math.sin(tg * 0.9) * 6 - sp1.height / 2)), sp1)
        frame.paste(sp2, (int(1506 - sp2.width / 2 + off), int(652 + math.sin(tg * 0.8 + 1.3) * 6 - sp2.height / 2)), sp2)

    if t >= tNhe:
        age = t - tNhe
        sp = pill_sprite("≈ 6.5 MB · native", ON_LAV, LAV, size=23, fpath=F_SB, pad_x=24, pad_y=12, dot=ON_LAV)
        paste_sprite(frame, sp, W - 64 - sp.width / 2, 120, 0.8 + 0.2 * ease_out_back(clamp(age / 0.28)), clamp(age / 0.12))

    os_chips = [("Windows", LAV, tWin), ("macOS", PINK, tMac), ("Linux", OK, tLinux)]
    spr = [pill_sprite(lbl, TEXT, (32, 29, 42), size=23, fpath=F_SB, pad_x=24, pad_y=12, dot=dotcol, border=STROKE) for lbl, dotcol, _ in os_chips]
    gap = 14
    total_w = sum(s.width for s in spr) + gap * (len(spr) - 1)
    x = 1452 - total_w / 2
    for (lbl, dotcol, trig), s in zip(os_chips, spr):
        cx = x + s.width / 2
        if t >= trig:
            age = t - trig
            paste_sprite(frame, s, cx, 862, 0.78 + 0.22 * ease_out_back(clamp(age / 0.26)), clamp(age / 0.1))
        x += s.width + gap


def scene_cta(frame, sc, t, tg):
    tTag = LT_ANY(sc, ["học kỳ của bạn", "học kỳ"], default_pos=0.16)
    tURL = LT_ANY(sc, ["tải ngay", "github"], default_pos=0.34)
    tLink = LT_ANY(sc, ["đường dẫn", "link"], default_pos=0.46)
    tStar = LT(sc, "ngôi sao", default_pos=0.68)
    d = ImageDraw.Draw(frame, "RGBA")

    lc = float_card("tkb", 430, 269, -7, alpha=62)
    rc = float_card("home", 430, 269, 6, alpha=62)
    frame.paste(lc, (-16, 560 + int(8 * math.sin(tg * 0.9))), lc)
    frame.paste(rc, (1502, 560 + int(8 * math.sin(tg * 0.85 + 1.0))), rc)

    m_age = max(0.0, t - 0.10)
    paste_sprite(frame, mark_sprite(124), 960, 228, 0.6 + 0.4 * ease_out_back(clamp(m_age / 0.4)), clamp(m_age / 0.15))
    if t >= 0.2:
        age = t - 0.2
        e = ease_out(clamp(age / 0.4))
        sp = rich_sprite([("NLU ", (244, 240, 255)), ("Hub", PINK)], F(F_EB, 112))
        paste_sprite(frame, sp, 960, 378 + int(20 * (1 - e)), 1.0, clamp(age / 0.22))

    if t >= tTag - 0.05:
        age = t - (tTag - 0.05)
        e = ease_out(clamp(age / 0.4))
        d.text((960, 474 + int(16 * (1 - e))), "Học kỳ của bạn, gọn trong một ứng dụng.",
               font=F(F_SB, 50), fill=TEXT + (int(255 * clamp(age / 0.25)),), anchor="mm")

    if t >= tURL:
        age = t - tURL
        e = ease_out(clamp(age / 0.35))
        a = clamp(age / 0.18)
        label = "github.com/thangvt-food/nlu-apps"
        f = F(F_B, 40)
        tw_ = int(f.getlength(label))
        w, h = tw_ + 176, 92
        x0, y0 = 960 - w / 2, 578 + int(22 * (1 - e))
        pul = 0.5 + 0.5 * math.sin(tg * 3.2)
        d.rounded_rectangle((x0, y0, x0 + w, y0 + h), radius=h / 2, fill=(31, 28, 42, int(250 * a)),
                            outline=LAV + (int(170 + 70 * pul * a),), width=3)
        d.ellipse((x0 + 24, y0 + 20, x0 + 76, y0 + 72), fill=LAV_CONT + (int(255 * a),))
        draw_icon_flat(d, "code", x0 + 50, y0 + 46, 12, LAV_SOFT + (int(255 * a),), 3)
        d.text((x0 + 98, y0 + h / 2 - 1), label, font=f, fill=(246, 243, 251, int(255 * a)), anchor="lm")

    if t >= tLink:
        age = t - tLink
        a = clamp(age / 0.3)
        chips = [("Windows", LAV), ("macOS", PINK), ("Linux", OK), ("v0.1.0", TEXT2), ("Miễn phí · Mã nguồn mở", WARN)]
        spr = [pill_sprite(lbl, TEXT, (32, 29, 42), size=23, fpath=F_SB, pad_x=22, pad_y=11, dot=dotc, border=STROKE) for lbl, dotc in chips]
        gap = 12
        total_w = sum(s.width for s in spr) + gap * (len(spr) - 1)
        x = 960 - total_w / 2
        for s in spr:
            paste_sprite(frame, s, x + s.width / 2, 706, 1.0, a)
            x += s.width + gap

    if t >= tStar:
        age = t - tStar
        scale = 0.78 + 0.22 * ease_out_back(clamp(age / 0.36))
        a = clamp(age / 0.16)
        label = "Để lại một ngôi sao trên GitHub"
        f = F(F_SB, 34)
        tw_ = int(f.getlength(label))
        w, h = tw_ + 140, 86
        sp = Image.new("RGBA", (w + 16, h + 16), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sp)
        sd.rounded_rectangle((8, 8, 8 + w, 8 + h), radius=h // 2, fill=(68, 48, 18, 255), outline=WARN + (255,), width=3)
        draw_icon_flat(sd, "star", 8 + 54, 8 + h / 2, 18, WARN + (255,), 1)
        sd.text((8 + 94, 8 + h / 2 - 1), label, font=f, fill=(255, 228, 178, 255), anchor="lm")
        paste_sprite(frame, sp, 960, 834, scale, a)
        if age < 1.0:
            u = age / 1.0
            for i in range(18):
                ang = i * 2.399 + 0.4
                dist = (90 + 180 * ease_out(u)) * (0.7 + 0.55 * ((i * 37) % 10) / 10)
                bx = 960 + math.cos(ang) * dist * 1.9
                by = 834 + math.sin(ang) * dist * 0.55
                al = int(230 * (1 - u))
                r = 4 + 3 * ((i * 13) % 3)
                d.ellipse((bx - r, by - r, bx + r, by + r), fill=(WARN if i % 2 else LAV) + (al,))
        tw_ = 0.5 + 0.5 * math.sin(tg * 3.4)
        d.ellipse((960 - w / 2 - 26, 830, 960 - w / 2 - 18, 838), fill=WARN + (int(120 + 100 * tw_),))


SCENE_FN = {
    "hook": scene_hook, "reveal": scene_reveal, "overview": scene_overview, "tkb": scene_tkb,
    "grades": scene_grades, "dkmh": scene_dkmh, "hocvu": scene_hocvu, "eval": scene_eval,
    "services": scene_services, "tech": scene_tech, "cta": scene_cta,
}

XFADE = 0.28
_TAIL_CACHE = {}


def render_scene(sc, local, tg, with_chrome=True):
    frame = BG_BASE.copy()
    draw_particles(frame, tg)
    SCENE_FN[sc["key"]](frame, sc, local, tg)
    if with_chrome:
        draw_header(frame, sc)
        draw_captions(frame, sc["key"], tg)
        draw_progress(frame, tg)
    if sc["key"] == "cta":
        rem = sc["end"] - tg
        if rem < 0.55:
            a = int(255 * (1 - clamp(rem / 0.55)))
            ImageDraw.Draw(frame, "RGBA").rectangle((0, 0, W, H), fill=(10, 8, 15, a))
    return frame


def scene_at(tg):
    for i, sc in enumerate(SCENES):
        if tg < sc["end"]:
            return i, sc
    return len(SCENES) - 1, SCENES[-1]


def render_frame(tg):
    i, sc = scene_at(tg)
    local = tg - sc["start"]
    frame = render_scene(sc, local, tg)
    if i > 0 and local < XFADE:
        if i - 1 not in _TAIL_CACHE:
            prev = SCENES[i - 1]
            _TAIL_CACHE[i - 1] = render_scene(prev, prev["dur"] - 0.001, prev["end"] - 0.001)
        u = smooth(local / XFADE)
        frame = Image.blend(_TAIL_CACHE[i - 1], frame, u)
    return frame


# ----------------------------- AUDIO --------------------------------------

def decode_audio(path):
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"])
    return np.frombuffer(raw, "<f4").astype(np.float32).reshape(-1, 2).copy()


def midi_hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def highpass_noise(n, rng):
    x = rng.standard_normal(n).astype(np.float32)
    return np.diff(x, prepend=0.0)


def add_at(buf, t, x, gain=1.0):
    i = int(round(t * SR))
    if i >= len(buf) or i + len(x) <= 0:
        return
    if i < 0:
        x = x[-i:]
        i = 0
    j = min(len(buf), i + len(x))
    buf[i:j] += x[: j - i] * gain


def synth_music(total, rng):
    n = int(round(total * SR))
    mus = np.zeros((n, 2), np.float32)
    arp = np.zeros((n, 2), np.float32)
    bpm = 112.0
    beat = 60.0 / bpm
    step = beat / 4.0
    bar = 4 * beat
    prog = [
        (35, [59, 62, 66, 69]),  # Bm(add9)
        (31, [55, 59, 62, 69]),  # G(add9)
        (38, [57, 62, 66, 69]),  # D(add9)
        (33, [57, 59, 64, 69]),  # A7sus
    ]
    nbars = int(math.ceil(total / bar)) + 1

    for b in range(nbars):
        root, notes = prog[b % 4]
        t0 = b * bar
        seg_t = int((bar + 0.7) * SR)
        tt = np.arange(seg_t, dtype=np.float32) / SR
        env = np.clip(tt / 0.35, 0, 1) * np.clip((bar + 0.65 - tt) / 0.6, 0, 1)
        for k, m in enumerate(notes + [root + 24]):
            f = midi_hz(m + 12)
            g = 0.038 if k < 4 else 0.022
            ph = rng.uniform(0, 2 * np.pi)
            lfo = 1 + 0.1 * np.sin(2 * np.pi * 0.17 * tt + ph)
            left = (np.sin(2 * np.pi * f * 0.999 * tt + ph) + 0.22 * np.sin(2 * np.pi * 2 * f * 0.999 * tt + ph * 0.5)) * env * lfo * g
            right = (np.sin(2 * np.pi * f * 1.001 * tt + ph + 0.6) + 0.22 * np.sin(2 * np.pi * 2 * f * 1.001 * tt + ph)) * env * lfo * g
            add_at(mus, t0, np.stack([left, right], axis=1))
        if b % 2 == 0:
            Lb = int(1.2 * SR)
            tb = tt[:Lb]
            bell = np.sin(2 * np.pi * midi_hz(notes[1] + 24) * tb) * np.exp(-tb * 3.4) * 0.022
            add_at(mus, t0 + beat, np.stack([bell, np.roll(bell, 120)], axis=1))

    side = np.ones(n, np.float32)
    k = 0
    while k * beat < total:
        i0 = int(k * beat * SR)
        L = int(0.32 * SR)
        if i0 < n:
            seg = 1 - 0.42 * np.exp(-np.arange(min(L, n - i0), dtype=np.float32) / (0.105 * SR))
            side[i0:i0 + len(seg)] = np.minimum(side[i0:i0 + len(seg)], seg)
        k += 1
    mus *= side[:, None]

    bass = np.zeros((n, 2), np.float32)
    pattern_bass = {0: (1.0, 0), 3: (0.62, 0), 6: (0.85, 0), 8: (0.95, 0), 11: (0.62, 0), 14: (0.8, 12)}
    nsteps = int(total / step) + 1
    for si in range(nsteps):
        pos = si % 16
        if pos not in pattern_bass:
            continue
        g, octv = pattern_bass[pos]
        b = int(si * step / bar)
        root, _ = prog[b % 4]
        f = midi_hz(root + octv)
        Ls = int(0.34 * SR)
        tt = np.arange(Ls, dtype=np.float32) / SR
        env = np.clip(tt / 0.006, 0, 1) * np.exp(-tt / 0.17)
        w = (np.sin(2 * np.pi * f * tt) + 0.38 * np.sin(2 * np.pi * 2 * f * tt) + 0.12 * np.sin(2 * np.pi * 3 * f * tt)) * env * 0.31 * g
        w = np.tanh(w * 1.4) / 1.4
        add_at(bass, si * step, np.stack([w, w], axis=1))
    bass *= (0.55 + 0.45 * side)[:, None]
    mus += bass

    arp_pat = [0, 1, 2, 3, 2, 1, 2, 3, 0, 2, 1, 3, 2, 1, 3, 2]
    for si in range(nsteps):
        b = int(si * step / bar)
        _, notes = prog[b % 4]
        idx = arp_pat[si % 16]
        m = notes[idx] + 12
        if (si // 16) % 4 == 3:
            m += 12
        f = midi_hz(m)
        Ls = int(0.5 * SR)
        tt = np.arange(Ls, dtype=np.float32) / SR
        env = np.clip(tt / 0.004, 0, 1) * np.exp(-tt / 0.115)
        w = (np.sin(2 * np.pi * f * tt) + 0.42 * np.sin(2 * np.pi * 2 * f * tt) * np.exp(-tt * 26)
             + 0.16 * np.sin(2 * np.pi * 3 * f * tt) * np.exp(-tt * 40)) * env
        w *= 0.105 * (1.0 if si % 2 == 0 else 0.78)
        pan = 0.32 if si % 2 == 0 else -0.32
        st = np.stack([w * (1 - pan), w * (1 + pan)], axis=1)
        add_at(arp, si * step, st, 0.9)
    dly = int(3 * step * SR)
    echo = np.zeros_like(arp)
    echo[dly:] = arp[:-dly][:, ::-1] * 0.32
    echo2 = np.zeros_like(arp)
    echo2[2 * dly:] = arp[:-2 * dly] * 0.16
    mus += (arp + echo + echo2) * (0.6 + 0.4 * side)[:, None]

    k = 0
    while k * beat < total - 0.1:
        Ls = int(0.38 * SR)
        tt = np.arange(Ls, dtype=np.float32) / SR
        f = 44 + 120 * np.exp(-tt / 0.032)
        ph = 2 * np.pi * np.cumsum(f) / SR
        w = np.sin(ph) * np.exp(-tt / 0.135) * 0.42
        w += highpass_noise(Ls, rng) * np.exp(-tt / 0.003) * 0.05
        add_at(mus, k * beat, np.stack([w, w], axis=1))
        k += 1
    for b in range(nbars):
        for off in (1, 3):
            t0 = b * bar + off * beat
            if t0 < total:
                Ls = int(0.26 * SR)
                tt = np.arange(Ls, dtype=np.float32) / SR
                env = np.exp(-tt / 0.085) * (1 - np.exp(-tt / 0.002))
                for ch in range(2):
                    nz = highpass_noise(Ls, rng) - highpass_noise(Ls, rng) * 0.5
                    add_at(mus[:, ch], t0, nz * env * 0.075)
    for si in range(nsteps):
        pos = si % 16
        hits = []
        if pos % 4 == 2:
            hits.append((0.085, 0.05))
        elif pos % 2 == 1:
            hits.append((0.032, 0.028))
        if pos in (6, 14):
            hits.append((0.15, 0.045))
        for dec, g in hits:
            Ls = int(min(0.35, dec * 6) * SR)
            tt = np.arange(Ls, dtype=np.float32) / SR
            env = np.exp(-tt / dec)
            nz = highpass_noise(Ls, rng)
            pan = 0.22 if pos % 2 else -0.18
            add_at(mus, si * step, np.stack([nz * env * g * (1 - pan), nz * env * g * (1 + pan)], axis=1))

    return np.clip(mus, -0.96, 0.96)


def add_whoosh(mus, t, gain=0.16, dur=0.55, rng=None):
    Ls = int(dur * SR)
    tt = np.arange(Ls, dtype=np.float32) / SR
    env = np.sin(np.pi * tt / dur) ** 2
    nz = rng.standard_normal((Ls, 2)).astype(np.float32)
    nz = np.stack([np.diff(nz[:, 0], prepend=0), np.diff(nz[:, 1], prepend=0)], axis=1)
    k = np.hanning(int(0.012 * SR)).astype(np.float32)
    k /= k.sum()
    for ch in range(2):
        nz[:, ch] = np.convolve(nz[:, ch], k, mode="same")
    pan = np.linspace(0.25, 0.85, Ls, dtype=np.float32)
    nz[:, 0] *= np.sqrt(1 - pan)
    nz[:, 1] *= np.sqrt(pan)
    st = nz * env[:, None] * gain
    add_at(mus, t - dur * 0.35, st)


def add_impact(mus, t, gain=0.42):
    Ls = int(1.2 * SR)
    tt = np.arange(Ls, dtype=np.float32) / SR
    f = 38 + 55 * np.exp(-tt / 0.12)
    ph = 2 * np.pi * np.cumsum(f) / SR
    sub = np.sin(ph) * np.exp(-tt / 0.42) * gain
    add_at(mus, t, np.stack([sub, sub], axis=1))
    for m in (74, 81, 86):
        w = np.sin(2 * np.pi * midi_hz(m) * tt) * np.exp(-tt / 0.5) * np.clip(tt / 0.02, 0, 1) * gain * 0.12
        add_at(mus, t, np.stack([w, np.roll(w, 90)], axis=1))


def build_audio(total):
    n = int(round(total * SR))
    voice = np.zeros((n, 2), np.float32)
    for sc in SCENES:
        a = decode_audio(os.path.join(VOICE_DIR, f"{sc['key']}.mp3"))
        i = int(round(sc["voice_start"] * SR))
        j = min(n, i + len(a))
        if i < n:
            voice[i:j] += a[: j - i]
    peak = float(np.max(np.abs(voice))) or 1.0
    voice *= 0.88 / peak

    act = (np.max(np.abs(voice), axis=1) > 0.01).astype(np.float32)
    win = int(0.22 * SR)
    half = win // 2
    cs = np.concatenate([[0.0], np.cumsum(act, dtype=np.float64)])
    idx = np.arange(n)
    lo = np.clip(idx - half, 0, n)
    hi = np.clip(idx + half, 0, n)
    em = ((cs[hi] - cs[lo]) / np.maximum(1, hi - lo)).astype(np.float32)
    em = np.clip(em * 1.25, 0, 1)
    duck = 1.0 - 0.62 * em

    rng = np.random.default_rng(11)
    mus = synth_music(total, rng)

    for i, sc in enumerate(SCENES):
        if i > 0:
            add_whoosh(mus, sc["start"], 0.16, 0.55, rng)
    for k in ("reveal", "tech", "cta"):
        sc = SCENE_BY_KEY[k]
        add_impact(mus, sc["start"], 0.40 if k != "cta" else 0.46)
    add_impact(mus, 0.05, 0.28)

    mp2 = float(np.max(np.abs(mus))) or 1.0
    mus *= 0.78 / mp2
    mus *= duck[:, None]

    mix = voice * 1.0 + mus * 0.92
    fade = int(0.85 * SR)
    if fade < n:
        mix[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)[:, None] ** 1.5
    mix = np.tanh(mix * 1.25) / np.tanh(1.25)
    peak = float(np.max(np.abs(mix))) or 1.0
    if peak > 0.93:
        mix *= 0.92 / peak
    os.makedirs(TMP, exist_ok=True)
    path = os.path.join(TMP, "mix.wav")
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((np.clip(mix, -1, 1) * 32767).astype("<i2").tobytes())
    print(f"audio: {path}  dur={total:.2f}s  peak={float(np.max(np.abs(mix))):.3f}  voice_rms={float(np.sqrt(np.mean(voice**2))):.4f}")
    return path


# ----------------------------- ENTRY MODES --------------------------------

def cmd_terms():
    print(f"TOTAL {TOTAL:.2f}s")
    for s in SCENES:
        print(f"  {s['key']:9s} start={s['start']:5.2f} dur={s['dur']:5.2f} voice=[{s['voice_start']:5.2f},{s['voice_end']:5.2f}]")
    print("\nwords:")
    for k in ORDER:
        print(" ", k, ":", " | ".join(w["text"] for w in WORDS[k]))
    # in thử anchor của vài cảnh
    print("\nanchors:")
    for sc in SCENES:
        print(f"  {sc['key']:9s} dur={sc['dur']:.2f}")


def cmd_stills():
    os.makedirs(STILLS, exist_ok=True)
    picks = {
        "hook": [0.62],
        "reveal": [0.70],
        "overview": [0.42, 0.78],
        "tkb": [0.30, 0.72],
        "grades": [0.38, 0.76],
        "dkmh": [0.36, 0.86],
        "hocvu": [0.24, 0.55],
        "eval": [0.34, 0.80],
        "services": [0.34, 0.72],
        "tech": [0.35, 0.80],
        "cta": [0.45, 0.82],
    }
    for sc in SCENES:
        for frac in picks.get(sc["key"], [0.5]):
            tg = sc["start"] + sc["dur"] * frac
            img = render_frame(tg)
            p = os.path.join(STILLS, f"{sc['key']}_{int(frac*100):02d}.png")
            img.save(p)
            print("still", p, f"t={tg:.2f}")


def cmd_render():
    os.makedirs(TMP, exist_ok=True)
    wav = build_audio(TOTAL)
    nframes = int(round(TOTAL * FPS))
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", wav,
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-profile:v", "high", "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "192k", "-ar", str(SR),
        "-shortest", OUT_MP4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    import time
    t0 = time.time()
    for fi in range(nframes):
        tg = fi / FPS
        img = render_frame(tg)
        proc.stdin.write(img.tobytes())
        if fi % 150 == 0:
            el = time.time() - t0
            print(f"frame {fi}/{nframes}  t={tg:5.1f}s  elapsed={el:5.1f}s", flush=True)
    proc.stdin.close()
    rc = proc.wait()
    if rc != 0:
        raise SystemExit(f"ffmpeg exit {rc}")
    cta = SCENE_BY_KEY["cta"]
    poster = render_frame(cta["end"] - 1.15)
    poster.save(OUT_POSTER)
    print("done ->", OUT_MP4, f"({os.path.getsize(OUT_MP4)/1024/1024:.1f} MB), poster ->", OUT_POSTER)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "terms"
    if mode == "terms":
        cmd_terms()
    elif mode == "stills":
        cmd_stills()
    elif mode == "render":
        cmd_render()
    else:
        raise SystemExit("mode: terms | stills | render")
