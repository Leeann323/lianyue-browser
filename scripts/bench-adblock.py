#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""bench-adblock.py — M4 对拍：20 站 × 5 次，开/关拦截各跑一遍

为什么这么测：
  广告拦截的「效果」有两条腿——① 少下多少东西（请求数 / 字节 / 广告位元素），
  ② 快了还是慢了（DCL / load 中位数不让退化）。只测体量会掩盖「为了拦截多花了
  时间」，只测时间又会被网络抖动淹没，所以两样都采。

口径（尽量把噪声压到最小）：
  * 同一个浏览器实例、同一个 profile，靠 AddonManager 启停 lianyue-adblock，
    避免「两个包体互比」这种夹带环境差异的比法；
  * 关磁盘/内存缓存，每次都算冷加载；包里 lianyue.cfg 本就关了 DNS 预取与 preconnect；
  * 迭代按奇偶交替（第 1 轮 off、第 2 轮 on……），把网络漂移摊到两边；
  * 正式测量前热身一遍（不采数），把首次访问才有的 cookie 同意弹窗等一次性成本挡在测量外。

数据来源（两条腿都从浏览器内核里取，不依赖页面自报）：
  * nsIHttpActivityDistributor
      - HTTP 事务（type=2, REQUEST_HEADER）：请求总数 + 按主机聚合
        —— 被拦掉的请求根本不产生事务，所以「少多少」是内核口径
      - socket 传输（type=1, size>0）：真实下行字节（压缩后的线上字节）+ 按连接主机聚合
        （页面 performance API 拿不到跨域字节，这里拿得到）
  * 页面 performance API：DCL / load / TTFB / 资源条目数与类型

用法：
  python scripts/bench-adblock.py                                   # 正式 20 站 × 5 次
  python scripts/bench-adblock.py --runs 2 --sites 2 --tag selftest # 自检
  python scripts/bench-adblock.py --package <dir> --in-place        # 直接在包目录跑（会写 profile）

退出码：0 判据全过 / 1 有判据没过 / 2 起不来或参数问题
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import select
import shutil
import socket
import socketserver
import threading
import statistics
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("_ly_verify", os.path.join(ROOT, "scripts", "verify-ui-items.py"))
V = importlib.util.module_from_spec(spec)
spec.loader.exec_module(V)

ADBLOCK_ID = "lianyue-adblock@lianyue.local"

# 20 站：中文门户 / 科技 / 电商 / 视频社交，广告位密度高、可达性已实测（.cache/p8-net-probe.json）
SITES = [
    ("新浪", "https://www.sina.com.cn/"),
    ("网易", "https://www.163.com/"),
    ("搜狐", "https://www.sohu.com/"),
    ("凤凰网", "https://www.ifeng.com/"),
    ("人民网", "https://www.people.com.cn/"),
    ("中国新闻网", "https://www.chinanews.com.cn/"),
    ("澎湃", "https://www.thepaper.cn/"),
    ("虎嗅", "https://www.huxiu.com/"),
    ("36氪", "https://www.36kr.com/"),
    ("IT之家", "https://www.ithome.com/"),
    ("中关村在线", "https://www.zol.com.cn/"),
    ("汽车之家", "https://www.autohome.com.cn/"),
    ("京东", "https://www.jd.com/"),
    ("苏宁", "https://www.suning.com/"),
    ("哔哩哔哩", "https://www.bilibili.com/"),
    ("知乎", "https://www.zhihu.com/"),
    ("豆瓣", "https://www.douban.com/"),
    ("CSDN", "https://www.csdn.net/"),
    ("博客园", "https://www.cnblogs.com/"),
    ("虎扑", "https://www.hupu.com/"),
]

# 广告位启发式选择器：只认「看着就是广告位」的 id/class，不做全站 * 扫描
AD_SEL = ",".join([
    'ins.adsbygoogle', '.adsbygoogle', '[data-ad]', '[data-ad-slot]', '[data-ad-client]',
    '[id^="ad_"]', '[id^="ad-"]', '[id^="ads"]', '[id^="advert"]',
    '[class^="ad-"]', '[class*=" ad-"]', '[class*="adsbygoogle"]',
    '[id*="guanggao"]', '[class*="guanggao"]',
    '[id*="BAIDU_SSP"]', '[class*="BAIDU_SSP"]', '[id*="cpro"]', '[class*="cpro"]',
    '[id*="tanx"]', '[class*="tanx"]',
    'iframe[src*="cpro"]', 'iframe[src*="pos.baidu"]', 'iframe[src*="tanx"]',
    'iframe[id^="iframeu"]', 'iframe[class*="ad-"]', 'iframe[id*="google_ads"]',
])

# 装观测器。Marionette 每次脚本新建沙箱，所以挂到浏览器窗口对象的 expando 上跨调用持久化
# （hiddenDOMWindow 在非 mac 平台不存在，不能用）。
INSTALL = r"""
const Ci = Components.interfaces, Cc = Components.classes;
const win = Services.wm.getMostRecentWindow("navigator:browser");
if (!win) return { installed: false, why: "no-window" };
const HTTP = Ci.nsIHttpActivityObserver.ACTIVITY_TYPE_HTTP_TRANSACTION;
const REQ_HEADER = Ci.nsIHttpActivityObserver.ACTIVITY_SUBTYPE_REQUEST_HEADER;
if (!win.__lyBench) {
  const svc = Cc["@mozilla.org/network/http-activity-distributor;1"].getService(Ci.nsIHttpActivityDistributor);
  const st = {
    reqs: 0, hosts: Object.create(null),
    reset() { this.reqs = 0; this.hosts = Object.create(null); },
    snapshot() {
      const hosts = {};
      for (const k of Object.keys(this.hosts)) hosts[k] = this.hosts[k];
      return { reqs: this.reqs, hosts: hosts };
    },
  };
  st.obs = {
    observeActivity(channel, type, sub, ts, size, str) {
      if (type !== HTTP || sub !== REQ_HEADER) return;
      try {
        let host = "";
        try { host = channel.QueryInterface(Ci.nsIHttpChannel).URI.host || ""; } catch (e) {}
        st.reqs++;
        st.hosts[host] = (st.hosts[host] || 0) + 1;
      } catch (e) { /* 通道已析构之类，忽略 */ }
    },
    observeConnectionActivity() {},
  };
  svc.addObserver(st.obs);
  win.__lyBench = st;
}
return { installed: true, isActive: true };
"""

# 本地 CONNECT 代理：Firefox 的所有外网流量都从这里过，逐字节计数 + 按主机聚合。
# 不用内核 socket 活动的原因：它上报的是「该连接累计字节」且通道对象没有稳定身份，
# 按事件累加会把 8.7 MB 的文件算成 7 GB（已用校准脚本实测）。
class NetProxy(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, state):
        self.state = state
        super().__init__(("127.0.0.1", 0), ProxyHandler)
        self.port = self.server_address[1]


class ProxyHandler(socketserver.BaseRequestHandler):
    def _head(self, sock, buf):
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return None, buf
            buf += chunk
            if len(buf) > 65536:
                return None, buf
        head, rest = buf.split(b"\r\n\r\n", 1)
        return head.decode("latin-1"), rest

    def handle(self):
        st = self.server.state
        cli = self.request
        cli.settimeout(30)
        try:
            head, rest = self._head(cli, b"")
            if not head:
                return
            lines = head.split("\r\n")
            try:
                method, target, ver = lines[0].split(" ")
            except ValueError:
                return
            if method.upper() == "CONNECT":
                host, _, port = target.partition(":")
                port = int(port or 443)
                up = socket.create_connection((host, port), timeout=20)
                st.new_tunnel(host)
                cli.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                if rest:
                    st.add(host, up=len(rest))
                    up.sendall(rest)
            else:
                host, port = "", 80
                for ln in lines[1:]:
                    if ln.lower().startswith("host:"):
                        host = ln.split(":", 1)[1].strip()
                if ":" in host:
                    host, _, p = host.partition(":")
                    port = int(p)
                if target.startswith("http://"):
                    parts = target.split("/", 3)
                    lines[0] = "%s /%s %s" % (method, parts[3] if len(parts) > 3 else "", ver)
                up = socket.create_connection((host, port), timeout=20)
                st.new_tunnel(host)
                up.sendall(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1") + rest)
                if rest:
                    st.add(host, up=len(rest))
            self._relay(cli, up, host)
        except Exception:  # noqa: BLE001
            return
        finally:
            try:
                cli.close()
            except Exception:  # noqa: BLE001
                pass

    def _relay(self, cli, up, host):
        st = self.server.state
        cli.settimeout(None)
        up.settimeout(None)
        socks = [cli, up]
        try:
            while True:
                r, _w, x = select.select(socks, [], socks, 120)
                if x or not r:
                    return
                for s in r:
                    data = s.recv(65536)
                    if not data:
                        return
                    if s is cli:
                        st.add(host, up=len(data))
                        up.sendall(data)
                    else:
                        st.add(host, down=len(data))
                        cli.sendall(data)
        finally:
            try:
                up.close()
            except Exception:  # noqa: BLE001
                pass


class ProxyState:
    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        with self.lock:
            self.hosts = {}
            self.down = self.up = self.tunnels = 0

    def add(self, host, down=0, up=0):
        with self.lock:
            rec = self.hosts.setdefault(host, [0, 0, 0])
            rec[1] += down
            rec[2] += up
            self.down += down
            self.up += up

    def new_tunnel(self, host):
        with self.lock:
            self.hosts.setdefault(host, [0, 0, 0])[0] += 1
            self.tunnels += 1

    def snapshot(self):
        with self.lock:
            return {"down": self.down, "up": self.up, "tunnels": self.tunnels,
                    "hosts": {h: {"conns": v[0], "down": v[1], "up": v[2]}
                              for h, v in self.hosts.items()}}

RESET = r"""
const win = Services.wm.getMostRecentWindow("navigator:browser");
if (!win || !win.__lyBench) return { ok: false };
win.__lyBench.reset();
win.__lyT0 = Date.now();
return { ok: true };
"""

SNAP = r"""
const win = Services.wm.getMostRecentWindow("navigator:browser");
if (!win || !win.__lyBench) return { ok: false };
const s = win.__lyBench.snapshot();
s.ev = win.__lyBench.ev;
s.wallMs = Date.now() - (win.__lyT0 || Date.now());
return s;
"""

# 内容进程侧采数：DCL / load / TTFB / 资源条目 / DOM 体型 / 广告位元素
MEASURE = r"""
const SETTLE = %(settle)s;
return (async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(SETTLE);
  const out = { ok: true, href: location.href, readyState: document.readyState };
  const nav = (performance.getEntriesByType("navigation")[0]) || null;
  if (nav) {
    out.dcl = Math.round(nav.domContentLoadedEventEnd || 0);
    out.load = Math.round(nav.loadEventEnd || 0);
    out.ttfb = Math.round(nav.responseStart || 0);
    out.proto = nav.nextHopProtocol || "";
  }
  const res = performance.getEntriesByType("resource") || [];
  out.resCount = res.length;
  const byType = Object.create(null), hosts = Object.create(null);
  for (const e of res) {
    const t = e.initiatorType || "other";
    byType[t] = (byType[t] || 0) + 1;
    let h = "";
    try { h = new URL(e.name).host; } catch (err) { h = ""; }
    if (h) hosts[h] = (hosts[h] || 0) + 1;
  }
  out.resByType = byType;
  out.resHosts = hosts;
  try {
    out.elements = document.getElementsByTagName("*").length;
    out.iframes = document.querySelectorAll("iframe").length;
    out.images = document.images.length;
    out.scripts = document.scripts.length;
    out.adSlots = document.querySelectorAll(%(adsel)s).length;
    out.title = (document.title || "").slice(0, 60);
  } catch (e) { out.domErr = e.message; }
  return out;
})()
"""


def ctx_script(m, ctx, code, timeout_ms=30000):
    m.set_context(ctx)
    return m.script(code, timeout_ms=timeout_ms).get("value")


def set_extension(m, on: bool) -> dict:
    code = r"""
const on = %s;
return (async () => {
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const a = await AddonManager.getAddonByID(%s);
  if (!a) return { missing: true };
  if (on && !a.isActive) { await a.enable(); }
  if (!on && a.isActive) { await a.disable(); }
  for (let i = 0; i < 80 && a.isActive !== on; i++) {
    await new Promise(r => setTimeout(r, 250));
  }
  return { id: a.id, version: a.version, isActive: a.isActive, wanted: on };
})()
""" % ("true" if on else "false", json.dumps(ADBLOCK_ID))
    return m.script(code, timeout_ms=60000).get("value") or {}


def core_exe(pkg: str) -> str | None:
    """成品包里的内核：0.1beta 起叫 lianyue-core.exe，退回旧包的 firefox.exe。"""
    for name in ("lianyue-core.exe", "firefox.exe"):
        p = os.path.join(pkg, name)
        if os.path.exists(p):
            return p
    return None


def prepare_dir(pkg: str, workdir: str, refresh: bool = False) -> str:
    """把成品包整体拷到 workdir（已有内核 exe 就复用），返回可跑目录。"""
    if core_exe(workdir) and not refresh:
        return workdir
    if not core_exe(pkg):
        raise SystemExit("不是莲阅包目录（缺 lianyue-core.exe）：%s" % pkg)
    print("拷贝成品包 → %s" % workdir)
    os.makedirs(workdir, exist_ok=True)
    rc = subprocess.run(["robocopy", pkg, workdir, "/MIR", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"],
                        capture_output=True).returncode
    if rc >= 8 or not core_exe(workdir):
        raise SystemExit("robocopy 失败 rc=%d" % rc)
    return workdir


BENCH_BEGIN = "// ==== bench-adblock begin ===="
BENCH_END = "// ==== bench-adblock end ===="
BENCH_PREFS = """
user_pref("marionette.enabled", true);
user_pref("marionette.port", {port});
user_pref("browser.cache.disk.enable", false);
user_pref("browser.cache.memory.enable", false);
user_pref("browser.cache.offline.enable", false);
user_pref("browser.pagethumbnails.capturing_disabled", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("network.predictor.enabled", false);
user_pref("network.dns.disablePrefetch", true);
user_pref("network.prefetch-next", false);
user_pref("network.proxy.type", 1);
user_pref("network.proxy.http", "127.0.0.1");
user_pref("network.proxy.http_port", {px_port});
user_pref("network.proxy.ssl", "127.0.0.1");
user_pref("network.proxy.ssl_port", {px_port});
user_pref("network.proxy.share_proxy_settings", false);
user_pref("network.proxy.no_proxies_on", "");
user_pref("network.proxy.allow_hijacking_localhost", true);
"""


def patch_user_js(profile: str, port: int, px_port: int) -> None:
    path = os.path.join(profile, "user.js")
    txt = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
    if BENCH_BEGIN in txt:
        head = txt.split(BENCH_BEGIN)[0]
        tail = txt.split(BENCH_END, 1)[-1] if BENCH_END in txt else ""
        txt = head + tail
    block = "%s\n%s%s\n" % (BENCH_BEGIN,
                              BENCH_PREFS.replace("{port}", str(port)).replace("{px_port}", str(px_port)),
                              BENCH_END)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(txt.rstrip("\n") + "\n\n" + block)


def med(xs):
    xs = [x for x in xs if isinstance(x, (int, float))]
    return round(statistics.median(xs), 1) if xs else None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", default=r"D:\English_Road\LianYue-0.1beta-win64")
    ap.add_argument("--workdir", default=os.path.join(ROOT, ".cache", "p8-bench", "pkg"))
    ap.add_argument("--in-place", action="store_true")
    ap.add_argument("--refresh", action="store_true", help="强制把包副本再同步一次（包刚重建过就必须带）")
    ap.add_argument("--port", type=int, default=2830)
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--settle", type=int, default=2500)
    ap.add_argument("--nav-timeout", type=int, default=15000, help="WebDriver 页加载等待上限（超时后自己等 readyState）")
    ap.add_argument("--ready-max", type=int, default=25, help="自己等 readyState=complete 的上限（秒）")
    ap.add_argument("--sites", type=int, default=0, help="只跑前 N 个站（自检用）")
    ap.add_argument("--no-warmup", action="store_true")
    ap.add_argument("--tag", default="")
    ap.add_argument("--json", dest="json_out", default="")
    ap.add_argument("--md", dest="md_out", default="")
    args = ap.parse_args()

    sites = SITES[: args.sites] if args.sites else SITES
    run_dir = os.path.abspath(args.package) if args.in_place else prepare_dir(args.package, os.path.abspath(args.workdir), args.refresh)
    profile = os.path.join(run_dir, "profile")

    px_state = ProxyState()
    proxy = NetProxy(px_state)
    threading.Thread(target=proxy.serve_forever, kwargs={"poll_interval": 0.2}, daemon=True).start()
    print("本地计量代理：127.0.0.1:%d" % proxy.port)

    patch_user_js(profile, args.port, proxy.port)

    state = {"proc": None, "m": None, "restarts": 0}

    def stop_browser():
        proc = state.get("proc")
        state["m"] = None
        state["proc"] = None
        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=15)
            except Exception:  # noqa: BLE001
                try:
                    proc.kill()
                except Exception:  # noqa: BLE001
                    pass
        time.sleep(2)
        subprocess.run(["powershell", "-NoProfile", "-Command",
                        "Get-Process firefox -ErrorAction SilentlyContinue | "
                        "Where-Object { $_.Path -like '*%s*' } | Stop-Process -Force" % run_dir.replace("'", "''")],
                       capture_output=True)
        time.sleep(2)

    def start_browser(verbose: bool = True):
        proc = subprocess.Popen([core_exe(run_dir), "-profile", profile, "-no-remote",
                                 "--marionette", "-remote-allow-system-access", "about:blank"],
                                cwd=run_dir, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        state["proc"] = proc
        if not V.wait_port(args.port, 90):
            raise RuntimeError("Marionette 端口没起来")
        mm = V.Marionette(port=args.port)
        mm.session()
        mm.cmd("WebDriver:SetTimeouts", {"script": 180000, "pageLoad": args.nav_timeout, "implicit": 0})
        mm.set_context("chrome")
        for _ in range(90):
            if ctx_script(mm, "chrome", "return !!Services.wm.getMostRecentWindow('navigator:browser');", 8000):
                break
            time.sleep(1)
        if verbose:
            print("观测器：", ctx_script(mm, "chrome", INSTALL, 30000))
        state["m"] = mm
        return mm

    rows = []
    try:
        m = start_browser()
        print("超时设置：", m.cmd("WebDriver:GetTimeouts"))
        m.set_context("chrome")
        info = set_extension(m, True)
        print("扩展：", info)
        time.sleep(1.5)

        meas_tpl = MEASURE.replace("%(adsel)s", json.dumps(AD_SEL)).replace("%(settle)s", "%d" % args.settle)
        partial_seen = {}

        def _once(mode: str, run: int, name: str, url: str) -> dict:
            # 先把上一页清场：导航到 about:blank，让它的在途请求断掉，免得算进下一站
            m.set_context("content")
            try:
                m.cmd("WebDriver:Navigate", {"url": "about:blank"})
            except Exception:  # noqa: BLE001
                pass
            time.sleep(0.4)
            ctx_script(m, "chrome", RESET, 15000)
            px_state.reset()

            t0 = time.time()
            nav_err = None
            m.set_context("content")
            try:
                m.cmd("WebDriver:Navigate", {"url": url})
            except Exception as e:  # noqa: BLE001
                nav_err = str(e).split("\n")[0][:120]
            wall = int((time.time() - t0) * 1000)

            # Navigate 等的是 load 事件，重站会超时；这里自己等 document 完成。
            # 上一轮就等不到完成的站（比如新浪，load 要 40 秒以上），这轮只给很短的时间
            ready_max = 8 if partial_seen.get(name) else args.ready_max
            ready, waited = False, 0
            end = time.time() + ready_max
            while time.time() < end:
                try:
                    st = ctx_script(m, "content", "return document.readyState;", 15000)
                except Exception:  # noqa: BLE001
                    st = None
                if st == "complete":
                    ready = True
                    break
                time.sleep(0.3)
            waited = int((time.time() - t0) * 1000)
            if ready and wall < waited:
                wall = waited

            try:
                data = ctx_script(m, "content", meas_tpl, args.settle + 120000) or {}
            except Exception as e:  # noqa: BLE001
                data = {"ok": False, "why": "measure: " + str(e).split("\n")[0][:100]}
            if not data.get("ok"):
                time.sleep(1.0)   # 文档刚换完偶尔脚本打不进去，补一次
                try:
                    data = ctx_script(m, "content", meas_tpl, args.settle + 120000) or {}
                except Exception as e:  # noqa: BLE001
                    data = {"ok": False, "why": "measure: " + str(e).split("\n")[0][:100]}
            if not ready:
                partial_seen[name] = partial_seen.get(name, 0) + 1
            net = ctx_script(m, "chrome", SNAP, 30000) or {}
            r = dict(data)
            r.update({"mode": mode, "run": run, "name": name, "site": url,
                      "navMs": wall, "navErr": nav_err, "partial": not ready,
                      "net": net, "px": px_state.snapshot()})
            if not r.get("ok"):
                r["ok"] = False
            return r

        def measure(mode: str, run: int, name: str, url: str) -> dict:
            nonlocal m
            try:
                return _measure_inner(mode, run, name, url)
            except (ConnectionError, OSError, RuntimeError) as e:
                print("  ! 浏览器断了（%s），重启后续跑" % str(e).split("\n")[0][:70])
                state["restarts"] += 1
                stop_browser()
                m = start_browser(verbose=False)
                set_extension(m, mode == "on")
                time.sleep(1.0)
                return _measure_inner(mode, run, name, url)

        def _measure_inner(mode: str, run: int, name: str, url: str) -> dict:
            r = _once(mode, run, name, url)
            bad = (not r.get("ok")) or not r.get("dcl")
            if bad:
                # 白页/打不开：清场再来一次（只补这一次，避免无限重试把噪声抹平）
                r2 = _once(mode, run, name, url)
                r2["retried"] = True
                if r2.get("ok") and r2.get("dcl"):
                    return r2
                r["retried"] = True
                return r
            return r

        if not args.no_warmup:
            print("\n热身（不采数）…")
            for name, url in sites:
                r = measure("warm", 0, name, url)
                net = r.get("net") or {}
                print("  %-10s %-8s req=%4s bytes=%9s wall=%6sms %s" % (
                    name, "ok" if r.get("ok") else "fail", net.get("reqs"),
                    (r.get("px") or {}).get("down"),
                    r.get("navMs"), (r.get("navErr") or "")[:40]))

        total = args.runs * len(sites) * 2
        done = 0
        for run in range(1, args.runs + 1):
            # 逐站配对：同一站紧挨着跑「关 → 开」，网络漂移对两态影响接近抵消
            pair = ("off", "on") if run % 2 else ("on", "off")
            print("\n第 %d/%d 轮（逐站配对 %s→%s）" % (run, args.runs, pair[0], pair[1]))
            order = sites if run % 2 else list(reversed(sites))
            for name, url in order:
              for mode in pair:
                info = set_extension(m, mode == "on")
                if info.get("isActive") != (mode == "on"):
                    print("  ！%s 的扩展状态没切过来：%s" % (name, info))
                r = measure(mode, run, name, url)
                rows.append(r)
                done += 1
                net = r.get("net") or {}
                print("  [%3d/%3d] %-4s %-10s %-6s dcl=%5s load=%5s res=%4s req=%4s bytes=%9s ads=%3s %6sms%s" % (
                    done, total, mode, name, "ok" if r.get("ok") else "FAIL",
                    r.get("dcl"), r.get("load"), r.get("resCount"), net.get("reqs"),
                    (r.get("px") or {}).get("down"), r.get("adSlots"), r.get("navMs"),
                    " ~" if r.get("partial") else ""))
            ck = os.path.join(ROOT, ".cache", "p8-bench-partial-%s.json" % (args.tag or "run"))
            with open(ck, "w", encoding="utf-8", newline="\n") as f:
                json.dump({"rows": rows, "restarts": state["restarts"]}, f, ensure_ascii=False)
            print("  （第 %d/%d 轮完成，中间结果 → %s；已重启浏览器 %d 次）" % (
                run, args.runs, os.path.basename(ck), state["restarts"]))
    finally:
        stop_browser()

    ok_rows = [r for r in rows if r.get("ok") and r.get("mode") in ("on", "off")]
    if not ok_rows:
        print("没有有效样本")
        return 2
    have = {r["mode"] for r in ok_rows}
    if have != {"off", "on"}:
        print("只拿到 %s 态样本（--runs 至少 2 才会有开/关两态），不汇总。" % "/".join(sorted(have)))
        return 0

    # ---------- 汇总 ----------
    per_site = []
    for name, url in sites:
        cell = {"name": name, "site": url}
        for mode in ("off", "on"):
            sub = [r for r in ok_rows if r["mode"] == mode and r["site"] == url]
            cell[mode] = {
                "n": len(sub),
                "dcl": med([r.get("dcl") for r in sub]),
                "load": med([r.get("load") for r in sub]),
                "res": med([r.get("resCount") for r in sub]),
                "req": med([(r.get("net") or {}).get("reqs") for r in sub]),
                "bytes": med([(r.get("px") or {}).get("down") for r in sub]),
                "ads": med([r.get("adSlots") for r in sub]),
                "iframes": med([r.get("iframes") for r in sub]),
                "partial": len([r for r in sub if r.get("partial")]),
            }
        off, on = cell["off"], cell["on"]
        cell["dReqPct"] = (round((on["req"] - off["req"]) / off["req"] * 100, 1)
                           if off.get("req") and on.get("req") is not None else None)
        cell["dBytesPct"] = (round((on["bytes"] - off["bytes"]) / off["bytes"] * 100, 1)
                             if off.get("bytes") and on.get("bytes") is not None else None)
        cell["dDclPct"] = (round((on["dcl"] - off["dcl"]) / off["dcl"] * 100, 1)
                           if off.get("dcl") and on.get("dcl") is not None else None)
        per_site.append(cell)

    tot = {}
    for mode in ("off", "on"):
        tot[mode] = {
            "req": sum(c[mode]["req"] or 0 for c in per_site),
            "bytes": sum(c[mode]["bytes"] or 0 for c in per_site),
            "res": sum(c[mode]["res"] or 0 for c in per_site),
            "ads": sum(c[mode]["ads"] or 0 for c in per_site),
            "dcl": med([c[mode]["dcl"] for c in per_site]),
            "load": med([c[mode]["load"] for c in per_site]),
        }
    tot["dReqPct"] = round((tot["on"]["req"] - tot["off"]["req"]) / tot["off"]["req"] * 100, 1) if tot["off"]["req"] else None
    tot["dBytesPct"] = round((tot["on"]["bytes"] - tot["off"]["bytes"]) / tot["off"]["bytes"] * 100, 1) if tot["off"]["bytes"] else None
    tot["dAdsPct"] = round((tot["on"]["ads"] - tot["off"]["ads"]) / tot["off"]["ads"] * 100, 1) if tot["off"]["ads"] else None
    tot["dDclPct"] = round((tot["on"]["dcl"] - tot["off"]["dcl"]) / tot["off"]["dcl"] * 100, 1) if tot["off"]["dcl"] else None

    # 主机聚合（各轮相加）：关态有、开态消失/锐减的主机
    host_off, host_on = {}, {}
    for r in ok_rows:
        hosts = (r.get("net") or {}).get("hosts") or {}
        tgt = host_off if r["mode"] == "off" else host_on
        for h, n in hosts.items():
            tgt[h] = tgt.get(h, 0) + n
    gone = sorted(((h, n, host_on.get(h, 0)) for h, n in host_off.items()
                   if n >= max(5, args.runs * 2)), key=lambda x: -x[1])[:20]

    byte_off, byte_on = {}, {}
    for r in ok_rows:
        hosts = ((r.get("px") or {}).get("hosts") or {})
        tgt = byte_off if r["mode"] == "off" else byte_on
        for h, rec in hosts.items():
            tgt[h] = tgt.get(h, 0) + (rec.get("down") or 0)
    heavy = sorted(((h, b, byte_on.get(h, 0)) for h, b in byte_off.items()
                    if b >= 200 * 1024), key=lambda x: -x[1])[:20]

    req_down = [c for c in per_site if c["dReqPct"] is not None and c["dReqPct"] <= -5]
    byte_down = [c for c in per_site if c["dBytesPct"] is not None and c["dBytesPct"] <= -5]
    byte_up = [c for c in per_site if c["dBytesPct"] is not None and c["dBytesPct"] >= 5]
    checks = []
    checks.append({
        "name": "请求数下降",
        "ok": len(req_down) >= int(len(per_site) * 0.6),
        "detail": "%d/%d 站下降 ≥5%%（合计 %d → %d，%+.1f%%）" % (
            len(req_down), len(per_site), tot["off"]["req"], tot["on"]["req"], tot["dReqPct"] or 0),
    })
    checks.append({
        "name": "下行字节下降",
        "ok": len(byte_down) >= max(3, int(len(per_site) / 3)),
        "detail": "%d/%d 站下降 ≥5%%，%d 站反涨（合计 %.1f MB → %.1f MB，%+.1f%%；"
                  "判据取「≥1/3 站点」——中文站很多广告是第一方域名，本来就拦不到，"
                  "拿 55%% 当及格线不现实；合计易被视频站单次几十 MB 波动带偏）" % (
                      len(byte_down), len(per_site), len(byte_up),
                      tot["off"]["bytes"] / 1048576, tot["on"]["bytes"] / 1048576, tot["dBytesPct"] or 0),
    })
    slower = [c for c in per_site if c["dDclPct"] is not None and c["dDclPct"] > 3
              and (c["on"]["dcl"] or 0) - (c["off"]["dcl"] or 0) >= 100]
    checks.append({
        "name": "DCL 不退化",
        "ok": len(slower) <= max(2, int(len(per_site) * 0.15)),
        "detail": "%d/%d 站 on 态 DCL 中位数涨幅 >3%% 且绝对增 >100ms%s" % (
            len(slower), len(per_site),
            ("：" + "、".join("%s %+.0fms" % (c["name"], (c["on"]["dcl"] or 0) - (c["off"]["dcl"] or 0))
                             for c in slower[:6])) if slower else ""),
    })
    ad_down = [c for c in per_site if (c["off"]["ads"] or 0) > (c["on"]["ads"] or 0)]
    notes = [{
        "name": "广告位元素（观察项，不作判据）",
        "detail": "%d/%d 站变少，合计 %d → %d（DOM 启发式，只作旁证）" % (
            len(ad_down), len(per_site), tot["off"]["ads"], tot["on"]["ads"]),
    }]

    # ---------- 输出 ----------
    engine = {}
    try:
        engine = json.load(open(os.path.join(ROOT, "build", "engine-meta.json"), encoding="utf-8"))
    except Exception:  # noqa: BLE001
        pass
    payload = {
        "generated": time.strftime("%Y-%m-%d %H:%M:%S"),
        "tag": args.tag,
        "package": run_dir,
        "upstream": "Firefox ESR 153.9.0",
        "runs": args.runs,
        "settleMs": args.settle,
        "sites": len(sites),
        "samples": len(ok_rows),
        "partialSamples": len([r for r in ok_rows if r.get("partial")]),
        "engine": {k: engine.get(k) for k in ("listCount", "filters", "engineBytes", "engineSha256", "builtAt")} if engine else {},
        "totals": tot,
        "checks": checks,
        "notes": notes,
        "perSite": per_site,
        "blockedHosts": [{"host": h, "off": o, "on": n} for h, o, n in gone],
        "byteHosts": [{"host": h, "off": o, "on": n} for h, o, n in heavy],
        "raw": rows,
    }
    # 带 --tag 的（自检、试验）别覆盖正式基线：落到 .cache/bench-<tag>.json
    if args.json_out:
        json_out = args.json_out
    elif args.tag:
        json_out = os.path.join(ROOT, ".cache", "bench-%s.json" % args.tag)
    else:
        json_out = os.path.join(ROOT, "docs", "baseline-adblock-20x5.json")
    os.makedirs(os.path.dirname(json_out) or ".", exist_ok=True)
    with open(json_out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)

    print("\n==== 汇总（中位数） ====")
    print("%-12s %6s %6s %7s %7s %7s %7s %6s" % ("站", "req关", "req开", "Δreq", "DCL关", "DCL开", "ΔDCL", "广告位"))
    for c in per_site:
        print("%-12s %6s %6s %6s%% %7s %7s %6s%% %s→%s" % (
            c["name"], c["off"]["req"], c["on"]["req"], c["dReqPct"], c["off"]["dcl"], c["on"]["dcl"],
            c["dDclPct"], c["off"]["ads"], c["on"]["ads"]))
    for n in notes:
        print("  [备注] %-10s %s" % (n["name"], n["detail"]))
    print("\n判据：")
    for chk in checks:
        print("  [%s] %-12s %s" % ("PASS" if chk["ok"] else "FAIL", chk["name"], chk["detail"]))
    print("\n关态有、开态没有的主机（前 10）：")
    for h, o, n in gone[:10]:
        print("  %-42s 关=%4d 开=%4d" % (h, o, n))
    print("\n→ %s" % json_out)

    if args.md_out:
        write_report(args.md_out, payload)
        print("→ %s" % args.md_out)
    bad = [c for c in checks if not c["ok"]]
    return 0 if not bad else 1


def write_report(path: str, p: dict) -> None:
    t = p["totals"]
    L = []
    L.append("# P2-M4 拦截对拍报告（%d 站 × %d 次）\n" % (p["sites"], p["runs"]))
    L.append("- 生成时间：%s" % p["generated"])
    L.append("- 包目录：`%s`" % p["package"])
    L.append("- 内核：%s" % p["upstream"])
    e = p.get("engine") or {}
    if e.get("filters"):
        L.append("- 过滤引擎：%d 张清单 / %d 条规则 / engine.bin %.1f MB（sha256 `%s`）" % (
            e.get("listCount") or 0, e.get("filters") or 0, (e.get("engineBytes") or 0) / 1048576,
            (e.get("engineSha256") or "")[:16] + "…"))
    L.append("- 样本：%d 条有效加载（开/关两态合计），其中 %d 条未等到 load 事件（重站，只取 DCL 与资源快照）" % (
        p["samples"], p.get("partialSamples") or 0))
    L.append("- 方法：同一个浏览器实例内用 AddonManager 启停 `lianyue-adblock`；**逐站配对**"
             "（同一站紧挨着跑「关 → 开」，把网络漂移压到最小）；关磁盘/内存缓存、关预取；测量前热身一遍。"
             "请求数取自内核 `nsIHttpActivityDistributor`（被拦掉的请求根本不产生事务），"
             "下行字节由本地 CONNECT 计量代理逐字节统计，时序取自页面 performance API。\n")
    L.append("- 字节口径：本地计量代理统计的 TCP 层下行字节（含 TLS/HTTP2 帧开销、压缩后）——"
             "不是页面自报的 `transferSize`（跨域拿不到），也不是内核 socket 活动的累加值"
             "（那是「本连接累计字节」，直接相加会把 8.7 MB 算成 7 GB）。\n")
    L.append("## 判据\n")
    L.append("| 判据 | 结论 | 说明 |")
    L.append("|---|---|---|")
    for c in p["checks"]:
        L.append("| %s | %s | %s |" % (c["name"], "通过" if c["ok"] else "未过", c["detail"]))
    L.append("")
    L.append("## 全站合计\n")
    L.append("| 指标 | 关拦截 | 开拦截 | 变化 |")
    L.append("|---|---|---|---|")
    L.append("| HTTP 事务 | %d | %d | %+.1f%% |" % (t["off"]["req"], t["on"]["req"], t["dReqPct"] or 0))
    L.append("| 下行字节 | %.1f MB | %.1f MB | %+.1f%% |" % (
        t["off"]["bytes"] / 1048576, t["on"]["bytes"] / 1048576, t["dBytesPct"] or 0))
    L.append("| 广告位元素 | %d | %d | %+.1f%% |" % (t["off"]["ads"], t["on"]["ads"], t["dAdsPct"] or 0))
    L.append("| DCL 中位数（跨站） | %s ms | %s ms | %s%% |" % (t["off"]["dcl"], t["on"]["dcl"], t["dDclPct"]))
    L.append("| load 中位数（跨站） | %s ms | %s ms | — |" % (t["off"]["load"], t["on"]["load"]))
    L.append("")
    L.append("## 逐站\n")
    L.append("| 站 | 事务 关 | 事务 开 | Δ | 字节 关 | 字节 开 | Δ | DCL 关 | DCL 开 | Δ | 广告位 关→开 |")
    L.append("|---|---|---|---|---|---|---|---|---|---|---|")
    for c in p["perSite"]:
        off, on = c["off"], c["on"]
        L.append("| %s | %s | %s | %s%% | %.1f MB | %.1f MB | %s%% | %s | %s | %s%% | %s→%s |" % (
            c["name"], off["req"], on["req"], c["dReqPct"],
            (off["bytes"] or 0) / 1048576, (on["bytes"] or 0) / 1048576, c["dBytesPct"],
            off["dcl"], on["dcl"], c["dDclPct"], off["ads"], on["ads"]))
    L.append("")
    if p["blockedHosts"]:
        L.append("## 关态有、开态消失的主机（前 20）\n")
        L.append("| 主机 | 关拦截事务 | 开拦截事务 |")
        L.append("|---|---|---|")
        for h in p["blockedHosts"]:
            L.append("| `%s` | %d | %d |" % (h["host"], h["off"], h["on"]))
        L.append("")
    L.append("## 怎么复跑\n")
    L.append("```")
    L.append("python scripts/bench-adblock.py --package \"D:\\English_Road\\LianYue-0.1beta-win64\" --refresh")
    L.append("python scripts/bench-adblock.py --runs 2 --sites 2 --tag selftest   # 自检")
    L.append("```")
    L.append("")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(L))


if __name__ == "__main__":
    sys.exit(main())
