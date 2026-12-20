#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 extension/<名字>/ 打成 build/xpi/<扩展ID>.xpi（新标签页 + AI 两个目前没有打包脚本）。

莲阅拦截有自己的构建流程（esbuild + engine.bin），由 scripts/build-adblock-ext.mjs 负责，这里跳过它。

用法：
  python scripts/build-extensions.py            # 全部打
  python scripts/build-extensions.py ai tabs    # 只打某几个
"""
from __future__ import annotations

import io
import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, "extension")
OUT = os.path.join(ROOT, "build", "xpi")
SKIP = {"adblock"}          # 有独立构建脚本


def package(name: str) -> str:
    src = os.path.join(EXT, name)
    mf_path = os.path.join(src, "manifest.json")
    if not os.path.exists(mf_path):
        raise SystemExit("缺 manifest.json：%s" % mf_path)
    mf = json.loads(io.open(mf_path, encoding="utf-8-sig").read())
    eid = (mf.get("browser_specific_settings", {}).get("gecko", {}) or {}).get("id")
    if not eid:
        raise SystemExit("%s 的 manifest 里没有 gecko.id" % name)
    os.makedirs(OUT, exist_ok=True)
    dst = os.path.join(OUT, eid + ".xpi")
    n = 0
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for base, _dirs, files in os.walk(src):
            for f in files:
                full = os.path.join(base, f)
                rel = os.path.relpath(full, src).replace("\\", "/")
                z.write(full, rel)
                n += 1
    print("  %-28s %-34s %6.1f KB  %d 文件" % (name, os.path.basename(dst), os.path.getsize(dst) / 1024, n))
    return dst


def main() -> int:
    names = sys.argv[1:] or [
        d for d in sorted(os.listdir(EXT))
        if os.path.isdir(os.path.join(EXT, d)) and d not in SKIP
    ]
    print("打包扩展 →", OUT)
    for n in names:
        package(n)
    return 0


if __name__ == "__main__":
    sys.exit(main())
