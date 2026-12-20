#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fetch-lists.py — 更新内置过滤清单（季度动作，配合 build-engine.mjs）

为什么要有这个脚本：清单是「活的」——广告主换域名，EasyList/uBO 一周改几版。
但清单文件进了仓库（lists/*.txt，约 8.8 MB），更新时最容易犯的错是
「只换了一个文件、忘了重编 engine.bin」，或者「换了清单但没跑 gen-notices」，
结果包里跑的还是旧引擎、许可说明还写着旧条数。

所以这里只做一件事：按 lists/manifest.json 里记的 url 把清单抓下来，
顺手报「规则数 / 字节数 / 有没变化」，剩下三件事（重编引擎、重打 XPI、重发许可说明）
交给 RUNBOOK 里的固定四步，不在这里偷偷替你干。

用法：
  python scripts/fetch-lists.py --check        # 只看有没有新版（不动文件）
  python scripts/fetch-lists.py                # 抓下来覆盖 lists/*.txt
  python scripts/fetch-lists.py --only ublock  # 只更名字里带 ublock 的
  python scripts/fetch-lists.py --all          # 连 enabled=false 的也抓（默认跳过）

退出码：0 无变化/更新成功 / 3 --check 时有更新 / 2 网络或写文件出错
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LISTS = os.path.join(ROOT, "lists")
MANIFEST = os.path.join(LISTS, "manifest.json")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:153.0) "
      "Gecko/20100101 Firefox/153.0")

sys.stdout.reconfigure(encoding="utf-8")


def log(msg: str) -> None:
    print(msg, flush=True)


def count_rules(text: str) -> int:
    """和 build-engine.mjs 同口径：非空、非 ! 注释、非 [Adblock...] 头"""
    n = 0
    for raw in text.split("\n"):
        line = raw.strip()
        if not line or line.startswith("!") or line.startswith("["):
            continue
        n += 1
    return n


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def fetch(url: str, tries: int = 3) -> str:
    last = None
    for i in range(1, tries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA,
                                                       "Accept": "text/plain,*/*"})
            with urllib.request.urlopen(req, timeout=150) as r:
                raw = r.read()   # AdGuard 那张表已涨到 19 MB，60s 会超时
            text = raw.decode("utf-8", "replace")
            if not text.strip():
                raise ValueError("内容是空的")
            return text
        except Exception as e:  # noqa: BLE001
            last = e
            log("    第 %d 次失败：%s" % (i, str(e)[:90]))
            if i < tries:
                time.sleep(2 * i)
    raise RuntimeError("抓不下来：%s" % last)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只比对，不写文件")
    ap.add_argument("--only", default="", help="只处理文件名/名称里含该子串的")
    ap.add_argument("--all", action="store_true", help="连 enabled=false 的也抓")
    args = ap.parse_args()

    manifest = json.load(open(MANIFEST, encoding="utf-8"))
    todo = []
    for it in manifest["lists"]:
        if not args.all and it.get("enabled") is False:
            continue
        if args.only and args.only not in it["file"] and args.only not in it["name"]:
            continue
        if not it.get("url", "").startswith("http"):
            log("跳过 %-30s（url=%r，本地清单）" % (it["file"], it.get("url")))
            continue
        todo.append(it)

    log("要处理 %d 条清单（%s）\n" % (len(todo), "只比对" if args.check else "抓取并覆盖"))
    rows, changed, failed, big = [], 0, 0, []
    for it in todo:
        path = os.path.join(LISTS, it["file"])
        old = open(path, encoding="utf-8", errors="replace").read() if os.path.exists(path) else ""
        old_rules, old_bytes = count_rules(old), len(old.encode("utf-8"))
        try:
            new = fetch(it["url"])
        except Exception as e:  # noqa: BLE001
            log("  [FAIL] %-34s %s" % (it["file"], str(e)[:70]))
            rows.append((it["file"], "抓取失败", old_rules, old_rules, old_bytes, old_bytes))
            failed += 1
            continue
        new_rules, new_bytes = count_rules(new), len(new.encode("utf-8"))
        same = (new == old)
        if not same:
            changed += 1
            if not args.check:
                tmp = path + ".tmp"
                with open(tmp, "w", encoding="utf-8", newline="\n") as f:
                    f.write(new)
                os.replace(tmp, path)
        state = "无变化" if same else ("已更新" if not args.check else "有新版")
        log("  [%-4s] %-34s 规则 %6d → %6d  字节 %8d → %8d" % (
            "OK" if same else ("NEW" if args.check else "UPD"),
            it["file"], old_rules, new_rules, old_bytes, new_bytes))
        if old_bytes and not same:
            ratio = new_bytes / old_bytes
            if ratio >= 1.5 or ratio <= 0.5:
                log("         ^ 体积变成 %.2f 倍（%+.1f MB），确认这张表还该整张并用；"
                    "重编后 engine.bin 会跟着胖/瘦" % (ratio, (new_bytes - old_bytes) / 1048576))
                big.append(it["file"])
        rows.append((it["file"], state, old_rules, new_rules, old_bytes, new_bytes))

    tot_old = sum(r[2] for r in rows)
    tot_new = sum(r[3] for r in rows)
    log("\n合计：%d 条清单，%d 条变化，%d 条失败；规则 %d → %d" % (
        len(rows), changed, failed, tot_old, tot_new))

    if big:
        log("体积异动：%s —— 更新前先看一眼是不是上游把几张表并成了一张。" % "、".join(big))
    if failed:
        log("有清单抓不下来，先别往下走。")
        return 2
    if args.check:
        if changed:
            log("\n有 %d 条清单有新版本。要来真的：python scripts/fetch-lists.py" % changed)
            return 3
        log("\n都是最新的。")
        return 0
    if changed:
        log("\n接下来四步（缺一步就会「清单换了、包里还是旧引擎」）：")
        log("  1) node scripts/build-engine.mjs                # 重编 build/engine.bin + engine-meta.json")
        log("  2) node scripts/build-adblock-ext.mjs           # 重打拦截扩展 XPI")
        log("  3) python scripts/gen-notices.py                # 刷新 LICENSE-ghostery-adblocker")
        log("  4) python scripts/rebuild-portable.py --in build/xpi --only profile,zip")
    else:
        log("\n没有变化，什么都不用做。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
