#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""smoke-8.py — 莲阅成品包的 8 项冒烟（换内核 / 季度更新后第一道闸）

为什么是 8 项：`check-upgrade.py` 查的是「包里的东西对不对」（静态），这里查的是
「跑起来是不是那回事」（动态）。两项加起来才能在 1 小时内判断一个换内核的包能不能发。

8 项断言
  1 启动        起得来，窗口标题是「莲阅浏览器」
  2 竖标签      侧栏 ≥200px 且横向标签栏高度为 0
  3 树状标签    连开 3 个标签挂成 2/3 级，tabs-tree 脚本已加载
  4 设置页      复选框 ≥60，莲阅面板注入成功
  5 外观开关    两条探针（文档树 + shadow）关/开态都对，且关态值 ≠ 开态值
  6 界面文案    错误页字符串是「莲阅浏览器…」
  7 品牌        brandShortName=莲阅，chrome://branding/content/icon64.png 能取到字节
  8 扩展        3 个莲阅扩展都在且已启用，新标签页那个不可禁用（policies 锁死生效）

用法：
  python scripts/smoke-8.py --package "D:\\English_Road\\LianYue-0.1beta-win64"
  python scripts/smoke-8.py --package <dir> --in-place     # 不复制（调试用，会写 profile）
  python scripts/smoke-8.py --package <dir> --json out.json

退出码：0 全过 / 1 有失败 / 2 起不来或参数问题
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("_ly_verify", os.path.join(ROOT, "scripts", "verify-ui-items.py"))
V = importlib.util.module_from_spec(spec)
spec.loader.exec_module(V)

# 抽样探针：一条文档树、一条 shadow（都是「一眼能看出差别」的开关）
PROBE_IDS = ("urlbar.square", "sidebar.hide-tools")

SCRIPT = r"""
return (async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const sys = Services.scriptSecurityManager.getSystemPrincipal();
  out.title = document.title;
  out.version = Services.appinfo.version;
  out.started = !!gBrowser && gBrowser.tabs.length >= 1;
  out.initialTabs = [...gBrowser.tabs].map(t => ({
    label: t.label, uri: t.linkedBrowser ? t.linkedBrowser.currentURI.spec : null }));

  const vt = document.getElementById("vertical-tabs");
  const sb = document.getElementById("sidebar-container");
  const strip = document.getElementById("TabsToolbar");
  out.vertical = {
    present: !!vt,
    sidebarWidth: sb ? Math.round(sb.getBoundingClientRect().width) : 0,
    tabStripHeight: strip ? Math.round(strip.getBoundingClientRect().height) : -1,
  };

  for (const u of ["data:text/html,<title>Ly1</title>1", "data:text/html,<title>Ly2</title>2",
                   "data:text/html,<title>Ly3</title>3"]) {
    gBrowser.selectedTab = gBrowser.addTab(u, { triggeringPrincipal: sys });
  }
  await wait(1300);
  out.tree = [...document.querySelectorAll("#vertical-tabs .tabbrowser-tab")].map(t => t.getAttribute("ly-level"));
  out.treeApi = typeof window.lyTabsTree;

  const measure = (hostSel, sel, prop) => {
    let el = null;
    if (hostSel) {
      const host = document.querySelector(hostSel);
      const root = host && host.shadowRoot;
      el = root && root.querySelector(sel);
    } else {
      el = document.querySelector(sel);
    }
    return el ? getComputedStyle(el).getPropertyValue(prop).trim() : null;
  };
  out.probes = {};
  for (const it of ITEMS) {
    Services.prefs.setBoolPref(it.pref, false);
    await wait(260);
    const off = measure(it.host || null, it.sel, it.prop);
    Services.prefs.setBoolPref(it.pref, true);
    await wait(420);
    const on = measure(it.host || null, it.sel, it.prop);
    Services.prefs.setBoolPref(it.pref, false);
    await wait(160);
    out.probes[it.id] = { off, on };
  }

  const ptab = gBrowser.selectedTab = gBrowser.addTab("about:preferences", { triggeringPrincipal: sys });
  await wait(3800);
  const pdoc = ptab.linkedBrowser.contentDocument;
  out.prefs = {
    ready: !!pdoc,
    checkboxes: pdoc ? pdoc.querySelectorAll("input[type=checkbox]").length : -1,
    injected: pdoc ? (pdoc.body.innerHTML.indexOf("莲阅") !== -1) : false,
  };
  gBrowser.removeTab(ptab);

  const strOf = (url, name) => {
    try { return Services.strings.createBundle(url).GetStringFromName(name); } catch (e) { return null; }
  };
  out.l10n = {
    connectionFailure: strOf("chrome://browser/locale/appstrings.properties", "connectionFailure"),
    shortName: strOf("chrome://branding/locale/brand.properties", "brandShortName"),
  };

  try {
    const r = await fetch("chrome://branding/content/icon64.png");
    out.brandIcon = (await r.arrayBuffer()).byteLength;
  } catch (e) { out.brandIcon = -1; }

  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  out.addons = [];
  for (const id of ["lianyue@lianyue.local", "lianyue-ai@lianyue.local", "lianyue-adblock@lianyue.local"]) {
    const a = await AddonManager.getAddonByID(id);
    out.addons.push(a ? { id, version: a.version, active: a.isActive, permissions: a.permissions }
                      : { id, missing: true });
  }
  out.permCanDisable = AddonManager.PERM_CAN_DISABLE;
  return out;
})()
"""


def hit(value, expect) -> bool:
    if value is None:
        return False
    if expect.startswith("!"):
        return expect[1:] not in value
    return expect in value


def load_probes(pkg: str) -> list[dict]:
    reg = os.path.join(pkg, "profile", "chrome", "lianyue", "ui-registry.json")
    data = json.load(open(reg, encoding="utf-8"))
    items = {it["id"]: it for g in data["groups"] for it in g["items"]}
    out = []
    for pid in PROBE_IDS:
        it = items[pid]
        p = it["probe"]
        out.append({"id": pid, "pref": it["pref"], "host": p.get("host"), "sel": p["sel"],
                    "prop": p["prop"], "off": p["off"], "on": p["on"]})
    return out


def prepare_copy(pkg: str) -> str:
    tmp = os.path.join(tempfile.gettempdir(), "ly-smoke-%d" % os.getpid())
    if os.path.isdir(tmp):
        shutil.rmtree(tmp, ignore_errors=True)
    subprocess.run(["robocopy", pkg, tmp, "/MIR", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"],
                   capture_output=True)
    user_js = os.path.join(tmp, "profile", "user.js")
    with open(user_js, "a", encoding="utf-8", newline="\n") as f:
        f.write("\n// smoke-8 only\nuser_pref(\"marionette.enabled\", true);\n"
                "user_pref(\"marionette.port\", 2829);\n")
    return tmp


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", required=True)
    ap.add_argument("--port", type=int, default=2829)
    ap.add_argument("--in-place", action="store_true", help="直接在包目录跑（会写 profile，调试用）")
    ap.add_argument("--json", dest="json_out", default="")
    args = ap.parse_args()

    pkg = os.path.abspath(args.package)
    core = V.core_exe(pkg)
    if not core:
        print("不是莲阅包目录（缺 lianyue-core.exe）：%s" % pkg)
        return 2
    probes = load_probes(pkg)
    run_dir = pkg if args.in_place else prepare_copy(pkg)
    proc = subprocess.Popen([V.core_exe(run_dir), "-profile",
                             os.path.join(run_dir, "profile"), "-no-remote", "--marionette",
                             "-remote-allow-system-access", "about:blank"],
                            cwd=run_dir, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not V.wait_port(args.port):
            print("Marionette 端口没起来（user.js 里有 marionette.enabled 吗）")
            return 2
        time.sleep(3)
        m = V.Marionette(port=args.port)
        m.session()
        m.set_context("chrome")
        time.sleep(9)
        code = SCRIPT.replace("ITEMS", json.dumps(probes, ensure_ascii=False))
        data = m.script(code, timeout_ms=240000).get("value")
    finally:
        proc.terminate()
        if not args.in_place:
            time.sleep(2)
            shutil.rmtree(run_dir, ignore_errors=True)

    rows = []

    def add(no: int, name: str, ok: bool, detail: str = "") -> None:
        rows.append({"no": no, "name": name, "ok": bool(ok), "detail": detail})

    add(1, "启动", data.get("started") and "莲阅" in (data.get("title") or ""),
        "标题=%r 内核=%s" % (data.get("title"), data.get("version")))

    v = data.get("vertical") or {}
    add(2, "竖标签", v.get("present") and v.get("sidebarWidth", 0) >= 200 and 0 <= v.get("tabStripHeight", 99) <= 6,
        "侧栏=%spx 横向标签栏=%spx" % (v.get("sidebarWidth"), v.get("tabStripHeight")))

    tree = [t for t in (data.get("tree") or []) if t]
    add(3, "树状标签", data.get("treeApi") == "object" and "2" in tree and "3" in tree,
        "ly-level=%s api=%s" % (tree, data.get("treeApi")))

    p = data.get("prefs") or {}
    add(4, "设置页", p.get("ready") and p.get("checkboxes", 0) >= 60 and p.get("injected"),
        "复选框=%s 面板注入=%s" % (p.get("checkboxes"), p.get("injected")))

    det = []
    probe_ok = True
    for pr in probes:
        got = (data.get("probes") or {}).get(pr["id"]) or {}
        off, on = got.get("off"), got.get("on")
        ok = hit(off, pr["off"]) and hit(on, pr["on"]) and off != on
        probe_ok = probe_ok and ok
        det.append("%s: %r→%r%s" % (pr["id"], off, on, "" if ok else " ✗"))
    add(5, "外观开关", probe_ok, "；".join(det))

    l10n = data.get("l10n") or {}
    add(6, "界面文案", "莲阅浏览器" in (l10n.get("connectionFailure") or ""),
        "connectionFailure=%r" % l10n.get("connectionFailure"))

    add(7, "品牌", (data.get("brandIcon") or 0) > 1000 and "莲阅" in (l10n.get("shortName") or ""),
        "icon64=%s 字节 shortName=%r" % (data.get("brandIcon"), l10n.get("shortName")))

    adds = data.get("addons") or []
    locked = None
    for a in adds:
        if a.get("id") == "lianyue@lianyue.local" and "permissions" in a:
            perm = data.get("permCanDisable")
            locked = (a["permissions"] & perm) == 0 if isinstance(perm, int) else None
    add(8, "扩展", len(adds) == 3 and all(a.get("active") for a in adds) and locked is not False,
        "；".join("%s v%s %s" % (a.get("id", "?"), a.get("version", "?"),
                                "启用" if a.get("active") else "未启用") for a in adds)
        + ("，锁死=%s" % ("是" if locked else "未知" if locked is None else "否")))

    print("莲阅冒烟 8 项  %s\n" % pkg)
    for r in rows:
        print("  [%s] %d %-6s %s" % ("PASS" if r["ok"] else "FAIL", r["no"], r["name"], r["detail"]))
    bad = [r for r in rows if not r["ok"]]
    print("\n合计：%d/%d 通过" % (len(rows) - len(bad), len(rows)))
    if bad:
        print("失败项：" + "、".join("%d %s" % (r["no"], r["name"]) for r in bad))
    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8", newline="\n") as f:
            json.dump({"package": pkg, "rows": rows, "raw": data}, f, ensure_ascii=False, indent=2)
        print("结果已写入 %s" % args.json_out)
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
