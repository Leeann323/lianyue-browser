#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
check-upgrade.py — 莲阅浏览器 升级可行性检查 / 基线快照工具

用途
  1) 对一个「莲阅」成品包做体检，并在换内核（Firefox ESR）后复查 omni 覆盖是否还有落点
     （覆盖表取自 scripts/patch-omni.py，也就是 rebuild-portable 的 omni 步骤实际执行的表）。
  2) 用 --json 导出一份基线快照，供后面与新包 diff。

用法
  python scripts/check-upgrade.py --package "D:\\English_Road\\LianYue-1.0beta-win64"
  python scripts/check-upgrade.py --package <esr-dir> --mode esr
  python scripts/check-upgrade.py --package <dir> --json docs/baseline-1.0beta.json

退出码
  0 = 全部通过    1 = 有 FAIL    2 = 参数/结构错误
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PS1 = os.path.join(ROOT, "scripts", "apply-omni-overrides.ps1")
PATCH_OMNI = os.path.join(ROOT, "scripts", "patch-omni.py")
_ESR_MOD = None   # load_override_map() 加载的 patch-omni 模块，用来核对补丁是否真装进包

OK, WARN, FAIL = "PASS", "WARN", "FAIL"
results: list[tuple[str, str, str]] = []   # (level, section, message)


def add(level: str, section: str, msg: str) -> None:
    results.append((level, section, msg))


# ---------------------------------------------------------------- omni 覆盖表
def _load_patch_omni():
    """加载 scripts/patch-omni.py —— 换 ESR 内核后真正执行 omni 覆盖的那个脚本。"""
    global _ESR_MOD
    if _ESR_MOD is not None:
        return _ESR_MOD
    if not os.path.exists(PATCH_OMNI):
        return None
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location("_ly_patch_omni", PATCH_OMNI)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
    except Exception as exc:                                  # noqa: BLE001
        add(WARN, "omni", "scripts/patch-omni.py 加载失败（%s），退回 ps1 覆盖表" % exc)
        return None
    _ESR_MOD = mod
    return mod


def load_override_map() -> dict[str, list[tuple[str, str]]]:
    """覆盖表的单一事实来源。

    优先读 scripts/patch-omni.py 的 ESR_BROWSER_MAP / ESR_ROOT_MAP —— 那是 rebuild-portable
    的 omni 步骤真正执行的表（含新增的 chrome://lianyue/ 条目与 preferences.xhtml 补丁）；
    读不到才退回 apply-omni-overrides.ps1（Waterfox 时代的表，按四个变量解析）。
    """
    mod = _load_patch_omni()
    if mod is not None:
        out: dict[str, list[tuple[str, str]]] = {"browser": [], "root": []}
        for entry, rel in mod.ESR_BROWSER_MAP.items():
            out["browser"].append((os.path.basename(rel), entry))
        out["browser"].append(("preferences.xhtml", mod.PREFERENCES_ENTRY))
        for entry, rel in mod.ESR_ROOT_MAP.items():
            out["root"].append((os.path.basename(rel), entry))
        add(OK, "omni", "覆盖表来源：patch-omni.py（browser %d 条 / root %d 条）" % (
            len(out["browser"]), len(out["root"])))
        return out
    if not os.path.exists(PS1):
        add(FAIL, "omni", "找不到 scripts/apply-omni-overrides.ps1，无法读取覆盖表")
        return {}
    text = io.open(PS1, encoding="utf-8-sig", errors="ignore").read()
    marks = {}
    for name in ("$map", "$rootMap", "$errorMap", "$errorRootMap"):
        m = re.search(re.escape(name) + r"\s*=\s*\[ordered\]@\{", text)
        marks[name] = m.start() if m else -1
    if any(v < 0 for v in marks.values()):
        add(WARN, "omni", "覆盖表变量名有变化，已退化为正则扫描")

    order = sorted([(v, k) for k, v in marks.items() if v >= 0])
    pair = re.compile(r'"([^"]+)"\s*=\s*"([^"]+)"')

    out: dict[str, list[tuple[str, str]]] = {"browser": [], "root": []}
    for m in pair.finditer(text):
        src, dst = m.group(1), m.group(2)
        if not re.search(r"\.(svg|mjs|css|ftl|js|xhtml|properties|json)$", src):
            continue
        if "/" not in dst:
            continue
        section = None
        for pos, name in order:
            if m.start() >= pos:
                section = name
        if section is None:
            continue
        jar = "root" if section in ("$rootMap", "$errorRootMap") else "browser"
        out[jar].append((src, dst))
    return out


def jar_entries(path: str) -> set[str] | None:
    if not os.path.exists(path):
        return None
    try:
        with zipfile.ZipFile(path) as z:
            return set(z.namelist())
    except zipfile.BadZipFile:
        pass
    try:                                     # 官方 ESR 的 omni.ja：中央目录在文件头
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from omni_tool import OmniReader   # noqa: PLC0415
        return OmniReader(path).names()
    except Exception as exc:                                  # noqa: BLE001
        add(FAIL, "jar", "无法读取 %s：%s" % (os.path.basename(path), exc))
        return None
    except OSError as exc:                                    # noqa: BLE001
        add(FAIL, "jar", "无法读取 %s：%s" % (os.path.basename(path), exc))
        return None


def jar_entry_text(path: str, entry: str) -> str | None:
    """把 jar 里某个条目当文本读出来；条目不存在或读不了返回 None。"""
    if not os.path.exists(path):
        return None
    try:
        with zipfile.ZipFile(path) as z:
            return z.read(entry).decode("utf-8", "replace")
    except Exception:                                         # noqa: BLE001
        pass
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from omni_tool import iter_all      # noqa: PLC0415
        for name, data in iter_all(path):
            if name == entry:
                return data.decode("utf-8", "replace")
    except Exception:                                         # noqa: BLE001
        pass
    return None


# ---------------------------------------------------------------- 各项检查
def check_layout(pkg: str) -> dict:
    need = ["lianyue.exe", "lianyue-core.exe", "xul.dll", "omni.ja", os.path.join("browser", "omni.ja"),
            "application.ini", "platform.ini", "lianyue.cfg",
            os.path.join("distribution", "policies.json"),
            # 来源/许可说明（MPL 与第三方许可的可读副本）
            "NOTICE.md", "LICENSE", "LICENSE-ghostery-adblocker"]
    missing = [p for p in need if not os.path.exists(os.path.join(pkg, p))]
    if missing:
        add(FAIL, "结构", "缺少关键文件：" + ", ".join(missing))
    else:
        add(OK, "结构", "关键文件齐全（%d/%d，含来源与许可说明）" % (len(need), len(need)))
    return {"missing": missing}


def ini_get(text: str, section: str, key: str) -> str | None:
    m = re.search(r"\[%s\](.*?)(?:\n\[|\Z)" % re.escape(section), text, re.S)
    if not m:
        return None
    m2 = re.search(r"^%s\s*=\s*(.+)$" % re.escape(key), m.group(1), re.M)
    return m2.group(1).strip() if m2 else None


def check_versions(pkg: str) -> dict:
    info = {}
    app = os.path.join(pkg, "application.ini")
    if os.path.exists(app):
        t = io.open(app, encoding="utf-8", errors="ignore").read()
        for k in ("Name", "Version", "BuildID", "ID", "Vendor", "SourceRepository", "SourceStamp"):
            info["app." + k] = ini_get(t, "App", k)
        if info.get("app.Name") != "LianYue":
            add(FAIL, "版本", "application.ini Name=%r（应为 LianYue）" % info.get("app.Name"))
        else:
            add(OK, "版本", "application.ini 品牌正确（LianYue %s）" % info.get("app.Version"))
    plat = os.path.join(pkg, "platform.ini")
    if os.path.exists(plat):
        t = io.open(plat, encoding="utf-8", errors="ignore").read()
        info["platform.Milestone"] = ini_get(t, "Build", "Milestone")
        info["platform.BuildID"] = ini_get(t, "Build", "BuildID")
        add(OK, "版本", "内核 Milestone=%s" % info["platform.Milestone"])
    bi = os.path.join(pkg, "build-info.json")
    if os.path.exists(bi):
        try:
            d = json.load(io.open(bi, encoding="utf-8", errors="ignore"))
            info["build-info"] = d
            add(OK, "版本", "build-info.json：%s %s / upstream %s %s" % (
                d.get("product"), d.get("version"), d.get("upstreamProduct"), d.get("upstreamVersion")))
        except Exception as exc:                              # noqa: BLE001
            add(WARN, "版本", "build-info.json 解析失败：%s" % exc)
    else:
        add(WARN, "版本", "无 build-info.json（官方 ESR 源码包属正常）")
    return info


def check_omni(pkg: str, omap: dict[str, list[tuple[str, str]]], mode: str) -> dict:
    jars = {
        "browser": jar_entries(os.path.join(pkg, "browser", "omni.ja")),
        "root": jar_entries(os.path.join(pkg, "omni.ja")),
    }
    stat = {}
    for jar, entries in jars.items():
        if entries is None:
            stat[jar] = {"total": 0, "hit": 0, "miss": [], "waterfox_named": 0}
            add(FAIL, "omni", "%s/omni.ja 缺失" % ("./browser" if jar == "browser" else "."))
            continue
        miss, hit = [], 0
        for src, dst in omap.get(jar, []):
            if dst in entries:
                hit += 1
            else:
                miss.append(dst)
        wf = sum(1 for n in entries if "waterfox" in n.lower() or "lepton" in n.lower())
        stat[jar] = {"total": len(entries), "hit": hit, "miss": miss, "waterfox_named": wf}
        total = hit + len(miss)
        if miss:
            lvl = WARN if mode == "esr" else FAIL
            add(lvl, "omni",
                "%s/omni.ja：%d/%d 处覆盖有落点，%d 处需要重定向%s" % (
                    "browser" if jar == "browser" else "root", hit, total, len(miss),
                    "" if mode == "esr" else "（否则这些界面会回落原版）"))
        else:
            add(OK, "omni", "%s/omni.ja：%d 处覆盖全部有落点（共 %d 条目）" % (
                "browser" if jar == "browser" else "root", hit, len(entries)))

    mod = _ESR_MOD
    if mod is not None:
        # 有落点 ≠ 补丁装上了：再确认 preferences.xhtml 与 chrome.manifest 真的被改过
        xhtml = jar_entry_text(os.path.join(pkg, "browser", "omni.ja"), mod.PREFERENCES_ENTRY)
        if xhtml is None:
            add(FAIL, "omni", "browser/omni.ja 里没有 preferences.xhtml")
        elif "lianyue/content/preferences-patch.js" in xhtml:
            add(OK, "omni", "preferences.xhtml 已插入 chrome://lianyue 补丁脚本行")
        else:
            add(FAIL, "omni", "preferences.xhtml 没插补丁脚本行（设置页补丁不会加载）")
        manifest = jar_entry_text(os.path.join(pkg, "omni.ja"), mod.MANIFEST_ENTRY)
        if manifest is None:
            add(FAIL, "omni", "root omni.ja 里没有 chrome/chrome.manifest")
        elif "content lianyue " in manifest:
            add(OK, "omni", "chrome.manifest 已注册 content lianyue（chrome://lianyue 可访问）")
        else:
            add(FAIL, "omni", "chrome.manifest 没注册 content lianyue（chrome://lianyue 打不开）")
    return stat


def check_extensions(pkg: str) -> dict:
    prof = os.path.join(pkg, "profile", "extensions")
    out = {}
    if not os.path.isdir(prof):
        add(FAIL, "扩展", "profile/extensions 不存在")
        return out
    xpis = sorted(f for f in os.listdir(prof) if f.endswith(".xpi"))
    if not xpis:
        add(FAIL, "扩展", "profile/extensions 里没有 XPI")
    for f in xpis:
        path = os.path.join(prof, f)
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            mf = json.loads(z.read("manifest.json").decode("utf-8-sig"))
        m = mf.get("browser_specific_settings", {}).get("gecko", {})
        rec = {
            "file": f,
            "bytes": os.path.getsize(path),
            "files": len([n for n in names if not n.endswith("/")]),
            "id": m.get("id"),
            "uuid": (m.get("id") or "").strip("{}"),
            "version": mf.get("version"),
            "manifest_version": mf.get("manifest_version"),
            "permissions": mf.get("permissions", []),
            "host_permissions": mf.get("host_permissions", []),
        }
        out[f] = rec
        add(OK, "扩展", "%s → %s v%s（%d 文件, %d 字节, 权限 %d 项）" % (
            f, rec["id"], rec["version"], rec["files"], rec["bytes"], len(rec["permissions"])))
        if rec["manifest_version"] == 3:
            add(WARN, "扩展", "%s 是 MV3：新拦截扩展若也用 MV3，拿不到 blocking webRequest，需走 MV2 或特权 JS" % f)
    return out


def check_policies(pkg: str) -> dict:
    p = os.path.join(pkg, "distribution", "policies.json")
    if not os.path.exists(p):
        add(FAIL, "策略", "distribution/policies.json 缺失")
        return {}
    d = json.loads(io.open(p, encoding="utf-8-sig").read())
    pol = d.get("policies", d)
    out = {"bytes": os.path.getsize(p), "keys": sorted(pol.keys())}
    locked = pol.get("Extensions", {}).get("Locked") if isinstance(pol.get("Extensions"), dict) else None
    out["locked"] = locked
    if locked:
        add(OK, "策略", "Extensions.Locked = %s" % locked)
    else:
        add(FAIL, "策略", "Extensions.Locked 缺失 → 扩展可被禁用/卸载")
    es = pol.get("ExtensionSettings") or {}
    out["extension_settings"] = list(es.keys())
    if es:
        add(OK, "策略", "ExtensionSettings 覆盖 %d 个扩展 ID" % len(es))
    prefs = pol.get("Preferences") or {}
    out["prefs"] = sorted(prefs.keys())
    add(OK if prefs else WARN, "策略", "锁定 pref %d 项" % len(prefs))
    if "waterfox" in json.dumps(pol).lower():
        add(WARN, "策略", "policies.json 里仍出现 waterfox 字样")
    return out


def check_blocker(pkg: str) -> dict:
    jar = os.path.join(pkg, "browser", "omni.ja")
    if not os.path.exists(jar):
        return {}
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from omni_tool import iter_all                          # noqa: PLC0415
    names, rules, size = [], 0, 0
    for name, data in iter_all(jar):
        if "blocker/assets/filters" not in name:
            continue
        names.append(name)
        size += len(data)
        rules += sum(1 for l in data.decode("utf-8", "ignore").splitlines()
                     if l.strip() and not l.strip().startswith("!") and not l.strip().startswith("["))
    if not names:
        add(WARN, "拦截", "包内没有内置过滤清单（官方 ESR 正常）")
        return {}
    add(OK, "拦截", "%d 个清单 / %s 条规则 / %.1f MB" % (len(names), "{:,}".format(rules), size / 1048576))
    return {"lists": len(names), "rules": rules, "bytes": size}


def check_adblock(pkg: str) -> dict:
    """莲阅拦截扩展是否随包、是否被策略放行、引擎文件是否齐全。"""
    out = {"found": False}
    prof = os.path.join(pkg, "profile", "extensions")
    target = None
    if os.path.isdir(prof):
        for f in os.listdir(prof):
            if f.startswith("lianyue-adblock") and f.endswith(".xpi"):
                target = os.path.join(prof, f)
    if not target:
        add(WARN, "拦截", "profile/extensions 里没有 lianyue-adblock *.xpi（P2 尚未出厂时正常）")
        return out
    out["found"] = True
    out["file"] = os.path.basename(target)
    out["bytes"] = os.path.getsize(target)
    try:
        with zipfile.ZipFile(target) as z:
            names = z.namelist()
            mf = json.loads(z.read("manifest.json").decode("utf-8-sig"))
        out["version"] = mf.get("version")
        out["mv"] = mf.get("manifest_version")
        out["has_engine"] = "engine.bin" in names
        out["has_tracker_index"] = "tracker-domains.txt" in names
        out["has_cosmetic_script"] = "cosmetic.js" in names
        eng = z.getinfo("engine.bin").file_size if "engine.bin" in names else 0
        out["engine_bytes"] = eng
    except Exception as exc:
        add(FAIL, "拦截", "读不出 %s：%s" % (os.path.basename(target), exc))
        return out
    add(OK, "拦截", "莲阅拦截 v%s（MV%s，%.2f MB，引擎 %.2f MB）" % (
        out["version"], out["mv"], out["bytes"] / 1048576, out["engine_bytes"] / 1048576))
    if out["mv"] != 2:
        add(FAIL, "拦截", "拦截扩展不是 MV2，拿不到 blocking webRequest")
    if not out["has_engine"]:
        add(FAIL, "拦截", "XPI 里缺 engine.bin，装上也不会拦任何东西")
    if not out["has_cosmetic_script"]:
        add(WARN, "拦截", "XPI 里缺 cosmetic.js，元素隐藏不会生效")
    # 策略必须放行它，否则 *:blocked 会把它挡在门外
    p = os.path.join(pkg, "distribution", "policies.json")
    if os.path.exists(p):
        pol = json.loads(io.open(p, encoding="utf-8-sig").read()).get("policies", {})
        es = pol.get("ExtensionSettings") or {}
        mode = (es.get("lianyue-adblock@lianyue.local") or {}).get("installation_mode")
        out["policy_mode"] = mode
        if mode in ("allowed", "force_installed"):
            add(OK, "拦截", "policies 放行 lianyue-adblock（%s）" % mode)
        else:
            add(FAIL, "拦截", "policies 没放行 lianyue-adblock（* 是 blocked 时扩展装不上）")
    return out


def check_uuid_pinning(pkg: str) -> dict:
    """UUID 钉死：user.js 里的 UUID 必须和 policies 主页地址一致，否则新标签页白屏。"""
    import uuid as _uuid
    out = {"pinned": False}
    prof = os.path.join(pkg, "profile")
    userjs = os.path.join(prof, "user.js")
    pol = os.path.join(pkg, "distribution", "policies.json")
    if not os.path.exists(userjs):
        add(WARN, "UUID", "profile/user.js 不存在 → 扩展 UUID 每次装都变，主页可能白屏")
        return out
    txt = io.open(userjs, encoding="utf-8", errors="replace").read()
    m = re.search(r'\\?"lianyue@lianyue\.local\\?"\s*:\s*\\?"([0-9a-f-]{36})', txt)
    if not m:
        add(WARN, "UUID", "user.js 里没有 lianyue@lianyue.local 的 UUID")
        return out
    pinned = m.group(1)
    out["pinned"] = True
    out["newtab_uuid"] = pinned
    want = str(_uuid.uuid5(_uuid.NAMESPACE_URL, "lianyue:lianyue@lianyue.local"))
    if pinned != want:
        add(WARN, "UUID", "user.js 里的新标签页 UUID 与脚本推导值不一致（%s ≠ %s）" % (pinned, want))
    else:
        add(OK, "UUID", "新标签页 UUID 已钉住（%s）" % pinned)
    if os.path.exists(pol):
        ptxt = io.open(pol, encoding="utf-8-sig").read()
        m2 = re.search(r"moz-extension://([0-9a-f-]{36})/newtab\.html", ptxt)
        out["homepage_uuid"] = m2.group(1) if m2 else None
        if not m2:
            add(WARN, "UUID", "policies 里没有 moz-extension 主页")
        elif m2.group(1) != pinned:
            add(FAIL, "UUID", "policies 主页 UUID(%s) ≠ user.js 钉住的 UUID(%s) → 新标签页会白屏" % (
                m2.group(1), pinned))
        else:
            add(OK, "UUID", "policies 主页地址与钉住的 UUID 一致")
    return out


def check_appearance(pkg: str) -> dict:
    """P3-2 / P3-5 外观开关层一致性（65 项）。

    登记表（chrome/lianyue/ui-registry.json）是唯一来源，四处消费它：
      · lianyue.cfg    读它 → 把 pref 状态写成 <html> 上的 class
      · appearance.css 用 :root#main-window.<class> 接样式（scope=doc）
      · ui-shadow.css  用 :host(.<class>) 接样式（scope=shadow，由 ui-inject.js 注入）
      · 设置页          读它 → 渲染分组与复选框
    任何一处漏了，用户看到的就是「开关点了没反应」，所以在这里静态对齐。
    另外每条还必须有 probe（sel/host + prop + on）——「这一项怎么算生效」的机器信号，
    由 .cache/p3-ui-verify.py 逐项对拍用；没有信号的开关等于没法验证。
    """
    css_prof = os.path.join(pkg, "profile", "chrome", "lianyue", "appearance.css")
    reg_prof = os.path.join(pkg, "profile", "chrome", "lianyue", "ui-registry.json")
    ucss = os.path.join(pkg, "profile", "chrome", "userChrome.css")
    cfg = os.path.join(pkg, "lianyue.cfg")
    shadow_css = os.path.join(ROOT, "omni-esr", "chrome", "lianyue", "content", "ui-shadow.css")
    inject_js = os.path.join(ROOT, "omni-esr", "chrome", "lianyue", "content", "ui-inject.js")

    missing = [p for p in (css_prof, reg_prof, ucss, cfg, shadow_css, inject_js) if not os.path.exists(p)]
    if missing:
        add(FAIL, "外观", "缺文件：" + ", ".join(os.path.basename(p) for p in missing))
        return {"items": 0}

    try:
        reg = json.load(io.open(reg_prof, encoding="utf-8"))
    except Exception as exc:                                    # noqa: BLE001
        add(FAIL, "外观", "ui-registry.json 解析失败：%s" % exc)
        return {"items": 0}

    css_text = io.open(css_prof, encoding="utf-8", errors="replace").read()
    shadow_text = io.open(shadow_css, encoding="utf-8", errors="replace").read()
    inject_text = io.open(inject_js, encoding="utf-8", errors="replace").read()
    ucss_text = io.open(ucss, encoding="utf-8", errors="replace").read()
    cfg_text = io.open(cfg, encoding="utf-8", errors="replace").read()

    items = []
    for group in reg.get("groups", []):
        for item in group.get("items", []):
            items.append(item)

    if not items:
        add(FAIL, "外观", "ui-registry.json 里一个开关都没有")
        return {"items": 0}

    seen_pref: dict[str, str] = {}
    seen_class: dict[str, str] = {}
    bad = []
    doc_items, shadow_items = 0, 0
    for item in items:
        iid = item.get("id", "?")
        pref = item.get("pref", "")
        cls = item.get("class", "")
        scope = item.get("scope", "doc")
        if not pref.startswith("lianyue.ui."):
            bad.append("%s 的 pref 不以 lianyue.ui. 开头" % iid)
        if pref in seen_pref:
            bad.append("pref 重复：%s" % pref)
        seen_pref[pref] = iid
        if cls in seen_class:
            bad.append("class 重复：%s" % cls)
        seen_class[cls] = iid
        if not isinstance(item.get("default"), bool):
            bad.append("%s 的 default 不是布尔" % iid)
        probe = item.get("probe") or {}
        for key in ("prop", "on"):
            if not probe.get(key):
                bad.append("%s 的 probe 缺 %s（没有可测量信号）" % (iid, key))
        if scope == "doc":
            doc_items += 1
            if not probe.get("sel"):
                bad.append("%s 的 probe 缺 sel" % iid)
            if (":root#" + "main-window." + cls) not in css_text and (":root." + cls) not in css_text:
                bad.append("appearance.css 里没有 :root#main-window.%s 的规则（开关会点了没反应）" % cls)
        elif scope == "shadow":
            shadow_items += 1
            if not (probe.get("host") and probe.get("sel")):
                bad.append("%s 是 shadow 开关，probe 必须写 host + sel" % iid)
            if (":host(." + cls) not in shadow_text:
                bad.append("ui-shadow.css 里没有 :host(.%s) 的规则" % cls)
            if ('"' + cls + '"') not in inject_text:
                bad.append("ui-inject.js 的 SHADOW_CLASSES 里没有 %s（class 不会镜像到 host）" % cls)
        else:
            bad.append("%s 的 scope 只能是 doc / shadow，写的是 %r" % (iid, scope))

    for msg in bad:
        add(FAIL, "外观", msg)

    if "@import url(" not in ucss_text or "appearance.css" not in ucss_text:
        add(FAIL, "外观", 'userChrome.css 没有 @import url("lianyue/appearance.css")')
    if "lyUiLoadRegistry" not in cfg_text:
        add(FAIL, "外观", "lianyue.cfg 里没有外观开关层（AutoConfig 不会写 class）")
    if "ui-inject.js" not in cfg_text:
        add(FAIL, "外观", "lianyue.cfg 里没有注入 ui-inject.js（shadow 开关不会生效）")

    # 打包对齐：两个 shadow 通道文件必须在 root omni.ja 里
    root_jar = os.path.join(pkg, "omni.ja")
    entries = jar_entries(root_jar) if os.path.exists(root_jar) else None
    if entries is None:
        add(WARN, "外观", "没读到 root omni.ja，无法核对 shadow 通道是否已打包")
    else:
        for name in ("chrome/lianyue/content/ui-inject.js", "chrome/lianyue/content/ui-shadow.css"):
            if name not in entries:
                add(FAIL, "外观", "root omni.ja 里缺 %s" % name)

    if not bad:
        add(OK, "外观", "%d 个开关 / %d 组（文档树 %d + shadow %d），登记表 / CSS / AutoConfig / 注入器四处对齐" % (
            len(items), len(reg.get("groups", [])), doc_items, shadow_items))
    return {"items": len(items), "groups": len(reg.get("groups", [])),
            "doc_items": doc_items, "shadow_items": shadow_items}


def check_l10n(pkg: str) -> dict:
    """界面文案清扫（P3-7）：规则表在 patch-omni.py，这里只判「落没落实」。"""
    mod = _load_patch_omni()
    if mod is None:
        add(WARN, "文案", "读不到 patch-omni.py，跳过文案检查")
        return {}
    jars = {"browser": os.path.join(pkg, "browser", "omni.ja"),
            "root": os.path.join(pkg, "omni.ja")}
    stat = {"rules": 0, "done": 0, "protected": 0}
    for entry in sorted(mod.L10N_ENTRIES):
        text = None
        for jar in jars.values():
            text = jar_entry_text(jar, entry)
            if text is not None:
                break
        stat["rules"] = len(mod.L10N_ENTRIES)
        if text is None:
            add(WARN, "文案", "包里没有 %s（规则表指向了不存在的条目？）" % entry)
            continue
        _new, notes = mod.l10n_apply_text(entry, text)
        if notes:
            add(FAIL, "文案", "%s 还没清扫：%s" % (entry.split("/")[-1], "；".join(notes)))
        else:
            stat["done"] += 1

    # 受保护条目必须原样：商标声明还得有 Firefox/Mozilla，「从 Firefox 导入」还得是 Firefox
    for entry in mod.L10N_PROTECT:
        text = None
        for jar in jars.values():
            text = jar_entry_text(jar, entry)
            if text is not None:
                break
        if text is None:
            continue
        stat["protected"] += 1
        if "Firefox" not in text:
            add(FAIL, "文案", "%s 里的 Firefox 被误改（商标/导入来源不能动）" % entry)

    if stat["done"] == stat["rules"] and stat["protected"]:
        add(OK, "文案", "%d 条界面文案已清扫，%d 个受保护条目（商标声明 / 从 Firefox 导入）原样"
            % (stat["rules"], stat["protected"]))
    return stat


def check_sidebar(pkg: str) -> dict:
    """P3-3 竖标签：静态确认没有退回 Waterfox 时代的私有 API，且默认值是「常显」。"""
    cfg = os.path.join(pkg, "lianyue.cfg")
    pol = os.path.join(pkg, "distribution", "policies.json")
    if not (os.path.exists(cfg) and os.path.exists(pol)):
        add(FAIL, "竖标签", "缺 lianyue.cfg 或 policies.json")
        return {}

    cfg_text = io.open(cfg, encoding="utf-8", errors="replace").read()
    pol_text = io.open(pol, encoding="utf-8", errors="replace").read()

    cfg_code = "\n".join(
        ln for ln in cfg_text.splitlines() if not ln.lstrip().startswith("//")
    )
    if "_state.launcherExpanded" in cfg_code:
        add(FAIL, "竖标签", "lianyue.cfg 还在用旧版 SidebarController._state.launcherExpanded 字段")
    if "sidebar.visibility" not in cfg_text:
        add(FAIL, "竖标签", "lianyue.cfg 没有处理 sidebar.visibility（启动后侧栏会停在图标条）")
    if "updateVisibility" not in cfg_text:
        add(WARN, "竖标签", "lianyue.cfg 没有 updateVisibility 兜底，侧栏可能停在 50px")

    try:
        data = json.loads(pol_text)
        prefs = data.get("policies", {}).get("Preferences", {})
    except Exception as exc:                                    # noqa: BLE001
        add(FAIL, "竖标签", "policies.json 解析失败：%s" % exc)
        return {}

    vis = prefs.get("sidebar.visibility", {})
    if str(vis.get("Value")) != "always-show":
        add(FAIL, "竖标签", "policies 里 sidebar.visibility 默认不是 always-show（%r）" % vis.get("Value"))
    if prefs.get("sidebar.verticalTabs", {}).get("Value") is not True:
        add(WARN, "竖标签", "policies 里 sidebar.verticalTabs 默认不是 true")

    if not any(level == FAIL and section == "竖标签" for level, section, _ in results):
        add(OK, "竖标签", "sidebar.visibility=always-show 默认 + AutoConfig 首次纠正 + 启动兜底都在")
    return {"visibility": vis.get("Value")}


def check_tabs_tree(pkg: str) -> dict:
    """P3-4 树状嵌套标签：四处必须对齐（AutoConfig 注入 / 脚本 / 样式 / 打包），
    任何一处漏了都会退化成「看不见的开关」——开关在设置页能点，界面没反应。"""
    out = {}
    cfg = os.path.join(pkg, "lianyue.cfg")
    css = os.path.join(pkg, "profile", "chrome", "lianyue", "tabs-tree.css")
    ucss = os.path.join(pkg, "profile", "chrome", "userChrome.css")
    script = os.path.join(ROOT, "omni-esr", "chrome", "lianyue", "content", "tabs-tree.js")

    fails = 0
    if not os.path.exists(script):
        add(FAIL, "树状标签", "缺 omni-esr/chrome/lianyue/content/tabs-tree.js")
        fails += 1
    else:
        code = io.open(script, encoding="utf-8", errors="replace").read()
        for needle, why in (("lianyue.tabs.tree", "开关 pref"),
                            ("ly-level", "缩进属性"),
                            ("ly-tree-hidden", "折叠属性"),
                            ("ly-twisty", "折叠三角"),
                            ("TabOpen", "开标签钩子"),
                            ("TabClose", "关标签钩子")):
            if needle not in code:
                add(FAIL, "树状标签", "tabs-tree.js 缺少「%s」(%s)" % (why, needle))
                fails += 1
        out["script_bytes"] = len(code)

    if os.path.exists(cfg):
        cfg_text = io.open(cfg, encoding="utf-8", errors="replace").read()
        if "chrome://lianyue/content/tabs-tree.js" not in cfg_text:
            add(FAIL, "树状标签", "lianyue.cfg 没有注入 tabs-tree.js")
            fails += 1
        if 'pref("lianyue.tabs.tree"' not in cfg_text:
            add(FAIL, "树状标签", "lianyue.cfg 没登记 lianyue.tabs.tree 默认值")
            fails += 1
    else:
        add(FAIL, "树状标签", "缺 lianyue.cfg")
        fails += 1

    # 包里的 jar 有没有真的带上脚本
    root_jar = os.path.join(pkg, "omni.ja")
    if os.path.exists(root_jar):
        names = jar_entries(root_jar) or set()
        if "chrome/lianyue/content/tabs-tree.js" not in names:
            add(FAIL, "树状标签", "root omni.ja 里没有 chrome/lianyue/content/tabs-tree.js（patch-omni 没跑或清单漏了）")
            fails += 1
        else:
            out["in_jar"] = True

    if not os.path.exists(css):
        add(FAIL, "树状标签", "profile 里缺 chrome/lianyue/tabs-tree.css")
        fails += 1
    else:
        t = io.open(css, encoding="utf-8", errors="replace").read()
        for needle in ('[ly-level="2"]', "ly-tree-hidden", ".ly-twisty", "ly-has-children"):
            if needle not in t:
                add(FAIL, "树状标签", "tabs-tree.css 缺少规则：%s" % needle)
                fails += 1
    if os.path.exists(ucss):
        if "lianyue/tabs-tree.css" not in io.open(ucss, encoding="utf-8", errors="replace").read():
            add(FAIL, "树状标签", "userChrome.css 没有 @import tabs-tree.css")
            fails += 1

    if not fails:
        add(OK, "树状标签", "注入 / 脚本 / 样式 / 打包四处对齐（缩进 + 折叠三角 + 重启复原）")
    return out


def check_brand_residue(pkg: str) -> dict:
    """品牌残留：文本里是否还有 waterfox 字样。"""
    out = {}
    for rel in ("application.ini", "platform.ini", "build-info.json",
                os.path.join("distribution", "policies.json"), "lianyue.cfg"):
        p = os.path.join(pkg, rel)
        if not os.path.exists(p):
            continue
        t = io.open(p, encoding="utf-8", errors="ignore").read()
        n = len(re.findall(r"waterfox", t, re.I))
        if n:
            out[rel] = n
    if out:
        add(WARN, "品牌", "文本文件残留 waterfox 字样：" + ", ".join("%s×%d" % kv for kv in out.items()))
    else:
        add(OK, "品牌", "文本文件无 waterfox 残留")
    bins = {}
    for rel in ("xul.dll", "lianyue-core.exe", "lianyue.exe"):
        p = os.path.join(pkg, rel)
        if not os.path.exists(p):
            continue
        data = open(p, "rb").read()
        c = data.count(b"waterfox") + data.count(b"Waterfox")
        if c:
            bins[rel] = c
    if bins:
        add(WARN, "品牌", "二进制内含 waterfox 字符串（多为构建路径）：" +
            ", ".join("%s×%d" % kv for kv in bins.items()))
    out["binaries"] = bins
    return out


def check_core_name(pkg: str) -> dict:
    """内核 exe 必须叫 lianyue-core.exe（启动器写死找这个名字），且包里不许再有 firefox 名字。

    这一条是给用户看的：压缩包解压出来一堆 firefox.exe / firefox.exe.sig /
    private_browsing.exe，第一眼就像「这到底是莲阅还是原版 Firefox」；而且
    private_browsing.exe 是第二条启动入口（不带 profile，直接把窗口开成黑屏）。
    """
    out = {"core": "lianyue-core.exe" if os.path.exists(os.path.join(pkg, "lianyue-core.exe")) else None}
    left = []
    for base, dnames, fnames in os.walk(pkg):
        for n in list(fnames) + list(dnames):
            if "firefox" in n.lower():
                left.append(os.path.relpath(os.path.join(base, n), pkg))
    out["firefox_named"] = sorted(left)
    if not out["core"]:
        add(FAIL, "内核命名", "缺 lianyue-core.exe —— 双击 lianyue.exe 会报「程序目录不完整」")
    elif left:
        add(FAIL, "内核命名", "包内仍有 firefox 命名：%s" % ", ".join(sorted(left)[:6]))
    else:
        add(OK, "内核命名", "内核 lianyue-core.exe，包内无 firefox 命名的文件/目录")
    return out


def check_brand_assets(pkg: str) -> dict:
    """品牌图形：调 patch-brand.py --check 做一次全量对拍（branding 图 / 狐狸插画 / 磁贴 / PDF / exe）。

    为什么用子进程而不是在这里重写一遍逻辑：那份清单和生成规则只应该有一处（patch-brand.py），
    打包检查只负责「它说全过才算过」，免得两套规则各走各的。
    """
    out = {}
    script = os.path.join(ROOT, "scripts", "patch-brand.py")
    if not os.path.exists(script):
        add(WARN, "图标", "没有 scripts/patch-brand.py，跳过图形检查")
        return out
    p = subprocess.run([sys.executable, script, "--package", pkg, "--check"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    text = (p.stdout or "") + (p.stderr or "")
    fails = [ln.strip() for ln in text.splitlines() if "[FAIL]" in ln]
    passes = text.count("[PASS]")
    out["pass"], out["fail"] = passes, len(fails)
    if p.returncode == 0 and not fails:
        add(OK, "图标", "%d 项品牌图形全部对上（branding/狐狸插画/磁贴/PDF/exe）" % passes)
    else:
        add(FAIL, "图标", "%d 项没换干净：%s" % (len(fails), "；".join(f[8:] for f in fails[:5])))
    return out


def check_api_surface(pkg: str) -> dict:
    """升级后最容易踩的几个宿主能力，逐条给结论。"""
    checks = {}
    jar = os.path.join(pkg, "browser", "omni.ja")
    if os.path.exists(jar):
        names = jar_entries(jar) or set()
        if names:
            checks["policies_engine"] = any(n.endswith("policies/Policies.sys.mjs") for n in names)
            checks["sidebar_verticaltabs"] = any(
                ("verticaltab" in n.lower()) or ("sidebar/vertical" in n.lower()) for n in names)
            checks["sidebar_engine"] = any(n.startswith("chrome/browser/content/browser/sidebar/") for n in names)
            checks["builtin_addons_dir"] = any("/builtin-addons/" in n for n in names)
    root_jar = os.path.join(pkg, "omni.ja")
    if os.path.exists(root_jar):
        rnames = jar_entries(root_jar) or set()
        if rnames:
            checks["errorpage_security_svg"] = any(
                n.endswith("illustrations/security-error.svg") for n in rnames)
    add(OK if checks.get("policies_engine") else FAIL, "能力",
        "企业策略引擎 %s" % ("存在（Extensions.Locked 可用）" if checks.get("policies_engine") else "缺失"))
    if "errorpage_security_svg" in checks:
        add(OK if checks["errorpage_security_svg"] else WARN, "能力",
            "错误页插画路径 %s" % ("存在" if checks["errorpage_security_svg"] else "变动，需重定向"))
    if "sidebar_verticaltabs" in checks:
        add(OK if checks["sidebar_verticaltabs"] else WARN, "能力",
            "原生竖向标签资源 %s" % ("存在（竖标签可基于原生）" if checks["sidebar_verticaltabs"] else "未发现，需自研侧栏"))
    if checks.get("sidebar_engine"):
        add(OK, "能力", "侧栏框架存在（chrome/browser/content/browser/sidebar/）")
    if checks.get("builtin_addons_dir"):
        add(OK, "能力", "内置扩展目录存在（可消除「未通过验证」提示）")
    return checks


# ---------------------------------------------------------------- main
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", required=True)
    ap.add_argument("--mode", choices=["auto", "lianyue", "esr"], default="auto")
    ap.add_argument("--json", dest="json_out")
    args = ap.parse_args()

    pkg = os.path.abspath(args.package)
    if not os.path.isdir(pkg):
        print("不是目录：%s" % pkg)
        return 2

    mode = args.mode
    if mode == "auto":
        mode = "lianyue" if os.path.exists(os.path.join(pkg, "build-info.json")) else "esr"

    omap = load_override_map()
    snap = {"package": pkg, "mode": mode}
    snap["versions"] = check_versions(pkg)
    snap["layout"] = check_layout(pkg)
    snap["omni"] = check_omni(pkg, omap, mode)
    snap["extensions"] = check_extensions(pkg)
    snap["policies"] = check_policies(pkg)
    snap["blocker"] = check_blocker(pkg)
    snap["adblock"] = check_adblock(pkg)
    snap["uuid_pinning"] = check_uuid_pinning(pkg)
    snap["brand"] = check_brand_residue(pkg)
    snap["core_name"] = check_core_name(pkg)
    snap["brand_assets"] = check_brand_assets(pkg)
    snap["appearance"] = check_appearance(pkg)
    snap["sidebar"] = check_sidebar(pkg)
    snap["tabs_tree"] = check_tabs_tree(pkg)
    snap["l10n"] = check_l10n(pkg)
    snap["api"] = check_api_surface(pkg)

    print("\n莲阅升级检查  %s  （模式：%s）\n" % (pkg, mode))
    sec = None
    for level, section, msg in results:
        if section != sec:
            print("【%s】" % section)
            sec = section
        print("  [%s] %s" % (level, msg))
    fails = [r for r in results if r[0] == FAIL]
    warns = [r for r in results if r[0] == WARN]
    print("\n合计：PASS %d / WARN %d / FAIL %d" % (
        len(results) - len(fails) - len(warns), len(warns), len(fails)))
    print("结论：%s" % ("可以升级" if not fails else "不能直接升级，先修 FAIL 项"))

    if args.json_out:
        snap["results"] = [{"level": l, "section": s, "message": m} for l, s, m in results]
        snap["summary"] = {"pass": len(results) - len(fails) - len(warns),
                           "warn": len(warns), "fail": len(fails)}
        outp = os.path.abspath(args.json_out)
        os.makedirs(os.path.dirname(outp), exist_ok=True)
        with io.open(outp, "w", encoding="utf-8") as f:
            json.dump(snap, f, ensure_ascii=False, indent=2)
        print("快照已写入：%s" % outp)
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
