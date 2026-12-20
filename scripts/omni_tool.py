#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
omni_tool.py — 读写 omni.ja 的工具（兼容两种布局）

为什么需要它：
  Waterfox 的 omni.ja 是**普通 zip**（中央目录在尾部），Python/.NET 都能直接读写。
  官方 Firefox ESR 的 omni.ja 是**优化布局**：4 字节前缀 + 中央目录在文件头，
  Python 的 zipfile 与 .NET 的 ZipFile 都会报 "Bad magic number for central directory"。
  换内核后所有 omni 覆盖都必须走这个工具。

用法
  python scripts/omni_tool.py list   <jar>
  python scripts/omni_tool.py has    <jar> <entry> [entry...]
  python scripts/omni_tool.py replace <jar> <源文件> <条目路径> [--out <新jar>] [--skip-missing]
  python scripts/omni_tool.py normalize <jar> [--out <新jar>]
"""
from __future__ import annotations

import argparse
import os
import struct
import sys
import zipfile

LFH, CDH, EOCD = b"PK\x03\x04", b"PK\x01\x02", b"PK\x05\x06"


class OmniReader:
    """不依赖 zipfile 的只读解析器，两种布局都能吃。"""

    def __init__(self, path: str):
        self.path = path
        self.data = open(path, "rb").read()
        self.entries: list[dict] = []
        self._parse()

    def _parse(self) -> None:
        d = self.data
        i = d.rfind(EOCD)
        if i < 0:
            raise ValueError("找不到 EOCD：%s" % self.path)
        count, cd_size, cd_off = struct.unpack("<HII", d[i + 10:i + 20])
        if cd_off >= len(d) or d[cd_off:cd_off + 4] != CDH:
            # 少数包用 zip64/整体前置，退化为全文扫描
            cd_off = d.find(CDH)
            if cd_off < 0:
                raise ValueError("找不到中央目录：%s" % self.path)
        p = cd_off
        for _ in range(count):
            if d[p:p + 4] != CDH:
                break
            (method, csize, usize) = struct.unpack("<H8xII", d[p + 10:p + 28])
            nlen, elen, clen = struct.unpack("<HHH", d[p + 28:p + 34])
            lho = struct.unpack("<I", d[p + 42:p + 46])[0]
            name = d[p + 46:p + 46 + nlen].decode("utf-8", "replace")
            self.entries.append({
                "name": name, "method": method, "csize": csize,
                "usize": usize, "offset": lho,
            })
            p += 46 + nlen + elen + clen

    def names(self) -> set[str]:
        return {e["name"] for e in self.entries}

    def read(self, name: str) -> bytes:
        for e in self.entries:
            if e["name"] != name:
                continue
            d = self.data
            o = e["offset"]
            if d[o:o + 4] != LFH:
                o = d.find(LFH, max(0, o - 8))
                if o < 0:
                    raise ValueError("定位失败：%s" % name)
            nlen, elen = struct.unpack("<HH", d[o + 26:o + 30])
            start = o + 30 + nlen + elen
            raw = d[start:start + e["csize"]]
            if e["method"] == 0:
                return raw
            if e["method"] == 8:
                import zlib
                return zlib.decompress(raw, -15)
            raise ValueError("不支持的压缩方式 %d：%s" % (e["method"], name))
        raise KeyError(name)


def iter_all(path: str):
    """统一取 (name, bytes)；两种布局都支持。"""
    try:
        with zipfile.ZipFile(path) as z:
            for info in z.infolist():
                if info.filename.endswith("/"):
                    continue
                yield info.filename, z.read(info.filename)
            return
    except zipfile.BadZipFile:
        pass
    r = OmniReader(path)
    for e in r.entries:
        if e["name"].endswith("/"):
            continue
        yield e["name"], r.read(e["name"])


def iter_infos(path: str):
    """统一取 (name, bytes, date_time)；写回时用 date_time 保住时间戳，让产物可复现。"""
    try:
        with zipfile.ZipFile(path) as z:
            for info in z.infolist():
                if info.filename.endswith("/"):
                    continue
                yield info.filename, z.read(info.filename), info.date_time
            return
    except zipfile.BadZipFile:
        pass
    r = OmniReader(path)
    for e in r.entries:
        if e["name"].endswith("/"):
            continue
        yield e["name"], r.read(e["name"]), (1980, 1, 1, 0, 0, 0)


def normalize(path: str, out: str | None = None) -> str:
    """把任意布局写成标准 zip（中央目录在尾部），Firefox 两种都能读。"""
    out = out or (path + ".normalized")
    tmp = out + ".tmp"
    n = 0
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in iter_all(path):
            z.writestr(name, data)
            n += 1
    os.replace(tmp, out)
    return "%s（%d 条目）" % (out, n)


def cmd_list(jar: str) -> int:
    try:
        with zipfile.ZipFile(jar) as z:
            names = z.namelist()
        layout = "标准 zip（中央目录在尾部）"
    except zipfile.BadZipFile:
        names = sorted(OmniReader(jar).names())
        layout = "优化布局（中央目录在文件头）"
    print("%s  %d 条目  %s" % (os.path.basename(jar), len(names), layout))
    for x in names[:20]:
        print("   ", x)
    if len(names) > 20:
        print("    ... 共 %d" % len(names))
    return 0


def cmd_has(jar: str, entries: list[str]) -> int:
    r = OmniReader(jar)
    names = r.names()
    try:
        with zipfile.ZipFile(jar) as z:
            names |= set(z.namelist())
    except zipfile.BadZipFile:
        pass
    miss = [e for e in entries if e not in names]
    for e in entries:
        print(("  OK   " if e in names else "  MISS ") + e)
    print("命中 %d / %d" % (len(entries) - len(miss), len(entries)))
    return 0 if not miss else 1


def cmd_replace(jar: str, src: str, entry: str, out: str | None, skip_missing: bool) -> int:
    names = OmniReader(jar).names()
    try:
        with zipfile.ZipFile(jar) as z:
            names |= set(z.namelist())
    except zipfile.BadZipFile:
        pass
    if entry not in names and skip_missing:
        print("  skip（上游无此条目）" + entry)
        return 0
    payload = open(src, "rb").read()
    out = out or (jar + ".tmp")
    tmp = out + ".part"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in iter_all(jar):
            if name == entry:
                continue
            z.writestr(name, data)
        z.writestr(entry, payload)
    os.replace(tmp, out)
    print("  patched %s <- %s (%d bytes) -> %s" % (entry, os.path.basename(src), len(payload), out))
    return 0


def cmd_normalize(jar: str, out: str | None) -> int:
    print(normalize(jar, out))
    return 0


def cmd_apply(jar: str, mapfile: str, out: str | None, skip_missing: bool) -> int:
    """按 {条目路径: 源文件} 一次性写入，只重打包一遍。"""
    import json
    with open(mapfile, encoding="utf-8") as f:
        plan = json.load(f)
    known = set()
    try:
        with zipfile.ZipFile(jar) as z:
            known |= set(z.namelist())
    except zipfile.BadZipFile:
        known |= OmniReader(jar).names()
    todo, skipped = {}, []
    for entry, src in plan.items():
        if entry not in known and skip_missing:
            skipped.append(entry)
            continue
        if not os.path.exists(src):
            print("  ! 源文件缺失：%s" % src)
            return 2
        todo[entry] = open(src, "rb").read()
    out = out or (jar + ".new")
    tmp = out + ".part"
    n = 0
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in iter_all(jar):
            if name in todo:
                z.writestr(name, todo.pop(name))
                n += 1
            else:
                z.writestr(name, data)
        for entry, data in todo.items():          # 上游没有、但我们要求新建
            z.writestr(entry, data)
            n += 1
    os.replace(tmp, out)
    for e in skipped:
        print("  skip（上游无此条目）%s" % e)
    print("  写入 %d 条 → %s（跳过 %d 条）" % (n, out, len(skipped)))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p1 = sub.add_parser("list"); p1.add_argument("jar")
    p2 = sub.add_parser("has"); p2.add_argument("jar"); p2.add_argument("entries", nargs="+")
    p3 = sub.add_parser("replace")
    p3.add_argument("jar"); p3.add_argument("src"); p3.add_argument("entry")
    p3.add_argument("--out"); p3.add_argument("--skip-missing", action="store_true")
    p4 = sub.add_parser("normalize"); p4.add_argument("jar"); p4.add_argument("--out")
    p5 = sub.add_parser("apply")
    p5.add_argument("jar"); p5.add_argument("map")
    p5.add_argument("--out"); p5.add_argument("--skip-missing", action="store_true")
    a = ap.parse_args()
    if a.cmd == "list":
        return cmd_list(a.jar)
    if a.cmd == "has":
        return cmd_has(a.jar, a.entries)
    if a.cmd == "replace":
        return cmd_replace(a.jar, a.src, a.entry, a.out, a.skip_missing)
    if a.cmd == "normalize":
        return cmd_normalize(a.jar, a.out)
    if a.cmd == "apply":
        return cmd_apply(a.jar, a.map, a.out, a.skip_missing)
    return cmd_normalize(a.jar, a.out)


if __name__ == "__main__":
    sys.exit(main())
