/* 莲阅 · 外部 Agent 接入（隐私优先 · 本地 MCP 桥）
 *
 * 设计要点（为什么不开放入站端口）：
 *   - 浏览器这边不监听任何端口，而是由内置扩展「主动连出去」到本机回环的
 *     ws://127.0.0.1:<port>/bridge?token=…（也就是 lianyue-mcp.exe 起的桥）。
 *   - 只有用户在「莲阅设置 → 外部 Agent 接入」里选了隐私线路（mode = "mcp"）
 *     并且写了令牌，才会连接；默认关闭（mode = "off"）时什么也不做。
 *   - 令牌在 URL 里校验，连不上就每 3 秒重试；关了浏览器即断开。
 *   - 隐私窗口里的标签页扩展看不到（Firefox 默认不允许扩展访问隐私窗口），天然隔离。
 *
 * 消息协议（JSON over WebSocket / 每帧一条）：
 *   桥 → 扩展：{"type":"call","id":"c1","tool":"lianyue_read_page","args":{...}}
 *   扩展 → 桥：{"type":"result","id":"c1","ok":true,"result":{...}}
 *              {"type":"result","id":"c1","ok":false,"error":"…","code":"denied"}
 *   保活：桥每 20 秒发 {"type":"ping"}，扩展回 {"type":"pong"}，并顺手调一次扩展 API，
 *         避免 MV3 事件页 30 秒空闲后被挂起。
 */

(function () {
  "use strict";

  var CFG_KEY = "ly_mcp_config";
  var STATUS_KEY = "ly_mcp_status";
  var AUDIT_KEY = "ly_mcp_audit";
  var RECONNECT_MS = 3000;
  var MAX_AUDIT = 80;
  var EXT_VERSION = "0.5.0";
  var DEFAULTS = {
    mode: "off", // off | mcp | bidi
    host: "127.0.0.1",
    port: 18765,
    token: "",
    level: "read", // read | navigate | interact
    allowedDomains: [],
    audit: true,
  };

  var cfg = Object.assign({}, DEFAULTS);
  var ws = null;
  var activeKey = "";
  var reconnectTimer = null;
  var running = false;
  var lastError = "";

  function err(code, message) {
    var e = new Error(message);
    e.code = code || "error";
    return e;
  }

  function setStatus(state, extra) {
    var st = Object.assign(
      { state: state, port: cfg.port, ts: Date.now(), lastError: lastError || "" },
      extra || {}
    );
    try {
      browser.storage.local.set({ [STATUS_KEY]: st }).catch(function () {});
    } catch (e) {}
  }

  function stop() {
    running = false;
    activeKey = "";
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      var s = ws;
      ws = null;
      s.onopen = null;
      s.onmessage = null;
      s.onclose = null;
      s.onerror = null;
      try {
        s.close();
      } catch (e) {}
    }
  }

  function scheduleReconnect() {
    if (!running) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(function () {
      reconnectTimer = null;
      connect();
    }, RECONNECT_MS);
  }

  function connect() {
    if (!running) return;
    // 注意：manifest 里显式声明了 extension_pages CSP（不含 upgrade-insecure-requests），
    // 否则 Firefox MV3 默认 CSP 会把 ws://127.0.0.1 升级成 wss:// 导致连不上。
    var url =
      "ws://" + cfg.host + ":" + cfg.port + "/bridge?token=" + encodeURIComponent(cfg.token);
    var sock;
    try {
      sock = new WebSocket(url);
    } catch (e) {
      lastError = String(e && e.message ? e.message : e);
      setStatus("retrying");
      scheduleReconnect();
      return;
    }
    ws = sock;
    activeKey = cfg.port + "|" + cfg.token;
    setStatus("connecting");

    sock.onopen = function () {
      if (ws !== sock) return;
      lastError = "";
      setStatus("connected");
      try {
        sock.send(JSON.stringify({ type: "hello", version: EXT_VERSION }));
      } catch (e) {}
    };

    sock.onmessage = function (ev) {
      if (ws !== sock) return;
      // 顺手调一次扩展 API：MV3 事件页的 30 秒空闲计时会被重置
      try {
        browser.runtime.getPlatformInfo();
      } catch (e) {}
      var msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      if (!msg || !msg.type) return;
      if (msg.type === "ping") {
        try {
          sock.send(JSON.stringify({ type: "pong" }));
        } catch (e) {}
        return;
      }
      if (msg.type === "hello" || msg.type === "pong") return;
      if (msg.type === "call") {
        handleCall(sock, msg);
      }
    };

    sock.onclose = function () {
      if (ws !== sock) return;
      ws = null;
      activeKey = "";
      if (running) {
        setStatus("retrying");
        scheduleReconnect();
      }
    };

    sock.onerror = function () {
      if (ws !== sock) return;
      lastError = "连不上 lianyue-mcp（127.0.0.1:" + cfg.port + "）";
    };
  }

  async function apply() {
    var raw = null;
    try {
      var got = await browser.storage.local.get(CFG_KEY);
      raw = got[CFG_KEY];
    } catch (e) {}
    cfg = Object.assign({}, DEFAULTS, raw || {});
    if (!cfg.host) cfg.host = "127.0.0.1";
    cfg.port = Number(cfg.port) || 18765;
    if (cfg.port < 1 || cfg.port > 65535) cfg.port = 18765;
    cfg.token = String(cfg.token || "");
    if (cfg.mode === "mcp" && cfg.token) {
      var want = cfg.port + "|" + cfg.token;
      if (running && activeKey === want && ws && (ws.readyState === 0 || ws.readyState === 1)) {
        return;
      }
      stop();
      running = true;
      connect();
    } else {
      stop();
      lastError = "";
      setStatus(cfg.mode === "bidi" ? "bidi" : "off");
    }
  }

  /* ---------------- 审计日志（只存本机 storage.local，最多 80 条） ---------------- */

  async function audit(tool, args, ok, ms, errorText) {
    if (!cfg.audit) return;
    try {
      var got = await browser.storage.local.get(AUDIT_KEY);
      var list = Array.isArray(got[AUDIT_KEY]) ? got[AUDIT_KEY] : [];
      var summary = "";
      try {
        summary = JSON.stringify(args || {});
      } catch (e) {
        summary = "";
      }
      list.push({
        ts: Date.now(),
        tool: tool,
        ok: !!ok,
        ms: ms,
        summary: String(summary).slice(0, 160),
        error: errorText ? String(errorText).slice(0, 200) : "",
      });
      while (list.length > MAX_AUDIT) list.shift();
      var o = {};
      o[AUDIT_KEY] = list;
      await browser.storage.local.set(o);
    } catch (e) {}
  }

  async function handleCall(sock, msg) {
    var id = msg.id;
    var tool = String(msg.tool || "");
    var args = msg.args && typeof msg.args === "object" ? msg.args : {};
    var t0 = Date.now();
    var out;
    try {
      var result = await runTool(tool, args);
      out = { type: "result", id: id, ok: true, result: result === undefined ? null : result };
    } catch (e) {
      out = {
        type: "result",
        id: id,
        ok: false,
        error: String((e && e.message) || e),
        code: (e && e.code) || "error",
      };
    }
    try {
      sock.send(JSON.stringify(out));
    } catch (e) {}
    audit(tool, args, out.ok, Date.now() - t0, out.ok ? "" : out.error);
  }

  /* ---------------- 标签页与页面工具 ---------------- */

  function tabInfo(t) {
    return {
      id: t.id,
      windowId: t.windowId,
      index: t.index,
      active: !!t.active,
      pinned: !!t.pinned,
      title: t.title || "",
      url: t.url || "",
    };
  }

  async function resolveTab(args) {
    if (args && args.tabId !== undefined && args.tabId !== null && args.tabId !== "") {
      var id = Number(args.tabId);
      if (!isFinite(id)) throw err("bad_args", "tabId 必须是数字");
      try {
        return await browser.tabs.get(id);
      } catch (e) {
        throw err("not_found", "找不到标签页 " + id);
      }
    }
    var tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tabs || !tabs.length) tabs = await browser.tabs.query({ active: true });
    if (!tabs || !tabs.length) throw err("not_found", "找不到活动标签页");
    return tabs[0];
  }

  function requireWeb(tab) {
    var u = (tab && tab.url) || "";
    if (!/^https?:\/\//i.test(u)) {
      throw err(
        "unsupported_page",
        "只能操作 http/https 页面（当前页面：" + (u ? u.slice(0, 60) : "未知") + "）"
      );
    }
  }

  function requireLevel(ok, what) {
    if (!ok) {
      throw err(
        "denied",
        "权限不足：当前设置没有开启「" + what + "」能力。请在 莲阅设置 → 外部 Agent 接入 里提高权限级别。"
      );
    }
  }

  function hostMatches(host, rule) {
    rule = String(rule || "").trim().toLowerCase();
    if (!rule) return false;
    host = String(host || "").toLowerCase();
    if (rule.charAt(0) === ".") {
      return host === rule.slice(1) || host.slice(-rule.length) === rule;
    }
    return host === rule || host.slice(-(rule.length + 1)) === "." + rule;
  }

  function checkDomain(tab) {
    var list = Array.isArray(cfg.allowedDomains) ? cfg.allowedDomains : [];
    var clean = list.filter(function (d) {
      return String(d || "").trim().length > 0;
    });
    if (!clean.length) return; // 空 = 不限制
    var host = "";
    try {
      host = new URL(tab.url).hostname;
    } catch (e) {}
    for (var i = 0; i < clean.length; i++) {
      if (hostMatches(host, clean[i])) return;
    }
    throw err(
      "domain_denied",
      "当前域名 " + (host || "未知") + " 不在「允许操作的域名」白名单里。"
    );
  }

  async function runInTab(tab, func, args) {
    requireWeb(tab);
    var results;
    try {
      results = await browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: func,
        args: args || [],
      });
    } catch (e) {
      throw err(
        "inject_failed",
        "无法在此页面执行脚本：" + ((e && e.message) || String(e))
      );
    }
    return results && results[0] ? results[0].result : undefined;
  }

  /* 下面这些注入函数必须自包含（不能引用外部变量），会在页面里执行 */

  function injectedExtract(limit) {
    try {
      var sel = (window.getSelection && String(window.getSelection())) || "";
      var body = document.body;
      if (!body) {
        return { title: document.title || "", url: location.href, text: "", selection: "", truncated: false };
      }
      var cloned = body.cloneNode(true);
      var drop =
        "script,style,noscript,svg,canvas,iframe,nav,header,footer,aside,form,button,select,input,textarea,template,[aria-hidden='true']";
      try {
        cloned.querySelectorAll(drop).forEach(function (el) {
          el.remove();
        });
      } catch (e) {}
      var root =
        cloned.querySelector("article") ||
        cloned.querySelector("main") ||
        cloned.querySelector("[role='main']") ||
        cloned;
      var text = (root.innerText || root.textContent || "")
        .replace(/[ \t\u00a0]+/g, " ")
        .replace(/\n\s*\n+/g, "\n\n")
        .trim();
      var cap = Math.max(500, Math.min(60000, Number(limit) || 6000));
      var truncated = false;
      if (text.length > cap) {
        text = text.slice(0, cap);
        truncated = true;
      }
      return {
        title: document.title || "",
        url: location.href,
        text: text,
        truncated: truncated,
        selection: sel.trim().slice(0, cap),
      };
    } catch (e) {
      return {
        title: document.title || "",
        url: location.href,
        text: "",
        selection: "",
        truncated: false,
        error: String(e),
      };
    }
  }

  function injectedSelection() {
    return {
      title: document.title || "",
      url: location.href,
      text: String((window.getSelection && window.getSelection()) || "").trim().slice(0, 20000),
    };
  }

  function injectedExists(selector) {
    try {
      return { found: !!document.querySelector(selector) };
    } catch (e) {
      return { found: false, error: String(e) };
    }
  }

  function injectedClick(selector) {
    var el;
    try {
      el = document.querySelector(selector);
    } catch (e) {
      return { ok: false, error: "选择器不合法：" + String(e) };
    }
    if (!el) return { ok: false, error: "没找到元素：" + selector };
    try {
      el.scrollIntoView({ block: "center", inline: "center" });
    } catch (e) {}
    try {
      if (el.focus) el.focus();
    } catch (e) {}
    try {
      el.click();
    } catch (e) {
      try {
        el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      } catch (e2) {
        return { ok: false, error: "点击失败：" + String(e2) };
      }
    }
    return {
      ok: true,
      tag: el.tagName,
      text: String(el.innerText || el.textContent || "").trim().slice(0, 80),
    };
  }

  function injectedType(selector, text, submit) {
    var el;
    try {
      el = document.querySelector(selector);
    } catch (e) {
      return { ok: false, error: "选择器不合法：" + String(e) };
    }
    if (!el) return { ok: false, error: "没找到元素：" + selector };
    try {
      if (el.focus) el.focus();
    } catch (e) {}
    try {
      if (el.isContentEditable) {
        el.textContent = text;
      } else {
        var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        var desc = Object.getOwnPropertyDescriptor(proto, "value");
        if (desc && desc.set) desc.set.call(el, text);
        else el.value = text;
      }
    } catch (e) {
      try {
        el.value = text;
      } catch (e2) {}
    }
    try {
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (e) {}
    var submitted = false;
    if (submit) {
      try {
        if (el.form) {
          if (el.form.requestSubmit) el.form.requestSubmit();
          else el.form.submit();
          submitted = true;
        }
      } catch (e) {}
      if (!submitted) {
        try {
          ["keydown", "keyup"].forEach(function (t) {
            el.dispatchEvent(
              new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
            );
          });
          submitted = true;
        } catch (e) {}
      }
    }
    return { ok: true, submitted: submitted };
  }

  /* 内容脚本沙箱继承扩展的 CSP（禁止 eval），所以改成往页面里插一个内联 <script>
   * 让它在页面环境里 eval，结果以 JSON 字符串放到 window.__ly_eval_xxx 上再读回来。
   * 页面自己若用 CSP 禁止内联脚本，这一步会失败并明确报错（属于站点限制）。 */
  function injectedEval(code) {
    try {
      var key = "__ly_eval_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
      var js =
        "(function(){var k=" + JSON.stringify(key) + ";try{var v=(0,eval)(" + JSON.stringify(String(code)) + ");" +
        "if(v&&typeof v.then==='function'){v.then(function(r){window[k]=JSON.stringify({ok:true,v:r===undefined?null:r});}," +
        "function(e){window[k]=JSON.stringify({ok:false,e:String((e&&e.message)||e)});});return;}" +
        "window[k]=JSON.stringify({ok:true,v:v===undefined?null:v});}catch(e){window[k]=JSON.stringify({ok:false,e:String((e&&e.message)||e)});}})();";
      var el = document.createElement("script");
      el.textContent = js;
      (document.head || document.documentElement).appendChild(el);
      try {
        el.remove();
      } catch (e) {}
      var w = window.wrappedJSObject || window;
      var raw = w[key];
      try {
        delete w[key];
      } catch (e) {}
      if (typeof raw !== "string") {
        return {
          ok: false,
          error: "脚本没有执行：页面可能用 CSP 禁止了内联脚本，或表达式返回了无法序列化的异步结果",
        };
      }
      var data = JSON.parse(raw);
      if (!data.ok) return { ok: false, error: String(data.e || "执行出错") };
      return { ok: true, value: data.v === undefined ? null : data.v };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  /* ---------------- 工具实现 ---------------- */

  async function toolListTabs() {
    var tabs = await browser.tabs.query({});
    var out = (tabs || []).map(tabInfo);
    out.sort(function (a, b) {
      return a.windowId - b.windowId || a.index - b.index;
    });
    return { count: out.length, tabs: out };
  }

  async function toolActiveTab() {
    var tab = await resolveTab({});
    return tabInfo(tab);
  }

  async function toolReadPage(args) {
    var tab = await resolveTab(args);
    var maxChars = Number(args.maxChars) || 6000;
    if (!isFinite(maxChars)) maxChars = 6000;
    maxChars = Math.max(500, Math.min(60000, maxChars));
    var r = await runInTab(tab, injectedExtract, [maxChars]);
    if (!r) throw err("extract_failed", "页面没有返回内容");
    if (r.error) throw err("extract_failed", "读取页面出错：" + r.error);
    r.tabId = tab.id;
    return r;
  }

  async function toolGetSelection(args) {
    var tab = await resolveTab(args);
    var r = await runInTab(tab, injectedSelection, []);
    if (!r) throw err("extract_failed", "页面没有返回内容");
    r.tabId = tab.id;
    return r;
  }

  function checkUrlArg(value) {
    var url = String(value || "").trim();
    var u;
    try {
      u = new URL(url);
    } catch (e) {
      throw err("bad_args", "网址不合法：" + url.slice(0, 80));
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      throw err("bad_args", "只允许 http/https 网址");
    }
    return u.href;
  }

  async function toolOpenUrl(args) {
    var href = checkUrlArg(args.url);
    if (args.newTab === false) {
      var tab = await resolveTab(args);
      await browser.tabs.update(tab.id, { url: href });
      return { tabId: tab.id, url: href };
    }
    var t = await browser.tabs.create({ url: href, active: args.active !== false });
    return { tabId: t.id, url: href };
  }

  async function toolNavigate(args) {
    var href = checkUrlArg(args.url);
    var tab = await resolveTab(args);
    await browser.tabs.update(tab.id, { url: href });
    return { tabId: tab.id, url: href };
  }

  async function toolActivateTab(args) {
    var id = Number(args.tabId);
    if (!isFinite(id)) throw err("bad_args", "tabId 必须是数字");
    var tab;
    try {
      tab = await browser.tabs.update(id, { active: true });
    } catch (e) {
      throw err("not_found", "找不到标签页 " + id);
    }
    try {
      await browser.windows.update(tab.windowId, { focused: true });
    } catch (e) {}
    return { tabId: tab.id, active: true };
  }

  async function toolCloseTab(args) {
    var id = Number(args.tabId);
    if (!isFinite(id)) throw err("bad_args", "tabId 必须是数字");
    try {
      await browser.tabs.remove(id);
    } catch (e) {
      throw err("not_found", "找不到标签页 " + id);
    }
    return { closed: id };
  }

  async function toolGoBack(args) {
    var tab = await resolveTab(args);
    try {
      await browser.tabs.goBack(tab.id);
    } catch (e) {
      throw err("cannot_go_back", "这个标签页不能后退：" + ((e && e.message) || String(e)));
    }
    return { tabId: tab.id };
  }

  async function toolClick(args) {
    var selector = String(args.selector || "").trim();
    if (!selector) throw err("bad_args", "缺少 selector");
    var tab = await resolveTab(args);
    requireWeb(tab);
    checkDomain(tab);
    var r = await runInTab(tab, injectedClick, [selector]);
    if (!r || !r.ok) throw err("click_failed", (r && r.error) || "点击失败");
    return r;
  }

  async function toolType(args) {
    var selector = String(args.selector || "").trim();
    if (!selector) throw err("bad_args", "缺少 selector");
    var text = args.text === undefined || args.text === null ? "" : String(args.text);
    var tab = await resolveTab(args);
    requireWeb(tab);
    checkDomain(tab);
    var r = await runInTab(tab, injectedType, [selector, text, !!args.submit]);
    if (!r || !r.ok) throw err("type_failed", (r && r.error) || "输入失败");
    return r;
  }

  async function toolWaitFor(args) {
    var selector = String(args.selector || "").trim();
    if (!selector) throw err("bad_args", "缺少 selector");
    var timeoutMs = Number(args.timeoutMs) || 5000;
    if (!isFinite(timeoutMs)) timeoutMs = 5000;
    timeoutMs = Math.max(300, Math.min(15000, timeoutMs));
    var tab = await resolveTab(args);
    requireWeb(tab);
    checkDomain(tab);
    var t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      var r = await runInTab(tab, injectedExists, [selector]);
      if (r && r.found) return { found: true, waitedMs: Date.now() - t0 };
      await sleep(250);
    }
    return { found: false, waitedMs: Date.now() - t0 };
  }

  async function toolEvaluate(args) {
    var expression = String(args.expression || "").trim();
    if (!expression) throw err("bad_args", "缺少 expression");
    var tab = await resolveTab(args);
    requireWeb(tab);
    checkDomain(tab);
    var r = await runInTab(tab, injectedEval, [expression]);
    if (!r || !r.ok) throw err("eval_error", (r && r.error) || "执行失败");
    return { value: r.value };
  }

  async function runTool(tool, args) {
    var level = cfg.level || "read";
    var allowNav = level === "navigate" || level === "interact";
    var allowInteract = level === "interact";
    switch (tool) {
      case "lianyue_list_tabs":
        return toolListTabs();
      case "lianyue_active_tab":
        return toolActiveTab();
      case "lianyue_read_page":
        return toolReadPage(args);
      case "lianyue_get_selection":
        return toolGetSelection(args);
      case "lianyue_open_url":
        requireLevel(allowNav, "导航");
        return toolOpenUrl(args);
      case "lianyue_navigate":
        requireLevel(allowNav, "导航");
        return toolNavigate(args);
      case "lianyue_activate_tab":
        requireLevel(allowNav, "导航");
        return toolActivateTab(args);
      case "lianyue_close_tab":
        requireLevel(allowNav, "导航");
        return toolCloseTab(args);
      case "lianyue_go_back":
        requireLevel(allowNav, "导航");
        return toolGoBack(args);
      case "lianyue_click":
        requireLevel(allowInteract, "完全控制（点击/输入/脚本）");
        return toolClick(args);
      case "lianyue_type":
        requireLevel(allowInteract, "完全控制（点击/输入/脚本）");
        return toolType(args);
      case "lianyue_wait_for":
        requireLevel(allowInteract, "完全控制（点击/输入/脚本）");
        return toolWaitFor(args);
      case "lianyue_evaluate":
        requireLevel(allowInteract, "完全控制（点击/输入/脚本）");
        return toolEvaluate(args);
      default:
        throw err("unknown_tool", "未知工具：" + tool);
    }
  }

  /* ---------------- 启动与配置监听 ---------------- */

  try {
    browser.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes[CFG_KEY]) apply();
    });
  } catch (e) {}

  try {
    apply();
  } catch (e) {}

  window.LYMCP = { apply: apply, version: EXT_VERSION };
})();
