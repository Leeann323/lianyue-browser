#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fetch-resources.py — 按清单里真正用到的 $redirect= 目标，裁一份最小 resources.json

为什么要有这个脚本：
  引擎（@ghostery/adblocker）遇到 `$redirect=noopjs` 这类规则时，需要「把请求重定向到
  一段本地资源」——资源从哪来？uBO 官方 resources.json（74 个资源、约 200 KB）。
  我们的 21 张表里只用到 15 个名字，整包吃进去纯属浪费，所以这里按需裁剪：
  扫 lists/*.txt 找 `$redirect=<name>`，只把用到的那些从上游捞下来写进 build/resources.json。

用法：
  python scripts/fetch-resources.py            # 抓 -> build/resources.json
  python scripts/fetch-resources.py --check    # 只比对（退出码 0 无变化 / 3 有变化 / 2 失败）
"""
from __future__ import annotations

import argparse
import glob
import hashlib
import io
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LISTS = os.path.join(ROOT, "lists")
OUT = os.path.join(ROOT, "build", "resources.json")
# raw.githubusercontent.com 在国内多数线路连不上（WinError 10053），所以按镜像顺序试
UPSTREAM_MIRRORS = [
    "https://cdn.jsdelivr.net/gh/ghostery/adblocker@master/packages/adblocker/assets/ublock-origin/resources.json",
    "https://fastly.jsdelivr.net/gh/ghostery/adblocker@master/packages/adblocker/assets/ublock-origin/resources.json",
    "https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json",
]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) lianyue-resources"

REDIRECT = re.compile(r"\$redirect(?:-rule)?=([A-Za-z0-9_.\-]+)")
# uBO 允许 `$redirect=name:5` 这种自带优先级的写法，比较时把 `:N` 去掉
PRIORITY = re.compile(r":\d+$")

sys.stdout.reconfigure(encoding="utf-8")


def needed_names() -> list[str]:
    names = set()
    for p in sorted(glob.glob(os.path.join(LISTS, "*.txt"))):
        if os.path.basename(p) in ("tracker-domains.txt",):
            continue
        for ln in io.open(p, encoding="utf-8", errors="replace"):
            ln = ln.strip()
            if not ln or ln.startswith("!") or ln.startswith("["):
                continue
            m = REDIRECT.search(ln)
            if m:
                names.add(PRIORITY.sub("", m.group(1)))
    return sorted(names)


def fetch_any(urls: list[str], tries: int = 2) -> str:
    last = None
    for url in urls:
        for i in range(1, tries + 1):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=90) as r:
                    return r.read().decode("utf-8", "replace")
            except Exception as e:  # noqa: BLE001
                last = e
                print("  %s 第 %d 次失败：%s" % (url.split("/")[2], i, str(e)[:70]), flush=True)
    raise RuntimeError(str(last))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    want = needed_names()
    print("清单里的 $redirect= 目标：%d 个" % len(want))
    try:
        raw = fetch_any(UPSTREAM_MIRRORS)
    except Exception as e:  # noqa: BLE001
        print("抓不下来：%s" % e)
        return 2
    dist = json.loads(raw)
    redirects = {r["name"]: r for r in dist.get("redirects", [])}
    # 别名也要能查
    alias = {}
    for r in dist.get("redirects", []):
        for a in r.get("aliases", []):
            alias[a] = r["name"]

    picked, missing, seen = [], [], set()
    for name in want:
        real = name if name in redirects else alias.get(name)
        if not real:
            missing.append(name)
            continue
        if real in seen:          # noopframe / nooptext 这类别名会指到同一份资源
            continue
        seen.add(real)
        picked.append(redirects[real])

    body = json.dumps({"scriptlets": [], "redirects": picked},
                      ensure_ascii=False, separators=(",", ":"))
    size = len(body.encode("utf-8"))
    print("命中 %d / %d 个（%d 字节）；缺 %s" % (len(picked), len(want), size,
                                             "、".join(missing) if missing else "无"))
    for r in picked:
        print("  %-30s %-24s %6d 字节" % (r["name"], r["contentType"], len(r["body"])))

    old = io.open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else ""
    if old == body:
        print("resources.json 无变化")
        return 0
    if args.check:
        print("resources.json 需要更新（%d -> %d 字节）" % (len(old.encode("utf-8")), size))
        return 3
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with io.open(OUT + ".tmp", "w", encoding="utf-8", newline="\n") as f:
        f.write(body)
    os.replace(OUT + ".tmp", OUT)
    print("已写入 %s（checksum %s）" % (OUT, hashlib.sha256(body.encode()).hexdigest()[:16]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
