#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
verify-ui-items.py — 莲阅外观开关「逐项对拍」

做什么
  读 profile/chrome/lianyue/ui-registry.json 里的 65 个开关，逐个：
     全关 → 量信号 → 只开这一项 → 量信号 → 复原
  按每条自带的 probe（sel/host + prop + off/on）判断是否真的生效。

为什么要有这个脚本
  外观开关最难的不是写规则，而是「点了到底有没有反应」。
  65 个开关 × (文档树 / shadow 树) × (CSS 优先级 / 设计令牌 / 基线值)
  靠眼睛点一遍是查不完的，所以每个开关在登记表里自带一条机器信号：
     probe.sel      文档树里的选择器（或 probe.host + probe.sel 去 shadow 里找）
     probe.prop     getComputedStyle 的属性
     probe.off/on   关态 / 开态期望值里的子串；以 ! 开头表示「必须不含」
  脚本还要求「关态值 ≠ 开态值」，防止规则空转（改了值但界面没变样）。

前置
  浏览器要以 Marionette 启动，并且 profile/user.js 里写了：
     user_pref("marionette.enabled", true);
     user_pref("marionette.port", 2829);

用法
  python scripts/verify-ui-items.py --package "D:\\...\\LianYue-1.0beta-win64"
  python scripts/verify-ui-items.py --package <dir> --keep     # 跑完不退出浏览器

退出码
  0 = 全部开关都对拍通过    1 = 有开关对拍失败    2 = 参数/连接问题
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import socket
import subprocess
import sys
import time

OK, BAD = "PASS", "FAIL"


def core_exe(pkg: str) -> str | None:
    """成品包里的内核路径：lianyue-core.exe（1.2beta 起），退回旧包的 firefox.exe。"""
    for name in ("lianyue-core.exe", "firefox.exe"):
        p = os.path.join(pkg, name)
        if os.path.exists(p):
            return p
    return None


class Marionette:
    """极简 Marionette 客户端（协议：接上后服务器先发 '<长度>:<json>' 帧）。"""

    def __init__(self, host: str = "127.0.0.1", port: int = 2829, timeout: int = 60):
        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.sock.settimeout(timeout)
        self.buf = b""
        self.hello = self._read_frame()
        self.msgid = 0

    def _read_frame(self):
        while b":" not in self.buf:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise RuntimeError("marionette 连接断开")
            self.buf += chunk
        n, rest = self.buf.split(b":", 1)
        n = int(n)
        while len(rest) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise RuntimeError("marionette 连接断开")
            rest += chunk
        self.buf = rest[n:]
        return json.loads(rest[:n].decode("utf-8"))

    def _send(self, name, params=None):
        self.msgid += 1
        payload = json.dumps([0, self.msgid, name, params or {}]).encode("utf-8")
        self.sock.sendall(str(len(payload)).encode() + b":" + payload)
        while True:
            msg = self._read_frame()
            if msg[0] == 1 and msg[1] == self.msgid:
                return msg

    def cmd(self, name, params=None):
        msg = self._send(name, params)
        if msg[2]:
            raise RuntimeError("%s: %s" % (name, json.dumps(msg[2], ensure_ascii=False)[:400]))
        return msg[3]

    def session(self):
        return self.cmd("WebDriver:NewSession", {"capabilities": {}})

    def set_context(self, ctx):
        return self.cmd("Marionette:SetContext", {"value": ctx})

    def script(self, code, args=None, timeout_ms=20000):
        return self.cmd("WebDriver:ExecuteScript", {
            "script": code, "args": args or [], "scriptTimeout": timeout_ms, "newSandbox": True,
        })


PREP = r"""
return (async () => {
const win = Services.wm.getMostRecentWindow("navigator:browser");
const gb = win.gBrowser, ss = Services.scriptSecurityManager;
const sleep = ms => new Promise(r => win.setTimeout(r, ms));
for (let i = 0; i < 2; i++) {
  gb.addTab("about:blank", { triggeringPrincipal: ss.getSystemPrincipal() });
  await sleep(250);
}
gb.selectedBrowser.loadURI(Services.io.newURI("data:text/html,<title>ui-probe</title><h1>ui</h1>"),
  { triggeringPrincipal: ss.getSystemPrincipal() });
await sleep(1500);
return "ok";
})();
"""

RUNNER = r"""
return (async () => {
const items = JSON.parse(arguments[0]);
const win = Services.wm.getMostRecentWindow("navigator:browser");
const doc = win.document;
const prefs = Services.prefs;
const sleep = ms => new Promise(r => win.setTimeout(r, ms));
function g(el, prop) { try { return win.getComputedStyle(el).getPropertyValue(prop).trim(); } catch (e) { return "ERR"; } }
function hit(v, exp) { return exp.charAt(0) === "!" ? v.indexOf(exp.slice(1)) === -1 : v.indexOf(exp) !== -1; }
function deepQuery(root, sel) {
  let el = null;
  try { el = root.querySelector(sel); } catch (e) { return null; }
  if (el) return el;
  let all;
  try { all = root.querySelectorAll("*"); } catch (e) { return null; }
  for (const e of all) {
    if (!e.shadowRoot) continue;
    const r = deepQuery(e.shadowRoot, sel);
    if (r) return r;
  }
  return null;
}
function measure(p) {
  let el = null;
  if (p.host) {
    const host = doc.querySelector(p.host) || deepQuery(doc, p.host);
    if (!host || !host.shadowRoot) return "MISSING-HOST";
    el = p.sel ? deepQuery(host.shadowRoot, p.sel) : host;
  } else {
    try { el = doc.querySelector(p.sel); } catch (e) { el = null; }
  }
  if (!el) return "MISSING";
  return g(el, p.prop);
}
const out = [];
for (const it of items) {
  const p = it.probe;
  const res = { id: it.id, scope: it.scope, sel: p.host ? (p.host + " >> " + p.sel) : p.sel,
                prop: p.prop, expOff: p.off, expOn: p.on };
  // 先把所有开关关掉，免得上一条的 class 污染这一条的「关态」
  for (const other of items) { try { prefs.setBoolPref(other.pref, false); } catch (e) {} }
  await sleep(140);
  res.off = measure(p);
  try { prefs.setBoolPref(it.pref, true); } catch (e) {}
  await sleep(140);
  res.on = measure(p);
  const okOff = hit(res.off, p.off);
  const okOn = hit(res.on, p.on);
  const differs = res.off !== res.on;
  const clsApplied = doc.documentElement.classList.contains(it.class);
  res.ok = okOff && okOn && differs && clsApplied;
  res.why = [];
  if (!okOff) res.why.push("关态值不符(" + res.off + ")");
  if (!okOn) res.why.push("开态值不符(" + res.on + ")");
  if (!differs) res.why.push("没有变化");
  if (!clsApplied) res.why.push("class 没加上");
  out.push(res);
}
for (const it of items) { try { prefs.setBoolPref(it.pref, false); } catch (e) {} }
await sleep(200);
const inj = win.lyUiInject
  ? { count: win.lyUiInject.count(), css: win.lyUiInject.cssLength(), err: win.lyUiInject.error,
      hosts: win.lyUiInject.hosts().length, classes: win.lyUiInject.classes().length }
  : null;
const roots = doc.querySelectorAll("sidebar-main, menupopup, panel, arrowscrollbox");
let withShadow = 0, withStyle = 0;
for (const h of roots) {
  if (!h.shadowRoot) continue;
  withShadow++;
  if (h.shadowRoot.querySelector('style[data-ly-ui="1"]')) withStyle++;
}
return JSON.stringify({ results: out, inject: inj, shadow: { withShadow, withStyle },
                        leftover: doc.documentElement.getAttribute("class") || "" });
})();
"""


def wait_port(port: int, seconds: int = 90) -> bool:
    end = time.time() + seconds
    while time.time() < end:
        try:
            socket.create_connection(("127.0.0.1", port), timeout=2).close()
            return True
        except OSError:
            time.sleep(1)
    return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", required=True, help="莲阅成品包目录（含 firefox.exe 与 profile/）")
    ap.add_argument("--port", type=int, default=2829)
    ap.add_argument("--keep", action="store_true", help="跑完不关浏览器")
    ap.add_argument("--json", help="把结果另存一份 JSON")
    args = ap.parse_args()

    pkg = os.path.abspath(args.package)
    prof = os.path.join(pkg, "profile")
    reg_path = os.path.join(prof, "chrome", "lianyue", "ui-registry.json")
    if not os.path.exists(reg_path):
        sys.stderr.write("找不到 %s\n" % reg_path)
        return 2
    data = json.load(open(reg_path, encoding="utf-8"))
    items = [it for g in data["groups"] for it in g["items"]]

    exe = core_exe(pkg)
    if not exe:
        sys.stderr.write("找不到内核 exe（lianyue-core.exe / firefox.exe）：%s\n" % pkg)
        return 2

    proc = subprocess.Popen([exe, "-profile", prof, "-no-remote",
                             "--marionette", "-remote-allow-system-access", "about:blank"],
                            cwd=pkg, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if not wait_port(args.port):
        sys.stderr.write("Marionette 端口 %d 没起来（profile/user.js 里要写 marionette.enabled）\n" % args.port)
        proc.terminate()
        return 2

    m = Marionette(port=args.port)
    m.session()
    m.set_context("chrome")
    time.sleep(9)
    try:
        m.script(PREP, timeout_ms=60000)
        d = json.loads(m.script(RUNNER, args=[json.dumps(items, ensure_ascii=False)],
                                timeout_ms=240000).get("value"))
    finally:
        if not args.keep:
            proc.terminate()

    rows = d["results"]
    bad = [r for r in rows if not r["ok"]]
    print("== 注入通道 ==")
    print("  " + json.dumps(d["inject"], ensure_ascii=False))
    print("  shadow root：" + json.dumps(d["shadow"], ensure_ascii=False))
    print("  复位后 <html class>=%r" % d["leftover"])
    print("\n== 逐项对拍：%d/%d 通过 ==" % (len(rows) - len(bad), len(rows)))
    for r in rows:
        print("  [%s] %-22s %-46s %-22s %-16r -> %r" %
              (OK if r["ok"] else BAD, r["id"], r["sel"][:46], r["prop"], r["off"], r["on"]))
        if not r["ok"]:
            print("         期望 off~%r on~%r：%s" % (r["expOff"], r["expOn"], "；".join(r["why"])))
    if bad:
        print("\n== 失败清单 ==")
        for r in bad:
            print("  %-22s %s" % (r["id"], "；".join(r["why"])))
    if args.json:
        open(args.json, "w", encoding="utf-8").write(json.dumps(d, ensure_ascii=False, indent=2) + "\n")
        print("\n结果已写入 %s" % args.json)
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
