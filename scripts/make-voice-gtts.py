#!/usr/bin/env python3
"""
Voiceover dự phòng bằng gTTS (Google Translate vi-VN) khi Edge TTS bị chặn/rate limit.
- Cắt khoảng lặng đầu/cuối từng vế, tăng tốc bằng atempo, thêm EQ + nén nhẹ cho giọng rõ.
- Ước lượng mốc từng từ theo số âm tiết (vowel groups) trong từng vế câu.

Cần: pip install gTTS numpy; ffmpeg có libmp3lame.
Chạy: /tmp/tts/bin/python scripts/make-voice-gtts.py [out_dir] [tempo]
Mặc định: docs/promo/voice  tempo=1.25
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

from promo_lines import LINES

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "docs", "promo", "voice")
TEMPO = float(sys.argv[2]) if len(sys.argv) > 2 else 1.25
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


def split_clauses(text):
    parts = [p.strip() for p in re.split(r"(?<=[.?!;:])\s+|(?<=—)\s+", text) if p.strip()]
    merged = []
    for c in parts:
        if merged and len(merged[-1]) < 22 and len(c) < 22:
            merged[-1] = merged[-1] + " " + c
        else:
            merged.append(c)
    return merged


def syllables(tok):
    s = unicodedata.normalize("NFD", tok.lower().replace("đ", "d"))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    n = len(re.findall(r"[aeiouy]+", s))
    if any(ch.isdigit() for ch in tok):
        n += 1
    return float(max(1, min(4, n)))


timing = {"voice": "gtts-vi", "tempo": TEMPO, "lines": {}}
total_out = 0.0
for key, text in LINES:
    chunks, words, off = [], [], 0.0
    clauses = split_clauses(text)
    for ci, c in enumerate(clauses):
        tmp_mp3 = os.path.join(TMP, f"{key}_{ci}.mp3")
        gTTS(c, lang="vi").save(tmp_mp3)
        a = trim(decode(tmp_mp3))
        dur = len(a) / SR
        toks = [t for t in c.split() if re.search(r"\w", t)]
        wts = [syllables(t) for t in toks]
        tot = sum(wts)
        cur = off
        for t, wt in zip(toks, wts):
            d = dur * wt / tot
            words.append({"text": t, "offset": round(cur / TEMPO, 4), "duration": round(d / TEMPO, 4)})
            cur += d
        off += dur
        chunks.append(a)
        if ci < len(clauses) - 1:
            gap = int(0.11 * SR)
            chunks.append(np.zeros(gap, np.float32))
            off += 0.11
    full = np.concatenate(chunks)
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
    timing["lines"][key] = {"text": text, "words": words}
    print(f"{key:9s} raw={len(full)/SR:5.2f}s out={d_out:5.2f}s words={len(words)}", flush=True)
with open(os.path.join(OUT, "timing.json"), "w", encoding="utf-8") as f:
    json.dump(timing, f, ensure_ascii=False, indent=1)
print(f"total voice={total_out:.2f}s -> {OUT}")
