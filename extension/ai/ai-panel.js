/* 莲阅 · AI 侧栏面板逻辑 */
(function () {
  "use strict";
  const AI = window.LYAI;

  const $ = (id) => document.getElementById(id);
  const chat = $("aiChat");
  const welcome = $("aiWelcome");
  const notice = $("aiNotice");
  const modelSub = $("aiModel");
  const form = $("aiForm");
  const input = $("aiInput");
  const sendBtn = $("aiSend");
  const stopBtn = $("aiStop");
  const quick = $("aiQuick");
  const settingsBtn = $("aiSettingsBtn");
  const clearBtn = $("aiClearBtn");

  let cfg = null;
  let running = false;
  let controller = null;
  let lastPendingTs = 0;

  function showNotice(text, isError, withSettings) {
    notice.innerHTML = "";
    notice.hidden = false;
    notice.classList.toggle("is-error", !!isError);
    const span = document.createElement("span");
    span.textContent = text;
    notice.appendChild(span);
    if (withSettings) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "打开 AI 设置";
      b.addEventListener("click", openSettings);
      notice.appendChild(b);
    }
  }
  function hideNotice() {
    notice.hidden = true;
    notice.innerHTML = "";
  }

  function openSettings() {
    try {
      browser.tabs.create({ url: browser.runtime.getURL("ai-settings.html") });
    } catch (e) {}
  }

  function updateHeader() {
    if (!cfg) return;
    const host = (() => {
      try { return new URL(cfg.baseUrl).host; } catch (_) { return cfg.baseUrl || "未配置服务地址"; }
    })();
    modelSub.textContent = (cfg.enabled ? "" : "已关闭 · ") + (cfg.model ? cfg.model + " · " : "") + host;
  }

  function refreshEnabledState() {
    updateHeader();
    if (!cfg || !cfg.enabled) {
      showNotice("莲阅 AI 目前是关闭状态。开启并填写你的 AI 服务后，才能使用总结 / 翻译 / 对话。", false, true);
      setControlsEnabled(false);
    } else {
      hideNotice();
      setControlsEnabled(true);
    }
  }

  function setControlsEnabled(on) {
    input.disabled = !on;
    sendBtn.disabled = !on || running;
    Array.from(quick.querySelectorAll("button")).forEach((b) => { b.disabled = !on || running; });
  }

  function scrollBottom() {
    try { chat.scrollTop = chat.scrollHeight; } catch (_) {}
  }

  function clearWelcome() {
    if (welcome && welcome.parentNode) welcome.remove();
  }

  function addMsg(role, text, opts) {
    opts = opts || {};
    clearWelcome();
    const el = document.createElement("div");
    el.className = "ai-msg " + (role === "user" ? "is-user" : role === "hint" ? "is-hint" : "is-ai") + (opts.error ? " is-error" : "");
    if (opts.tag) {
      const tag = document.createElement("span");
      tag.className = "ai-msg-tag";
      tag.textContent = opts.tag;
      el.appendChild(tag);
    }
    const body = document.createElement("span");
    body.className = "ai-msg-body";
    body.textContent = text || "";
    el.appendChild(body);
    chat.appendChild(el);
    scrollBottom();
    return el;
  }

  function setMsgText(el, text) {
    const b = el.querySelector(".ai-msg-body");
    if (b) b.textContent = text;
    scrollBottom();
  }

  function clearChat() {
    chat.innerHTML = "";
    const w = document.createElement("div");
    w.className = "ai-welcome";
    w.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = "对话已清空";
    w.appendChild(strong);
    w.appendChild(document.createTextNode("点击上方按钮或直接提问。"));
    chat.appendChild(w);
  }

  async function sendToAI(action, payload) {
    if (running) return;
    if (!cfg || !cfg.enabled) {
      refreshEnabledState();
      return;
    }
    if (!cfg.baseUrl || !cfg.model) {
      showNotice("还没有配置 AI 服务地址或模型，请先打开设置填写。", true, true);
      return;
    }
    hideNotice();

    /* 用户消息气泡 */
    if (action === "ask") {
      addMsg("user", payload.question || "");
    } else {
      const tagMap = { summarize: "总结", translate: "翻译", explain: "解释" };
      const tag = tagMap[action] || "AI";
      const preview = payload.fromSelection
        ? "选中文字（" + String(payload.text || "").length + " 字）：\n" + AI.clip(payload.text, 120)
        : (payload.title ? "《" + payload.title + "》" : "当前页") + " 正文（" + String(payload.text || "").length + " 字）";
      addMsg("user", preview, { tag: "让你" + tag });
    }

    const aiEl = addMsg("ai", "正在思考…");
    running = true;
    controller = new AbortController();
    sendBtn.disabled = true;
    stopBtn.hidden = false;
    Array.from(quick.querySelectorAll("button")).forEach((b) => { b.disabled = true; });

    try {
      const messages = AI.buildMessages(cfg, action, payload);
      let first = true;
      const full = await AI.chat(cfg, messages, {
        signal: controller.signal,
        onDelta: function (_piece, fullSoFar) {
          if (first) {
            first = false;
            setMsgText(aiEl, fullSoFar);
          } else {
            setMsgText(aiEl, fullSoFar);
          }
        },
      });
      aiEl.classList.remove("is-error");
      setMsgText(aiEl, full || "（模型没有返回内容）");
    } catch (e) {
      if (e && e.name === "AbortError") {
        setMsgText(aiEl, (aiEl.textContent || "") + "\n\n（已停止）");
      } else {
        aiEl.classList.add("is-error");
        setMsgText(aiEl, "出错了：" + (e && e.message ? e.message : String(e)));
      }
    } finally {
      running = false;
      controller = null;
      stopBtn.hidden = true;
      setControlsEnabled(!!cfg && cfg.enabled);
    }
  }

  async function runQuickAction(action) {
    if (running) return;
    if (!cfg || !cfg.enabled) { refreshEnabledState(); return; }
    let page;
    try {
      page = await AI.extractActivePage(cfg.maxChars);
    } catch (e) {
      showNotice(e && e.message ? e.message : String(e), true, false);
      return;
    }
    const payload = { title: page.title, url: page.url, text: "", fromSelection: false };
    if (action === "summarize") {
      payload.text = page.text;
    } else if (action === "translate") {
      if (page.selection) {
        payload.text = page.selection;
        payload.fromSelection = true;
      } else {
        payload.text = page.text;
      }
    } else if (action === "explain") {
      if (!page.selection) {
        showNotice("请先在网页里选中一段文字，再点「解释选中」。", false, false);
        return;
      }
      payload.text = page.selection;
      payload.fromSelection = true;
    }
    await sendToAI(action, payload);
  }

  async function runPending(p) {
    if (!p || !p.ts || p.ts === lastPendingTs) return;
    lastPendingTs = p.ts;
    try { await browser.storage.local.remove(AI.PENDING_KEY); } catch (_) {}
    if (p.action === "open" || !p.action) {
      try { input.focus(); } catch (_) {}
      return;
    }
    const action = p.action;
    if (action === "summarize" || action === "translate" || action === "explain") {
      const payload = {
        title: p.title || "",
        url: p.url || "",
        text: String(p.text || ""),
        fromSelection: !!p.text,
      };
      if (!payload.text) {
        /* 没有传入文字（例如右键「总结当前网页」）：读取当前页 */
        try {
          const page = await AI.extractActivePage(cfg ? cfg.maxChars : 6000);
          payload.text = action === "translate" || action === "explain" ? (page.selection || page.text) : page.text;
          payload.fromSelection = !!(action !== "summarize" && page.selection);
          payload.title = page.title || payload.title;
          payload.url = page.url || payload.url;
        } catch (e) {
          showNotice(e && e.message ? e.message : String(e), true, false);
          return;
        }
      }
      await sendToAI(action, payload);
    }
  }

  /* ---------- 事件 ---------- */
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const q = input.value.trim();
    if (!q || running) return;
    input.value = "";
    await sendToAI("ask", { question: q });
  });

  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      form.requestSubmit ? form.requestSubmit() : sendBtn.click();
    }
  });

  stopBtn.addEventListener("click", () => {
    if (controller) {
      try { controller.abort(); } catch (_) {}
    }
  });

  quick.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-act]");
    if (!b) return;
    runQuickAction(b.dataset.act);
  });

  settingsBtn.addEventListener("click", openSettings);
  clearBtn.addEventListener("click", clearChat);

  browser.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "local") return;
    if (changes[AI.CFG_KEY]) {
      cfg = await AI.loadConfig();
      refreshEnabledState();
    }
    if (changes[AI.PENDING_KEY] && changes[AI.PENDING_KEY].newValue) {
      await runPending(changes[AI.PENDING_KEY].newValue);
    }
  });

  (async function init() {
    cfg = await AI.loadConfig();
    refreshEnabledState();
    try {
      const got = await browser.storage.local.get(AI.PENDING_KEY);
      if (got[AI.PENDING_KEY]) await runPending(got[AI.PENDING_KEY]);
    } catch (_) {}
    try { input.focus(); } catch (_) {}
  })();
})();
