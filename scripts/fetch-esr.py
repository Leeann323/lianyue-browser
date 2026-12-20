#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fetch-esr.py — 取一份「干净的内核源」，给 rebuild-portable.py 当 --source。

为什么不用 zip：Mozilla 对 Windows 只发 `Firefox Setup <ver>esr.exe` 与 `.msi`（没有 zip 分发）。
所幸装包本身就是 libarchive 能读的 7z SFX，**Windows 自带的 tar 就能解**，不需要 7-Zip：

    tar -xf "Firefox Setup 153.9.0esr.exe" -C <tmp>   # 得到 setup.exe + core/

流程：查版本 → 下载安装包（可选复用已下载的）→ tar 解包 → 把 core/ 提上来 → 校验 → 落到
`<out>/firefox-<ver>-win64/`，并写 `<out>/source.json`（版本 / BuildID / 条目数 / 安装包 sha256）。

用法：
  # 自动取当前 ESR 最新版
  python scripts/fetch-esr.py
  # 指定版本（可带或不带 esr 后缀）
  python scripts/fetch-esr.py --version 153.9.0
  # 只想把已下载的安装包解出来（离线 / CI 缓存）
  python scripts/fetch-esr.py --version 153.9.0 --no-download
  # 已经有解好的目录，只做规范化 + 校验
  python scripts/fetch-esr.py --version 153.9.0 --from-dir ".cache\\esr\\src"

退出码：0 成功 / 2 参数或网络错误 / 3 安装包或解包结果不对
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_OUT = os.path.join(ROOT, ".cache", "esr")
PRODUCT_DETAILS = "https://product-details.mozilla.org/1.0/firefox_versions.json"
ARCHIVE = "https://archive.mozilla.org/pub/firefox/releases/%s/win64/zh-CN/Firefox%%20Setup%%20%s.exe"


def log(msg: str) -> None:
    print(msg, flush=True)


def norm_version(v: str) -> str:
    v = v.strip()
    if v.endswith("esr"):
        v = v[:-3]
    return v


def latest_esr() -> str:
    with urllib.request.urlopen(PRODUCT_DETAILS, timeout=30) as r:
        data = json.load(r)
    raw = data.get("FIREFOX_ESR") or data.get("FIREFOX_ESR_NEXT")
    if not raw:
        raise SystemExit("product-details 里没有 FIREFOX_ESR")
    return norm_version(raw)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def download(url: str, dest: str, min_bytes: int = 60 * 1024 * 1024) -> None:
    """curl 带重试与断点续传（和 .cache/dl-esr.py 同一套路，Windows 上比 urllib 稳）。"""
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    for attempt in range(1, 6):
        log("  下载尝试 %d：%s" % (attempt, url))
        cmd = ["curl", "-L", "--ssl-no-revoke", "--retry", "3", "--retry-delay", "3",
               "--connect-timeout", "30", "--max-time", "1800", "-C", "-", "-o", dest, url]
        subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore")
        size = os.path.getsize(dest) if os.path.exists(dest) else 0
        log("    %.1f MB" % (size / 1048576))
        if size >= min_bytes:
            return
    raise SystemExit(3)


def read_ini(path: str) -> dict:
    out, sec = {}, None
    for line in io.open(path, encoding="utf-8", errors="ignore"):
        s = line.strip()
        if s.startswith("[") and s.endswith("]"):
            sec = s[1:-1]
        elif "=" in s and sec and not s.startswith(("#", ";")):
            k, v = s.split("=", 1)
            out["%s.%s" % (sec, k.strip())] = v.strip()
    return out


def extract(installer: str, tmp: str) -> str:
    """用 Windows 自带的 tar（libarchive）解 7z SFX；失败再试 7z。"""
    attempts = [
        ["tar", "-xf", installer, "-C", tmp],
        ["7z", "x", "-y", "-o" + tmp, installer],
    ]
    for cmd in attempts:
        try:
            p = subprocess.run(cmd, capture_output=True, text=True,
                               encoding="utf-8", errors="ignore", timeout=900)
        except FileNotFoundError:
            continue
        if p.returncode == 0:
            log("  解包：%s" % os.path.basename(cmd[0]))
            return cmd[0]
        log("  解包失败（%s）：%s" % (cmd[0], (p.stderr or p.stdout or "")[-160:].strip()))
    raise SystemExit(3)


def find_app_root(base: str) -> str | None:
    """找到同时有 application.ini 与 firefox.exe 的那一层。"""
    for root, dirs, files in os.walk(base):
        if "application.ini" in files and "firefox.exe" in files:
            return root
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default="", help="如 153.9.0 或 153.9.0esr；空=当前 ESR 最新")
    ap.add_argument("--out", default=DEFAULT_OUT, help="输出根目录（默认 .cache/esr）")
    ap.add_argument("--no-download", action="store_true", help="不下载，只用已有安装包")
    ap.add_argument("--from-dir", default="", help="直接从已解开的目录规范化，不碰安装包")
    ap.add_argument("--force", action="store_true", help="目标目录已存在也重做")
    ap.add_argument("--json", dest="json_out", default="")
    args = ap.parse_args()

    ver = norm_version(args.version) if args.version else latest_esr()
    out_root = os.path.abspath(args.out)
    target = os.path.join(out_root, "firefox-%s-win64" % ver)
    log("目标内核版本：%s" % ver)

    if os.path.isdir(target) and not args.force:
        info = os.path.join(out_root, "source.json")
        if os.path.exists(info):
            log("已存在：%s（要重做加 --force）" % target)
            log("source.json：%s" % io.open(info, encoding="utf-8").read().strip())
            return 0

    installer = os.path.join(out_root, "firefox-%sesr.exe" % ver)
    tmp = tempfile.mkdtemp(prefix="ly-esr-")
    try:
        if args.from_dir:
            src_root = find_app_root(os.path.abspath(args.from_dir))
            if not src_root:
                raise SystemExit("--from-dir 里找不到 application.ini + firefox.exe")
            log("来源：%s" % src_root)
        else:
            if not (args.no_download and os.path.exists(installer)):
                download(ARCHIVE % (ver + "esr", ver + "esr"), installer)
            else:
                log("复用已下载的 %s" % installer)
            extract(installer, tmp)
            src_root = find_app_root(tmp)
            if not src_root:
                raise SystemExit("解包后找不到 application.ini + firefox.exe")

        ini = read_ini(os.path.join(src_root, "application.ini"))
        plat = read_ini(os.path.join(src_root, "platform.ini"))
        milestone = plat.get("Build.Milestone", ini.get("App.Version", ""))
        if milestone.split(".")[:2] != ver.split(".")[:2]:
            log("！版本对不上：安装包 %s，目录里是 %s" % (ver, milestone))
            return 3

        if os.path.isdir(target):
            shutil.rmtree(target)
        os.makedirs(target, exist_ok=True)
        for name in os.listdir(src_root):
            s = os.path.join(src_root, name)
            d = os.path.join(target, name)
            if os.path.isdir(s):
                shutil.copytree(s, d)
            else:
                shutil.copy2(s, d)

        files = sum(len(f) for _b, _d, f in os.walk(target))
        size = sum(os.path.getsize(os.path.join(b, f)) for b, _d, fs in os.walk(target) for f in fs)
        info = {
            "version": milestone,
            "productVersion": ini.get("App.Version", ""),
            "buildID": ini.get("App.BuildID", plat.get("Build.BuildID", "")),
            "locale": "zh-CN",
            "arch": "win64",
            "path": target,
            "files": files,
            "bytes": size,
            "installer": os.path.basename(installer) if os.path.exists(installer) else "",
            "installerSha256": sha256(installer) if os.path.exists(installer) else "",
        }
        with io.open(os.path.join(out_root, "source.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(info, f, ensure_ascii=False, indent=2)
        log("内核源：%s" % target)
        log("  %d 文件 / %.1f MB / BuildID %s" % (files, size / 1048576, info["buildID"]))
        log("下一步：")
        log('  python -X utf8 scripts\\rebuild-portable.py --source "%s" --out "D:\\English_Road\\LianYue-<版本>-win64" --version <版本> --force' % target)
        if args.json_out:
            with io.open(args.json_out, "w", encoding="utf-8", newline="\n") as f:
                json.dump(info, f, ensure_ascii=False, indent=2)
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
