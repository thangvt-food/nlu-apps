#!/usr/bin/env python3
"""
Vẽ bộ ảnh sản phẩm (marketing shots) 1680x1050 cho video promo NLU Hub.
Không dùng ảnh chụp màn hình thô: mọi màn được dựng lại sạch sẽ theo design
Material 3 Expressive của app với dữ liệu mẫu đồng nhất.

Chạy: python3 scripts/make-shots.py
Xuất ra: docs/promo/shots/*.png
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "promo", "shots")

W, H = 1680, 1050
RAIL_W = 100
X0 = RAIL_W + 34
X1 = W - 34
CW = X1 - X0
TOP_H = 96

# Material 3 dark palette (khớp app.css)
BG = (19, 17, 24)
RAIL = (22, 20, 27)
TOP = (21, 19, 27)
CARD = (30, 28, 36)
CARD2 = (38, 36, 45)
CARD3 = (48, 45, 56)
STROKE = (52, 49, 62)
STROKE2 = (70, 66, 82)
TEXT = (234, 228, 240)
TEXT2 = (196, 188, 208)
MUTED = (158, 151, 172)
DIM = (116, 109, 128)
LAV = (208, 188, 255)
LAV_SOFT = (234, 221, 255)
ON_LAV = (56, 30, 114)
LAV_CONT = (79, 55, 139)
SEC_CONT = (74, 68, 88)
ON_SEC = (232, 222, 248)
PINK = (239, 184, 200)
PINK_CONT = (99, 59, 72)
ON_PINK = (255, 216, 228)
MINT = (185, 244, 208)
TEAL_CONT = (0, 79, 82)
ON_TEAL = (184, 241, 242)
BLUE_CONT = (0, 74, 119)
ON_BLUE = (204, 229, 255)
GREEN_CONT = (0, 82, 51)
ON_GREEN = (185, 244, 208)
OK = (168, 240, 192)
OK_BG = (29, 70, 48)
WARN = (255, 208, 138)
WARN_BG = (75, 52, 21)
DANGER = (255, 180, 171)
DANGER_BG = (92, 26, 22)
INFO_BG = (27, 58, 94)
INFO = (185, 212, 255)

FD = os.path.expanduser("~/.local/share/fonts/buildco")
F_EB = os.path.join(FD, "BeVietnamPro-ExtraBold.ttf")
F_B = os.path.join(FD, "BeVietnamPro-Bold.ttf")
F_SB = os.path.join(FD, "BeVietnamPro-SemiBold.ttf")
F_M = os.path.join(FD, "BeVietnamPro-Medium.ttf")
F_R = os.path.join(FD, "BeVietnamPro-Regular.ttf")

_FONTS = {}


def font(path, size):
    key = (path, size)
    if key not in _FONTS:
        _FONTS[key] = ImageFont.truetype(path, size)
    return _FONTS[key]


def canvas_bg():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    base = np.array(BG, dtype=np.float32)[None, None, :] * np.ones((H, W, 1), dtype=np.float32)
    # glow tím trên phải
    r1 = np.sqrt(((xx - W * 0.86) / (W * 0.46)) ** 2 + ((yy + H * 0.12) / (H * 0.55)) ** 2)
    base += (np.clip(1 - r1, 0, 1) ** 2.2)[..., None] * np.array([44, 30, 84], dtype=np.float32)
    # glow hồng dưới trái
    r2 = np.sqrt(((xx + W * 0.08) / (W * 0.42)) ** 2 + ((yy - H * 1.02) / (H * 0.5)) ** 2)
    base += (np.clip(1 - r2, 0, 1) ** 2.2)[..., None] * np.array([56, 28, 52], dtype=np.float32)
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB").convert("RGBA")


def rr(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle((int(box[0]), int(box[1]), int(box[2]), int(box[3])), radius=int(r), fill=fill, outline=outline, width=width)


def txt(d, x, y, s, f, fill, anchor="la"):
    d.text((x, y), s, font=f, fill=fill, anchor=anchor)


def tw(s, f):
    return f.getlength(s)


def chip(d, x, y, text, fg, bg, size=16, fpath=F_SB, pad_x=12, pad_y=6, h=None, dot=None, border=None):
    f = font(fpath, size)
    asc, desc = f.getmetrics()
    text_h = asc + desc
    height = h or (text_h + pad_y * 2 - 2)
    w = int(math.ceil(tw(text, f))) + pad_x * 2 + (18 if dot else 0)
    rr(d, (x, y, x + w, y + height), height // 2, fill=bg, outline=border or bg, width=1)
    cy = y + height / 2
    tx = x + pad_x
    if dot:
        d.ellipse((tx - 2, cy - 6, tx + 10, cy + 6), fill=dot)
        tx += 18
    txt(d, tx, cy - 1, text, f, fg, anchor="lm")
    return w, height


def draw_icon(d, name, cx, cy, s, color, width=3):
    h = s / 2
    if name == "grid":
        q = h * 0.82
        g = 3
        for dx in (-1, 1):
            for dy in (-1, 1):
                x = cx + (dx * (q / 2 + g / 2))
                y = cy + (dy * (q / 2 + g / 2))
                d.rounded_rectangle((x - q / 2, y - q / 2, x + q / 2, y + q / 2), radius=3, outline=color, width=width)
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
    elif name == "star":
        pts = []
        for i in range(10):
            ang = -math.pi / 2 + i * math.pi / 5
            rad = h if i % 2 == 0 else h * 0.44
            pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
        d.polygon(pts, outline=color, width=width)
    elif name == "life":
        d.ellipse((cx - h, cy - h, cx + h, cy + h), outline=color, width=width)
        d.ellipse((cx - h * 0.38, cy - h * 0.38, cx + h * 0.38, cy + h * 0.38), outline=color, width=width)
        for ang in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
            d.line((cx + math.cos(ang) * h * 0.88, cy + math.sin(ang) * h * 0.88,
                    cx + math.cos(ang) * h * 0.38, cy + math.sin(ang) * h * 0.38), fill=color, width=width)
    elif name == "cap":
        d.polygon([(cx, cy - h * 0.92), (cx + h, cy - h * 0.32), (cx, cy + h * 0.28), (cx - h, cy - h * 0.32)], fill=color)
        d.polygon([(cx - h * 0.62, cy - h * 0.02), (cx + h * 0.62, cy - h * 0.02), (cx + h * 0.45, cy + h * 0.62), (cx, cy + h * 0.9), (cx - h * 0.45, cy + h * 0.62)], fill=color)
        d.line((cx + h * 0.86, cy - h * 0.28, cx + h * 0.86, cy + h * 0.5), fill=color, width=max(2, width - 1))
    elif name == "clock":
        d.ellipse((cx - h, cy - h, cx + h, cy + h), outline=color, width=width)
        d.line((cx, cy - h * 0.5, cx, cy, cx + h * 0.42, cy + h * 0.22), fill=color, width=width)
    elif name == "user":
        d.ellipse((cx - h * 0.42, cy - h * 0.85, cx + h * 0.42, cy - h * 0.02), outline=color, width=width)
        d.arc((cx - h, cy + h * 0.05, cx + h, cy + h * 2.0), 200, 340, fill=color, width=width)
    elif name == "pin":
        d.ellipse((cx - h * 0.72, cy - h, cx + h * 0.72, cy + h * 0.4), outline=color, width=width)
        d.polygon([(cx - h * 0.6, cy + h * 0.05), (cx + h * 0.6, cy + h * 0.05), (cx, cy + h)], fill=color)
        d.ellipse((cx - h * 0.25, cy - h * 0.52, cx + h * 0.25, cy - h * 0.02), fill=color)
    elif name == "briefcase":
        d.rounded_rectangle((cx - h, cy - h * 0.45, cx + h, cy + h * 0.85), radius=5, outline=color, width=width)
        d.rounded_rectangle((cx - h * 0.42, cy - h * 0.95, cx + h * 0.42, cy - h * 0.35), radius=3, outline=color, width=width)
        d.line((cx - h, cy + h * 0.12, cx + h, cy + h * 0.12), fill=color, width=width)
    elif name == "search":
        d.ellipse((cx - h * 0.95, cy - h * 0.95, cx + h * 0.35, cy + h * 0.35), outline=color, width=width)
        d.line((cx + h * 0.2, cy + h * 0.2, cx + h, cy + h), fill=color, width=width)
    elif name == "spark":
        d.polygon([(cx, cy - h), (cx + h * 0.28, cy - h * 0.28), (cx + h, cy), (cx + h * 0.28, cy + h * 0.28),
                   (cx, cy + h), (cx - h * 0.28, cy + h * 0.28), (cx - h, cy), (cx - h * 0.28, cy - h * 0.28)], fill=color)
    elif name == "wallet":
        d.rounded_rectangle((cx - h, cy - h * 0.65, cx + h, cy + h * 0.75), radius=5, outline=color, width=width)
        d.line((cx - h, cy - h * 0.05, cx + h, cy - h * 0.05), fill=color, width=width)
    elif name == "bell":
        d.arc((cx - h * 0.75, cy - h * 0.85, cx + h * 0.75, cy + h * 0.75), 180, 360, fill=color, width=width)
        d.line((cx - h * 0.75, cy + h * 0.15, cx - h * 0.75, cy + h * 0.6), fill=color, width=width)
        d.line((cx + h * 0.75, cy + h * 0.15, cx + h * 0.75, cy + h * 0.6), fill=color, width=width)
        d.line((cx - h * 0.95, cy + h * 0.6, cx + h * 0.95, cy + h * 0.6), fill=color, width=width)
        d.arc((cx - h * 0.28, cy + h * 0.45, cx + h * 0.28, cy + h), 0, 180, fill=color, width=width)
    elif name == "check":
        d.line((cx - h * 0.75, cy + 0, cx - h * 0.15, cy + h * 0.55), fill=color, width=width)
        d.line((cx - h * 0.15, cy + h * 0.55, cx + h * 0.85, cy - h * 0.5), fill=color, width=width)
    elif name == "edit":
        d.line((cx - h * 0.85, cy + h * 0.85, cx - h * 0.55, cy + h * 0.1), fill=color, width=width)
        d.line((cx - h * 0.55, cy + h * 0.1, cx + h * 0.45, cy - h * 0.85), fill=color, width=width)
        d.line((cx + h * 0.45, cy - h * 0.85, cx + h * 0.85, cy - h * 0.45), fill=color, width=width)
        d.line((cx + h * 0.85, cy - h * 0.45, cx - h * 0.15, cy + h * 0.5), fill=color, width=width)
    elif name == "download":
        d.line((cx, cy - h * 0.9, cx, cy + h * 0.3), fill=color, width=width)
        d.line((cx - h * 0.5, cy - h * 0.15, cx, cy + h * 0.35), fill=color, width=width)
        d.line((cx + h * 0.5, cy - h * 0.15, cx, cy + h * 0.35), fill=color, width=width)
        d.line((cx - h * 0.85, cy + h * 0.85, cx + h * 0.85, cy + h * 0.85), fill=color, width=width)
    elif name == "chevD":
        d.line((cx - h * 0.6, cy - h * 0.28, cx, cy + h * 0.36), fill=color, width=width)
        d.line((cx, cy + h * 0.36, cx + h * 0.6, cy - h * 0.28), fill=color, width=width)
    elif name == "arrowR":
        d.line((cx - h * 0.6, cy, cx + h * 0.6, cy), fill=color, width=width)
        d.line((cx + h * 0.1, cy - h * 0.5, cx + h * 0.6, cy), fill=color, width=width)
        d.line((cx + h * 0.1, cy + h * 0.5, cx + h * 0.6, cy), fill=color, width=width)
    elif name == "refresh":
        d.arc((cx - h, cy - h, cx + h, cy + h), 40, 330, fill=color, width=width)
        d.polygon([(cx + h * 0.86, cy - h * 0.72), (cx + h * 0.9, cy - h * 0.05), (cx + h * 0.24, cy - h * 0.32)], fill=color)
    elif name == "list":
        for i in range(3):
            yy = cy - h * 0.55 + i * h * 0.55
            d.ellipse((cx - h, yy - h * 0.16, cx - h + h * 0.32, yy + h * 0.16), fill=color)
            d.line((cx - h * 0.4, yy, cx + h, yy), fill=color, width=width)
    elif name == "dollar":
        f = font(F_EB, int(s * 1.15))
        txt(d, cx, cy - 1, "$", f, color, anchor="mm")
    else:
        d.ellipse((cx - h * 0.6, cy - h * 0.6, cx + h * 0.6, cy + h * 0.6), fill=color)


NAV = [
    ("Tổng quan", "grid"),
    ("TKB", "calendar"),
    ("Bảng điểm", "doc"),
    ("Lịch thi", "exam"),
    ("Đăng ký môn", "book"),
    ("Đánh giá", "star"),
    ("Dịch vụ", "life"),
    ("Học vụ", "cap"),
]


def base_screen(title, subtitle, active, connected=True):
    img = canvas_bg()
    d = ImageDraw.Draw(img)
    # rail
    d.rectangle((0, 0, RAIL_W, H), fill=RAIL)
    d.line((RAIL_W, 0, RAIL_W, H), fill=STROKE, width=1)
    # brand mark
    bx0, by0, bs = 26, 24, 48
    # gradient square (vẽ 2 lớp bo góc)
    rr(d, (bx0, by0, bx0 + bs, by0 + bs), 16, fill=LAV)
    d.rounded_rectangle((bx0 + bs * 0.45, by0, bx0 + bs, by0 + bs), radius=16, fill=PINK)
    rr(d, (bx0 + 2, by0 + 2, bx0 + bs - 2, by0 + bs - 2), 14, fill=LAV)
    draw_icon(d, "cap", bx0 + bs / 2, by0 + bs / 2 + 2, 17, ON_LAV, 2)
    # nav items
    y = 100
    for label, ic in NAV:
        is_active = label == active
        icon_bg = SEC_CONT if is_active else None
        icon_fg = ON_SEC if is_active else TEXT2
        if icon_bg:
            rr(d, (RAIL_W / 2 - 32, y, RAIL_W / 2 + 32, y + 40), 20, fill=icon_bg)
        draw_icon(d, ic, RAIL_W / 2, y + 20, 12, icon_fg, 2)
        f = font(F_SB if is_active else F_M, 14)
        txt(d, RAIL_W / 2, y + 56, label, f, TEXT if is_active else MUTED, anchor="mm")
        y += 88
    # rail foot
    d.ellipse((RAIL_W / 2 - 20, 876, RAIL_W / 2 + 20, 916), fill=PINK_CONT)
    txt(d, RAIL_W / 2, 895, "VT", font(F_B, 14), ON_PINK, anchor="mm")
    for i, ic in enumerate(("spark", "check", "user")):
        cy = 944 + 0
        draw_icon(d, ic, RAIL_W / 2, cy + i * 32 - 12 if i else 942, 9, MUTED, 2)
    # topbar
    txt(d, X0, 26, title, font(F_B, 34), TEXT)
    if subtitle:
        txt(d, X0, 70, subtitle, font(F_M, 19), MUTED)
    if connected:
        f = font(F_SB, 16)
        label = "Đã kết nối cổng DKMH"
        w = int(tw(label, f)) + 24 + 22
        chip(d, X1 - w, 34, label, OK, OK_BG, size=16, dot=OK)
    return img, d


def content_bg(d, x, y, w, h, r=26, fill=CARD, outline=STROKE):
    rr(d, (x, y, x + w, y + h), r, fill=fill, outline=outline, width=1)


def card_head(d, x, y, w, icon_name, title, right=None):
    draw_icon(d, icon_name, x + 34, y + 36, 11, LAV, 2)
    txt(d, x + 56, y + 35, title, font(F_SB, 22), TEXT, anchor="lm")
    if right:
        right(d, x + w)


def stat_card(d, x, y, w, h, label, value, foot="", tone=None):
    content_bg(d, x, y, w, h)
    txt(d, x + 26, y + 24, label.upper(), font(F_SB, 14), MUTED)
    vcol = {"ok": OK, "warn": WARN, "danger": DANGER, "muted": DIM}.get(tone, TEXT)
    f = font(F_EB, 46 if len(str(value)) <= 6 else 34)
    txt(d, x + 26, y + 52, str(value), f, vcol)
    if foot:
        txt(d, x + 26, y + h - 32, foot, font(F_M, 16), MUTED)


def pill_button(d, x, y, text, primary=False, size=19, h=46, pad_x=22, icon=None):
    f = font(F_SB, size)
    w = int(tw(text, f)) + pad_x * 2 + (24 if icon else 0)
    if primary:
        rr(d, (x, y, x + w, y + h), h / 2, fill=LAV)
        fg = ON_LAV
    else:
        rr(d, (x, y, x + w, y + h), h / 2, fill=CARD2, outline=STROKE2, width=1)
        fg = TEXT
    tx = x + pad_x
    if icon:
        draw_icon(d, icon, tx + 8, y + h / 2, 8, fg, 2)
        tx += 22
    txt(d, tx, y + h / 2 - 1, text, f, fg, anchor="lm")
    return w


def row_line(d, x, y, w, color=STROKE):
    d.line((x, y, x + w, y), fill=color, width=1)


def subject_block(d, x, y, w, h, container, on_color, title, teacher, room):
    rr(d, (x, y, x + w, y + h), 12, fill=container)
    f1 = font(F_SB, 17)
    f2 = font(F_R, 15)
    f3 = font(F_SB, 13)
    # cắt tiêu đề 1 dòng
    t = title
    while tw(t, f1) > w - 18 and len(t) > 4:
        t = t[:-2] + "…"
        if len(t) > 18:
            break
    if tw(t, f1) > w - 18:
        t = t[:16] + "…"
    txt(d, x + 10, y + 9, t, f1, on_color)
    if teacher and h > 84:
        txt(d, x + 10, y + 33, teacher, f2, tuple(int(c * 0.8) for c in on_color))
    # room chip
    rw = int(tw(room, f3)) + 14
    rr(d, (x + 9, y + h - 28, x + 9 + rw, y + h - 8), 9, fill=(0, 0, 0))
    txt(d, x + 16, y + h - 19, room, f3, on_color, anchor="lm")


# ---------------------------------- SHOTS ----------------------------------


def shot_home():
    img, d = base_screen("Tổng quan", "Học kỳ 2 · Năm học 2026 – 2027", "Tổng quan")
    y = 128
    gap = 20
    sw = (CW - gap * 3) / 4
    stat_card(d, X0, y, sw, 148, "ĐTB tích luỹ (hệ 10)", "8.53", "Hệ 4: 3.41", "ok")
    stat_card(d, X0 + (sw + gap), y, sw, 148, "Tín chỉ tích luỹ", "141", "Xếp loại: Giỏi")
    stat_card(d, X0 + (sw + gap) * 2, y, sw, 148, "Môn trong tuần", "8", "11 tiết · 1 tiết hôm nay")
    stat_card(d, X0 + (sw + gap) * 3, y, sw, 148, "Kỳ thi sắp tới", "6", "Gần nhất: 05/01/2027")

    lx, lw = X0, 860
    rx = lx + lw + 24
    rw = X1 - rx
    cy = y + 148 + 24

    # Lớp tiếp theo
    content_bg(d, lx, cy, lw, 232)

    def right_chip(dd, xr):
        chip(dd, xr - 150, cy + 20, "Ngày mai", LAV_SOFT, LAV_CONT, size=17)

    card_head(d, lx, cy, lw, "clock", "Lớp tiếp theo", right_chip)
    # time pill
    rr(d, (lx + 26, cy + 86, lx + 286, cy + 190), 22, fill=LAV_CONT)
    txt(d, lx + 50, cy + 138, "07:00 – 09:30", font(F_B, 32), LAV_SOFT, anchor="lm")
    txt(d, lx + 318, cy + 86, "Khoa học về thịt và công nghệ", font(F_SB, 26), TEXT)
    txt(d, lx + 318, cy + 120, "chế biến thịt", font(F_SB, 26), TEXT)
    txt(d, lx + 318, cy + 160, "Thứ 2 · Phòng PV237-Khu Phượng Vỹ", font(F_M, 18), MUTED)
    txt(d, lx + 318, cy + 188, "Nguyễn Anh Trinh", font(F_M, 18), MUTED)

    # Hôm nay
    ty = cy + 232 + 22
    th = 316
    content_bg(d, lx, ty, lw, th)

    def right_date(dd, xr):
        txt(dd, xr - 28, ty + 36, "27/12/2026", font(F_M, 18), MUTED, anchor="rm")

    card_head(d, lx, ty, lw, "calendar", "Hôm nay · Chủ nhật", right_date)
    classes = [
        ("Kỹ thuật ổn định thực phẩm bằng phương pháp đóng hộp", "07:00–09:30 · TV201-Khu Tường Vi · Nguyễn Thị Thanh Thảo", "T1–3", OK),
        ("Phân tích cảm quan thực phẩm", "09:35–12:05 · LAB2-Khu Thí nghiệm · Phạm Thị Dung", "T4–6", MINT),
        ("Công nghệ di truyền vi sinh vật", "12:35–15:10 · RD404-Khu Rạng Đông · Nguyễn Minh Cường", "T7–9", PINK),
    ]
    yy = ty + 76
    for i, (name, meta, tiet, col) in enumerate(classes):
        d.ellipse((lx + 26, yy + 16, lx + 40, yy + 30), fill=col)
        txt(d, lx + 56, yy + 2, name, font(F_SB, 21), TEXT)
        txt(d, lx + 56, yy + 32, meta, font(F_R, 16), MUTED)
        cw_, _ = chip(d, lx + lw - 110, yy + 14, tiet, TEXT2, CARD3, size=15)
        if i < len(classes) - 1:
            row_line(d, lx + 20, yy + 74, lw - 40)
        yy += 78

    # Học vụ & học phí
    content_bg(d, rx, cy, rw, 344)

    def right_debt(dd, xr):
        chip(dd, xr - 208, cy + 20, "Còn nợ 6.348.000 ₫", WARN, WARN_BG, size=16)

    card_head(d, rx, cy, rw, "cap", "Học vụ & học phí", right_debt)
    kv = [
        ("Học kỳ chính thức", "Học kỳ 2 – 2026–2027"),
        ("Tín chỉ tích luỹ", "141 / 158 TC"),
        ("Điểm rèn luyện", "90 · Xuất sắc"),
        ("Cố vấn học tập", "TS. Nguyễn Văn An"),
        ("Cảnh báo học vụ", "Không"),
    ]
    yy = cy + 80
    for k, v in kv:
        txt(d, rx + 28, yy, k, font(F_M, 18), MUTED)
        txt(d, rx + 206, yy, v, font(F_SB, 18), TEXT)
        yy += 42
    txt(d, rx + rw - 28, cy + 344 - 34, "Mở Học vụ ›", font(F_SB, 18), LAV, anchor="rm")

    # Kết quả học tập
    ky = cy + 344 + 22
    kh = 316
    content_bg(d, rx, ky, rw, kh)

    def right_rank(dd, xr):
        chip(dd, xr - 92, ky + 20, "Giỏi", OK, OK_BG, size=16)

    card_head(d, rx, ky, rw, "doc", "Kết quả học tập", right_rank)
    mw = (rw - 56 - 24) / 3
    for i, (lab, val) in enumerate((("Hệ 10", "8.53"), ("Hệ 4", "3.41"), ("Tín chỉ", "141"))):
        mx = rx + 28 + i * (mw + 12)
        rr(d, (mx, ky + 82, mx + mw, ky + 178), 16, fill=CARD2)
        txt(d, mx + 16, ky + 96, lab, font(F_M, 15), MUTED)
        txt(d, mx + 16, ky + 122, val, font(F_EB, 30), TEXT)
    txt(d, rx + 28, ky + 208, "Học kỳ 2 – Năm học 2025 – 2026", font(F_M, 17), MUTED)
    txt(d, rx + rw - 28, ky + kh - 34, "Xem bảng điểm ›", font(F_SB, 18), LAV, anchor="rm")

    # footer row mini (TKB shortcut)
    fy = ty + th + 22
    content_bg(d, lx, fy, lw, 100, fill=CARD)
    draw_icon(d, "calendar", lx + 38, fy + 50, 12, LAV, 2)
    txt(d, lx + 64, fy + 34, "Thời khóa biểu tuần 4 · 21/12 – 27/12", font(F_SB, 20), TEXT)
    txt(d, lx + 64, fy + 62, "Lưới tuần 8 môn · xuất file .ics đồng bộ lịch", font(F_R, 16), MUTED)
    pill_button(d, lx + lw - 170, fy + 28, "Mở TKB", size=17, h=42, pad_x=20)
    return img


def shot_tkb():
    img, d = base_screen("Thời khóa biểu", "Học kỳ 2 – Năm học 2026 – 2027 · Tuần 4", "TKB")
    y = 120
    # select
    rr(d, (X0, y, X0 + 300, y + 50), 14, fill=CARD, outline=STROKE2)
    txt(d, X0 + 18, y + 24, "Học kỳ 2 – 2026–2027", font(F_M, 19), TEXT, anchor="lm")
    draw_icon(d, "chevD", X0 + 276, y + 26, 7, MUTED, 2)
    # week nav
    wx = X0 + 316
    rr(d, (wx, y, wx + 330, y + 50), 25, fill=CARD, outline=STROKE)
    txt(d, wx + 26, y + 24, "‹", font(F_B, 26), MUTED, anchor="lm")
    txt(d, wx + 165, y + 14, "Tuần 4", font(F_SB, 19), TEXT, anchor="mm")
    txt(d, wx + 165, y + 36, "21/12 – 27/12", font(F_M, 14), MUTED, anchor="mm")
    txt(d, wx + 296, y + 24, "›", font(F_B, 26), MUTED, anchor="lm")
    # week strip
    sx = wx + 346
    rr(d, (sx, y, sx + 360, y + 50), 25, fill=CARD, outline=STROKE)
    for i in range(12):
        cx = sx + 26 + i * 28
        act = i == 3
        if act:
            d.ellipse((cx - 15, y + 10, cx + 15, y + 40), fill=LAV)
        txt(d, cx, y + 24, str(i + 1), font(F_SB if act else F_M, 16), ON_LAV if act else (LAV if i == 3 else TEXT2), anchor="mm")
    # segmented
    gx = sx + 388
    rr(d, (gx, y, gx + 186, y + 50), 25, fill=CARD, outline=STROKE)
    rr(d, (gx + 4, y + 4, gx + 92, y + 46), 21, fill=SEC_CONT)
    txt(d, gx + 48, y + 24, "Lưới", font(F_SB, 17), ON_SEC, anchor="mm")
    txt(d, gx + 140, y + 24, "Danh sách", font(F_M, 17), MUTED, anchor="mm")
    # .ics + refresh
    pill_button(d, X1 - 216, y + 2, "Xuất .ics", size=17, h=46, pad_x=18, icon="download")
    d.ellipse((X1 - 62, y + 2, X1 - 14, y + 50), outline=STROKE2, width=2)
    draw_icon(d, "refresh", X1 - 38, y + 26, 9, TEXT2, 2)

    # grid card
    gy = y + 70
    gh = 1000 - gy - 6
    content_bg(d, X0, gy, CW, gh, r=24)
    time_w = 66
    col_w = (CW - time_w) / 7
    head_h = 66
    # header
    draw_icon(d, "clock", X0 + time_w / 2, gy + head_h / 2, 10, DIM, 2)
    days = [("Thứ 2", "21/12"), ("Thứ 3", "22/12"), ("Thứ 4", "23/12"), ("Thứ 5", "24/12"), ("Thứ 6", "25/12"), ("Thứ 7", "26/12"), ("Chủ nhật", "27/12")]
    for i, (day, date) in enumerate(days):
        cx = X0 + time_w + col_w * (i + 0.5)
        txt(d, cx, gy + 20, day, font(F_SB, 18), TEXT2, anchor="mm")
        txt(d, cx, gy + 46, date, font(F_M, 15), MUTED, anchor="mm")
    row_line(d, X0, gy + head_h, CW, STROKE)
    # vertical separators
    for i in range(8):
        x = X0 + time_w + col_w * i if i < 7 else X0 + CW - 1
        d.line((x, gy + head_h, x, gy + gh), fill=STROKE, width=1)
    # time col bg
    rr(d, (X0, gy + head_h, X0 + time_w, gy + gh), 0, fill=(25, 23, 31))
    # rows 1..12
    n_rows = 12
    slot_h = (gh - head_h - 10) / n_rows
    start_min = 7 * 60
    for r in range(n_rows + 1):
        yy = gy + head_h + r * slot_h
        if r > 0:
            d.line((X0 + time_w, yy, X0 + CW, yy), fill=(36, 34, 44), width=1)
    for r in range(n_rows):
        yy = gy + head_h + r * slot_h
        txt(d, X0 + 22, yy + slot_h / 2 - 8, str(r + 1), font(F_SB, 16), TEXT2, anchor="mm")
        mins = start_min + r * 50
        txt(d, X0 + 42, yy + slot_h / 2 + 10, f"{mins // 60:02d}:{mins % 60:02d}", font(F_R, 12), DIM, anchor="mm")

    palette = [
        (PINK_CONT, ON_PINK),
        (GREEN_CONT, ON_GREEN),
        (TEAL_CONT, ON_TEAL),
        (LAV_CONT, LAV_SOFT),
        (BLUE_CONT, ON_BLUE),
    ]
    plan = [
        (0, 0, 3, 0, "Hoá sinh thực phẩm", "Nguyễn Văn An", "A203-Khu Điều"),
        (0, 9, 3, 0, "Quản lý chất lượng", "Lê Văn Cường", "C310-Khu Tường Vi"),
        (1, 3, 3, 1, "Vi sinh vật CN", "Trần Thị Bình", "B105-Khu Phượng Vỹ"),
        (1, 9, 3, 4, "Tiếng Anh CN ngành", "Vũ Thu Hà", "E204-Khu Ngoại ngữ"),
        (2, 0, 3, 2, "Phân tích cảm quan", "Phạm Thị Dung", "LAB2-Khu Thí nghiệm"),
        (2, 6, 3, 3, "Thiết bị chế biến NS", "Hoàng Minh Đức", "D101-Khu Điều"),
        (3, 3, 3, 1, "Phương pháp NCKH", "Đặng Quốc Khải", "A405-Khu Điều"),
        (3, 9, 3, 0, "Hoá sinh thực phẩm", "Nguyễn Văn An", "A203-Khu Điều"),
        (4, 0, 3, 2, "Giáo dục thể chất 3", "Bùi Văn Long", "Sân TD"),
        (4, 6, 3, 0, "Quản lý chất lượng", "Lê Văn Cường", "C310-Khu Tường Vi"),
        (5, 3, 3, 4, "Tiếng Anh CN ngành", "Vũ Thu Hà", "E204-Khu Ngoại ngữ"),
    ]
    for day_idx, row_start, span, pal, title, teacher, room in plan:
        bx = X0 + time_w + col_w * day_idx + 6
        by = gy + head_h + row_start * slot_h + 4
        bh = span * slot_h - 8
        container, on_col = palette[pal]
        subject_block(d, bx, by, col_w - 12, bh, container, on_col, title, teacher, room)
    return img


def shot_grades():
    img, d = base_screen("Bảng điểm", "11 học kỳ · 141 tín chỉ đạt", "Bảng điểm")
    y = 124
    gap = 20
    sw = (CW - gap * 3) / 4
    stat_card(d, X0, y, sw, 148, "Tích luỹ (thang 10)", "8.53", "Điểm trung bình toàn khoá", "ok")
    stat_card(d, X0 + (sw + gap), y, sw, 148, "Tích luỹ (thang 4)", "3.41", "Quy đổi hệ 4")
    stat_card(d, X0 + (sw + gap) * 2, y, sw, 148, "Tín chỉ đạt", "141", "11 học kỳ đã có điểm")
    stat_card(d, X0 + (sw + gap) * 3, y, sw, 148, "Xếp loại gần nhất", "Giỏi", "Học kỳ 2 – 2025–2026", "ok")

    cy = y + 148 + 24
    ch = 1000 - cy - 6
    content_bg(d, X0, cy, CW, ch)
    card_head(d, X0, cy, CW, "doc", "Điểm theo học kỳ")

    def right_hint(dd, xr):
        txt(dd, xr - 28, cy + 36, "Bấm vào một môn để xem đầu điểm", font(F_M, 16), DIM, anchor="rm")

    # vẽ lại head có hint
    draw_icon(d, "doc", X0 + 34, cy + 36, 11, LAV, 2)
    txt(d, X0 + 56, cy + 35, "Điểm theo học kỳ", font(F_SB, 22), TEXT, anchor="lm")
    txt(d, X1 - 28, cy + 35, "Bấm vào một môn để xem đầu điểm", font(F_M, 15), DIM, anchor="rm")
    row_line(d, X0, cy + 66, CW)

    # term 1
    th = cy + 76
    draw_icon(d, "arrowR", X0 + 34, th + 28, 8, MUTED, 2)
    txt(d, X0 + 58, th + 27, "Học kỳ 2 – Năm học 2025 – 2026", font(F_SB, 22), TEXT, anchor="lm")
    cw_ = chip(d, X0 + 540, th + 12, "5/5 đạt", OK, OK_BG, size=15)[0]
    chip(d, X0 + 540 + cw_ + 10, th + 12, "5 môn", TEXT2, CARD3, size=15)
    txt(d, X1 - 122, th + 27, "8.63", font(F_B, 22), OK, anchor="rm")
    txt(d, X1 - 112, th + 27, "thang 10", font(F_M, 14), MUTED, anchor="lm")
    # table
    ty = th + 58
    cols = [X0 + 26, X0 + 800, X0 + 930, X0 + 1050, X0 + 1170, X1 - 110]
    heads = ["Môn học", "TC", "GK", "Thi", "TK", "Chữ"]
    for i, hd in enumerate(heads):
        txt(d, cols[i], ty + 16, hd.upper(), font(F_SB, 13), MUTED, anchor="lm")
    row_line(d, X0, ty + 36, CW)
    rows = [
        ("Hoá sinh thực phẩm", "Nhóm 01 · môn ngành", "3", "7.5", "8.0", "7.8", "B+", OK),
        ("Vi sinh vật công nghiệp", "Nhóm 01 · môn ngành", "3", "8.0", "8.5", "8.3", "B+", OK),
        ("Quản lý chất lượng thực phẩm", "Nhóm 02 · môn ngành", "2", "9.0", "9.5", "9.3", "A", OK),
        ("Phân tích cảm quan", "Nhóm 01 · môn ngành", "2", "9.5", "10.0", "9.7", "A", OK),
        ("Thiết bị chế biến nông sản", "Nhóm 02 · môn ngành", "3", "6.5", "7.0", "6.8", "C+", OK),
    ]
    ry = ty + 38
    rh = 76
    for i, (name, sub, tc, gk, thi, tk, chu, tone) in enumerate(rows):
        txt(d, X0 + 26, ry + 18, name, font(F_SB, 21), TEXT)
        txt(d, X0 + 26, ry + 46, sub, font(F_R, 15), MUTED)
        txt(d, cols[1], ry + 32, tc, font(F_M, 19), TEXT2, anchor="lm")
        txt(d, cols[2], ry + 32, gk, font(F_M, 19), TEXT2, anchor="lm")
        txt(d, cols[3], ry + 32, thi, font(F_M, 19), TEXT2, anchor="lm")
        txt(d, cols[4], ry + 32, tk, font(F_B, 20), TEXT, anchor="lm")
        cw_ = int(tw(chu, font(F_SB, 16))) + 28
        chip(d, cols[5] - 10, ry + 20, chu, OK, OK_BG, size=16)
        if i < len(rows) - 1:
            row_line(d, X0, ry + rh, CW)
        ry += rh
    # term 2 collapsed
    row_line(d, X0, ry, CW)
    draw_icon(d, "arrowR", X0 + 34, ry + 28, 8, MUTED, 2)
    txt(d, X0 + 58, ry + 27, "Học kỳ 1 – Năm học 2025 – 2026", font(F_SB, 22), TEXT, anchor="lm")
    cw_ = chip(d, X0 + 540, ry + 12, "5 môn", TEXT2, CARD3, size=15)[0]
    txt(d, X1 - 122, ry + 27, "8.20", font(F_B, 22), OK, anchor="rm")
    txt(d, X1 - 112, ry + 27, "thang 10", font(F_M, 14), MUTED, anchor="lm")
    row_line(d, X0, ry + 56, CW)
    draw_icon(d, "arrowR", X0 + 34, ry + 84, 8, MUTED, 2)
    txt(d, X0 + 58, ry + 83, "Học kỳ 3 – Năm học 2024 – 2025", font(F_SB, 22), TEXT, anchor="lm")
    chip(d, X0 + 540, ry + 68, "5 môn", TEXT2, CARD3, size=15)
    txt(d, X1 - 122, ry + 83, "8.38", font(F_B, 22), OK, anchor="rm")
    txt(d, X1 - 112, ry + 83, "thang 10", font(F_M, 14), MUTED, anchor="lm")
    return img


def shot_exams():
    img, d = base_screen("Lịch thi", "6 môn · cuối kỳ · Học kỳ 1 – 2026–2027", "Lịch thi")
    y = 122
    rr(d, (X0, y, X0 + 310, y + 50), 14, fill=CARD, outline=STROKE2)
    txt(d, X0 + 18, y + 24, "Học kỳ 1 – 2026–2027", font(F_M, 19), TEXT, anchor="lm")
    draw_icon(d, "chevD", X0 + 284, y + 26, 7, MUTED, 2)
    gx = X0 + 326
    rr(d, (gx, y, gx + 250, y + 50), 25, fill=CARD, outline=STROKE)
    rr(d, (gx + 4, y + 4, gx + 124, y + 46), 21, fill=SEC_CONT)
    txt(d, gx + 64, y + 24, "Cuối kỳ", font(F_SB, 17), ON_SEC, anchor="mm")
    txt(d, gx + 187, y + 24, "Giữa kỳ", font(F_M, 17), MUTED, anchor="mm")

    y2 = y + 72
    gap = 20
    sw = (CW - gap * 3) / 4
    stat_card(d, X0, y2, sw, 148, "Môn thi", "6", "5 phòng thi khác nhau", "ok")
    stat_card(d, X0 + (sw + gap), y2, sw, 148, "Sớm nhất", "9 ngày", "05/01/2027 · 07:00", "warn")
    stat_card(d, X0 + (sw + gap) * 2, y2, sw, 148, "Phòng thi", "5", "Khu A · B · C · LAB")
    stat_card(d, X0 + (sw + gap) * 3, y2, sw, 148, "Hình thức", "4", "Tự luận · Trắc nghiệm · Báo cáo")

    cy = y2 + 148 + 24
    feb_y = 1000 - 200
    content_bg(d, X0, cy, CW, feb_y - 22 - cy)
    draw_icon(d, "calendar", X0 + 34, cy + 36, 11, LAV, 2)
    txt(d, X0 + 56, cy + 35, "Tháng 1/2027", font(F_SB, 22), TEXT, anchor="lm")
    chip(d, X1 - 100, cy + 20, "3 môn", TEXT2, CARD3, size=15)
    row_line(d, X0, cy + 66, CW)

    exams = [
        ("05", "T1", "Hoá sinh thực phẩm", "07:00 · 3 tiết · A203-Khu Điều", "Tự luận", "Còn 9 ngày", WARN, WARN_BG, PINK_CONT, ON_PINK),
        ("07", "T1", "Vi sinh vật công nghiệp", "09:35 · 3 tiết · B105-Khu Phượng Vỹ", "Trắc nghiệm", "Còn 11 ngày", WARN, WARN_BG, GREEN_CONT, ON_GREEN),
        ("12", "T1", "Quản lý chất lượng thực phẩm", "13:05 · 3 tiết · C310-Khu Tường Vi", "Báo cáo", "Còn 16 ngày", TEXT2, CARD3, TEAL_CONT, ON_TEAL),
    ]
    ry = cy + 80
    rh = 104
    for i, (day, mon, name, meta, hinh, cd, cd_fg, cd_bg, dcont, don) in enumerate(exams):
        rr(d, (X0 + 26, ry + 10, X0 + 26 + 76, ry + 86), 18, fill=CARD3)
        txt(d, X0 + 64, ry + 38, day, font(F_EB, 30), TEXT, anchor="mm")
        txt(d, X0 + 64, ry + 68, mon, font(F_SB, 13), MUTED, anchor="mm")
        txt(d, X0 + 126, ry + 28, name, font(F_SB, 24), TEXT)
        txt(d, X0 + 126, ry + 60, meta, font(F_R, 17), MUTED)
        cw_ = chip(d, X1 - 350, ry + 34, hinh, TEXT2, CARD3, size=16)[0]
        chip(d, X1 - 190, ry + 34, cd, cd_fg, cd_bg, size=16)
        if i < len(exams) - 1:
            row_line(d, X0 + 20, ry + rh, CW - 40)
        ry += rh

    # Tháng 2 card
    cy2 = feb_y
    content_bg(d, X0, cy2, CW, 194)
    draw_icon(d, "calendar", X0 + 34, cy2 + 34, 11, LAV, 2)
    txt(d, X0 + 56, cy2 + 33, "Tháng 2/2027", font(F_SB, 22), TEXT, anchor="lm")
    chip(d, X1 - 100, cy2 + 18, "2 môn", TEXT2, CARD3, size=15)
    row_line(d, X0, cy2 + 62, CW)
    exams2 = [
        ("02", "T2", "Phân tích cảm quan", "07:00 · 2 tiết · LAB2-Khu Thí nghiệm", "Thực hành", "Còn 37 ngày"),
        ("09", "T2", "Tiếng Anh chuyên ngành CNTP", "09:35 · 3 tiết · E204-Khu Ngoại ngữ", "Vấn đáp", "Còn 44 ngày"),
    ]
    ry = cy2 + 72
    for i, (day, mon, name, meta, hinh, cd) in enumerate(exams2):
        rr(d, (X0 + 26, ry + 4, X0 + 26 + 68, ry + 70), 16, fill=CARD3)
        txt(d, X0 + 60, ry + 26, day, font(F_EB, 24), TEXT, anchor="mm")
        txt(d, X0 + 60, ry + 52, mon, font(F_SB, 12), MUTED, anchor="mm")
        txt(d, X0 + 118, ry + 18, name, font(F_SB, 21), TEXT)
        txt(d, X0 + 118, ry + 46, meta, font(F_R, 16), MUTED)
        chip(d, X1 - 350, ry + 22, hinh, TEXT2, CARD3, size=15)
        chip(d, X1 - 190, ry + 22, cd, INFO, INFO_BG, size=15)
        ry += 78
    return img


def shot_dkmh():
    img, d = base_screen("Đăng ký môn học", "Học kỳ 2 – Năm học 2026 – 2027 · 217 nhóm tổ", "Đăng ký môn")
    y = 120
    # banner ok
    rr(d, (X0, y, X1, y + 62), 20, fill=OK_BG)
    draw_icon(d, "check", X0 + 30, y + 31, 11, OK, 2)
    txt(d, X0 + 54, y + 22, "Đang trong thời gian đăng ký", font(F_SB, 20), OK, anchor="lm")
    txt(d, X0 + 54, y + 44, "Cửa sổ đăng ký đang mở · ghi danh có xác nhận", font(F_M, 15), OK, anchor="lm")

    y2 = y + 62 + 20
    # two cards
    lw = (CW - 22) / 2
    content_bg(d, X0, y2, lw, 236)
    draw_icon(d, "user", X0 + 34, y2 + 34, 11, LAV, 2)
    txt(d, X0 + 56, y2 + 33, "Sinh viên", font(F_SB, 21), TEXT, anchor="lm")
    kv = [("MSSV", "23000000"), ("Họ tên", "Sinh Viên Demo"), ("Lớp", "DH23DEMO"), ("Ngành", "Công nghệ Sinh học - Thực phẩm"), ("Email", "demo@local")]
    yy = y2 + 74
    for k, v in kv:
        txt(d, X0 + 56, yy, k, font(F_M, 17), MUTED)
        txt(d, X0 + 190, yy, v, font(F_SB, 17), TEXT)
        yy += 31

    rx = X0 + lw + 22
    content_bg(d, rx, y2, lw, 236)
    draw_icon(d, "check", rx + 34, y2 + 34, 11, LAV, 2)
    txt(d, rx + 56, y2 + 33, "Đã ghi danh", font(F_SB, 21), TEXT, anchor="lm")
    chip(d, rx + lw - 96, y2 + 18, "4 môn", ON_SEC, SEC_CONT, size=15)
    mw = (lw - 56 - 24) / 3
    for i, (lab, val) in enumerate((("Tổng tín chỉ", "10"), ("Học phí tạm tính", "4.200.000 ₫"), ("Nhóm còn chỗ", "4"))):
        mx = rx + 28 + i * (mw + 12)
        rr(d, (mx, y2 + 74, mx + mw, y2 + 142), 14, fill=CARD2)
        txt(d, mx + 14, y2 + 84, lab, font(F_M, 14), MUTED)
        txt(d, mx + 14, y2 + 104, val, font(F_B, 22), TEXT)
    txt(d, rx + 28, y2 + 164, "Hoá sinh thực phẩm  ·  Vi sinh vật công nghiệp", font(F_M, 16), TEXT2)
    txt(d, rx + 28, y2 + 192, "Quản lý chất lượng thực phẩm  ·  Phân tích cảm quan", font(F_M, 16), TEXT2)

    # table card
    ty = y2 + 236 + 22
    th = 1000 - ty - 4
    content_bg(d, X0, ty, CW, th)
    draw_icon(d, "list", X0 + 34, ty + 36, 11, LAV, 2)
    txt(d, X0 + 56, ty + 35, "Nhóm tổ đang mở", font(F_SB, 22), TEXT, anchor="lm")
    # search
    rr(d, (X1 - 260, ty + 16, X1 - 24, ty + 54), 19, fill=CARD2, outline=STROKE2)
    draw_icon(d, "search", X1 - 236, ty + 35, 8, MUTED, 2)
    txt(d, X1 - 216, ty + 34, "Tìm môn, nhóm, phòng…", font(F_M, 15), DIM, anchor="lm")
    # filters
    fy = ty + 68
    fx = X0 + 26
    for i, (lab, act) in enumerate((("Tất cả", True), ("Còn chỗ", False), ("Đã ghi danh", False), ("Cùng lớp", False))):
        if act:
            cw_ = chip(d, fx, fy, lab, ON_SEC, SEC_CONT, size=15)
        else:
            cw_ = chip(d, fx, fy, lab, TEXT2, CARD2, size=15, border=STROKE2)
        fx += cw_[0] + 10
    txt(d, X1 - 24, fy + 16, "4 nhóm đã chọn", font(F_M, 15), DIM, anchor="rm")

    hy = fy + 52
    cols = [X0 + 26, X0 + 560, X0 + 690, X0 + 880, X0 + 980, X0 + 1210, X0 + 1360]
    for i, hd in enumerate(("MÔN HỌC", "NHÓM/TỔ", "LỊCH", "TC", "SĨ SỐ", "CÒN", "THAO TÁC")):
        anc = "rm" if i >= 6 else "lm"
        xx = cols[i] if anc == "lm" else (X1 - 24 if i == 6 else cols[i] + 80)
        txt(d, xx, hy + 14, hd, font(F_SB, 13), MUTED, anchor=anc)
    row_line(d, X0, hy + 34, CW)
    rows = [
        ("Hoá sinh thực phẩm", "200301 · DH23DEMO", "01/01", "Thứ 2, tiết 1-3 · A203", "3", "42/50", True, "Đã ĐK"),
        ("Vi sinh vật công nghiệp", "200418 · DH23DEMO", "01/02", "Thứ 3, tiết 4-6 · B105", "3", "48/50", True, "Đã ĐK"),
        ("Quản lý chất lượng thực phẩm", "200522 · DH23DEMO", "02/01", "Thứ 5, tiết 7-9 · C310", "2", "20/45", False, ""),
        ("Phân tích cảm quan", "200610 · DH23DEMO", "01/01", "Thứ 4, tiết 1-3 · LAB2", "2", "44/50", False, ""),
        ("Thiết bị chế biến nông sản", "200703 · DH23DEMO", "02/01", "Thứ 4, tiết 7-9 · D101", "3", "50/50", False, ""),
    ]
    ry = hy + 36
    rh = 76
    for i, (name, sub, nhom, lich, tc, seats, reg, chip_txt) in enumerate(rows):
        txt(d, X0 + 26, ry + 16, name, font(F_SB, 20), TEXT)
        txt(d, X0 + 26, ry + 44, sub, font(F_R, 14), MUTED)
        txt(d, cols[1], ry + 30, nhom, font(F_M, 17), TEXT2, anchor="lm")
        txt(d, cols[2], ry + 30, lich, font(F_R, 15), MUTED, anchor="lm")
        txt(d, cols[3] + 30, ry + 30, tc, font(F_B, 18), TEXT, anchor="lm")
        # seats bar
        cur, cap = seats.split("/")
        pct = float(cur) / float(cap)
        bx, bw = cols[4], 110
        rr(d, (bx, ry + 26, bx + bw, ry + 34), 4, fill=CARD3)
        rr(d, (bx, ry + 26, bx + max(10, bw * pct), ry + 34), 4, fill=LAV if pct < 0.95 else WARN)
        txt(d, bx + bw + 12, ry + 30, seats, font(F_M, 15), MUTED, anchor="lm")
        if reg:
            chip(d, cols[5] + 30, ry + 16, "Đã ĐK", OK, OK_BG, size=14)
        else:
            txt(d, cols[5] + 60, ry + 30, str(int(cap) - int(cur)), font(F_B, 18), TEXT, anchor="rm")
        if chip_txt:
            chip(d, X1 - 106, ry + 16, "Huỷ", TEXT, CARD3, size=15, border=STROKE2)
        elif int(cap) - int(cur) > 0:
            chip(d, X1 - 118, ry + 16, "Đăng ký", ON_LAV, LAV, size=15)
        else:
            chip(d, X1 - 106, ry + 16, "Hết", DANGER, DANGER_BG, size=15)
        if i < len(rows) - 1:
            row_line(d, X0, ry + rh, CW)
        ry += rh
    return img


def shot_hocvu():
    img, d = base_screen("Học vụ", "Học phí theo học kỳ · rms/w-locdstonghophocphisv", "Học vụ")
    y = 118
    tabs = ["Học phí", "CTĐT", "Môn tiên quyết", "Thông báo", "Lý lịch", "Góp ý"]
    fx = X0
    rr(d, (X0, y, X0 + 860, y + 54), 27, fill=CARD, outline=STROKE)
    # tính vị trí từng tab
    widths = []
    for t in tabs:
        widths.append(int(tw(t, font(F_SB, 18))) + 44)
    x = X0 + 8
    for i, (t, wv) in enumerate(zip(tabs, widths)):
        if i == 0:
            rr(d, (x, y + 5, x + wv, y + 49), 22, fill=SEC_CONT)
            txt(d, x + wv / 2, y + 26, t, font(F_SB, 18), ON_SEC, anchor="mm")
        else:
            txt(d, x + wv / 2, y + 26, t, font(F_M, 18), MUTED, anchor="mm")
        x += wv

    y2 = y + 54 + 22
    gap = 20
    sw = (CW - gap * 3) / 4
    stat_card(d, X0, y2, sw, 148, "Tổng phải thu", "72.010.000 ₫", "10 học kỳ", None)
    stat_card(d, X0 + (sw + gap), y2, sw, 148, "Đã đóng", "65.662.000 ₫", "Tất cả các kỳ", "ok")
    stat_card(d, X0 + (sw + gap) * 2, y2, sw, 148, "Còn nợ", "6.348.000 ₫", "Cần thanh toán", "warn")
    stat_card(d, X0 + (sw + gap) * 3, y2, sw, 148, "Đóng học phí", "Đang mở", "Theo thông báo trường")

    by = y2 + 148 + 22
    rr(d, (X0, by, X1, by + 60), 20, fill=WARN_BG)
    draw_icon(d, "wallet", X0 + 30, by + 30, 11, WARN, 2)
    txt(d, X0 + 56, by + 30, "Còn nợ 6.348.000 ₫. Thanh toán học phí trực tiếp trên cổng DKMH, mục Đóng học phí.", font(F_M, 18), WARN, anchor="lm")

    ty = by + 60 + 22
    th = 1000 - ty - 4
    content_bg(d, X0, ty, CW, th)
    draw_icon(d, "wallet", X0 + 34, ty + 38, 11, LAV, 2)
    txt(d, X0 + 56, ty + 37, "Học phí theo học kỳ", font(F_SB, 22), TEXT, anchor="lm")
    txt(d, X1 - 28, ty + 38, "Bấm một dòng để xem các khoản", font(F_M, 15), DIM, anchor="rm")
    row_line(d, X0, ty + 70, CW)
    cols = [X0 + 26, X0 + 560, X0 + 850, X0 + 1080, X0 + 1280]
    for i, hd, anc in ((0, "HỌC KỲ", "lm"), (1, "PHẢI THU", "lm"), (2, "ĐÃ THU", "lm"), (3, "MIỄN GIẢM", "lm"), (4, "CÒN NỢ", "rm")):
        txt(d, cols[i] if i < 4 else X1 - 28, ty + 94, hd, font(F_SB, 13), MUTED, anchor=anc)
    row_line(d, X0, ty + 114, CW)
    rows = [
        ("Học kỳ 2 – Năm học 2026 – 2027", "HK2 2026–2027", "6.348.000 ₫", "0 ₫", "0 ₫", True),
        ("Học kỳ 2 – Năm học 2025 – 2026", "HK2 2025–2026", "16.900.000 ₫", "16.900.000 ₫", "0 ₫", False),
        ("Học kỳ 1 – Năm học 2025 – 2026", "HK1 2025–2026", "16.500.000 ₫", "16.500.000 ₫", "0 ₫", False),
        ("Học kỳ 2 – Năm học 2024 – 2025", "HK2 2024–2025", "16.800.000 ₫", "16.800.000 ₫", "0 ₫", False),
        ("Học kỳ 1 – Năm học 2024 – 2025", "HK1 2024–2025", "15.462.000 ₫", "15.462.000 ₫", "0 ₫", False),
    ]
    ry = ty + 118
    rh = 78
    for i, (name, sub, phai, thu, mien, debt) in enumerate(rows):
        if debt:
            rr(d, (X0 + 10, ry + 4, X1 - 10, ry + rh - 4), 16, fill=(42, 34, 30))
        txt(d, X0 + 26, ry + 18, name, font(F_SB, 21), TEXT)
        txt(d, X0 + 26, ry + 46, "Thu Học Phí", font(F_M, 15), MUTED)
        txt(d, cols[1], ry + 30, phai, font(F_M, 19), TEXT2, anchor="lm")
        txt(d, cols[2], ry + 30, thu, font(F_M, 19), TEXT2, anchor="lm")
        txt(d, cols[3], ry + 30, mien, font(F_M, 19), TEXT2, anchor="lm")
        if debt:
            chip(d, X1 - 178, ry + 16, "Còn nợ " + phai, WARN, WARN_BG, size=15)
        else:
            chip(d, X1 - 98, ry + 16, "0 ₫", OK, OK_BG, size=15)
        if i < len(rows) - 1:
            row_line(d, X0 + 16, ry + rh, CW - 32)
        ry += rh
    return img


def shot_eval():
    img, d = base_screen("Đánh giá", "Khảo sát giảng viên & Điểm rèn luyện", "Đánh giá")
    y = 118
    # tabs
    rr(d, (X0, y, X0 + 430, y + 54), 27, fill=CARD, outline=STROKE)
    rr(d, (X0 + 6, y + 5, X0 + 240, y + 49), 22, fill=SEC_CONT)
    draw_icon(d, "star", X0 + 36, y + 27, 9, ON_SEC, 2)
    txt(d, X0 + 56, y + 26, "Khảo sát giảng viên", font(F_SB, 18), ON_SEC, anchor="lm")
    draw_icon(d, "doc", X0 + 282, y + 27, 9, MUTED, 2)
    txt(d, X0 + 302, y + 26, "Điểm rèn luyện", font(F_M, 18), MUTED, anchor="lm")

    y2 = y + 54 + 22
    gap = 20
    sw = (CW - gap * 3) / 4
    stat_card(d, X0, y2, sw, 144, "Đợt khảo sát", "3", "NH_CVHT_02")
    stat_card(d, X0 + (sw + gap), y2, sw, 144, "Tổng môn / GV", "8", "Phiếu khảo sát cố vấn học tập")
    stat_card(d, X0 + (sw + gap) * 2, y2, sw, 144, "Đã làm", "5", "Đã nộp trên hệ thống", "ok")
    stat_card(d, X0 + (sw + gap) * 3, y2, sw, 144, "Chưa làm", "3", "Đang chọn 3 mục", "warn")

    cy = y2 + 144 + 22
    lw = 900
    rx = X0 + lw + 22
    rw = X1 - rx
    ch = 1000 - cy - 4
    content_bg(d, X0, cy, lw, ch)
    draw_icon(d, "star", X0 + 34, cy + 36, 11, LAV, 2)
    txt(d, X0 + 56, cy + 35, "Đợt khảo sát & môn / giảng viên", font(F_SB, 21), TEXT, anchor="lm")
    pill_button(d, X0 + lw - 126, cy + 16, "Tải lại", size=15, h=38, pad_x=16, icon="refresh")
    rr(d, (X0 + 24, cy + 74, X0 + lw - 24, cy + 122), 14, fill=CARD2, outline=STROKE2)
    txt(d, X0 + 42, cy + 98, "NH_CVHT_02 — Phiếu khảo sát lấy ý kiến người học về CVHT", font(F_M, 17), TEXT, anchor="lm")
    draw_icon(d, "chevD", X0 + lw - 46, cy + 98, 7, MUTED, 2)
    chip(d, X0 + 24, cy + 140, "Chọn tất cả", ON_SEC, SEC_CONT, size=15)
    txt(d, X0 + lw - 24, cy + 156, "3 mục khả dụng", font(F_M, 15), DIM, anchor="rm")
    items = [
        ("Học phần: Khoa học về thịt và công nghệ chế biến thịt", "Nguyễn Anh Trinh · CVHT", True),
        ("Học phần: Phân tích cảm quan thực phẩm", "Phạm Thị Dung · CVHT", True),
        ("Học phần: Quản lý chất lượng thực phẩm", "Lê Văn Cường · CVHT", True),
        ("Học phần: Vi sinh vật công nghiệp", "Trần Thị Bình · CVHT", False),
        ("Học phần: Tiếng Anh chuyên ngành CNTP", "Vũ Thu Hà · CVHT", False),
    ]
    ry = cy + 186
    rh = 76
    for i, (name, sub, sel) in enumerate(items):
        if sel:
            rr(d, (X0 + 20, ry + 4, X0 + 26, ry + rh - 6), 3, fill=LAV)
        if sel:
            rr(d, (X0 + 40, ry + 24, X0 + 62, ry + 46), 6, fill=LAV)
            draw_icon(d, "check", X0 + 51, ry + 35, 6, ON_LAV, 2)
        else:
            rr(d, (X0 + 40, ry + 24, X0 + 62, ry + 46), 6, outline=STROKE2, width=2)
        txt(d, X0 + 76, ry + 18, name, font(F_SB, 19), TEXT)
        txt(d, X0 + 76, ry + 46, sub, font(F_M, 15), MUTED)
        chip(d, X0 + lw - 100, ry + 20, "Chưa làm" if sel else "Đã làm", WARN if sel else OK, WARN_BG if sel else OK_BG, size=14)
        if i < len(items) - 1:
            row_line(d, X0 + 14, ry + rh, lw - 28)
        ry += rh

    content_bg(d, rx, cy, rw, ch)
    draw_icon(d, "edit", rx + 34, cy + 36, 11, LAV, 2)
    txt(d, rx + 56, cy + 35, "Cấu hình tự động điền", font(F_SB, 21), TEXT, anchor="lm")
    txt(d, rx + 28, cy + 92, "Mức đánh giá cho câu Likert", font(F_SB, 17), TEXT2)
    # segmented 1..5
    rr(d, (rx + 28, cy + 114, rx + 360, cy + 164), 25, fill=CARD2, outline=STROKE)
    for i in range(5):
        cx = rx + 28 + 6 + 32 + i * 64
        if i == 4:
            d.ellipse((cx - 22, cy + 121, cx + 22, cy + 165 - 8), fill=LAV)
        txt(d, cx, cy + 138, str(i + 1), font(F_SB if i == 4 else F_M, 18), ON_LAV if i == 4 else TEXT2, anchor="mm")
    txt(d, rx + 28, cy + 180, "Rất đồng ý / Tốt nhất", font(F_M, 15), MUTED)
    # checkboxes
    for i, (lab, on) in enumerate((("Ngẫu nhiên 4 – 5 điểm cho tự nhiên", False), ("Bỏ qua môn đã làm, chỉ gửi môn còn thiếu", True))):
        yy = cy + 222 + i * 42
        rr(d, (rx + 28, yy, rx + 50, yy + 22), 5, fill=LAV if on else CARD2, outline=None if on else STROKE2, width=2 if not on else 1)
        if on:
            draw_icon(d, "check", rx + 39, yy + 11, 6, ON_LAV, 2)
        txt(d, rx + 62, yy + 11, lab, font(F_M, 16), TEXT2, anchor="lm")
    # textarea
    txt(d, rx + 28, cy + 318, "Góp ý cho giảng viên (câu tự luận)", font(F_SB, 17), TEXT2)
    rr(d, (rx + 28, cy + 346, rx + rw - 28, cy + 432), 14, fill=CARD2, outline=STROKE2)
    txt(d, rx + 46, cy + 366, "Để trống nếu không góp ý", font(F_M, 16), DIM)
    pill_button(d, rx + 28, cy + 456, "Gửi 3 khảo sát", primary=True, size=19, h=50)
    pill_button(d, rx + 232, cy + 456, "Xem trước", size=19, h=50)
    # progress bar
    txt(d, rx + 28, cy + 534, "Tiến độ đợt khảo sát", font(F_SB, 17), TEXT2)
    rr(d, (rx + 28, cy + 566, rx + rw - 28, cy + 576), 5, fill=CARD3)
    rr(d, (rx + 28, cy + 566, rx + 28 + (rw - 56) * 0.625, cy + 576), 5, fill=LAV)
    txt(d, rx + 28, cy + 590, "5 / 8 môn đã hoàn tất", font(F_M, 15), MUTED)
    return img


def shot_services():
    img, d = base_screen("Dịch vụ sinh viên", "NLS Online · việc làm · đồ thất lạc · GPLX", "Dịch vụ")
    y = 122
    rr(d, (X0, y, X1, y + 78), 22, fill=WARN_BG)
    draw_icon(d, "life", X0 + 34, y + 39, 12, WARN, 2)
    txt(d, X0 + 60, y + 28, "NLS Online", font(F_SB, 19), WARN, anchor="lm")
    txt(d, X0 + 60, y + 52, "Cổng dịch vụ một cửa — đăng nhập Google, mở ngay trong app và giữ phiên.", font(F_M, 16), WARN, anchor="lm")
    pill_button(d, X1 - 220, y + 17, "Mở NLS Online", size=16, h=44, pad_x=18)

    tiles = [
        ("Nhà trọ", "Giá, phòng trống, SĐT, chi tiết", "pin", "NLS", LAV_CONT, LAV_SOFT, "24 tin đang mở"),
        ("Giấy xác nhận", "Xác nhận SV, vay vốn, hoãn NVQS", "doc", "NLS", LAV_CONT, LAV_SOFT, "4 biểu mẫu"),
        ("Cập nhật thông tin", "Họ tên, CCCD, hộ khẩu, liên hệ", "user", "NLS", LAV_CONT, LAV_SOFT, "Hồ sơ cá nhân"),
        ("Lịch sử đăng ký", "Phiếu đã nộp, mã biên nhận", "clock", "NLS", LAV_CONT, LAV_SOFT, "Tra cứu theo học kỳ"),
        ("Việc làm", "Thực tập, part-time, tuyển dụng", "briefcase", "Công khai", OK_BG, OK, "171 tin tuyển dụng"),
        ("Đồ thất lạc", "CCCD, thẻ SV, ví, chìa khóa đang giữ", "search", "Công khai", OK_BG, OK, "51 vật đang giữ"),
        ("Thi GPLX 2 bánh", "Thông báo đợt thi, hồ sơ, lịch sát hạch", "exam", "Công khai", OK_BG, OK, "Đợt thi mới nhất"),
        ("Định hướng nghề nghiệp", "Trắc nghiệm, tư vấn chọn ngành", "spark", "Ngoài", SEC_CONT, ON_SEC, "Đánh giá năng lực"),
    ]
    gy = y + 78 + 26
    gap = 22
    tw_ = (CW - gap * 3) / 4
    th_ = 266
    for i, (title, desc, icon, kind, kbg, kfg, meta) in enumerate(tiles):
        col = i % 4
        row = i // 4
        tx = X0 + col * (tw_ + gap)
        ty = gy + row * (th_ + gap)
        content_bg(d, tx, ty, tw_, th_, r=24, fill=CARD, outline=STROKE)
        # icon tile
        rr(d, (tx + 24, ty + 24, tx + 92, ty + 92), 22, fill=SEC_CONT if i % 2 == 0 else (LAV_CONT if i < 4 else PINK_CONT))
        ic_col = ON_SEC if i % 2 == 0 else (LAV_SOFT if i < 4 else ON_PINK)
        draw_icon(d, icon, tx + 58, ty + 58, 16, ic_col, 3)
        cw_ = int(tw(kind, font(F_SB, 15))) + 26
        chip(d, tx + tw_ - cw_ - 20, ty + 34, kind, kfg, kbg, size=15)
        txt(d, tx + 24, ty + 116, title, font(F_SB, 23), TEXT)
        # wrap desc 2 dòng
        f = font(F_M, 17)
        words = desc.split()
        lines, cur = [], ""
        for w_ in words:
            if tw(cur + " " + w_, f) > tw_ - 48 and cur:
                lines.append(cur)
                cur = w_
            else:
                cur = (cur + " " + w_).strip()
        if cur:
            lines.append(cur)
        for li, line in enumerate(lines[:2]):
            txt(d, tx + 24, ty + 152 + li * 25, line, f, MUTED)
        txt(d, tx + 24, ty + th_ - 46, meta, font(F_SB, 15), LAV if i < 4 else (OK if i < 7 else PINK))
        draw_icon(d, "arrowR", tx + tw_ - 36, ty + th_ - 34, 8, LAV, 2)
    # quick open strip
    qy = gy + 2 * th_ + gap + 22
    content_bg(d, X0, qy, CW, 164)
    txt(d, X0 + 28, qy + 18, "Mở nhanh", font(F_SB, 20), TEXT)
    txt(d, X0 + 146, qy + 22, "· gõ để tìm trong tất cả dịch vụ", font(F_M, 16), DIM)
    rr(d, (X0 + 24, qy + 52, X1 - 24, qy + 108), 16, fill=CARD2, outline=STROKE2)
    draw_icon(d, "search", X0 + 52, qy + 80, 9, MUTED, 2)
    txt(d, X0 + 74, qy + 79, "Tìm dịch vụ, thủ tục, biểu mẫu…", font(F_M, 18), DIM, anchor="lm")
    xs = X0 + 24
    for lab in ("Nhà trọ gần trường", "Đồ thất lạc", "Việc làm part-time", "Hồ sơ thi GPLX"):
        cw_ = chip(d, xs, qy + 116, lab, TEXT2, CARD3, size=14)[0]
        xs += cw_ + 10
    # footer note
    txt(d, X0, 1000 - 8, "Nguồn: nlsonline.hcmuaf.edu.vn · vieclam.hcmuaf.edu.vn · nls.hcmuaf.edu.vn", font(F_M, 14), DIM)
    return img


def shot_drl():
    img, d = base_screen("Đánh giá", "Khảo sát giảng viên & Điểm rèn luyện", "Đánh giá")
    y = 118
    rr(d, (X0, y, X0 + 430, y + 54), 27, fill=CARD, outline=STROKE)
    draw_icon(d, "star", X0 + 36, y + 27, 9, MUTED, 2)
    txt(d, X0 + 56, y + 26, "Khảo sát giảng viên", font(F_M, 18), MUTED, anchor="lm")
    rr(d, (X0 + 240, y + 5, X0 + 424, y + 49), 22, fill=SEC_CONT)
    draw_icon(d, "doc", X0 + 270, y + 27, 9, ON_SEC, 2)
    txt(d, X0 + 290, y + 26, "Điểm rèn luyện", font(F_SB, 18), ON_SEC, anchor="lm")

    y2 = y + 54 + 20
    rr(d, (X0, y2, X1, y2 + 58), 20, fill=INFO_BG)
    draw_icon(d, "info" if False else "life", X0 + 30, y2 + 29, 10, INFO, 2)
    txt(d, X0 + 54, y2 + 29, "Đăng nhập riêng tại dgrl.hcmuaf.edu.vn · phiên được giữ trong app · mọi thao tác ghi đều có xác nhận", font(F_M, 17), INFO, anchor="lm")
    chip(d, X1 - 172, y2 + 13, "Đã đăng nhập", OK, OK_BG, size=15)

    y3 = y2 + 58 + 20
    gap = 20
    sw = (CW - gap * 3) / 4
    stat_card(d, X0, y3, sw, 132, "Lớp học phần", "1", "DH23DEMO · 12 sinh viên")
    stat_card(d, X0 + (sw + gap), y3, sw, 132, "Điểm hiện tại", "8.5", "Thang 10 · HK hiện tại")
    stat_card(d, X0 + (sw + gap) * 2, y3, sw, 132, "Đã ghi", "8", "Trong đợt chạy này", "ok")
    stat_card(d, X0 + (sw + gap) * 3, y3, sw, 132, "Còn lại", "4", "Đang xếp hàng", "warn")

    cy = y3 + 132 + 20
    ch = 1000 - cy - 4
    lw = 940
    rx = X0 + lw + 22
    rw = X1 - rx
    content_bg(d, X0, cy, lw, ch)
    draw_icon(d, "edit", X0 + 34, cy + 36, 11, LAV, 2)
    txt(d, X0 + 56, cy + 35, "Nhập điểm rèn luyện hàng loạt", font(F_SB, 21), TEXT, anchor="lm")
    # controls
    rr(d, (X0 + 24, cy + 74, X0 + 380, cy + 122), 14, fill=CARD2, outline=STROKE2)
    txt(d, X0 + 42, cy + 97, "Lớp: DH23DEMO — Lớp 1", font(F_M, 17), TEXT, anchor="lm")
    draw_icon(d, "chevD", X0 + 356, cy + 98, 7, MUTED, 2)
    # distribution segmented
    rr(d, (X0 + 400, cy + 74, X0 + 720, cy + 122), 24, fill=CARD2, outline=STROKE)
    for i, lab in enumerate(("7 – 8", "8 – 9", "9 – 10")):
        cx = X0 + 452 + i * 106
        if i == 1:
            rr(d, (X0 + 506, cy + 79, X0 + 614, cy + 117), 19, fill=SEC_CONT)
            txt(d, cx, cy + 97, lab, font(F_SB, 16), ON_SEC, anchor="mm")
        else:
            txt(d, cx, cy + 97, lab, font(F_M, 16), MUTED, anchor="mm")
    pill_button(d, X0 + lw - 120, cy + 74, "Chạy", primary=True, size=16, h=46, pad_x=28)

    cols = [X0 + 26, X0 + 330, X0 + 588, X0 + 702, X0 + 810]
    hy = cy + 142
    for i, hd in enumerate(("MSSV", "HỌ TÊN", "HIỆN TẠI", "MỚI", "TRẠNG THÁI")):
        txt(d, cols[i], hy, hd, font(F_SB, 13), MUTED)
    row_line(d, X0 + 14, hy + 22, lw - 28)
    rows = [
        ("23000001", "Nguyễn Văn An", "8.5", "9.0", "xong"),
        ("23000002", "Trần Thị Bình", "8.0", "8.5", "xong"),
        ("23000003", "Lê Minh Cường", "8.5", "8.5", "xong"),
        ("23000004", "Phạm Thu Dung", "9.0", "9.5", "xong"),
        ("23000005", "Hoàng Gia Huy", "8.0", "8.5", "cho"),
    ]
    ry = hy + 28
    rh = 66
    for i, (mssv, name, cur, new, st) in enumerate(rows):
        txt(d, cols[0], ry + 22, mssv, font(F_M, 18), TEXT2, anchor="lm")
        txt(d, cols[1], ry + 22, name, font(F_SB, 19), TEXT, anchor="lm")
        txt(d, cols[2], ry + 22, cur, font(F_M, 18), MUTED, anchor="lm")
        txt(d, cols[3], ry + 22, new, font(F_B, 19), OK if st == "xong" else LAV, anchor="lm")
        if st == "xong":
            chip(d, cols[4], ry + 8, "Đã ghi", OK, OK_BG, size=14)
        else:
            chip(d, cols[4], ry + 8, "Đang chờ", WARN, WARN_BG, size=14)
        if i < len(rows) - 1:
            row_line(d, X0 + 14, ry + rh, lw - 28)
        ry += rh
    txt(d, X0 + 24, cy + ch - 32, "Còn 4 sinh viên · xếp hàng lần lượt, nghỉ 1,5–2 giây giữa các lần ghi", font(F_M, 15), DIM)

    content_bg(d, rx, cy, rw, ch)
    draw_icon(d, "list", rx + 34, cy + 36, 11, LAV, 2)
    txt(d, rx + 56, cy + 35, "Nhật ký chạy", font(F_SB, 21), TEXT, anchor="lm")
    chip(d, X1 - 120, cy + 20, "8 / 12", TEXT2, CARD3, size=15)
    logs = [
        ("09:41:02", "23000001 · 8.5 › 9.0", "Đã lưu", OK),
        ("09:41:05", "23000002 · 8.0 › 8.5", "Đã lưu", OK),
        ("09:41:08", "23000003 · 8.5 › 8.5", "Đã lưu", OK),
        ("09:41:11", "23000004 · 9.0 › 9.5", "Đã lưu", OK),
        ("09:41:14", "23000005 · 8.0 › 8.5", "Đang ghi…", LAV),
    ]
    ly = cy + 82
    for i, (tm, line, st, col) in enumerate(logs):
        txt(d, rx + 26, ly, tm, font(F_M, 15), DIM)
        txt(d, rx + 108, ly, line, font(F_M, 17), TEXT2)
        txt(d, rx + rw - 26, ly, st, font(F_SB, 15), col, anchor="ra")
        ly += 42
    # progress
    py = cy + ch - 116
    txt(d, rx + 26, py, "Tiến độ đợt chạy", font(F_SB, 16), TEXT2)
    rr(d, (rx + 26, py + 32, rx + rw - 26, py + 42), 5, fill=CARD3)
    rr(d, (rx + 26, py + 32, rx + 26 + (rw - 52) * (8 / 12), py + 42), 5, fill=LAV)
    txt(d, rx + 26, py + 56, "Tạm dừng bất cứ lúc nào · không ghi đè điểm đã đạt", font(F_M, 15), DIM)
    return img


SHOTS = {
    "home": shot_home,
    "tkb": shot_tkb,
    "grades": shot_grades,
    "exams": shot_exams,
    "dkmh": shot_dkmh,
    "hocvu": shot_hocvu,
    "eval": shot_eval,
    "drl": shot_drl,
    "services": shot_services,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, builder in SHOTS.items():
        img = builder()
        path = os.path.join(OUT, f"{name}.png")
        img.convert("RGB").save(path)
        print("shot", path)


if __name__ == "__main__":
    main()
