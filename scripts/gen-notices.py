#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gen-notices.py — 生成 `LICENSE-ghostery-adblocker`（随包拦截扩展的第三方许可与来源）。

为什么要脚本：这份文件的内容一半来自机器可读的事实（`lists/manifest.json` 的清单许可、
`build/engine-meta.json` 的条数），一半来自打包时的依赖版本。手写必然漂移，所以生成。

事实来源
  1. `lists/manifest.json`        —— 每条过滤清单的名称 / 许可 / 来源 URL
  2. `build/engine-meta.json`     —— 清单条数、引擎体积（说明「engine.bin 是这些清单的编译产物」）
  3. `.cache/p2/node_modules`     —— 打包进扩展的依赖及版本（没有就退回内置表）

用法：
  python scripts/gen-notices.py                 # 写 LICENSE-ghostery-adblocker
  python scripts/gen-notices.py --check         # 只核对文件是否最新（CI 用），不写
"""
from __future__ import annotations

import glob
import io
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "LICENSE-ghostery-adblocker")
LISTS = os.path.join(ROOT, "lists", "manifest.json")
META = os.path.join(ROOT, "build", "engine-meta.json")

# 打包进扩展的运行时依赖（不是构建期工具）；版本以 node_modules 里实际安装的为准
RUNTIME_DEPS = [
    ("@ghostery/adblocker", "MPL-2.0", "https://github.com/ghostery/adblocker"),
    ("@ghostery/adblocker-content", "MPL-2.0", "https://github.com/ghostery/adblocker"),
    ("@ghostery/adblocker-extended-selectors", "MPL-2.0", "https://github.com/ghostery/adblocker"),
    ("@ghostery/url-parser", "MPL-2.0", "https://github.com/ghostery/adblocker"),
    ("@remusao/guess-url-type", "MPL-2.0", "https://github.com/remusao/mono"),
    ("@remusao/small", "MPL-2.0", "https://github.com/remusao/mono"),
    ("@remusao/smaz", "MPL-2.0", "https://github.com/remusao/mono"),
    ("@remusao/smaz-compress", "MPL-2.0", "https://github.com/remusao/mono"),
    ("@remusao/smaz-decompress", "MPL-2.0", "https://github.com/remusao/mono"),
    ("@remusao/trie", "MPL-2.0", "https://github.com/remusao/mono"),
    ("tldts-core", "MIT", "https://github.com/remusao/tldts"),
    ("tldts-experimental", "MIT", "https://github.com/remusao/tldts"),
]

MIT_TEXT = """MIT License

Copyright (c) 2017-present Remusao and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE."""


def dep_versions() -> dict:
    found = {}
    for pat in (".cache/p2/node_modules/*/package.json", ".cache/p2/node_modules/@*/*/package.json"):
        for p in glob.glob(os.path.join(ROOT, pat.replace("/", os.sep))):
            try:
                d = json.load(io.open(p, encoding="utf-8", errors="replace"))
            except Exception:                                   # noqa: BLE001
                continue
            if d.get("name"):
                found[d["name"]] = d.get("version", "")
    return found


def render() -> str:
    versions = dep_versions()
    lists = json.load(io.open(LISTS, encoding="utf-8"))["lists"]
    meta = {}
    if os.path.exists(META):
        meta = json.load(io.open(META, encoding="utf-8"))

    L = []
    L.append("# 第三方组件与许可：莲阅拦截（lianyue-adblock）")
    L.append("")
    L.append("本文件覆盖随包分发的拦截扩展 `profile/extensions/lianyue-adblock@lianyue.local.xpi`。")
    L.append("它**不含**任何闭源组件：拦截引擎是 `@ghostery/adblocker`（MPL-2.0），")
    L.append("过滤规则来自下面列出的公开清单，编译成 `engine.bin` 的过程在本仓库里可复现。")
    L.append("")
    L.append("> 本文件由 `python scripts/gen-notices.py` 生成，手改会被覆盖。")
    L.append("")
    L.append("## 1. 运行时依赖（被打进扩展的 JS）")
    L.append("")
    L.append("| 包 | 版本 | 许可 | 上游 |")
    L.append("| --- | --- | --- | --- |")
    for name, lic, url in RUNTIME_DEPS:
        L.append("| `%s` | %s | %s | <%s> |" % (name, versions.get(name, "—"), lic, url))
    L.append("")
    L.append("构建期工具（不进包）：`esbuild`（MIT，JSON 打包）。")
    L.append("")
    L.append("## 2. 过滤规则清单")
    L.append("")
    if meta:
        L.append("当前引擎：%d 条清单 / %s 条规则 / `engine.bin` %.1f MB（sha256 `%s…`）。"
                 % (meta.get("listCount", 0), "{:,}".format(meta.get("filters", 0)),
                    meta.get("engineBytes", 0) / 1048576, (meta.get("engineSha256") or "")[:16]))
        L.append("")
    L.append("| 清单 | 分类 | 许可 | 来源 |")
    L.append("| --- | --- | --- | --- |")
    cat = {"ad": "广告", "tracker": "跟踪", "annoyance": "骚扰", "other": "其它"}
    for it in lists:
        if not it.get("enabled", True):
            continue
        L.append("| %s | %s | %s | <%s> |" % (it.get("name", it["file"]),
                                             cat.get(it.get("category", ""), it.get("category", "")),
                                             it.get("license", "—"), it.get("url", "")))
    L.append("")
    # $redirect= 资源（noopjs / google-ima 这类「假脚本」）来自 uBlock Origin 的 resources.json
    meta_res = meta.get("redirectResources", 0) if meta else 0
    if meta_res:
        L.append("另有 **%d 个 `$redirect=` 资源**（`noopjs` / `google-ima.js` / `chartbeat.js` 这类「假脚本」），"
                 % meta_res)
        L.append("取自 uBlock Origin 的 `resources.json`（**GPL-3.0**），由 `scripts/fetch-resources.py` 按")
        L.append("清单里真正用到的目标裁剪后编进 `engine.bin`（约 12 KB，不是整包 180 KB）。")
        L.append("")
    L.append("同一份 `engine.bin` 用的是**上面这些清单的编译产物**。清单正文不进包（包里只有编译后的")
    L.append("二进制），要复现就按 `lists/manifest.json` 里的 URL 取回同样的文件，再跑")
    L.append("`node scripts/build-engine.mjs`。")
    L.append("")
    L.append("## 3. MPL-2.0 相关说明")
    L.append("")
    L.append("- `@ghostery/adblocker` 系列及 `@remusao/*` 是 **Mozilla Public License 2.0**。")
    L.append("  我们**没有修改**这些包的源码，只是在构建时用 esbuild 把它们打包进扩展；")
    L.append("  对应源码可从上表的上游地址或 npm 上同版本 tarball 取得。")
    L.append("- MPL-2.0 全文随包提供：安装目录的 `license.txt`，运行中也可打开 `about:license`。")
    L.append("- 如果按 MPL-2.0 第 3.2 条需要「可执行形式的源码位置」，就是上面那张表 +")
    L.append("  本仓库的 `scripts/build-adblock-ext.mjs`（打包方式）。")
    L.append("")
    L.append("## 4. MIT 许可全文（`tldts` / `tldts-core`）")
    L.append("")
    L.append("```")
    L.append(MIT_TEXT)
    L.append("```")
    L.append("")
    L.append("## 5. 我们不声称拥有的东西")
    L.append("")
    L.append("- 清单版权归各自作者（EasyList / EasyPrivacy 由 EasyList 社区维护；uBlock 系列由")
    L.append("  uBlock Origin 维护；AdGuard 由 AdGuard 维护；Peter Lowe 的清单由其作者维护）。")
    L.append("- 「莲阅拦截」这个名字、图标与设置页界面是本项目的；拦截引擎的能力来自上游。")
    L.append("- 若某条清单的许可要求署名方式与此不同，以清单自带的头部注释为准（`lists/*.txt` 开头）。")
    L.append("")
    return "\n".join(L) + "\n"


def main() -> int:
    text = render()
    if "--check" in sys.argv:
        if not os.path.exists(OUT):
            print("缺 LICENSE-ghostery-adblocker（跑 python scripts/gen-notices.py）")
            return 1
        old = io.open(OUT, encoding="utf-8").read()
        if old != text:
            print("LICENSE-ghostery-adblocker 已过期（清单或依赖变了），重跑一次")
            return 1
        print("LICENSE-ghostery-adblocker 是最新的")
        return 0
    io.open(OUT, "w", encoding="utf-8", newline="\n").write(text)
    print("已写入 %s（%d 行）" % (OUT, len(text.splitlines())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
