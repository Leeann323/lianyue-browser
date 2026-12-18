/* 莲阅 · AI 设置页逻辑 */
(function () {
  "use strict";
  const AI = window.LYAI;
  const $ = (id) => document.getElementById(id);

  const chkEnabled = $("aiEnabled");
  const selPreset = $("aiPreset");
  const inpBase = $("aiBaseUrl");
  const inpModel = $("aiModel");
  const inpKey = $("aiKey");
  const inpMax = $("aiMaxChars");
  const btnShowKey = $("aiShowKey");
  const btnClearKey = $("aiClearKey");
  const btnSave = $("aiSave");
  const btnTest = $("aiTest");
  const statusEl = $("aiStatus");

  function setStatus(text, isError) {
    statusEl.textContent = text || "";
    statusEl.classList.toggle("is-error", !!isError);
  }

  function fillPresetOptions() {
    selPreset.innerHTML = "";
    AI.PRESETS.forEach((p) => {
      const o = document.createElement("option");
      o.value = p.id;
      o.textContent = p.name;
      selPreset.appendChild(o);
    });
  }

  function fillForm(cfg) {
    chkEnabled.checked = !!cfg.enabled;
    inpBase.value = cfg.baseUrl || "";
    inpModel.value = cfg.model || "";
    inpKey.value = cfg.apiKey || "";
    inpMax.value = cfg.maxChars || AI.DEFAULTS.maxChars;
    let preset = cfg.preset || "custom";
    const found = AI.PRESETS.find((p) => p.id === preset);
    if (!found) preset = "custom";
    if (preset !== "custom") {
      const p = AI.PRESETS.find((x) => x.id === preset);
      if (p && AI.normBase(p.baseUrl) !== AI.normBase(cfg.baseUrl)) preset = "custom";
    }
    selPreset.value = preset;
  }

  function readForm() {
    return {
      enabled: chkEnabled.checked,
      preset: selPreset.value,
      baseUrl: inpBase.value.trim(),
      model: inpModel.value.trim(),
      apiKey: inpKey.value.trim(),
      maxChars: Number(inpMax.value) || AI.DEFAULTS.maxChars,
    };
  }

  function validate(cfg, forSaveEnabled) {
    if (!forSaveEnabled) return "";
    if (!cfg.baseUrl) return "开启前请先填写服务地址（Base URL）。";
    if (!/^https?:\/\//i.test(cfg.baseUrl)) return "服务地址需要以 http:// 或 https:// 开头。";
    if (!cfg.model) return "开启前请先填写模型名称。";
    return "";
  }

  selPreset.addEventListener("change", () => {
    const p = AI.PRESETS.find((x) => x.id === selPreset.value);
    if (!p || p.id === "custom") return;
    inpBase.value = p.baseUrl;
    inpModel.value = p.model;
    setStatus("已填入「" + p.name + "」预设，记得保存。", false);
  });

  btnShowKey.addEventListener("click", () => {
    const show = inpKey.type === "password";
    inpKey.type = show ? "text" : "password";
    btnShowKey.textContent = show ? "隐藏" : "显示";
  });

  btnClearKey.addEventListener("click", () => {
    inpKey.value = "";
    setStatus("已清空输入框里的 API Key，点保存后生效。", false);
  });

  btnSave.addEventListener("click", async () => {
    const cfg = readForm();
    const err = validate(cfg, cfg.enabled);
    if (err) { setStatus(err, true); return; }
    try {
      await AI.saveConfig(cfg);
      setStatus(cfg.enabled ? "已保存。新标签页的「✦ 问 AI」和右键 AI 菜单已可用。" : "已保存（当前为关闭状态）。", false);
    } catch (e) {
      setStatus("保存失败：" + (e && e.message ? e.message : String(e)), true);
    }
  });

  btnTest.addEventListener("click", async () => {
    const cfg = readForm();
    const err = validate(cfg, true);
    if (err) { setStatus(err, true); return; }
    btnTest.disabled = true;
    btnSave.disabled = true;
    setStatus("正在连接 " + AI.endpointOf(cfg.baseUrl) + " …", false);
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 20000);
    try {
      const out = await AI.chat(cfg, [{ role: "user", content: "请只回复：ok" }], {
        stream: false,
        maxTokens: 12,
        signal: ctrl.signal,
      });
      const ms = Date.now() - t0;
      setStatus("连接成功（" + ms + " ms）" + (out ? "，模型回复：" + AI.clip(out, 40) : ""), false);
    } catch (e) {
      const msg = e && e.name === "AbortError" ? "连接超时（20 秒内没有响应）" : (e && e.message ? e.message : String(e));
      setStatus("连接失败：" + msg, true);
    } finally {
      clearTimeout(timer);
      btnTest.disabled = false;
      btnSave.disabled = false;
    }
  });

  (async function init() {
    fillPresetOptions();
    try {
      const cfg = await AI.loadConfig();
      fillForm(cfg);
    } catch (e) {
      fillForm(AI.DEFAULTS);
      setStatus("读取配置失败：" + (e && e.message ? e.message : String(e)), true);
    }
  })();
})();
