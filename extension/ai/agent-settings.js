/* 莲阅 · 设置页「外部 Agent 接入」逻辑
 *
 * 配置都存在 storage.local 的 ly_mcp_config 里：
 *   { mode: "off" | "mcp" | "bidi", port, token, level: "read"|"navigate"|"interact",
 *     allowedDomains: [], audit: true }
 * 其中 mode === "mcp" 时 background 的 mcp-bridge.js 才会去连本机 lianyue-mcp.exe；
 * mode === "bidi" 时通过 lianyue.cfg 的 URL 拦截把开关写进 profile\lianyue-agent.json，
 * 并请求启动器 lianyue.exe 自动重启一次浏览器（带 --remote-debugging-port 9222）。
 */
(function () {
  "use strict";

  var CFG_KEY = "ly_mcp_config";
  var STATUS_KEY = "ly_mcp_status";
  var AUDIT_KEY = "ly_mcp_audit";
  var BIDI_PORT = 9222;
  var DEFAULTS = {
    mode: "off",
    host: "127.0.0.1",
    port: 18765,
    token: "",
    level: "read",
    allowedDomains: [],
    audit: true,
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  var radios = Array.prototype.slice.call(document.querySelectorAll('input[name="lyAccessMode"]'));
  var routeCards = {
    off: $("routeCardOff"),
    mcp: $("routeCardMcp"),
    bidi: $("routeCardBidi"),
  };
  var mcpPanel = $("mcpPanel");
  var bidiPanel = $("bidiPanel");
  var applyArea = $("applyArea");
  var applyText = $("applyText");
  var btnApply = $("btnApply");
  var agentStatus = $("agentStatus");
  var inpPort = $("mcpPort");
  var inpToken = $("mcpToken");
  var selLevel = $("mcpLevel");
  var inpDomains = $("mcpDomains");
  var mcpStateEl = $("mcpState");
  var bidiStateEl = $("bidiState");
  var snippetEl = $("mcpSnippet");
  var auditEl = $("mcpAudit");
  var overlay = $("restartOverlay");

  var saved = Object.assign({}, DEFAULTS);
  var selectedMode = "off";
  var draft = { port: 18765, token: "", level: "read", allowedDomains: [] };
  var bidiRunning = false;

  function setAgentStatus(text, isError) {
    agentStatus.textContent = text || "";
    agentStatus.classList.toggle("is-error", !!isError);
  }

  function genToken() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    var out = "";
    for (var i = 0; i < a.length; i++) {
      out += (a[i] < 16 ? "0" : "") + a[i].toString(16);
    }
    return out;
  }

  function parseDomains(text) {
    return String(text || "")
      .split(/\r?\n/)
      .map(function (s) {
        return s.trim().toLowerCase();
      })
      .filter(function (s) {
        return s.length > 0 && s.charAt(0) !== "#";
      });
  }

  function normalizeCfg(c) {
    var out = Object.assign({}, DEFAULTS, c || {});
    if (out.mode !== "mcp" && out.mode !== "bidi") out.mode = "off";
    out.host = "127.0.0.1";
    out.port = Number(out.port) || 18765;
    if (out.port < 1024 || out.port > 65535) out.port = 18765;
    out.token = String(out.token || "");
    if (out.level !== "navigate" && out.level !== "interact") out.level = "read";
    out.allowedDomains = Array.isArray(out.allowedDomains) ? out.allowedDomains : [];
    out.audit = true;
    return out;
  }

  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  async function loadCfg() {
    var raw = null;
    var lastErr = null;
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        var got = await browser.storage.local.get(CFG_KEY);
        raw = got[CFG_KEY];
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        await sleep(400);
      }
    }
    if (lastErr) throw lastErr;
    saved = normalizeCfg(raw);
    if (!saved.token) {
      saved.token = genToken();
      // 刚安装 / 扩展刚被重启时 storage 可能还没就绪，写入也重试几次
      for (var w = 0; w < 3; w++) {
        try {
          await browser.storage.local.set({ [CFG_KEY]: saved });
          break;
        } catch (e2) {
          if (w === 2) throw e2;
          await sleep(400);
        }
      }
    }
    return saved;
  }

  async function saveCfg(cfg) {
    var clean = normalizeCfg(cfg);
    saved = clean;
    await browser.storage.local.set({ [CFG_KEY]: clean });
    return clean;
  }

  function syncDraftFromSaved() {
    draft = {
      port: saved.port,
      token: saved.token,
      level: saved.level,
      allowedDomains: saved.allowedDomains.slice(),
    };
  }

  function readDraftFromForm() {
    return {
      port: Number(inpPort.value) || 18765,
      token: String(inpToken.value || "").trim(),
      level: selLevel.value,
      allowedDomains: parseDomains(inpDomains.value),
    };
  }

  function draftEqual(a, b) {
    return (
      a.port === b.port &&
      a.token === b.token &&
      a.level === b.level &&
      JSON.stringify(a.allowedDomains) === JSON.stringify(b.allowedDomains)
    );
  }

  function isDirty() {
    if (selectedMode !== saved.mode) return true;
    if (selectedMode !== "mcp") return false;
    return !draftEqual(draft, {
      port: saved.port,
      token: saved.token,
      level: saved.level,
      allowedDomains: saved.allowedDomains,
    });
  }

  function willRestart() {
    return (saved.mode === "bidi") !== (selectedMode === "bidi");
  }

  function snippetText() {
    var exe = "<你的莲阅目录>\\lianyue-mcp.exe";
    var obj = {
      mcpServers: {
        lianyue: {
          command: exe,
          args: ["--token", draft.token, "--port", String(draft.port)],
        },
      },
    };
    return JSON.stringify(obj, null, 2);
  }

  function modeLabel(m) {
    if (m === "mcp") return "隐私优先 · 本地 MCP 桥";
    if (m === "bidi") return "开放自动化 · WebDriver BiDi";
    return "关闭";
  }

  function render() {
    radios.forEach(function (r) {
      r.checked = r.value === selectedMode;
    });
    Object.keys(routeCards).forEach(function (k) {
      if (routeCards[k]) routeCards[k].classList.toggle("is-selected", k === selectedMode);
    });

    mcpPanel.hidden = selectedMode !== "mcp";
    bidiPanel.hidden = selectedMode !== "bidi";

    inpPort.value = String(draft.port);
    inpToken.value = draft.token;
    selLevel.value = draft.level;
    if (document.activeElement !== inpDomains) {
      inpDomains.value = draft.allowedDomains.join("\n");
    }
    snippetEl.textContent = snippetText();

    if (!isDirty()) {
      applyText.textContent = "当前选择：" + modeLabel(saved.mode) + "。";
      btnApply.hidden = true;
    } else if (willRestart()) {
      applyText.textContent =
        "从「" + modeLabel(saved.mode) + "」切换到「" + modeLabel(selectedMode) +
        "」需要重启浏览器一次让它生效（正常重启，不是闪退）。";
      btnApply.hidden = false;
      btnApply.textContent = "应用并自动重启浏览器";
    } else if (selectedMode === "mcp" && saved.mode === "mcp") {
      applyText.textContent = "MCP 配置有改动，应用后立即生效（不需要重启）。";
      btnApply.hidden = false;
      btnApply.textContent = "应用（即时生效）";
    } else {
      applyText.textContent = "选择「" + modeLabel(selectedMode) + "」后点应用，立即生效，不需要重启。";
      btnApply.hidden = false;
      btnApply.textContent = "应用（即时生效）";
    }
  }

  /* ---------------- 状态显示：MCP 桥 ---------------- */

  function renderMcpState(st) {
    if (!st || !st.state || st.state === "off") {
      mcpStateEl.textContent = "未启用（当前关闭）";
      mcpStateEl.className = "ly-state";
      return;
    }
    if (st.state === "bidi") {
      mcpStateEl.textContent = "当前走 BiDi 线路，MCP 桥未启用";
      mcpStateEl.className = "ly-state";
      return;
    }
    if (st.state === "connected") {
      mcpStateEl.textContent = "● 已连接 lianyue-mcp（端口 " + st.port + "）";
      mcpStateEl.className = "ly-state is-ok";
      return;
    }
    mcpStateEl.textContent =
      "等待 lianyue-mcp.exe 启动（端口 " + st.port + "）。在 Agent 里第一次调用工具时，Agent 会自己把它拉起来，" +
      "浏览器扩展会自动连上；不需要手动启动任何东西。";
    mcpStateEl.className = "ly-state is-wait";
  }

  /* ---------------- 状态显示：BiDi ---------------- */

  /*
   * 探测 BiDi 端口是否在监听。
   * 不用 http://127.0.0.1:9222/json/version 判断（Firefox 的 Remote Agent 没这个端点，会 404），
   * 也不能用 WebSocket 试探（扩展开 WebSocket 会带 Origin 头，Remote Agent 会以 400 拒绝）。
   * 做法：fetch 一下这个端口（no-cors，任何响应——哪怕 404——都说明端口在监听；连不上会抛错）。
   */
  function probeBidi() {
    return new Promise(function (resolve) {
      var done = false;
      var ctrl = null;
      var timer = setTimeout(function () {
        finish(false);
      }, 1600);
      function finish(ok) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          if (ctrl) ctrl.abort();
        } catch (e) {}
        resolve(ok);
      }
      try {
        ctrl = new AbortController();
        fetch("http://127.0.0.1:" + BIDI_PORT + "/", {
          mode: "no-cors",
          cache: "no-store",
          signal: ctrl.signal,
        }).then(
          function () {
            finish(true);
          },
          function () {
            finish(false);
          }
        );
      } catch (e) {
        finish(false);
      }
    });
  }

  function renderBidiState() {
    if (saved.mode === "bidi" && bidiRunning) {
      bidiStateEl.textContent =
        "● BiDi 正在运行：ws://127.0.0.1:" + BIDI_PORT + "/session";
      bidiStateEl.className = "ly-state is-ok";
    } else if (saved.mode === "bidi" && !bidiRunning) {
      bidiStateEl.textContent =
        "设置已启用，但 " + BIDI_PORT + " 端口还没在监听：浏览器可能还没重启完。稍等几秒，或手动重启一次莲阅浏览器。";
      bidiStateEl.className = "ly-state is-wait";
    } else if (saved.mode !== "bidi" && bidiRunning) {
      bidiStateEl.textContent =
        "检测到 " + BIDI_PORT + " 端口仍在运行（可能是旧设置残留）：切回「关闭」或「隐私优先」并应用，会自动重启把端口关掉。";
      bidiStateEl.className = "ly-state is-warn";
    } else {
      bidiStateEl.textContent = "未启用（BiDi 关闭，端口未监听）";
      bidiStateEl.className = "ly-state";
    }
  }

  async function refreshBidi() {
    bidiRunning = await probeBidi();
    renderBidiState();
  }

  /* ---------------- 审计日志 ---------------- */

  function fmtTime(ts) {
    var d = new Date(ts);
    var p = function (n) {
      return (n < 10 ? "0" : "") + n;
    };
    return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  function renderAudit(list) {
    auditEl.innerHTML = "";
    list = Array.isArray(list) ? list : [];
    if (!list.length) {
      var empty = document.createElement("div");
      empty.className = "ly-audit-empty";
      empty.textContent = "还没有调用记录。外部 Agent 每次调用工具都会记在这里（只存在本机，最多 80 条）。";
      auditEl.appendChild(empty);
      return;
    }
    var recent = list.slice(-25).reverse();
    recent.forEach(function (it) {
      var row = document.createElement("div");
      row.className = "ly-audit-row" + (it.ok ? "" : " is-fail");
      var t = document.createElement("span");
      t.className = "ly-audit-time";
      t.textContent = fmtTime(it.ts);
      var name = document.createElement("span");
      name.className = "ly-audit-tool";
      name.textContent = String(it.tool || "").replace(/^lianyue_/, "");
      var body = document.createElement("span");
      body.className = "ly-audit-sum";
      body.textContent =
        (it.ok ? "✅ " : "❌ ") +
        (it.ms != null ? it.ms + "ms " : "") +
        (it.ok ? String(it.summary || "") : String(it.error || "") + " " + String(it.summary || ""));
      row.appendChild(t);
      row.appendChild(name);
      row.appendChild(body);
      auditEl.appendChild(row);
    });
  }

  /* ---------------- 交互 ---------------- */

  radios.forEach(function (r) {
    r.addEventListener("change", function () {
      if (!r.checked) return;
      selectedMode = r.value;
      setAgentStatus("", false);
      render();
    });
  });

  [inpPort, selLevel].forEach(function (el) {
    el.addEventListener("input", function () {
      draft = readDraftFromForm();
      render();
    });
    el.addEventListener("change", function () {
      draft = readDraftFromForm();
      render();
    });
  });
  inpDomains.addEventListener("input", function () {
    draft = readDraftFromForm();
    render();
  });
  inpDomains.addEventListener("change", function () {
    draft = readDraftFromForm();
    render();
  });

  $("mcpRegen").addEventListener("click", function () {
    inpToken.value = genToken();
    draft = readDraftFromForm();
    setAgentStatus("已生成新令牌，记得点「应用」保存；旧令牌马上失效。", false);
    render();
  });

  $("mcpCopyCfg").addEventListener("click", async function () {
    var text = snippetText();
    var ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (e) {}
    if (!ok) {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch (e) {}
    }
    setAgentStatus(
      ok
        ? "已复制 MCP 配置。贴到 Agent 的 MCP 设置里，并把 <你的莲阅目录> 换成你的莲阅文件夹。"
        : "复制失败，请手动选中上面的配置文本复制。",
      !ok
    );
  });

  $("mcpAuditClear").addEventListener("click", async function () {
    try {
      await browser.storage.local.set({ [AUDIT_KEY]: [] });
    } catch (e) {}
    renderAudit([]);
  });

  function fireAgentUrl(on) {
    var url =
      "https://lianyue-agent.invalid/bidi?on=" + (on ? "1" : "0") + "&port=" + BIDI_PORT + "&restart=1";
    try {
      fetch(url, { mode: "no-cors", cache: "no-store" }).catch(function () {});
    } catch (e) {}
  }

  var overlayTimer = null;

  function showRestartOverlay() {
    overlay.hidden = false;
    if (overlayTimer) clearTimeout(overlayTimer);
    overlayTimer = setTimeout(function () {
      overlay.hidden = true;
      setAgentStatus(
        "没有检测到浏览器自动重启。如果窗口还在：请手动关闭并重新打开莲阅（或检查是否被安全软件拦截了退出）；设置已经保存。",
        true
      );
      refreshBidi();
    }, 15000);
  }

  async function applyNow() {
    var next = readDraftFromForm();
    if (selectedMode === "mcp") {
      if (!next.token || next.token.length < 8) {
        setAgentStatus("令牌太短了，请点「重新生成」生成一个。", true);
        return;
      }
      if (!isFinite(next.port) || next.port < 1024 || next.port > 65535) {
        setAgentStatus("端口要在 1024–65535 之间。", true);
        return;
      }
    }
    var restart = willRestart();
    var target = selectedMode;
    var cfg = Object.assign({}, saved, {
      mode: target,
      port: next.port,
      token: next.token,
      level: next.level,
      allowedDomains: next.allowedDomains,
      audit: true,
    });

    try {
      await saveCfg(cfg);
    } catch (e) {
      setAgentStatus("保存失败：" + ((e && e.message) || String(e)), true);
      return;
    }
    draft = {
      port: saved.port,
      token: saved.token,
      level: saved.level,
      allowedDomains: saved.allowedDomains.slice(),
    };

    if (restart) {
      // 先更新界面再请求重启：浏览器会在 ~1 秒内退出
      render();
      showRestartOverlay();
      fireAgentUrl(target === "bidi");
      return;
    }

    render();
    if (target === "mcp") {
      setAgentStatus("已保存并启用本地 MCP 桥。状态变成「已连接」后，就可以让 Agent 调用了。", false);
    } else if (target === "bidi") {
      setAgentStatus("BiDi 已启用。", false);
      refreshBidi();
    } else {
      setAgentStatus("已关闭外部 Agent 接入。", false);
      refreshBidi();
    }
  }

  btnApply.addEventListener("click", function () {
    btnApply.disabled = true;
    applyNow()
      .catch(function (e) {
        setAgentStatus("应用失败：" + ((e && e.message) || String(e)), true);
      })
      .then(function () {
        btnApply.disabled = false;
      });
  });

  /* ---------------- storage 变化（桥状态、审计日志） ---------------- */

  try {
    browser.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes[STATUS_KEY]) renderMcpState(changes[STATUS_KEY].newValue);
      if (changes[AUDIT_KEY]) renderAudit(changes[AUDIT_KEY].newValue);
    });
  } catch (e) {}

  /* ---------------- 初始化 ---------------- */

  (async function init() {
    try {
      await loadCfg();
    } catch (e) {
      setAgentStatus("读取接入配置失败：" + ((e && e.message) || String(e)), true);
    }
    selectedMode = saved.mode;
    syncDraftFromSaved();
    render();

    try {
      var got = await browser.storage.local.get([STATUS_KEY, AUDIT_KEY]);
      renderMcpState(got[STATUS_KEY]);
      renderAudit(got[AUDIT_KEY]);
    } catch (e) {}

    await refreshBidi();
    if (saved.mode === "bidi" || window.location.hash === "#bidi") {
      // 刚从自动重启回来时，稍后再探测一次
      setTimeout(refreshBidi, 2500);
    }
  })();
})();
