/* 莲阅浏览器 · about:preferences 补丁（chrome://lianyue/content/preferences-patch.js）
 *
 * 作用：在原生设置页里插入一个「莲阅」分类，里面是外观/界面开关，直接写 prefs。
 * 为什么这么做：Waterfox 的那套 waterfox/settings/* 在官方 ESR 上不存在，
 * 照搬会白屏；所以不搬它的实现，只在原生结构上挂我们自己的面板。
 *
 * 加载方式：由 omni.ja 里 preferences.xhtml 末尾的 <script> 引入，
 * 脚本在 body 解析完、DOMContentLoaded 之前同步执行 —— 早于 preferences.js 的 init_all，
 * 因此我们的分类按钮会被原生导航一并接管。
 *
 * 开关注册表：profile/chrome/lianyue/ui-registry.json（和 AutoConfig、appearance.css
 * 共用同一份，新增开关只改那一处 + CSS）。这里渲染分组、写布尔 pref；
 * 样式由 lianyue.cfg 观察 lianyue.ui.* 分支，把状态写成 <html> 上的 class 来生效。
 */
(() => {
  "use strict";

  const XHTML = "http://www.w3.org/1999/xhtml";
  const PANE = "paneLianyue";

  function getServices() {
    if (globalThis.Services) {
      return globalThis.Services;
    }
    try {
      return ChromeUtils.importESModule(
        "resource://gre/modules/Services.sys.mjs"
      ).Services;
    } catch (e) {
      return null;
    }
  }

  const Services = getServices();
  if (!Services) {
    return;
  }

  const nav = document.getElementById("categories");
  const main = document.getElementById("mainPrefPane");
  if (!nav || !main) {
    return;
  }

  // ---------------------------------------------------------------- 控件定义

  // 布局类：直接对应原生 pref，不经过外观层
  const BOOL_PREFS = [
    ["sidebar.verticalTabs", "竖向标签页", "标签页竖排在左侧栏，横向标签栏隐去"],
    ["sidebar.expandOnHover", "悬停展开侧栏", "侧栏收起成图标条时，鼠标移上去临时展开"],
    ["browser.tabs.drawInTitlebar", "纳入标题栏", "标签栏与窗口标题栏合并，省一行高度"],
    ["lianyue.tabs.tree", "树状嵌套标签", "从某个标签打开的新标签自动缩进成它的子标签，可点三角折叠"],
    ["lianyue.tabs.tree.closeChildren", "关父标签时连子标签一起关", "默认只把子标签提升一级，不擅自关掉你的页面"],
    ["lianyue.tabs.tree.groupByDomain", "按域名自动归组", "同站的新标签挂到该站第一个标签下；拖标签时整棵子树跟着走，落到同站标签后就挂进去"],
  ];

  const ENUM_PREFS = [
    [
      "sidebar.visibility",
      "侧栏显示方式",
      [
        ["always-show", "始终显示"],
        ["hide-sidebar", "隐藏（悬停唤出）"],
      ],
    ],
    [
      "browser.uidensity",
      "界面密度",
      [
        [0, "标准"],
        [1, "紧凑"],
      ],
    ],
    [
      "browser.toolbars.bookmarks.visibility",
      "书签工具栏",
      [
        ["never", "不显示"],
        ["always", "始终显示"],
      ],
    ],
  ];

  // 莲阅·清（0.1 线）：青碧三色（与 1.0 线的青瓷/藕荷/墨灰区分）
  const ACCENTS = [
    ["lianyue.accent.jade", "清碧", "#1b7f7a"],
    ["lianyue.accent.lotus", "荷青", "#2a9690"],
    ["lianyue.accent.ink", "墨碧", "#134a4f"],
  ];

  // ---------------------------------------------------------------- 小工具

  function el(tag, attrs, text) {
    const node = document.createElementNS(XHTML, tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      node.setAttribute(k, v);
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function prefBool(name) {
    try {
      return Services.prefs.getBoolPref(name);
    } catch (e) {
      return false;
    }
  }

  function prefInt(name, fallback) {
    try {
      return Services.prefs.getIntPref(name);
    } catch (e) {
      return fallback;
    }
  }

  function prefStr(name, fallback) {
    try {
      return Services.prefs.getStringPref(name);
    } catch (e) {
      return fallback;
    }
  }

  function setBool(name, value) {
    try {
      Services.prefs.setBoolPref(name, value);
    } catch (e) {
      console.error("[lianyue] 写 pref 失败", name, e);
    }
  }

  function setInt(name, value) {
    try {
      Services.prefs.setIntPref(name, value);
    } catch (e) {
      console.error("[lianyue] 写 pref 失败", name, e);
    }
  }

  function setStr(name, value) {
    try {
      Services.prefs.setStringPref(name, value);
    } catch (e) {
      console.error("[lianyue] 写 pref 失败", name, e);
    }
  }

  // 读 ui-registry.json（和 AutoConfig 同一份文件，改一处两边都跟着变）
  //
  // 注意：这个 ESR 构建里 importESModule 拉 IOUtils.sys.mjs / PathUtils.sys.mjs
  // 会直接 "Failed to load resource://gre/modules/IOUtils.sys.mjs"（模块前缀改过），
  // 所以这里走和 lianyue.cfg 一样的 XPCOM 流读文件，不依赖模块加载。
  function readProfileText(parts) {
    const file = Services.dirsvc
      .get("ProfD", Components.interfaces.nsIFile)
      .clone();
    for (const p of parts) {
      file.append(p);
    }
    if (!file.exists()) {
      throw new Error("文件不存在：" + file.path);
    }
    const stream = Components.classes[
      "@mozilla.org/network/file-input-stream;1"
    ].createInstance(Components.interfaces.nsIFileInputStream);
    stream.init(file, -1, -1, 0);
    const conv = Components.classes[
      "@mozilla.org/intl/converter-input-stream;1"
    ].createInstance(Components.interfaces.nsIConverterInputStream);
    conv.init(stream, "UTF-8", 4096, 0);
    let text = "";
    const chunk = {};
    while (conv.readString(4096, chunk) !== 0) {
      text += chunk.value;
    }
    conv.close();
    stream.close();
    return text;
  }

  async function loadRegistry() {
    try {
      const text = readProfileText(["chrome", "lianyue", "ui-registry.json"]);
      return JSON.parse(text);
    } catch (e) {
      console.error("[lianyue] 读不到 ui-registry.json", e);
      return null;
    }
  }

  // ---------------------------------------------------------------- 面板内容

  const pane = el("div", {
    id: "lianyuePane",
    class: "lianyue-pane",
    "data-category": PANE,
  });
  pane.hidden = true;

  const style = el("style");
  style.textContent = `
    .lianyue-pane { max-width: 720px; }
    .lianyue-pane h1 { font-size: 1.35em; margin: 0 0 4px; }
    .lianyue-pane .ly-sub { color: var(--text-color-deemphasized, #6b7d88); font-size: .92em; margin: 0 0 18px; }
    .lianyue-pane .ly-group { border: 1px solid var(--card-outline-color, #e3ebee); border-radius: 10px; padding: 4px 16px; margin: 0 0 18px; background: var(--card-background-color, #fff); }
    .lianyue-pane .ly-ghead { font-size: .95em; font-weight: 700; margin: 14px 0 2px; }
    .lianyue-pane .ly-ghint { color: var(--text-color-deemphasized, #6b7d88); font-size: .86em; margin: 0 0 6px; }
    .lianyue-pane .ly-row { display: flex; align-items: center; gap: 14px; padding: 11px 0; border-bottom: 1px solid var(--card-outline-color, #eef3f5); }
    .lianyue-pane .ly-row:last-child { border-bottom: none; }
    .lianyue-pane .ly-row .ly-text { flex: 1; }
    .lianyue-pane .ly-row .ly-label { font-weight: 600; }
    .lianyue-pane .ly-row .ly-desc { color: var(--text-color-deemphasized, #6b7d88); font-size: .9em; margin-top: 2px; }
    .lianyue-pane .ly-accents { display: flex; gap: 10px; }
    .lianyue-pane .ly-accent { display: flex; align-items: center; gap: 6px; cursor: pointer; }
    .lianyue-pane .ly-dot { width: 16px; height: 16px; border-radius: 50%; border: 1px solid rgba(0,0,0,.15); }
    .lianyue-pane select { padding: 4px 8px; }
    .lianyue-pane .ly-foot { color: var(--text-color-deemphasized, #6b7d88); font-size: .88em; line-height: 1.7; }
    .lianyue-pane .ly-filter { width: 100%; padding: 6px 10px; margin: 0 0 12px; box-sizing: border-box; }
    .lianyue-pane .ly-badge { display: inline-flex; align-items: center; gap: 8px; margin: 0 0 14px;
      padding: 6px 12px; border-radius: 999px; font-size: .86em; font-weight: 600;
      color: #0f3d3a; background: linear-gradient(90deg, #d9f0eb, #e7f7f4); border: 1px solid #b7e2da; }
    .lianyue-pane .ly-badge::before { content: ''; width: 10px; height: 10px; border-radius: 50%;
      background: linear-gradient(135deg, #9ff0e1, #1b7f7a); }
  `;
  (document.head || document.documentElement).appendChild(style);
  pane.appendChild(el("h1", {}, "莲阅·清"));
  pane.appendChild(el("div", { class: "ly-badge" }, "莲阅·清 · 0.1 线 · 官方 Firefox ESR 153.9.0"));
  pane.appendChild(
    el(
      "p",
      { class: "ly-sub" },
      "莲阅·清（0.1 线）外观与界面。所有改动立即生效并写入偏好设置（about:config 里以 lianyue.* 开头）。"
    )
  );

  // ---- 布局 ----
  const layoutGroup = el("div", { class: "ly-group" });
  layoutGroup.appendChild(el("div", { class: "ly-ghead" }, "布局与色彩"));

  const accentRow = el("div", { class: "ly-row" });
  const accentText = el("div", { class: "ly-text" });
  accentText.appendChild(el("div", { class: "ly-label" }, "强调色"));
  accentText.appendChild(
    el("div", { class: "ly-desc" }, "按钮、链接与选中的颜色")
  );
  accentRow.appendChild(accentText);

  const accentBox = el("div", { class: "ly-accents" });
  for (const [pref, label, color] of ACCENTS) {
    const wrap = el("label", { class: "ly-accent" });
    const input = el("input", { type: "radio", name: "lianyue-accent" });
    input.checked = prefBool(pref);
    const dot = el("span", { class: "ly-dot" });
    dot.style.background = color;
    input.addEventListener("change", () => {
      if (!input.checked) {
        return;
      }
      for (const [p] of ACCENTS) {
        setBool(p, p === pref);
      }
    });
    wrap.appendChild(input);
    wrap.appendChild(dot);
    wrap.appendChild(el("span", {}, label));
    accentBox.appendChild(wrap);
  }
  accentRow.appendChild(accentBox);
  layoutGroup.appendChild(accentRow);

  for (const [pref, label, desc] of BOOL_PREFS) {
    const row = el("div", { class: "ly-row" });
    const text = el("div", { class: "ly-text" });
    text.appendChild(el("div", { class: "ly-label" }, label));
    text.appendChild(el("div", { class: "ly-desc" }, desc));
    const box = el("input", { type: "checkbox" });
    box.checked = prefBool(pref);
    box.addEventListener("change", () => setBool(pref, box.checked));
    row.appendChild(text);
    row.appendChild(box);
    layoutGroup.appendChild(row);
  }

  for (const [pref, label, options] of ENUM_PREFS) {
    const row = el("div", { class: "ly-row" });
    const text = el("div", { class: "ly-text" });
    text.appendChild(el("div", { class: "ly-label" }, label));
    const select = el("select");
    const current =
      pref === "browser.uidensity"
        ? prefInt(pref, 0)
        : prefStr(pref, String(options[0][0]));
    for (const [value, name] of options) {
      const opt = el("option", { value: String(value) }, name);
      if (String(value) === String(current)) {
        opt.selected = true;
      }
      select.appendChild(opt);
    }
    select.addEventListener("change", () => {
      if (pref === "browser.uidensity") {
        setInt(pref, Number(select.value));
      } else {
        setStr(pref, select.value);
      }
    });
    row.appendChild(text);
    row.appendChild(select);
    layoutGroup.appendChild(row);
  }

  pane.appendChild(layoutGroup);
  // ---- 数据去向（用户要求：把「不是发给莲阅」写在明面上）----
  const dataGroup = el("div", { class: "ly-group", id: "ly-data-loc" });
  dataGroup.appendChild(el("div", { class: "ly-ghead" }, "数据去向"));
  dataGroup.appendChild(
    el("div", { class: "ly-ghint" }, "莲阅没有服务器：唯一可能收到数据的是 Mozilla（火狐），不是我们")
  );
  for (const line of [
    "设置里「隐私与安全」那些上报开关，收集方是 Mozilla —— Firefox 的维护方，不是莲阅。",
    "莲阅不收集、不接收任何使用数据；遥测 / 崩溃上报 / 建议 / 内置 AI 已全部关闭并锁死。",
  ]) {
    dataGroup.appendChild(el("div", { class: "ly-foot" }, line));
  }
  pane.appendChild(dataGroup);


  // ---- 外观开关（来自 ui-registry.json）----
  const appearanceHost = el("div", { class: "ly-appearance" });
  pane.appendChild(appearanceHost);

  const filter = el("input", {
    type: "search",
    class: "ly-filter",
    placeholder: "筛选外观开关…",
  });
  appearanceHost.appendChild(filter);

  const registryRows = [];

  function renderGroups(data) {
    for (const group of data.groups || []) {
      const box = el("div", { class: "ly-group" });
      box.appendChild(el("div", { class: "ly-ghead" }, group.label || group.id));
      if (group.hint) {
        box.appendChild(el("div", { class: "ly-ghint" }, group.hint));
      }
      for (const item of group.items || []) {
        if (!item.pref || !item.class) {
          continue;
        }
        const row = el("div", { class: "ly-row" });
        const text = el("div", { class: "ly-text" });
        text.appendChild(el("div", { class: "ly-label" }, item.label || item.id));
        if (item.hint) {
          text.appendChild(el("div", { class: "ly-desc" }, item.hint));
        }
        const cb = el("input", { type: "checkbox" });
        cb.checked = prefBool(item.pref);
        if (!hasDefault(item.pref)) {
          // AutoConfig 没跑（极少数情况）时给个兜底，避免勾选状态和实际不一致
          cb.checked = item["default"] === true;
        }
        cb.addEventListener("change", () => setBool(item.pref, cb.checked));
        row.appendChild(text);
        row.appendChild(cb);
        box.appendChild(row);
        registryRows.push({
          row,
          hay: ((item.label || "") + " " + (item.hint || "") + " " + (item.id || "")).toLowerCase(),
        });
      }
      appearanceHost.appendChild(box);
    }
  }

  function hasDefault(name) {
    try {
      return Services.prefs.getPrefType(name) !== Services.prefs.PREF_INVALID;
    } catch (e) {
      return false;
    }
  }

  filter.addEventListener("input", () => {
    const q = filter.value.trim().toLowerCase();
    for (const r of registryRows) {
      r.row.hidden = !!q && !r.hay.includes(q);
    }
  });

  loadRegistry().then((data) => {
    if (!data) {
      appearanceHost.appendChild(
        el(
          "p",
          { class: "ly-ghint" },
          "外观开关注册表没读到（profile/chrome/lianyue/ui-registry.json）。重新打包后再看这里。"
        )
      );
      return;
    }
    renderGroups(data);
  });

  // 版本信息
  const foot = el("div", { class: "ly-foot" });
  let lianyueVersion = "";
  try {
    lianyueVersion = Services.prefs.getStringPref("lianyue.version", "");
  } catch (e) {
    lianyueVersion = "";
  }
  const appVersion = Services.appinfo.version;
  const buildID = Services.appinfo.appBuildID;
  foot.textContent =
    "莲阅浏览器 " +
    (lianyueVersion || "—") +
    " ｜ 内核 Firefox ESR " +
    appVersion +
    " ｜ BuildID " +
    buildID;
  pane.appendChild(foot);

  // ---------------------------------------------------------------- 挂进界面

  const button = el("moz-page-nav-button", {
    id: "category-lianyue",
    view: PANE,
    title: "莲阅",
    iconsrc: "chrome://global/skin/icons/settings.svg",
  });
  button.textContent = "莲阅";

  const anchor = document.getElementById("category-appearance");
  if (anchor && anchor.parentNode) {
    anchor.parentNode.insertBefore(button, anchor.nextSibling);
  } else {
    nav.appendChild(button);
  }

  main.appendChild(pane);

  // ---------------------------------------------------------------- 显隐接管
  //
  // 原生 search(category, "data-category") 只认得 SettingPaneManager 注册过的
  // setting-pane，我们的普通 div 会被它顺手隐藏且不会再打开。所以自己接管：
  //   · 点分类按钮（category 里任何一个）→ 按 view 判断该不该显示我们
  //   · 原生派发 paneshown 事件（hash 直达、搜索跳转等）→ 同样判断
  function sync(eventCategory) {
    const mine = eventCategory === PANE;
    pane.hidden = !mine;
  }

  nav.addEventListener(
    "click",
    (event) => {
      const btn =
        event.target instanceof Element
          ? event.target.closest("moz-page-nav-button")
          : null;
      if (!btn) {
        return;
      }
      const view = btn.getAttribute("view");
      // 等原生 gotoPref 跑完再改，避免被它顺手覆盖
      setTimeout(() => sync(view), 0);
    },
    true
  );

  document.addEventListener("paneshown", (event) => {
    sync(event.detail && event.detail.category);
  });

  // 直达链接：#lianyue 在原生那边会被当成未知分类回落到默认页，
  // 所以自己补一次（并让原生导航把我们的按钮标成选中）。
  if (location.hash === "#lianyue") {
    sync(PANE);
    try {
      const categories = document.getElementById("categories");
      if (categories) {
        categories.currentView = PANE;
      }
      button.selected = true;
    } catch (e) {
      /* 原生组件不支持就算了，面板已经显示出来 */
    }
  }
  // ---------------------------------------------------------------- 设置页裁剪
  //
  // 原生设置页有 16 栏，莲阅里一半是死的（策略层已经把对应功能关掉或锁死），
  // 留着只会让人觉得「这还是原版 Firefox」。全部用 CSS 做，元素一渲染就生效：
  //   1) 整栏隐藏：账户与同步 / 密码与自动填写 / 外观 / 标签页与浏览 / AI 控制 /
  //      权限与数据 / 无障碍 / 语言 / 莲阅实验室（原 Firefox Labs）
  //   2) 栏内隐藏：数据隐私相关的 Mozilla 专属项（IP 保护推广、DNS over HTTPS、
  //      连接设置、GPC/DNT/Relay 那一组）以及设置页顶部那条「设置改版」推广条
  //
  // 结构（ESR 153 实测）：setting-pane > section > setting-group > moz-card >
  // moz-fieldset[data-l10n-id=…]；所以按 fieldset 的 l10n id 用 :has() 整组藏掉，
  // 比按标题文字匹配稳得多。
  const HIDDEN_CATEGORIES = [
    ["category-sync", "paneSync"],
    ["category-passwords-autofill", "panePasswordsAutofill"],
    ["category-appearance", "paneAppearance"],
    ["category-tabs-browsing", "paneTabsBrowsing"],
    ["category-ai-features", "paneAi"],
    ["category-permissions-data", "panePermissionsData"],
    ["category-accessibility", "paneAccessibility"],
    ["category-languages", "paneLanguages"],
    ["category-experimental", "paneExperimental"],
  ];

  // 栏内整组藏掉（值是 moz-fieldset 的 data-l10n-id）
  const HIDDEN_FIELDSETS = [
    // 隐私与安全
    "ip-protection-description-1",       // IP 保护（内置 VPN 推广）
    "ip-protection-autostart",           // 同上：自动启用
    "dns-over-https-group2",             // DNS over HTTPS
    "preferences-connection-link-section", // 连接设置（代理 / 证书入口）
    "network-proxy-group2",              // 网络代理
    "non-technical-privacy-heading",     // GPC / DNT / Relay 这一组
    "certs-description3",                // 证书
    // 关于 / 更新（莲阅不做自动更新，这些入口只会让人以为能更新）
    "update-application-heading",
    "update-application-installation",
    "update-application-suppress-prompts-heading",
    // AI / 智能窗口（策略层已关，留着只会让人以为能用）
    "preferences-ai-controls-on-device-group",
    "ai-window-features-group",
    "preferences-ai-controls-sidebar-chatbot-group",
    "ai-window-default-section",
    "smart-window-model-section",
    "ai-window-memories-section",
    // 其它 Mozilla 专属
    "recommendations-group",             // Firefox 建议
    "settings-translations-header",      // 翻译
    "settings-translations-subpage-automatic-translation-header",
    "settings-translations-subpage-speed-up-translation-header",
    "performance-group",                 // 性能
  ];

  function installPruneStyle() {
    const rules = [];
    for (const [cat, view] of HIDDEN_CATEGORIES) {
      rules.push("moz-page-nav-button#" + cat + "{display:none !important}");
      rules.push('setting-pane[data-category="' + view + '"]{display:none !important}');
      rules.push('#' + view + "{display:none !important}");
    }
    rules.push("moz-promo{display:none !important}");
    for (const id of HIDDEN_FIELDSETS) {
      rules.push(
        'setting-group:has(moz-fieldset[data-l10n-id="' + id + '"]){display:none !important}'
      );
      rules.push('moz-fieldset[data-l10n-id="' + id + '"]{display:none !important}');
    }
    const style = document.createElementNS(XHTML, "style");
    style.id = "lianyue-prune";
    style.textContent = rules.join("\n");
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------------------------------------------------------------- 数据去向
  //
  // 用户的原话：「隐私允许也不是给我发，是给火狐发，这个在设置里强调一下就好」。
  // 所以做法是**不藏**上报项，而是把话说清楚：收数据的是 Mozilla（Firefox 的
  // 维护方），莲阅没有服务器、不接收任何数据。藏起来反而像在瞒着用户。
  const NOTICE_HEAD = "这些数据只发给 Mozilla（火狐），不发给莲阅";
  const NOTICE_LINES = [
    "跟上报有关的项（使用数据、崩溃报告、Firefox 建议、扩展和主题推荐），收数据的都是 Mozilla —— 也就是 Firefox 的维护方。莲阅只是拿官方 Firefox ESR 换了名字、界面和默认设置，没有自己的服务器，也不接收任何数据。",
    "莲阅出厂时已经把这些开关全部关掉，并在策略里锁死：about:config 里 toolkit.telemetry.enabled 和 datareporting.healthreport.uploadEnabled 都是 false。所以万一你在这里看到灰掉的选项，那是锁住了，不是坏了。",
    "页面上凡是写着「向 Mozilla 发送…」的地方，收件人就是 Mozilla，不是莲阅。想彻底不联网：把这些项保持关闭即可。",
  ];

  function installPrivacyNotice() {
    const pane = document.querySelector('setting-pane[data-category="panePrivacy"]');
    if (!pane || pane.querySelector("#lianyue-privacy-notice")) {
      return false;
    }
    if (!document.getElementById("lianyue-privacy-style")) {
      const st = el("style", { id: "lianyue-privacy-style" });
      st.textContent = [
        "#lianyue-privacy-notice{margin:0 0 18px;padding:14px 18px;border-radius:10px;",
        "border:1px solid var(--card-outline-color,#d5e7e3);border-inline-start:4px solid #1b7f7a;",
        "background:var(--card-background-color,#fff);max-width:720px}",
        "#lianyue-privacy-notice .ly-nhead{font-weight:700;font-size:1.02em;margin:0 0 6px;color:#1b7f7a}",
        "#lianyue-privacy-notice p{margin:0 0 6px;font-size:.94em;line-height:1.7;",
        "color:var(--text-color,#15141a)}",
        "#lianyue-privacy-notice p:last-child{margin-bottom:0}",
      ].join("");
      (document.head || document.documentElement).appendChild(st);
    }
    const box = el("div", { id: "lianyue-privacy-notice", role: "note" });
    box.appendChild(el("div", { class: "ly-nhead" }, NOTICE_HEAD));
    for (const line of NOTICE_LINES) {
      box.appendChild(el("p", {}, line));
    }
    pane.insertBefore(box, pane.firstChild);
    return true;
  }

  installPrivacyNotice();
  // setting-pane 是懒渲染的：先试一次，没成再跟着导航点击 / paneshown 补
  nav.addEventListener("click", () => setTimeout(installPrivacyNotice, 60), true);
  document.addEventListener("paneshown", () => setTimeout(installPrivacyNotice, 60));

  installPruneStyle();
})();
