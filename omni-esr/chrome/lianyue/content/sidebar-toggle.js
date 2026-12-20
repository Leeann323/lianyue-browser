/* 莲阅浏览器 · 侧栏「展开 / 收起」按键（chrome://lianyue/content/sidebar-toggle.js）
 *
 * 为什么要有这个文件：ESR 153 的 Nova 侧栏把开关塞进了工具栏最右边那个 16px 的
 * 小图标（#sidebar-button，alt+ctrl+Z），收起之后整条侧栏只剩 50px 图标条，
 * 用户根本找不到「怎么再展开」。这个脚本在侧栏自己的底栏（sidebar-main 的
 * shadow DOM 里的 .buttons-wrapper，就是「定制侧栏 / 历史 / 书签 …」那一排）
 * 最右边加一个一直在的«/»箭头按钮：
 *   · 侧栏展开（260px）→ 显示 «，「收起侧栏」
 *   · 侧栏收起（50px 图标条）→ 显示 »，「展开侧栏」
 * 不管哪一头，用户眼睛一落到侧栏就能看见它。
 *
 * 怎么点：直接把点击派发给原生 #sidebar-button。
 * 实测（p17-api.py）SidebarController.toggle() / hide() / show() 这几个
 * 单看名字最像的 API 在 always-show 状态下**全是空操作**，只有真的点那个
 * 工具栏按钮才会展开/收起（260px ↔ 50px）。所以这里抄近路，不自己改状态。
 *
 * 注入方式：lianyue.cfg 在 browser-delayed-startup-finished 时把本脚本
 * 塞进窗口（和 tabs-tree.js / ui-inject.js 同一套）。
 *
 * 自检接口：window.lySidebarToggle.ensure() / .sync() / .state()
 */
(() => {
  "use strict";

  const win = typeof window !== "undefined" ? window : null;
  if (!win || win.lySidebarToggle) {
    return;
  }
  const doc = win.document;
  const XHTML = "http://www.w3.org/1999/xhtml";
  const BTN_ID = "ly-sidebar-toggle";
  const STYLE_ID = "ly-sidebar-toggle-style";

  const CSS = `
    .ly-sidebar-toggle {
      width: 32px; height: 32px; padding: 0; flex: 0 0 auto;
      margin-inline-start: auto;
      display: flex; align-items: center; justify-content: center;
      border: 0; border-radius: 6px; background: transparent;
      color: inherit; cursor: pointer; -moz-appearance: none; appearance: none;
    }
    .ly-sidebar-toggle:hover { background: rgba(128, 128, 128, .18); }
    .ly-sidebar-toggle:hover:active { background: rgba(128, 128, 128, .28); }
    .ly-sidebar-toggle:focus-visible { outline: 2px solid var(--focus-outline-color, #0061e0); outline-offset: 1px; }
    .ly-sidebar-toggle svg { width: 16px; height: 16px; pointer-events: none; }
    .ly-sidebar-toggle .chev { stroke: currentColor; stroke-width: 1.7; fill: none;
      stroke-linecap: round; stroke-linejoin: round; }
  `;

  const boardHost = () => doc.querySelector("sidebar-main");
  const shadowOf = (main) => (main && main.shadowRoot) || null;
  const wrapOf = (sr) => (sr ? sr.querySelector(".buttons-wrapper") : null);
  const isExpanded = () => {
    const main = boardHost();
    return !!(main && main.hasAttribute("expanded"));
  };

  function ensureStyle(sr) {
    if (!sr || sr.getElementById(STYLE_ID)) {
      return;
    }
    const st = doc.createElementNS(XHTML, "style");
    st.id = STYLE_ID;
    st.textContent = CSS;
    sr.appendChild(st);
  }

  function chevronHTML(left) {
    // «  ：收起（指向左）；» ：展开（指向右）
    const d = left
      ? "M9.5 4 L5.5 8 L9.5 12 M13.5 4 L9.5 8 L13.5 12"
      : "M6.5 4 L10.5 8 L6.5 12 M2.5 4 L6.5 8 L2.5 12";
    return '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="chev" d="' + d + '"/></svg>';
  }

  function sync() {
    const sr = shadowOf(boardHost());
    const btn = sr && sr.getElementById(BTN_ID);
    if (!btn) {
      return false;
    }
    const open = isExpanded();
    const label = open ? "收起侧栏" : "展开侧栏";
    if (btn.getAttribute("data-ly-open") !== String(open)) {
      btn.setAttribute("data-ly-open", String(open));
      btn.innerHTML = chevronHTML(open);
    }
    if (btn.getAttribute("aria-label") !== label) {
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label + "（Alt+Ctrl+Z）");
      btn.setAttribute("tooltiptext", label);
    }
    return true;
  }

  function onClick(event) {
    try {
      event.preventDefault();
      event.stopPropagation();
    } catch (e) {}
    const sr = shadowOf(boardHost());
    const btn = sr && sr.getElementById(BTN_ID);
    const open = isExpanded();
    if (btn) {
      // 立刻把箭头翻过来，别等原生那边，不然要等到重绘才动
      btn.setAttribute("data-ly-open", String(!open));
      btn.innerHTML = chevronHTML(!open);
      const label = open ? "展开侧栏" : "收起侧栏";
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label + "（Alt+Ctrl+Z）");
      btn.setAttribute("tooltiptext", label);
    }
    // 先确保工具栏那个原生按钮在（新 profile 第一次启动时它可能没进布局），
    // 再点它 —— SidebarController.toggle()/hide()/show() 在 always-show 下是空操作。
    ensureToolbarButton();
    const real = doc.getElementById("sidebar-button");
    if (real && typeof real.click === "function") {
      real.click();
    } else if (win.SidebarController && typeof win.SidebarController.toggle === "function") {
      win.SidebarController.toggle();
    }
    setTimeout(sync, 120);
    setTimeout(sync, 420);
    setTimeout(sync, 900);
  }

  function ensure() {
    const main = boardHost();
    const sr = shadowOf(main);
    if (!sr) {
      return false;
    }
    ensureStyle(sr);
    const wrap = wrapOf(sr);
    if (!wrap) {
      return false;
    }
    let btn = sr.getElementById(BTN_ID);
    if (!btn) {
      btn = doc.createElementNS(XHTML, "button");
      btn.id = BTN_ID;
      btn.className = "ly-sidebar-toggle";
      btn.setAttribute("type", "button");
      btn.addEventListener("click", onClick);
      btn.addEventListener("command", onClick);
      wrap.appendChild(btn);
      btn.setAttribute("data-ly-open", "x");   // 逼 sync 填一次图标
      sync();
      return true;
    }
    if (btn.parentNode !== wrap) {
      wrap.appendChild(btn);
    }
    sync();
    return true;
  }

  // ---- 盯着状态变化 -------------------------------------------------------
  // sidebar-main 是自定义元素，展开/收起只会翻 expanded 属性，不会重建 shadow 根
  // （实测节点在 260px ↔ 50px 之间一直活着），所以只监听属性就够。
  // 另外留一个 5 秒的兜底轮询：万一上游哪天改成重建 shadow，按钮还能自己回来。
  let mainObserver = null;
  let observedMain = null;

  function observeMain() {
    const main = boardHost();
    if (!main || main === observedMain) {
      return;
    }
    observedMain = main;
    if (mainObserver) {
      try { mainObserver.disconnect(); } catch (e) {}
    }
    mainObserver = new win.MutationObserver(sync);
    mainObserver.observe(main, { attributes: true, attributeFilter: ["expanded", "customWidth"] });
  }

  // ---- 工具栏那个原生开关也不能丢 -----------------------------------------
  // 实测（p24-navbar.py）：全新 profile 第一次启动时，上游有个「重置隐私浏览」
  // 的引导会往工具栏加一个按钮，顺手把整套 nav-bar 布局写进
  // browser.uiCustomization.state —— 那一刻侧栏的 revamp 部件还没注册完，于是
  // sidebar-button 根本没进布局。结果就是：工具栏上**压根没有**侧栏按钮
  // （用户说的「侧栏展开按键依旧没有」就是这么来的）。
  // 这里在每次窗口起来时补一次，人不在就塞回去（已经在了就什么都不做）。
  let toolbarChecked = false;
  function ensureToolbarButton() {
    if (toolbarChecked) {
      return;
    }
    const CUI = win.CustomizableUI;
    if (!CUI || typeof CUI.addWidgetToArea !== "function") {
      return;
    }
    let ids = [];
    try {
      ids = CUI.getWidgetIdsInArea("nav-bar") || [];
    } catch (e) {
      return;
    }
    if (ids.indexOf("sidebar-button") >= 0) {
      toolbarChecked = true;
      return;
    }
    try {
      CUI.addWidgetToArea("sidebar-button", "nav-bar");
    } catch (e) {}
    try {
      toolbarChecked = (CUI.getWidgetIdsInArea("nav-bar") || []).indexOf("sidebar-button") >= 0;
    } catch (e) {
      toolbarChecked = true;
    }
  }

  function boot() {
    // 工具栏按钮要是又被人挪走了，允许再补一次
    if (!doc.getElementById("sidebar-button")) {
      toolbarChecked = false;
    }
    ensureToolbarButton();
    observeMain();
    ensure();
  }

  boot();
  // 侧栏是懒建的：窗口 load 的时候 sidebar-main 可能还没进 DOM
  let tries = 0;
  const timer = win.setInterval(() => {
    tries++;
    boot();
    if (tries > 40) {
      win.clearInterval(timer);
    }
  }, 250);
  [600, 1500, 3000, 6000, 12000].forEach((ms) => win.setTimeout(boot, ms));

  try {
    const dirObserver = new win.MutationObserver(() => boot());
    dirObserver.observe(doc.documentElement, { childList: true, subtree: false });
  } catch (e) {}

  win.lySidebarToggle = {
    ensure,
    sync,
    state: () => {
      const sr = shadowOf(boardHost());
      const btn = sr && sr.getElementById(BTN_ID);
      if (!btn) {
        return { present: false };
      }
      const r = btn.getBoundingClientRect();
      return {
        present: true,
        expanded: isExpanded(),
        toolbarBtn: !!doc.getElementById("sidebar-button"),
        label: btn.getAttribute("aria-label"),
        rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        shown: win.getComputedStyle(btn).display !== "none" && r.width > 0,
      };
    },
  };
})();
