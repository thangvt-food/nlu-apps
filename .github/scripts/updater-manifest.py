#!/usr/bin/env python3
"""Gom bundle + chữ ký .sig thành `latest.json` cho Tauri updater.

Tauri chỉ tự cài được trên các định dạng có trong bảng TARGETS; định dạng khác
(bên pacman chẳng hạn) vẫn phải tải tay từ trang phát hành.
"""

import argparse
import datetime
import json
import os
import sys
import urllib.parse

TARGETS = {
    "linux-x86_64": lambda f: f.endswith(".AppImage"),
    "windows-x86_64": lambda f: f.endswith(".msi"),
    "darwin-aarch64": lambda f: f.endswith(".app.tar.gz") and "aarch64" in f,
    "darwin-x86_64": lambda f: f.endswith(".app.tar.gz") and "x64" in f,
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, help="Thư mục chứa bundle và *.sig")
    ap.add_argument("--config", required=True, help="Đường dẫn tauri.conf.json")
    ap.add_argument("--tag", required=True)
    ap.add_argument("--repo", required=True, help="owner/name")
    ap.add_argument("--notes", default="")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    with open(args.config, encoding="utf-8") as handle:
        version = json.load(handle)["version"]

    files = [f for f in sorted(os.listdir(args.dir)) if "linuxdeploy" not in f]
    platforms = {}
    for platform, matches in TARGETS.items():
        name = next((f for f in files if matches(f)), None)
        if not name:
            print(f"::notice::không có bundle cho {platform}", file=sys.stderr)
            continue
        signature = f"{name}.sig"
        if signature not in files:
            print(f"::error file={name}::thiếu chữ ký {signature} — build chưa có TAURI_SIGNING_PRIVATE_KEY?", file=sys.stderr)
            return 1
        with open(os.path.join(args.dir, signature), encoding="utf-8") as handle:
            platforms[platform] = {
                "signature": handle.read().strip(),
                "url": "https://github.com/{}/releases/download/{}/{}".format(
                    args.repo, args.tag, urllib.parse.quote(name)
                ),
            }

    if not platforms:
        print("::error::không có bundle nào cập nhật được", file=sys.stderr)
        return 1

    manifest = {
        "version": version,
        "notes": args.notes or f"NLU Hub {version}",
        "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print("latest.json:", ", ".join(sorted(platforms)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
