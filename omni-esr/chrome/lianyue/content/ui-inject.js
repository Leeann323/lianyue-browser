/* 莲阅浏览器 · shadow DOM 注入通道（chrome://lianyue/content/ui-inject.js）
 *
 * 作用：把 chrome://lianyue/content/ui-shadow.css 整段写进「值得管」的
 *       shadow root 里（每个 root 一份 <style data-ly-ui="1">），并把
 *       <html> 上那几个 shadow 开关的 class 镜像到 host 元素上。
 *
 * 为什么需要：userChrome.css 只能照到文档树。ESR 153 里这几个部件的
 * 关键节点都在 Shadow DOM 里 ——
 *   sidebar-main    → shadow 里是 div.wrapper > [slot, splitter, div.buttons-wrapper]
 *   menupopup       → shadow 里是 arrowscrollbox.menupopup-arrowscrollbox
 *   arrowscrollbox  → shadow 里是 [scrollbutton-up, spacer, scrollbox, spacer, ...]
 * 光靠 ::part() 只能改它们自己暴露的 part，改不到内部的 padding / 字体 / 滚动条。
 *
 * 开关怎么传进去（重要，和最初的设计不一样）：
 *   实测 ESR 153 的 shadow 里 `:host-context(.ly-xxx)` 永远不匹配
 *   （[class*=…] 写法也不匹配），但 `:host(.ly-xxx)` 正常。所以这里把
 *   SHADOW_CLASSES 里那几个 class 从 <html> 镜像到 host 元素上，
 *   ui-shadow.css 用 :host(.ly-xxx) 接。切开关时 AutoConfig 改 <html>
 *   的 class → 这里的 MutationObserver 同步镜像 → 样式立刻生效，
 *   样式表本身只注入一次。
 *
 * 什么时候注入：窗口 delayed-startup 之后（lianyue.cfg 里的 observer，
 * 与 tabs-tree.js 同一套注入方式），之后靠 MutationObserver + 弹窗事件 +
 * 几次延时重扫补齐「后来才建出来的 shadow root」（面板、菜单都是懒建的）。
 *
 * 自检接口（Marionette / 排障用）：
 *   window.lyUiInject.count()     已注入的 shadow root 数
 *   window.lyUiInject.hosts()     允许名单
 *   window.lyUiInject.rescan()    手动重扫，返回新注入数量
 *   window.lyUiInject.classes()   正在镜像的 class 名单
 *   window.lyUiInject.error       ui-shadow.css 载入失败时的错误文本
 */
(() => {
  "use strict";

  const win = typeof window !== "undefined" ? window : null;
  if (!win || win.lyUiInject) {
    return;
  }
  const doc = win.document;
  const XHTML = "http://www.w3.org/1999/xhtml";
  const CSS_URL = "chrome://lianyue/content/ui-shadow.css";
  const STAMP = "data-ly-ui";

  // 允许名单：只有这些 host 的 shadow root 值得放一份样式表。
  // 全是「部件级」容器 —— 文档里这类元素几十个，不是几百个，代价可忽略。
  const HOSTS = [
    "sidebar-main",
    "menupopup",
    "panel",
    "arrowscrollbox",
    "popupnotification",
    "menubar",
    "toolbar",
    "searchbox",
    "moz-urlbar",
    ".urlbarView",
  ];
  const HOST_SELECTOR = HOSTS.join(",");

  // 需要镜像到 host 的 class（= ui-registry.json 里 scope:"shadow" 的项）。
  // check-upgrade.py 会核对这张表和登记表是否一致。
  const SHADOW_CLASSES = [
    "ly-sidebar-hide-tools",
    "ly-sidebar-hide-splitter",
    "ly-menu-tight",
    "ly-menu-big-font",
    "ly-menu-no-scrollbar",
    "ly-tabs-compact",
  ];

  let cssText = "";
  let injected = 0;
  let lastScan = 0;
  const managed = [];      // 管过的 host（弱引用做不到遍历，数量很小，直接存数组）
  let managedTick = 0;

  function isHost(el) {
    try {
      return el.matches(HOST_SELECTOR);
    } catch (e) {
      return false;
    }
  }

  function alreadyHas(root) {
    return !!(root && root.querySelector("style[" + STAMP + '="1"]'));
  }

  // arrowscrollbox 是不是「菜单里的那个」（祖先里有 menupopup）
  function insideMenu(el) {
    let node = el;
    let guard = 0;
    while (node && guard++ < 8) {
      let root;
      try {
        root = node.getRootNode();
      } catch (e) {
        return false;
      }
      if (!root || !root.host) {
        return false;
      }
      const host = root.host;
      if (host.localName === "menupopup") {
        return true;
      }
      node = host;
    }
    return false;
  }

  function markHost(host) {
    try {
      if (host.localName === "arrowscrollbox" && insideMenu(host)) {
        host.setAttribute("ly-in-menu", "1");
      }
    } catch (e) {}
    if (managed.indexOf(host) === -1) {
      managed.push(host);
    }
    managedTick++;
  }

  function injectInto(host) {
    let root;
    try {
      root = host.shadowRoot;
    } catch (e) {
      return 0;
    }
    if (!root) {
      return 0;
    }
    markHost(host);
    if (!cssText || alreadyHas(root)) {
      return 0;
    }
    try {
      const st = doc.createElementNS(XHTML, "style");
      st.setAttribute(STAMP, "1");
      st.setAttribute("type", "text/css");
      st.textContent = cssText;
      root.appendChild(st);
      injected++;
      return 1;
    } catch (e) {
      return 0;
    }
  }

  // 一个 shadow root 里的嵌套 host（menupopup → arrowscrollbox）也要管
  function scanRoot(root, depth) {
    if (depth > 4) {
      return 0;
    }
    let n = 0;
    let cands;
    try {
      cands = root.querySelectorAll(HOST_SELECTOR);
    } catch (e) {
      return 0;
    }
    for (const el of cands) {
      if (!el.shadowRoot) {
        continue;
      }
      n += injectInto(el);
      n += scanRoot(el.shadowRoot, depth + 1);
    }
    return n;
  }

  function scan() {
    lastScan = Date.now();
    let n = 0;
    let tops;
    try {
      tops = doc.querySelectorAll(HOST_SELECTOR);
    } catch (e) {
      return 0;
    }
    for (const el of tops) {
      if (!el.shadowRoot) {
        continue;
      }
      n += injectInto(el);
      n += scanRoot(el.shadowRoot, 1);
    }
    syncClasses();
    return n;
  }

  // ---- 把 <html> 上的 shadow 开关 class 镜像到 host ----
  let lastMirror = "";
  let managedSeen = 0;
  function syncClasses() {
    let html;
    try {
      html = doc.documentElement;
    } catch (e) {
      return 0;
    }
    const want = [];
    for (const c of SHADOW_CLASSES) {
      if (html.classList.contains(c)) {
        want.push(c);
      }
    }
    const key = want.join(" ");
    if (key === lastMirror && managed.length === managedSeen) {
      return 0;
    }
    lastMirror = key;
    managedSeen = managed.length;
    let n = 0;
    for (const host of managed) {
      try {
        if (!host.isConnected) {
          continue;
        }
        for (const c of SHADOW_CLASSES) {
          const has = host.classList.contains(c);
          const should = want.indexOf(c) !== -1;
          if (should && !has) {
            host.classList.add(c);
            n++;
          } else if (!should && has) {
            host.classList.remove(c);
            n++;
          }
        }
      } catch (e) {}
    }
    return n;
  }

  let queued = 0;
  function schedule(delay) {
    if (queued) {
      return;
    }
    queued = win.setTimeout(() => {
      queued = 0;
      try {
        scan();
      } catch (e) {
        /* 扫描失败不影响浏览器 */
      }
    }, delay === undefined ? 150 : delay);
  }

  const api = {
    hosts: () => HOSTS.slice(),
    classes: () => SHADOW_CLASSES.slice(),
    count: () => injected,
    lastScan: () => lastScan,
    managed: () => managed.length,
    rescan: () => scan(),
    mirrored: () => lastMirror,
    error: null,
    cssLength: () => cssText.length,
  };
  win.lyUiInject = api;

  // ---- 载入样式表 ----
  // 走 fetch（chrome:// 在 chrome 上下文可读）；不用同步 XHR + arraybuffer
  // —— 那套在 chrome 上下文里会抛错（P3-6 踩过）。
  fetch(CSS_URL)
    .then((r) => r.text())
    .then((text) => {
      cssText = text || "";
      if (!cssText) {
        api.error = "empty css";
        return;
      }
      scan();
      // 懒建的部件（面板、菜单、通知条）分几批补
      for (const d of [300, 900, 2500, 6000]) {
        win.setTimeout(() => {
          try {
            scan();
          } catch (e) {}
        }, d);
      }
    })
    .catch((e) => {
      api.error = String((e && e.message) || e);
      try {
        console.error("[lianyue] ui-shadow.css 载入失败", e);
      } catch (e2) {}
    });

  // ---- 补齐后来才出现的 shadow root ----
  try {
    const mo = new win.MutationObserver(() => schedule());
    mo.observe(doc, { childList: true, subtree: true });
    api.observer = mo;
  } catch (e) {}

  // <html> 的 class 变了（切换开关）→ 只镜像，不重扫
  try {
    const mo2 = new win.MutationObserver(() => {
      try {
        syncClasses();
      } catch (e) {}
    });
    mo2.observe(doc.documentElement, { attributes: true, attributeFilter: ["class"] });
    api.classObserver = mo2;
  } catch (e) {}

  for (const ev of ["popupshowing", "popupshown"]) {
    try {
      doc.addEventListener(ev, () => schedule(60), true);
    } catch (e) {}
  }

  try {
    win.addEventListener("load", () => schedule(200), { once: true });
  } catch (e) {}
})();
