#!/usr/bin/env python3
"""
Voiceover song ngữ dự phòng bằng gTTS khi Edge TTS bị chặn/rate limit.
- Đoạn tiếng Việt đọc bằng gTTS lang=vi; tên riêng/công nghệ trong [en]...[/en] đọc
  bằng gTTS lang=en (để không bị đọc theo quy tắc tiếng Việt).
- Cắt khoảng lặng, cân RMS giữa các đoạn, tăng tốc bằng atempo, thêm EQ + nén nhẹ.
- Ước lượng mốc từng từ theo số âm tiết/chữ cái trong từng đoạn.

Cần: pip install gTTS numpy; ffmpeg có libmp3lame.
Chạy: /tmp/tts/bin/python scripts/make-voice-gtts.py [out_dir] [tempo]
Mặc định: docs/promo/voice  tempo=1.22
"""
import json
import os
import re
import subprocess
import sys
import unicodedata
import wave

import numpy as np
from gtts import gTTS

from promo_lines import LINES, plain, split_lang

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "docs", "promo", "voice")
TEMPO = float(sys.argv[2]) if len(sys.argv) > 2 else 1.22
SR = 48000
TMP = "/tmp/promo-gtts-clauses"
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)


def decode(path):
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"])
    return np.frombuffer(raw, "<f4").astype(np.float32).copy()


def trim(a, th=0.008, margin=0.022):
    idx = np.where(np.abs(a) > th)[0]
    if len(idx) == 0:
        return a
    return a[max(0, idx[0] - int(margin * SR)): min(len(a), idx[-1] + int(margin * SR))]


def split_vi_clauses(text):
    parts = [p.strip() for p in re.split(r"(?<=[.?!;:])\s+|(?<=—)\s+", text) if p.strip()]
    merged = []
    for c in parts:
        if merged and len(merged[-1]) < 22 and len(c) < 22:
            merged[-1] = merged[-1] + " " + c
        else:
            merged.append(c)
    return merged


def syllables(tok):
    raw = tok.strip()
    letters = re.sub(r"[^A-Za-zÀ-ỹ]", "", raw)
    if raw.isupper() and letters.isalpha() and 2 <= len(letters) <= 4:
        return float(len(letters))
    s = unicodedata.normalize("NFD", raw.lower().replace("đ", "d"))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    n = len(re.findall(r"[aeiouy]+", s))
    if any(ch.isdigit() for ch in raw):
        n += 1
    return float(max(1, min(4, n)))


def synth_chunk(lang, text, tag):
    path = os.path.join(TMP, f"{tag}.mp3")
    gTTS(text, lang=lang, tld="com").save(path)
    a = trim(decode(path))
    active = a[np.abs(a) > 0.01]
    if len(active) > 0:
        rms = float(np.sqrt(np.mean(active ** 2)))
        if rms > 0.005:
            a = a * float(np.clip(0.085 / rms, 0.65, 1.7))
    peak = float(np.max(np.abs(a))) or 1.0
    if peak > 0.98:
        a = a * (0.98 / peak)
    return a


def trailing_gap(txt):
    t = txt.rstrip()
    if t.endswith((".", "?", "!", "…")):
        return 0.15
    if t.endswith((",", ";", ":", "—")):
        return 0.09
    return 0.04


timing = {"voice": "gtts-vi-en", "tempo": TEMPO, "lines": {}}
total_out = 0.0
for key, marked in LINES:
    pieces = []
    for lang, part in split_lang(marked):
        if lang == "vi":
            for c in split_vi_clauses(part):
                pieces.append(("vi", c))
        else:
            pieces.append(("en", part))

    chunks, words = [], []
    cursor, gap = 0.0, 0.0
    n_en = 0
    first = True
    for pi, (lang, txt) in enumerate(pieces):
        if not re.search(r"\w", txt):
            gap = max(gap, trailing_gap(txt))
            continue
        if not first:
            silence = np.zeros(int(round(gap * SR)), np.float32)
            if len(silence):
                chunks.append(silence)
            cursor += gap
        a = synth_chunk(lang, txt, f"{key}_{pi}_{lang}")
        if lang == "en":
            n_en += 1
        dur = len(a) / SR
        toks = [t for t in txt.split() if re.search(r"\w", t)]
        wts = []
        for t in toks:
            w = syllables(t) * (1.15 if lang == "en" else 1.0)
            if t.endswith((",", ";", ":")):
                w += 0.8
            elif t.endswith((".", "?", "!", "…")):
                w += 1.0
            wts.append(w)
        tot = sum(wts)
        cur = cursor
        for t, wt in zip(toks, wts):
            d = dur * wt / tot
            words.append({"text": t, "offset": round(cur / TEMPO, 4), "duration": round(d / TEMPO, 4)})
            cur += d
        chunks.append(a)
        cursor += dur
        gap = trailing_gap(txt)
        first = False
    full = np.concatenate(chunks) if chunks else np.zeros(int(0.5 * SR), np.float32)
    raw_wav = os.path.join(TMP, f"{key}_raw.wav")
    with wave.open(raw_wav, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((np.clip(full, -1, 1) * 32767).astype("<i2").tobytes())
    out_mp3 = os.path.join(OUT, f"{key}.mp3")
    af = (
        f"atempo={TEMPO},highpass=f=85,"
        "equalizer=f=280:t=q:w=1.0:g=-1.2,"
        "equalizer=f=3100:t=q:w=1.1:g=2.6,"
        "acompressor=threshold=-20dB:ratio=2.4:attack=6:release=140:makeup=1.4"
    )
    subprocess.check_call(["ffmpeg", "-y", "-v", "error", "-i", raw_wav, "-af", af,
                           "-c:a", "libmp3lame", "-b:a", "160k", out_mp3])
    d_out = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out_mp3]).decode())
    total_out += d_out
    timing["lines"][key] = {"text": plain(marked), "words": words}
    print(f"{key:9s} raw={len(full)/SR:5.2f}s out={d_out:5.2f}s words={len(words)} en_chunks={n_en}", flush=True)
with open(os.path.join(OUT, "timing.json"), "w", encoding="utf-8") as f:
    json.dump(timing, f, ensure_ascii=False, indent=1)
print(f"total voice={total_out:.2f}s -> {OUT}")
