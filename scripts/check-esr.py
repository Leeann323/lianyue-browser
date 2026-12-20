#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""check-esr.py — 有没有新的 ESR 小版本？（月度例行检查的第一步）

对比「Mozilla 当前 ESR」与「我们包里写着的上游内核版本」，三种结果：
  0  已是最新（不用动）
  3  有新版本（CI 里据此决定要不要构建草稿）
  2  查询失败（网络/接口问题，不算「不需要更新」）

上游版本取自 product-details.mozilla.org 的 `FIREFOX_ESR`；
本地版本取自包里的 `build-info.json.upstreamVersion`，或 `--current`，或 `.cache/esr/source.json`。

用法：
  python scripts/check-esr.py --package "D:\\English_Road\\LianYue-0.1beta-win64"
  python scripts/check-esr.py --current 153.9.0
  python scripts/check-esr.py --json out.json
"""
from __future__ import annotations

import argparse
import io
import json
import os
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRODUCT_DETAILS = "https://product-details.mozilla.org/1.0/firefox_versions.json"


def norm(v: str) -> str:
    v = (v or "").strip()
    return v[:-3] if v.endswith("esr") else v


def remote() -> dict:
    last = None
    for _ in range(3):
        try:
            with urllib.request.urlopen(PRODUCT_DETAILS, timeout=30) as r:
                data = json.load(r)
            return {
                "esr": norm(data.get("FIREFOX_ESR", "")),
                "esr_next": norm(data.get("FIREFOX_ESR_NEXT", "")),
                "release": data.get("LATEST_FIREFOX_VERSION", ""),
            }
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            last = exc
    raise last


def local_from_package(pkg: str) -> dict:
    p = os.path.join(pkg, "build-info.json")
    if not os.path.exists(p):
        return {}
    try:
        info = json.load(io.open(p, encoding="utf-8"))
    except Exception:                                   # noqa: BLE001
        return {}
    return {"upstream": norm(info.get("upstreamVersion", "")),
            "product": info.get("version", ""),
            "buildRoute": info.get("buildRoute", "")}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", default="", help="莲阅成品包目录（读 build-info.json）")
    ap.add_argument("--current", default="", help="直接给当前内核版本")
    ap.add_argument("--json", dest="json_out", default="")
    args = ap.parse_args()

    try:
        r = remote()
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        print("查不到 product-details：%s" % exc)
        return 2

    current = norm(args.current)
    info = {}
    if not current and args.package:
        info = local_from_package(os.path.abspath(args.package))
        current = info.get("upstream", "")
    if not current:
        src = os.path.join(ROOT, ".cache", "esr", "source.json")
        if os.path.exists(src):
            current = norm(json.load(io.open(src, encoding="utf-8")).get("version", ""))
    if not current:
        # 仓库里跟着提交的「当前对外版本」——CI 没有 .cache/，靠它判断有没有新 ESR
        kp = os.path.join(ROOT, "build", "kernel.json")
        if os.path.exists(kp):
            kj = json.load(io.open(kp, encoding="utf-8"))
            current = norm(kj.get("upstreamVersion", ""))
            info = info or {"product": kj.get("product", "")}

    newer = bool(current) and r["esr"] and r["esr"] != current

    def vt(v: str) -> tuple:
        return tuple(int(x) for x in v.split(".") if x.isdigit())

    if current and r["esr"] and vt(r["esr"]) < vt(current):
        newer = False        # 本地比上游还新（自建/预发布），不当成「有更新」

    print("Mozilla 当前 ESR ：%s" % (r["esr"] or "?"))
    if r["esr_next"]:
        print("下一档 ESR       ：%s" % r["esr_next"])
    print("本包/本地内核     ：%s%s" % (current or "（未知）",
                                  ("（莲阅 %s）" % info["product"]) if info.get("product") else ""))

    result = {"remote": r, "current": current, "newer": newer, "product": info.get("product", "")}
    if not current:
        print("\n不知道本地版本：请加 --current 或 --package。")
        code = 2
    elif newer:
        ver = r["esr"]
        print("\n有新版：%s → %s" % (current, ver))
        print("下载与重建：")
        print("  python -X utf8 scripts\\fetch-esr.py --version %s" % ver)
        print('  python -X utf8 scripts\\rebuild-portable.py --source ".cache\\esr\\firefox-%s-win64" '
              '--out "D:\\English_Road\\LianYue-<下一版>-win64" --version <下一版> --force' % ver)
        print("  python -X utf8 scripts\\check-upgrade.py --package <新包目录>")
        print("  python -X utf8 scripts\\smoke-8.py --package <新包目录>")
        code = 3
    else:
        print("\n已是最新，不用动。")
        code = 0

    if args.json_out:
        with io.open(os.path.abspath(args.json_out), "w", encoding="utf-8", newline="\n") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
    return code


if __name__ == "__main__":
    sys.exit(main())
