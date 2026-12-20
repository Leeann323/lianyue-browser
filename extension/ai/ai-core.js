/* 莲阅 · AI 助手核心（可选功能）
 *
 * 设计原则：
 *  - 默认关闭；不在后台读取任何网页，只有用户在面板/右键菜单点了具体动作，
 *    才会读取当前页正文或选中文字，并且直接发往用户自己填写的 AI 服务地址。
 *  - 只支持 OpenAI 兼容的 /chat/completions 接口（在线服务与 Ollama / LM Studio 都可以）。
 *  - API Key 只存在本机 browser.storage.local，不参与同步、不写进日志。
 */
(function (global) {
  "use strict";

  const CFG_KEY = "ly_ai_config";
  const PENDING_KEY = "ly_ai_pending";

  const DEFAULTS = {
    enabled: false,
    preset: "deepseek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    apiKey: "",
    maxChars: 6000,
    temperature: 0.3,
  };

  const PRESETS = [
    { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    { id: "qwen", name: "通义千问（兼容模式）", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
    { id: "kimi", name: "Kimi（月之暗面）", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
    { id: "zhipu", name: "智谱 GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
    { id: "ollama", name: "本地 Ollama", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b" },
    { id: "custom", name: "自定义（OpenAI 兼容）", baseUrl: "", model: "" },
  ];

  const SYSTEM_PROMPT =
    "你是「莲阅浏览器」内置的 AI 助手。请用简体中文回答（除非用户明确要求其他语言），" +
    "表达简洁、准确、直接；只依据用户提供的内容回答，不要编造内容里没有的信息。";

  function normBase(u) {
    return String(u || "").trim().replace(/\/+$/, "");
  }

  async function loadConfig() {
    const got = await browser.storage.local.get(CFG_KEY);
    return Object.assign({}, DEFAULTS, got[CFG_KEY] || {});
  }

  async function saveConfig(patch) {
    const cur = await loadConfig();
    const next = Object.assign({}, DEFAULTS, cur, patch || {});
    next.baseUrl = normBase(next.baseUrl);
    next.model = String(next.model || "").trim();
    next.apiKey = String(next.apiKey || "").trim();
    next.maxChars = Math.max(800, Math.min(30000, Number(next.maxChars) || DEFAULTS.maxChars));
    next.enabled = !!next.enabled;
    await browser.storage.local.set({ [CFG_KEY]: next });
    return next;
  }

  function endpointOf(base) {
    const b = normBase(base);
    if (/\/chat\/completions$/.test(b)) return b;
    if (/\/v\d+$/i.test(b)) return b + "/chat/completions";
    return b + "/v1/chat/completions";
  }

  function friendlyHttpError(status, body) {
    const snippet = String(body || "").replace(/\s+/g, " ").slice(0, 260);
    let hint = "";
    if (status === 401) hint = "API Key 无效或没有填写";
    else if (status === 403) hint = "没有权限访问该模型或接口";
    else if (status === 404) hint = "Base URL 或模型名称不对";
    else if (status === 429) hint = "请求太频繁或额度不足";
    else if (status >= 500) hint = "AI 服务端出错，稍后再试";
    else hint = "请求失败";
    return hint + "（HTTP " + status + "）" + (snippet ? "：" + snippet : "");
  }

  /* 调用 OpenAI 兼容的 chat/completions，支持流式（SSE）。 */
  async function chat(cfg, messages, opts) {
    opts = opts || {};
    const base = normBase(cfg && cfg.baseUrl);
    if (!base) throw new Error("还没有填写 AI 服务地址（Base URL），请先在 AI 设置里填写。");
    if (!/^https?:\/\//i.test(base)) throw new Error("AI 服务地址需要以 http:// 或 https:// 开头。");
    if (!cfg || !String(cfg.model || "").trim()) throw new Error("还没有填写模型名称，请先在 AI 设置里填写。");

    const url = endpointOf(base);
    const headers = { "Content-Type": "application/json" };
    const key = String(cfg.apiKey || "").trim();
    if (key) headers.Authorization = "Bearer " + key;

    const wantStream = opts.stream !== false;
    const body = {
      model: String(cfg.model).trim(),
      messages,
      temperature: typeof cfg.temperature === "number" ? cfg.temperature : 0.3,
      stream: wantStream,
    };
    if (opts.maxTokens) body.max_tokens = opts.maxTokens;

    let resp;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: opts.signal,
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      throw new Error(
        "连不上 AI 服务（" + url + "）：请检查服务地址、网络，或该服务是否允许浏览器扩展直连。原始错误：" +
        (e && e.message ? e.message : String(e))
      );
    }

    if (!resp.ok) {
      let t = "";
      try { t = await resp.text(); } catch (_) {}
      throw new Error(friendlyHttpError(resp.status, t));
    }

    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    if (wantStream && resp.body && ct.includes("text/event-stream")) {
      const reader = resp.body.getReader();
      const dec = new TextDecoder("utf-8");
      let buf = "";
      let full = "";
      while (true) {
        const rd = await reader.read();
        if (rd.done) break;
        buf += dec.decode(rd.value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line || line.startsWith(":") || !line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const j = JSON.parse(payload);
            const ch = j.choices && j.choices[0];
            const piece =
              (ch && ch.delta && (ch.delta.content || ch.delta.reasoning_content)) ||
              (ch && ch.message && ch.message.content) || "";
            if (piece) {
              full += piece;
              if (opts.onDelta) opts.onDelta(piece, full);
            }
          } catch (_) {}
        }
      }
      const out = full.trim();
      if (!out && opts.onDelta) opts.onDelta("", "");
      return out;
    }

    /* 非流式响应（或服务端忽略了 stream） */
    const text = await resp.text();
    let j;
    try {
      j = JSON.parse(text);
    } catch (_) {
      throw new Error("AI 服务返回了非 JSON 响应：" + text.replace(/\s+/g, " ").slice(0, 200));
    }
    if (j.error) {
      throw new Error("AI 服务返回错误：" + (j.error.message || JSON.stringify(j.error)).slice(0, 240));
    }
    const content =
      j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (typeof content !== "string") {
      throw new Error("AI 服务返回了无法识别的响应：" + text.replace(/\s+/g, " ").slice(0, 200));
    }
    const out = content.trim();
    if (opts.onDelta && out) opts.onDelta(out, out);
    return out;
  }

  /* 在网页上下文里运行：提取标题 / 正文 / 当前选中文字。 */
  function pageExtract(limit) {
    try {
      const sel = (window.getSelection && String(window.getSelection())) || "";
      const body = document.body;
      if (!body) return { title: document.title || "", url: location.href, text: "", selection: "", truncated: false };
      const cloned = body.cloneNode(true);
      const drop = "script,style,noscript,svg,canvas,iframe,nav,header,footer,aside,form,button,select,input,textarea,template,[aria-hidden='true']";
      try { cloned.querySelectorAll(drop).forEach((el) => el.remove()); } catch (_) {}
      const root =
        cloned.querySelector("article") ||
        cloned.querySelector("main") ||
        cloned.querySelector("[role='main']") ||
        cloned;
      let text = (root.innerText || root.textContent || "")
        .replace(/[ \t\u00a0]+/g, " ")
        .replace(/\n\s*\n+/g, "\n\n")
        .trim();
      const cap = Math.max(500, Number(limit) || 6000);
      let truncated = false;
      if (text.length > cap) {
        text = text.slice(0, cap);
        truncated = true;
      }
      return {
        title: document.title || "",
        url: location.href,
        text,
        truncated,
        selection: sel.trim().slice(0, cap),
      };
    } catch (e) {
      return { title: document.title || "", url: location.href, text: "", selection: "", truncated: false, error: String(e) };
    }
  }

  async function extractTab(tab, maxChars) {
    if (!tab || tab.id == null) throw new Error("找不到当前标签页。");
    const u = tab.url || "";
    if (!/^https?:\/\//i.test(u)) {
      throw new Error("当前页面不是普通网页（" + (u ? u.slice(0, 60) : "未知地址") + "），无法读取正文。");
    }
    let results;
    try {
      results = await browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: pageExtract,
        args: [Number(maxChars) || 6000],
      });
    } catch (e) {
      throw new Error(
        "读取当前页失败：可能是内置页面，或页面禁止扩展访问。（" + (e && e.message ? e.message : String(e)) + "）"
      );
    }
    const r = results && results[0] && results[0].result;
    if (!r || (!r.text && !r.selection)) throw new Error("没有从当前页提取到正文。");
    if (r.error) throw new Error("读取当前页内容出错：" + r.error);
    return r;
  }

  async function extractActivePage(maxChars) {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (!tab) throw new Error("找不到当前标签页。");
    return extractTab(tab, maxChars);
  }

  function clip(s, n) {
    s = String(s || "");
    return s.length > n ? s.slice(0, n) + "…" : s;
  }

  /* 构造发给模型的消息。action: summarize | translate | explain | ask */
  function buildMessages(cfg, action, payload) {
    payload = payload || {};
    const title = payload.title ? "标题：" + payload.title + "\n" : "";
    const url = payload.url ? "网址：" + payload.url + "\n" : "";
    const content = String(payload.text || "").trim();

    if (action === "summarize") {
      const src = payload.fromSelection ? "选中文字" : "网页正文";
      return [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content:
            "请总结以下" + src + "的内容：先用 3–6 条要点列出关键信息，最后用一句话给出结论。\n\n" +
            title + url + "\n" + content,
        },
      ];
    }
    if (action === "translate") {
      return [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content:
            "请把以下内容翻译成简体中文；如果原文主要是中文，就翻译成英文。只输出译文，不要解释。\n\n" +
            title + url + "\n" + content,
        },
      ];
    }
    if (action === "explain") {
      return [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content:
            "请用通俗易懂的中文解释以下内容，必要时给出背景和例子：\n\n" +
            title + url + "\n" + content,
        },
      ];
    }
    /* ask：普通对话；如果带了正文再附上下文 */
    const msgs = [{ role: "system", content: SYSTEM_PROMPT }];
    if (content) {
      msgs.push({
        role: "user",
        content: "以下是网页内容，供你参考：\n\n" + title + url + "\n" + content,
      });
      msgs.push({ role: "assistant", content: "好的，我已经读完这些内容，请问你想了解什么？" });
    }
    msgs.push({ role: "user", content: String(payload.question || "").trim() });
    return msgs;
  }

  async function requestOpen(action, payload) {
    const msg = Object.assign({ type: "ly-ai-open", action: action || "open" }, payload || {});
    try {
      if (browser.runtime && browser.runtime.sendMessage) {
        await browser.runtime.sendMessage(msg);
      }
    } catch (_) {}
  }

  global.LYAI = {
    CFG_KEY,
    PENDING_KEY,
    DEFAULTS,
    PRESETS,
    normBase,
    loadConfig,
    saveConfig,
    endpointOf,
    chat,
    extractTab,
    extractActivePage,
    buildMessages,
    requestOpen,
    clip,
  };
})(typeof window !== "undefined" ? window : globalThis);
