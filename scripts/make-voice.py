#!/usr/bin/env python3
"""
Sinh voiceover tiếng Việt cho video promo NLU Hub (Edge TTS) kèm mốc từng từ.
Cần: edge-tts (ví dụ: /tmp/tts/bin/python scripts/make-voice.py).

Đầu ra: docs/promo/voice/<key>.mp3 + docs/promo/voice/timing.json
"""
import asyncio
import json
import os
import sys

try:
    import edge_tts
except ImportError:
    sys.exit("Thiếu edge-tts: pip install edge-tts (hoặc dùng /tmp/tts/bin/python)")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "promo", "voice")

VOICE = "vi-VN-HoaiMyNeural"
RATE = "+14%"
PITCH = "+0Hz"

# key: lời thoại từng cảnh (giữ đúng thứ tự video)
from promo_lines import LINES, plain


async def synth(key, text):
    comm = edge_tts.Communicate(
        text, VOICE, rate=RATE, pitch=PITCH, boundary="WordBoundary",
        connect_timeout=6, receive_timeout=18, max_retries=0,
    )
    audio = bytearray()
    words = []
    async for chunk in comm.stream():
        t = chunk.get("type")
        if t == "audio":
            audio.extend(chunk["data"])
        elif t == "WordBoundary":
            words.append({
                "text": chunk["text"],
                "offset": round(chunk["offset"] / 1e7, 4),
                "duration": round(chunk["duration"] / 1e7, 4),
            })
    if not audio or not words:
        raise RuntimeError("no audio/words returned")
    path = os.path.join(OUT, f"{key}.mp3")
    with open(path, "wb") as f:
        f.write(audio)
    print(f"{key:9s} {len(audio)/1024:6.1f} KB  words={len(words)}", flush=True)
    return {"text": text, "words": words}


async def main():
    os.makedirs(OUT, exist_ok=True)
    tpath = os.path.join(OUT, "timing.json")
    timing = {"voice": VOICE, "rate": RATE, "lines": {}}
    if os.path.exists(tpath):
        try:
            timing = json.load(open(tpath, encoding="utf-8"))
        except Exception:
            pass
    if timing.get("voice") != VOICE:
        timing = {"voice": VOICE, "rate": RATE, "lines": {}}
    only = set(sys.argv[1:])
    for key, raw_text in LINES:
        text = plain(raw_text)
        mp3 = os.path.join(OUT, f"{key}.mp3")
        if only and key not in only:
            continue
        if not only and key in timing.get("lines", {}) and timing["lines"][key].get("words") and os.path.exists(mp3):
            continue
        for attempt in range(1, 16):
            try:
                timing["lines"][key] = await synth(key, text)
                with open(tpath, "w", encoding="utf-8") as f:
                    json.dump(timing, f, ensure_ascii=False, indent=1)
                await asyncio.sleep(5.0)
                break
            except Exception as e:
                wait = min(60, 6.0 * attempt)
                print(f"  ! {key} retry {attempt} sau {wait:.0f}s: {type(e).__name__}", flush=True)
                await asyncio.sleep(wait)
        else:
            raise SystemExit(f"TTS thất bại cho {key}")
    # đảm bảo đủ mọi dòng
    missing = [k for k, _ in LINES if k not in timing.get("lines", {})]
    if missing:
        print("còn thiếu:", missing)
    else:
        with open(tpath, "w", encoding="utf-8") as f:
            json.dump(timing, f, ensure_ascii=False, indent=1)
        print("timing ->", tpath)


if __name__ == "__main__":
    asyncio.run(main())
