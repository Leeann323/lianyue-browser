#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ESR 内核的 omni.ja 覆盖层（换内核后唯一还需要的 omni 操作）。

和 apply-omni-overrides.ps1 的分工：
  · 那个脚本属于 Waterfox 包（.NET ZipFile 只能读标准 zip）
  · 这个脚本用 omni_tool 的解析器，官方 ESR 的「优化布局」也能改，并且**可以新增条目**

它做三件事：
  1. browser/omni.ja：写入品牌/插画覆盖（含「ESR 原文 + 我们补丁」的 preferences.xhtml）
  2. root omni.ja：写入 toolkit 插画 + chrome://lianyue/ 内容包
  3. root omni.ja 的 chrome/chrome.manifest 追加 lianyue 注册行（幂等）

用法：
  python scripts/patch-omni.py --package <包目录> [--dry-run] [--no-backup]
  python scripts/patch-omni.py --check <包目录>      # 只检查落点，不写
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from omni_tool import iter_all, iter_infos  # noqa: E402

# 新增条目统一用固定时间戳，保证「同样的输入 → 同样的 jar 字节」
NEW_ENTRY_TIME = (2024, 1, 1, 0, 0, 0)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---------------------------------------------------------------- 覆盖表
# 键 = omni.ja 里的条目路径，值 = 相对仓库根的文件
# 只列「在官方 ESR 上确实存在」的条目；Waterfox 专属的 waterfox/、lepton/ 一律不碰。
ESR_BROWSER_MAP = {
    # 隐私浏览页品牌化（我们自己的 SVG/CSS）
    "chrome/browser/skin/classic/browser/privatebrowsing/aboutPrivateBrowsing.css": "overrides/omni/aboutPrivateBrowsing.css",
    "chrome/browser/skin/classic/browser/privatebrowsing/pbm-logo.svg": "overrides/omni/pbm-logo.svg",
    "chrome/browser/skin/classic/browser/privatebrowsing/favicon.svg": "overrides/omni/priv-favicon.svg",
    "chrome/browser/skin/classic/browser/privatebrowsing/fox-tail.svg": "overrides/omni/fox-tail.svg",
}

ESR_ROOT_MAP = {
    # 隐私浏览指示图标改成莲花配色
    "chrome/toolkit/skin/classic/global/icons/indicator-private-browsing.svg": "overrides/omni/indicator-private-browsing.svg",
    # 错误页插画（ESR 只用这三张，路径与 Waterfox 完全一致 → 零改动生效）
    "chrome/toolkit/skin/classic/global/illustrations/security-error.svg": "overrides/omni/ly-security-error.svg",
    "chrome/toolkit/skin/classic/global/illustrations/no-connection.svg": "overrides/omni/ly-no-connection.svg",
    "chrome/toolkit/skin/classic/global/illustrations/error-malformed-url.svg": "overrides/omni/ly-toolkit-err-url.svg",
    # chrome://lianyue/ 内容包（设置页补丁）。注意：root omni.ja 里的 chrome 注册表
    # 把 content 包解析成 chrome/<包名>/content/，所以条目必须落在 chrome/lianyue/ 下。
    "chrome/lianyue/content/preferences-patch.js": "omni-esr/chrome/lianyue/content/preferences-patch.js",
    # 竖标签树状嵌套（P3-4）：AutoConfig 在 browser-delayed-startup-finished 时注入这个脚本
    "chrome/lianyue/content/tabs-tree.js": "omni-esr/chrome/lianyue/content/tabs-tree.js",
    # 外观开关的 shadow DOM 注入通道（P3-5）：ui-inject.js 把 ui-shadow.css 写进各 shadow root
    "chrome/lianyue/content/ui-inject.js": "omni-esr/chrome/lianyue/content/ui-inject.js",
    "chrome/lianyue/content/ui-shadow.css": "omni-esr/chrome/lianyue/content/ui-shadow.css",
    # 侧栏「展开 / 收起」按键：往 sidebar-main 的 shadow 底栏里加一个常驻箭头，
    # 解决「收起成 50px 图标条之后不知道点哪展开」
    "chrome/lianyue/content/sidebar-toggle.js": "omni-esr/chrome/lianyue/content/sidebar-toggle.js",
}

# 启动骨架屏（窗口还没画出来时先铺「大图标 + 灰块」）在 browser/omni.ja 的
# defaults/preferences/firefox.js 里默认是 true。骨架屏是在偏好树完全落地之前
# 就决定要不要画的，所以 policies.json / AutoConfig 那些「运行时再改」的层
# 不一定赶得上 —— 直接把内核默认值改掉，才是三层里最稳的那一层。
PREFS_ENTRY = "defaults/preferences/firefox.js"
SKELETON_PREF_OLD = 'pref("browser.startup.preXulSkeletonUI", true);'
SKELETON_PREF_NEW = 'pref("browser.startup.preXulSkeletonUI", false);'


def patch_startup_prefs(data: bytes) -> tuple[bytes, bool]:
    """把骨架屏的默认值从 true 改成 false；改过就原样返回。"""
    text = data.decode("utf-8", "replace")
    if SKELETON_PREF_NEW in text or SKELETON_PREF_OLD not in text:
        return data, False
    return text.replace(SKELETON_PREF_OLD, SKELETON_PREF_NEW, 1).encode("utf-8"), True

# preferences.xhtml 需要「以上游原文为底 + 插入一行 script」，不能整file覆盖
PREFERENCES_ENTRY = "chrome/browser/content/browser/preferences/preferences.xhtml"
PATCH_SCRIPT_TAG = '  <script src="chrome://lianyue/content/preferences-patch.js"/>\n'
MANIFEST_ENTRY = "chrome/chrome.manifest"
MANIFEST_LINE = "content lianyue lianyue/content/ contentaccessible=yes"

# Waterfox 包还要、但官方 ESR 上不该覆盖的（假命中：路径相同、内容是我们照着 Waterfox 改的版本）
FAKE_HITS_DISABLED = [
    "chrome/browser/content/browser/preferences/preferences.js",
    "chrome/browser/content/browser/preferences/config/appearance.mjs",
    "chrome/browser/content/browser/preferences/config/about-firefox.mjs",
    "localization/zh-CN/browser/preferences/preferences.ftl",
    "localization/en-US/browser/preferences/preferences.ftl",
]


# ---------------------------------------------------------------- 界面文案（P3-7）
# 目标：把「界面自称 Firefox」的地方换成莲阅，同时**不动**商标声明、许可证、
# 以及「从 Firefox 导入」这类指真正的 Firefox 的文案。
#
# 规则写法刻意只用「条目 + ASCII 锚点（行首键名）」，不手抄中文原文 —— 中文一抄错
# 就静默不生效。mode：
#   all   整条目里把 old 全部换掉
#   line  以 line_prefix 开头的行里，把 old 换成 new
#   set   以 line_prefix 开头的行，值整体换成 new
L10N_RULES = [
    # ---- browser/omni.ja
    {"entry": "chrome/zh-CN/locale/browser/appstrings.properties",
     "mode": "all", "old": "Firefox ", "new": "莲阅浏览器",
     "note": "错误页标题与正文"},
    {"entry": "chrome/zh-CN/locale/browser/appstrings.properties",
     "mode": "all", "old": "Firefox", "new": "莲阅浏览器",
     "note": "错误页里没有后随空格的那几处"},
    {"entry": "localization/zh-CN/browser/profile/default-bookmarks.ftl",
     "mode": "set", "line_prefix": "default-bookmarks-firefox-heading =", "new": "莲阅浏览器",
     "note": "默认书签文件夹名"},
    {"entry": "localization/zh-CN/browser/profile/default-bookmarks.ftl",
     "mode": "line", "line_prefix": "default-bookmarks-firefox-customize =",
     "old": "Firefox", "new": "莲阅浏览器",
     "note": "「定制莲阅浏览器」书签"},
    {"entry": "localization/zh-CN/browser/newtab/onboarding.ftl",
     "mode": "line", "line_prefix": "onboarding-refresh-pin-set-default-title =",
     "old": "Firefox ", "new": "莲阅",
     "note": "引导浮层标题"},
    {"entry": "localization/zh-CN/devtools/client/application.ftl",
     "mode": "line", "line_prefix": "manifest-loaded-devtools-error =",
     "old": "Firefox ", "new": "",
     "note": "开发者工具提示（去掉前缀即可）"},
    # ---- root omni.ja
    {"entry": "chrome/zh-CN/locale/zh-CN/global/appstrings.properties",
     "mode": "all", "old": "Firefox ", "new": "莲阅浏览器",
     "note": "错误页标题与正文（toolkit 一份）"},
    {"entry": "chrome/zh-CN/locale/zh-CN/global/appstrings.properties",
     "mode": "all", "old": "Firefox", "new": "莲阅浏览器",
     "note": "错误页里没有后随空格的那几处（toolkit）"},
    {"entry": "localization/zh-CN/toolkit/branding/brandings.ftl",
     "mode": "set", "line_prefix": "-firefox-suggest-brand-name =", "new": "莲阅建议",
     "note": "地址栏建议的名称"},
    {"entry": "localization/zh-CN/toolkit/branding/brandings.ftl",
     "mode": "set", "line_prefix": "-firefox-home-brand-name =", "new": "莲阅主页",
     "note": "新标签页/主页功能的名称"},
    {"entry": "localization/zh-CN/toolkit/branding/brandings.ftl",
     "mode": "set", "line_prefix": "-firefoxview-brand-name =", "new": "莲阅视图",
     "note": "Firefox View 标签页"},
    {"entry": "localization/zh-CN/toolkit/branding/brandings.ftl",
     "mode": "set", "line_prefix": "-firefoxlabs-brand-name =", "new": "莲阅实验室",
     "note": "Firefox Labs 面板"},
    {"entry": "localization/zh-CN/toolkit/about/aboutAddons.ftl",
     "mode": "line", "line_prefix": "discopane-intro3 =",
     "old": "Firefox <a ", "new": "莲阅 <a ",
     "note": "扩展页推荐说明"},
    {"entry": "localization/zh-CN/toolkit/about/aboutAddons.ftl",
     "mode": "line", "line_prefix": "    .title = Firefox ",
     "old": ".title = Firefox ", "new": ".title = 莲阅",
     "note": "「只推荐…」的悬停说明"},
]

# 永不改写：商标/许可/致谢，以及「从 Firefox 导入」这种指真正 Firefox 的地方
L10N_PROTECT = (
    "localization/zh-CN/branding/brand.ftl",
    "localization/zh-CN/browser/migrationWizard.ftl",
    "localization/zh-CN/toolkit/about/aboutRights.ftl",
    "localization/zh-CN/toolkit/about/aboutLicense.ftl",
    "localization/zh-CN/toolkit/about/aboutCredits.ftl",
)

L10N_ENTRIES = {r["entry"] for r in L10N_RULES}


def l10n_apply_text(name: str, text: str) -> tuple[str, list[str]]:
    """按 L10N_RULES 改写一个条目；返回 (新文本, 改动说明)。已改过 → 说明为空。"""
    if name in L10N_PROTECT:
        return text, []
    rules = [r for r in L10N_RULES if r["entry"] == name]
    if not rules:
        return text, []
    notes: list[str] = []

    for rule in rules:
        if rule["mode"] != "all":
            continue
        n = text.count(rule["old"])
        if n:
            text = text.replace(rule["old"], rule["new"])
            notes.append("%s：%d 处" % (rule["note"], n))

    lines = text.split("\n")
    for i, line in enumerate(lines):
        for rule in rules:
            if rule["mode"] == "all" or not line.startswith(rule["line_prefix"]):
                continue
            new_line = (rule["line_prefix"] + " " + rule["new"]) if rule["mode"] == "set" \
                else line.replace(rule["old"], rule["new"], 1)
            if new_line != line:
                notes.append(rule["note"])
                line = new_line
        lines[i] = line
    return "\n".join(lines), notes


def patch_preferences_xhtml(data: bytes) -> tuple[bytes, bool]:
    """在 </html:body> 前插入我们的 script 标签；已插过就原样返回。"""
    text = data.decode("utf-8", "replace")
    if "lianyue/content/preferences-patch.js" in text:
        return data, False
    marker = "</html:body>"
    i = text.rfind(marker)
    if i < 0:
        raise ValueError("preferences.xhtml 里找不到 </html:body>，上游结构变了")
    text = text[:i] + PATCH_SCRIPT_TAG + text[i:]
    return text.encode("utf-8"), True


def patch_manifest(data: bytes) -> tuple[bytes, bool]:
    text = data.decode("utf-8", "replace")
    if "content lianyue " in text:
        return data, False
    if not text.endswith("\n"):
        text += "\n"
    text += MANIFEST_LINE + "\n"
    return text.encode("utf-8"), True


def apply_jar(jar: str, plan: dict[str, bytes], label: str) -> dict:
    """一次性重写整个 jar：替换/新增 plan 里的条目，其余原样搬。

    写回时沿用每个条目的原始时间戳（新条目用固定值），所以同样的输入 → 同样的字节，
    产物可复现、可哈希比较。
    """
    if not os.path.exists(jar):
        return {"jar": jar, "error": "不存在"}
    todo = dict(plan)
    written, added = [], []
    tmp = jar + ".ly"

    def _info(name: str, dt: tuple) -> zipfile.ZipInfo:
        zi = zipfile.ZipInfo(name, date_time=dt)
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o600 << 16
        return zi

    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data, dt in iter_infos(jar):
            if name in todo:
                z.writestr(_info(name, dt), todo[name])
                written.append(name)
                todo.pop(name)
            else:
                z.writestr(_info(name, dt), data)
        for name, data in todo.items():
            z.writestr(_info(name, NEW_ENTRY_TIME), data)
            added.append(name)
    old_size = os.path.getsize(jar)
    os.replace(tmp, jar)
    return {
        "jar": os.path.basename(jar),
        "label": label,
        "replaced": written,
        "added": added,
        "bytes_before": old_size,
        "bytes_after": os.path.getsize(jar),
    }


def build_plan(pkg: str, dry: bool) -> tuple[dict, dict]:
    bjar = os.path.join(pkg, "browser", "omni.ja")
    rjar = os.path.join(pkg, "omni.ja")
    problems: list[str] = []

    # browser 计划
    bplan: dict[str, bytes] = {}
    for entry, rel in ESR_BROWSER_MAP.items():
        p = os.path.join(ROOT, rel.replace("/", os.sep))
        if not os.path.exists(p):
            problems.append("缺源文件：%s" % rel)
            continue
        bplan[entry] = open(p, "rb").read()

    # preferences.xhtml：取当前包里的原文（此时还是上游原版）再插标签
    names = {n for n, _ in iter_all(bjar)} if os.path.exists(bjar) else set()
    if PREFERENCES_ENTRY in names:
        raw = next(d for n, d in iter_all(bjar) if n == PREFERENCES_ENTRY)
        patched, changed = patch_preferences_xhtml(raw)
        bplan[PREFERENCES_ENTRY] = patched
        if not changed and not dry:
            problems.append("preferences.xhtml 已含补丁（重复执行？）")
    else:
        problems.append("browser/omni.ja 里没有 preferences.xhtml")

    # root 计划
    rplan: dict[str, bytes] = {}
    for entry, rel in ESR_ROOT_MAP.items():
        p = os.path.join(ROOT, rel.replace("/", os.sep))
        if not os.path.exists(p):
            problems.append("缺源文件：%s" % rel)
            continue
        rplan[entry] = open(p, "rb").read()

    # 启动骨架屏：改内核默认值（见 patch_startup_prefs 注释）
    l10n_notes: list[str] = []
    if PREFS_ENTRY in names:
        raw = next(d for n, d in iter_all(bjar) if n == PREFS_ENTRY)
        patched, changed = patch_startup_prefs(raw)
        if changed:
            bplan[PREFS_ENTRY] = patched
            l10n_notes.append("browser/firefox.js · 启动骨架屏默认关闭")
    else:
        problems.append("browser/omni.ja 里没有 defaults/preferences/firefox.js")

    # 界面文案（P3-7）：命中的条目按规则改写后一起写回
    for entry, data in list(iter_all(bjar)) if os.path.exists(bjar) else []:
        if entry not in L10N_ENTRIES:
            continue
        new_text, notes = l10n_apply_text(entry, data.decode("utf-8", "replace"))
        if notes:
            bplan[entry] = new_text.encode("utf-8")
            l10n_notes += ["browser/" + entry.split("/")[-1] + " · " + n for n in notes]

    rnames = {n for n, _ in iter_all(rjar)} if os.path.exists(rjar) else set()
    if MANIFEST_ENTRY in rnames:
        raw = next(d for n, d in iter_all(rjar) if n == MANIFEST_ENTRY)
        patched, changed = patch_manifest(raw)
        rplan[MANIFEST_ENTRY] = patched
        if not changed:
            problems.append("chrome.manifest 已含 lianyue 注册行")
    else:
        problems.append("root omni.ja 里没有 chrome/chrome.manifest")

    for entry, data in list(iter_all(rjar)) if os.path.exists(rjar) else []:
        if entry not in L10N_ENTRIES:
            continue
        new_text, notes = l10n_apply_text(entry, data.decode("utf-8", "replace"))
        if notes:
            rplan[entry] = new_text.encode("utf-8")
            l10n_notes += ["root/" + entry.split("/")[-1] + " · " + n for n in notes]

    return bplan, rplan, problems, l10n_notes


def check(pkg: str) -> dict:
    """只读检查：上游有没有这些落点、补丁装没装。"""
    bjar = os.path.join(pkg, "browser", "omni.ja")
    rjar = os.path.join(pkg, "omni.ja")
    out = {"browser": {}, "root": {}, "patch_installed": {}, "missing": []}
    if not os.path.exists(bjar):
        out["missing"].append("browser/omni.ja")
        return out
    bnames = {n for n, _ in iter_all(bjar)}
    rnames = {n for n, _ in iter_all(rjar)} if os.path.exists(rjar) else set()
    for entry in ESR_BROWSER_MAP:
        out["browser"][entry] = entry in bnames
        if entry not in bnames:
            out["missing"].append(entry)
    for entry in ESR_ROOT_MAP:
        out["root"][entry] = entry in rnames
        if entry not in rnames:
            out["missing"].append(entry)
    if PREFERENCES_ENTRY in bnames:
        raw = next(d for n, d in iter_all(bjar) if n == PREFERENCES_ENTRY).decode("utf-8", "replace")
        out["patch_installed"]["preferences.xhtml"] = "lianyue/content/preferences-patch.js" in raw
    if MANIFEST_ENTRY in rnames:
        raw = next(d for n, d in iter_all(rjar) if n == MANIFEST_ENTRY).decode("utf-8", "replace")
        out["patch_installed"]["chrome.manifest"] = "content lianyue " in raw

    # 界面文案（P3-7）：每条规则都该已经落实；受保护的条目必须原样
    l10n: dict[str, bool] = {}
    for jar_path in (bjar, rjar):
        if not os.path.exists(jar_path):
            continue
        for entry, data in iter_all(jar_path):
            if entry not in L10N_ENTRIES:
                continue
            text = data.decode("utf-8", "replace")
            _new, notes = l10n_apply_text(entry, text)
            l10n[entry] = not notes
    for entry in L10N_PROTECT:
        for jar_path in (bjar, rjar):
            if not os.path.exists(jar_path):
                continue
            for name, data in iter_all(jar_path):
                if name == entry:
                    raw = data.decode("utf-8", "replace")
                    l10n[entry] = "Firefox" in raw
    out["l10n"] = l10n
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", required=True, help="已解压的莲阅包目录")
    ap.add_argument("--check", action="store_true", help="只检查，不写入")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-backup", action="store_true")
    args = ap.parse_args()
    pkg = os.path.abspath(args.package)

    if args.check:
        res = check(pkg)
        print("落点检查：")
        for entry, ok in res["browser"].items():
            print(("  OK   " if ok else "  MISS ") + "browser/" + entry.split("/")[-1])
        for entry, ok in res["root"].items():
            print(("  OK   " if ok else "  MISS ") + "root/" + entry.split("/")[-1])
        for k, v in res["patch_installed"].items():
            print(("  OK   " if v else "  MISS ") + "补丁 " + k)
        for k, v in res.get("l10n", {}).items():
            print(("  OK   " if v else "  MISS ") + "文案 " + k.split("/")[-1])
        return 0 if not res["missing"] else 1

    bplan, rplan, problems, l10n_notes = build_plan(pkg, args.dry_run)
    print("browser/omni.ja 计划 %d 条，root omni.ja 计划 %d 条（含界面文案 %d 处）" % (
        len(bplan), len(rplan), len(l10n_notes)))
    for p in problems:
        print("  ! " + p)
    for n in l10n_notes:
        print("  文案 " + n)
    if args.dry_run:
        return 0

    if not args.no_backup:
        for jar in ("browser/omni.ja", "omni.ja"):
            src = os.path.join(pkg, jar.replace("/", os.sep))
            if os.path.exists(src) and not os.path.exists(src + ".orig"):
                shutil.copy2(src, src + ".orig")

    bres = apply_jar(os.path.join(pkg, "browser", "omni.ja"), bplan, "browser")
    rres = apply_jar(os.path.join(pkg, "omni.ja"), rplan, "root")
    for res in (bres, rres):
        if res.get("error"):
            print("  FAIL %s：%s" % (res["jar"], res["error"]))
            return 2
        print("  %-8s 替换 %d 条 / 新增 %d 条  %.1f MB → %.1f MB" % (
            res["label"], len(res["replaced"]), len(res["added"]),
            res["bytes_before"] / 1048576, res["bytes_after"] / 1048576))
        for n in res["added"]:
            print("        + " + n)
    return 0


if __name__ == "__main__":
    sys.exit(main())
