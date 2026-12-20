/* 莲阅 · 竖标签树状嵌套（chrome://lianyue/content/tabs-tree.js）
 *
 * 分工：内核负责画标签，本脚本只负责「谁是谁的子标签」+ 折叠三角，不接管渲染。
 *   · 数据层：父子关系存在本脚本的 Map 里（内核不给 tab 暴露 opener 字段，实验确认过），
 *     并在 lianyue.tree.saved 里存一份「每层几级 + 哪些父标签是折着的」的数组，
 *     重启后按下标复原（仅当标签数量一致）。
 *   · P3-4b 三项：拖拽时子树跟着走（并在落地处重新认父）、同站新标签自动归组、
 *     折叠状态跨重启保留。
 *   · 渲染层：只给 .tabbrowser-tab 挂三个属性 —— ly-level / ly-has-children / ly-tree-hidden，
 *     样式全部在 chrome/lianyue/tabs-tree.css 里；折叠 = 给后代加 ly-tree-hidden（display:none），
 *     不动 tab.hidden，也不碰内核的标签计数与会话存储。
 *
 * 运行环境：browser.xhtml 的窗口作用域（由 lianyue.cfg 在 browser-delayed-startup-finished 时注入）。
 */
(() => {
  "use strict";

  const PREF_ON = "lianyue.tabs.tree";
  const PREF_CLOSE_CHILDREN = "lianyue.tabs.tree.closeChildren";
  const PREF_SAVED = "lianyue.tree.saved";
  const PREF_GROUP_DOMAIN = "lianyue.tabs.tree.groupByDomain";
  const MAX_LEVEL = 6;
  const TWISTY_SRC = "chrome://global/skin/icons/arrow-down-12.svg";

  const gb = window.gBrowser;
  const doc = window.document;
  if (!gb || !gb.tabContainer) {
    return;
  }
  const tabb = gb.tabContainer;

  /** tab -> 父 tab */
  const parents = new Map();
  /** 已折叠的父 tab */
  const collapsed = new Set();
  /** TabOpen 之前的活动标签（= 开这个新标签的人） */
  let lastActive = gb.selectedTab;
  /** 自己在搬标签时为真，避免 TabMove 递归 */
  let reordering = false;

  const isOpen = (t) => !!t && t.isConnected && gb.tabs.includes(t);
  const prefOn = () => {
    try {
      return Services.prefs.getBoolPref(PREF_ON, true);
    } catch (e) {
      return true;
    }
  };
  const prefCloseChildren = () => {
    try {
      return Services.prefs.getBoolPref(PREF_CLOSE_CHILDREN, false);
    } catch (e) {
      return false;
    }
  };
  const prefGroupDomain = () => {
    try {
      return Services.prefs.getBoolPref(PREF_GROUP_DOMAIN, true);
    } catch (e) {
      return true;
    }
  };

  // ---------------------------------------------------------------- 数据层

  function levelOf(tab) {
    let n = 1;
    let cur = tab;
    for (let guard = 0; guard < 32; guard++) {
      const p = parents.get(cur);
      if (!p) {
        break;
      }
      if (!isOpen(p)) {
        parents.delete(cur);
        break;
      }
      cur = p;
      n++;
    }
    return Math.min(n, MAX_LEVEL);
  }

  function childrenOf(tab) {
    const out = [];
    for (const [child, parent] of parents) {
      if (parent === tab && isOpen(child)) {
        out.push(child);
      }
    }
    return out;
  }

  function hasCollapsedAncestor(tab) {
    let cur = tab;
    for (let guard = 0; guard < 32; guard++) {
      const p = parents.get(cur);
      if (!p || !isOpen(p)) {
        return false;
      }
      if (collapsed.has(p)) {
        return true;
      }
      cur = p;
    }
    return false;
  }

  /** 深度优先收集后代（按当前标签顺序），用于「拖父标签整棵跟着走」 */
  function descendantsOf(tab) {
    const out = [];
    const walk = (t, depth) => {
      if (depth > MAX_LEVEL) {
        return;
      }
      for (const t2 of gb.tabs) {
        if (parents.get(t2) === t && isOpen(t2)) {
          out.push(t2);
          walk(t2, depth + 1);
        }
      }
    };
    walk(tab, 0);
    return out;
  }

  /** 这个 tab 的站点主域名（eTLD+1）；取不到就退回 hostname */
  function baseDomainOf(tab) {
    let host = "";
    try {
      host = (tab.linkedBrowser && tab.linkedBrowser.currentURI && tab.linkedBrowser.currentURI.host) || "";
    } catch (e) {
      host = "";
    }
    if (!host) {
      return "";
    }
    try {
      return Services.eTLD.getBaseDomainFromHost(host);
    } catch (e) {
      return host;
    }
  }

  /** 同站归组：把这个标签挂到「同域名的第一个根标签」下面
   *  · 已经挂对了（父亲同域）就不动；
   *  · 挂错了（父亲不同域，比如从 A 站点的页面里开了 B 站点的链接）就改挂到 B 站的根标签下。 */
  function autoGroupByDomain(tab) {
    if (!prefGroupDomain() || !isOpen(tab)) {
      return false;
    }
    const dom = baseDomainOf(tab);
    if (!dom) {
      return false;
    }
    const cur = parents.get(tab);
    if (cur && baseDomainOf(cur) === dom) {
      return false;
    }
    for (const cand of gb.tabs) {
      if (cand === tab || !isOpen(cand) || parents.get(cand)) {
        continue;                      // 只挂到根标签下，避免同站三层嵌套
      }
      if (baseDomainOf(cand) === dom) {
        if (descendantsOf(tab).includes(cand)) {
          return false;
        }
        setParent(tab, cand);
        return true;
      }
    }
    return false;
  }

  /** 设置父子关系；顺带防环（不能把祖先挂成自己的子） */
  function setParent(tab, parent) {
    if (!parent || parent === tab) {
      parents.delete(tab);
      return;
    }
    let cur = parent;
    for (let guard = 0; guard < 32 && cur; guard++) {
      if (cur === tab) {
        return; // 会成环，忽略
      }
      cur = parents.get(cur);
    }
    parents.set(tab, parent);
  }

  // ---------------------------------------------------------------- 渲染层

  function ensureTwisty(tab) {
    if (tab.querySelector(":scope > .ly-twisty")) {
      return;
    }
    const btn = doc.createElement("image");
    btn.className = "ly-twisty";
    btn.setAttribute("src", TWISTY_SRC);
    btn.setAttribute("role", "button");
    tab.appendChild(btn);
  }

  function dropTwisty(tab) {
    const btn = tab.querySelector(":scope > .ly-twisty");
    if (btn) {
      btn.remove();
    }
  }

  function clearTab(tab) {
    tab.removeAttribute("ly-level");
    tab.removeAttribute("ly-has-children");
    tab.removeAttribute("ly-expanded");
    tab.removeAttribute("ly-tree-hidden");
    dropTwisty(tab);
  }

  /** 把 tab 的整棵子树按顺序摆到它后面（拖父标签时子标签跟着走）
   *  子树当整块看：末尾放不下就把父标签往前挪，保证「父 + 子」始终连在一起。 */
  function syncSubtree(tab) {
    const kids = descendantsOf(tab);
    if (!kids.length || reordering) {
      return;
    }
    reordering = true;
    try {
      const total = gb.tabs.length;
      let base = gb.tabs.indexOf(tab);
      const maxBase = total - 1 - kids.length;
      if (base > maxBase) {
        base = Math.max(0, maxBase);
        gb.moveTabTo(tab, base);
      }
      let want = base + 1;
      for (const kid of kids) {
        if (gb.tabs.indexOf(kid) !== want) {
          gb.moveTabTo(kid, want);
        }
        want++;
      }
    } finally {
      reordering = false;
    }
  }

  /** 拖完之后按落点认父：落在同站标签后面就挂进去，落在别处就断开（不动人家的子树） */
  function reparentAfterMove(tab) {
    if (!prefGroupDomain() || !isOpen(tab)) {
      return;
    }
    const tabs = gb.tabs;
    const i = tabs.indexOf(tab);
    if (i <= 0) {
      parents.delete(tab);
      return;
    }
    const prev = tabs[i - 1];
    if (descendantsOf(tab).includes(prev)) {
      return;                      // 不能挂到自己的后代下面
    }
    const dom = baseDomainOf(tab);
    if (dom && baseDomainOf(prev) === dom) {
      setParent(tab, prev);
    } else {
      parents.delete(tab);
    }
  }

  function layout() {
    const on = prefOn();
    const tabs = gb.tabs;
    if (!on) {
      for (const t of tabs) {
        clearTab(t);
      }
      return;
    }
    for (const t of tabs) {
      const lvl = levelOf(t);
      t.setAttribute("ly-level", String(lvl));
      if (hasCollapsedAncestor(t)) {
        t.setAttribute("ly-tree-hidden", "1");
      } else {
        t.removeAttribute("ly-tree-hidden");
      }
      if (childrenOf(t).length) {
        t.setAttribute("ly-has-children", "1");
        t.setAttribute("ly-expanded", collapsed.has(t) ? "false" : "true");
        ensureTwisty(t);
      } else {
        t.removeAttribute("ly-has-children");
        t.removeAttribute("ly-expanded");
        dropTwisty(t);
      }
    }
    saveSoon();
  }

  function toggleCollapse(tab) {
    if (!childrenOf(tab).length) {
      return;
    }
    if (collapsed.has(tab)) {
      collapsed.delete(tab);
    } else {
      collapsed.add(tab);
    }
    layout();
  }

  // ---------------------------------------------------------------- 持久化

  let saveTimer = 0;
  function saveSoon() {
    if (saveTimer) {
      window.clearTimeout(saveTimer);
    }
    saveTimer = window.setTimeout(save, 600);
  }

  function save() {
    saveTimer = 0;
    try {
      const levels = gb.tabs.map((t) => levelOf(t));
      const folded = gb.tabs.map((t) => (collapsed.has(t) ? 1 : 0));
      // 全是 1 级、也没有折叠的，就不写盘，免得留一堆没意义的 pref
      if (!levels.some((n) => n > 1) && !folded.some((n) => n)) {
        Services.prefs.clearUserPref(PREF_SAVED);
        return;
      }
      Services.prefs.setStringPref(PREF_SAVED, JSON.stringify({
        version: 2,
        count: levels.length,
        levels,
        folded,
      }));
    } catch (e) {
      /* pref 写失败不该影响用浏览器 */
    }
  }

  /** 重启后按下标复原层级；标签数量对不上就不猜（宁可退回扁平，也不乱挂父子） */
  function restore() {
    try {
      const raw = Services.prefs.getStringPref(PREF_SAVED, "");
      if (!raw) {
        return false;
      }
      const data = JSON.parse(raw);
      const tabs = gb.tabs;
      if (!data || (data.version !== 1 && data.version !== 2) ||
          data.count !== tabs.length || !Array.isArray(data.levels)) {
        return false;
      }
      parents.clear();
      collapsed.clear();
      const path = [];
      for (let i = 0; i < tabs.length; i++) {
        const lvl = Math.max(1, Math.min(MAX_LEVEL, data.levels[i] | 0));
        while (path.length >= lvl) {
          path.pop();
        }
        if (lvl > 1 && path[lvl - 2]) {
          parents.set(tabs[i], path[lvl - 2]);
        }
        path.push(tabs[i]);
      }
      if (data.version === 2 && Array.isArray(data.folded)) {
        for (let i = 0; i < tabs.length; i++) {
          if (data.folded[i]) {
            collapsed.add(tabs[i]);
          }
        }
      }
      layout();
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------------- 内核事件

  tabb.addEventListener("TabOpen", (event) => {
    const tab = event.target;
    if (!tab || tab.localName !== "tab" || !prefOn()) {
      return;
    }
    // 「谁开的它」= 开之前活动的那个标签；关掉这个推断后新标签一律平级
    const opener = lastActive;
    if (opener && opener !== tab && isOpen(opener)) {
      setParent(tab, opener);
    } else {
      parents.delete(tab);
    }
    layout();
    // 载入后按域名归组：从 A 站页面点开 B 站链接时，挂到 B 站自己的根标签下；
    // 没有同站根标签就保持挂在 opener 下（阅读时仍然知道「它是从这个页面点开的」）。
    try {
      window.setTimeout(() => {
        if (autoGroupByDomain(tab)) {
          layout();
        }
      }, 900);
    } catch (e) {
      /* 定时器失败不影响主流程 */
    }
    // 没有 opener（书签 / 地址栏 / 外部链接）：等它载入完按域名归组
    try {
      const br = tab.linkedBrowser;
      if (br) {
        br.addEventListener("pageshow", () => {
          if (autoGroupByDomain(tab)) {
            layout();
          }
        }, { once: true, capture: true });
      }
    } catch (e) {
      /* 拿不到 linkedBrowser 就算了，最多不归组 */
    }
  });

  tabb.addEventListener("TabClose", (event) => {
    const tab = event.target;
    if (!tab || tab.localName !== "tab") {
      return;
    }
    if (prefCloseChildren()) {
      for (const child of childrenOf(tab)) {
        gb.removeTab(child, { animate: false });
      }
    }
    // 剩下的孩子挂到爷爷名下，而不是整棵子树散架
    const grand = parents.get(tab) || null;
    for (const [child, parent] of Array.from(parents)) {
      if (parent === tab) {
        if (grand && isOpen(grand)) {
          parents.set(child, grand);
        } else {
          parents.delete(child);
        }
      }
    }
    parents.delete(tab);
    collapsed.delete(tab);
    layout();
  });

  tabb.addEventListener("TabSelect", (event) => {
    lastActive = event.target;
  });

  // 用户拖标签：整棵子树跟着走，并在落点重新认父（同站才挂，见 reparentAfterMove）
  tabb.addEventListener("TabMove", (event) => {
    if (reordering) {
      return;
    }
    const tab = event.target;
    if (tab && tab.localName === "tab" && isOpen(tab)) {
      reparentAfterMove(tab);
      syncSubtree(tab);
    }
    layout();
  });
  for (const type of ["TabPinned", "TabUnpinned"]) {
    tabb.addEventListener(type, () => layout());
  }

  // 折叠三角走事件委托：三角是 <tab> 里的绝对定位元素，点它不能切标签
  // （标签的选择发生在 mousedown，所以 mousedown 也要拦一下，否则「点三角顺手切了标签」）
  tabb.addEventListener("mousedown", (event) => {
    const target = event.target;
    if (target && target.closest && target.closest(".ly-twisty")) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  tabb.addEventListener("click", (event) => {
    const target = event.target;
    if (!target || !target.closest) {
      return;
    }
    const twisty = target.closest(".ly-twisty");
    if (!twisty) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const tab = twisty.closest(".tabbrowser-tab");
    if (tab) {
      toggleCollapse(tab);
    }
  }, true);

  // ---------------------------------------------------------------- 设置菜单

  function contextTab() {
    try {
      if (window.TabContextMenu && window.TabContextMenu.contextTab) {
        return window.TabContextMenu.contextTab;
      }
    } catch (e) {
      /* 新版本可能换了挂载点 */
    }
    return gb.selectedTab;
  }

  function indentTab(tab) {
    const tabs = gb.tabs;
    const i = tabs.indexOf(tab);
    if (i <= 0) {
      return;
    }
    const prev = tabs[i - 1];
    if (levelOf(prev) >= MAX_LEVEL) {
      return;
    }
    setParent(tab, prev);
    collapsed.delete(prev);
    layout();
  }

  function outdentTab(tab) {
    const parent = parents.get(tab);
    if (!parent) {
      return;
    }
    const grand = parents.get(parent) || null;
    setParent(tab, grand);
    layout();
  }

  /** 一键：按域名重建层级——每个域名的第一个标签当根，其余同域标签挂到它下面 */
  function groupAllByDomain() {
    let n = 0;
    const rootOf = new Map();
    for (const tab of gb.tabs) {
      if (!isOpen(tab)) {
        continue;
      }
      const dom = baseDomainOf(tab);
      if (!dom) {
        continue;
      }
      if (!rootOf.has(dom)) {
        rootOf.set(dom, tab);
        if (parents.get(tab)) {
          parents.delete(tab);
          n++;
        }
        continue;
      }
      const first = rootOf.get(dom);
      if (parents.get(tab) !== first) {
        setParent(tab, first);
        n++;
      }
    }
    if (n) {
      layout();
    }
    return n;
  }

  function buildMenu() {
    const menu = doc.getElementById("tabContextMenu");
    if (!menu || doc.getElementById("ly-tree-indent")) {
      return;
    }
    const sep = doc.createElement("menuseparator");
    sep.id = "ly-tree-sep";
    menu.appendChild(sep);

    const item = (id, label, handler) => {
      const mi = doc.createElement("menuitem");
      mi.id = id;
      mi.setAttribute("label", label);
      mi.addEventListener("command", handler);
      menu.appendChild(mi);
    };
    item("ly-tree-collapse", "莲阅：折叠 / 展开子标签", () => toggleCollapse(contextTab()));
    item("ly-tree-indent", "莲阅：缩进为上一个标签的子标签", () => indentTab(contextTab()));
    item("ly-tree-outdent", "莲阅：提升一级", () => outdentTab(contextTab()));
    item("ly-tree-group", "莲阅：按域名归组全部标签", () => groupAllByDomain());

    menu.addEventListener("popupshowing", () => {
      const tab = contextTab();
      const hasKids = tab && childrenOf(tab).length > 0;
      const canIndent = tab && gb.tabs.indexOf(tab) > 0;
      const node = (id) => doc.getElementById(id);
      if (node("ly-tree-collapse")) {
        node("ly-tree-collapse").hidden = !hasKids;
      }
      if (node("ly-tree-indent")) {
        node("ly-tree-indent").hidden = !canIndent;
      }
      if (node("ly-tree-outdent")) {
        node("ly-tree-outdent").hidden = !(tab && parents.get(tab));
      }
    });
  }

  // ---------------------------------------------------------------- 启动

  // 调试 / 自动化入口（设置页自检与 Marionette 测试用；不在界面上暴露）
  window.lyTabsTree = {
    layout,
    restore,
    save,
    setParent,
    levelOf,
    descendantsOf,
    baseDomainOf,
    autoGroupByDomain,
    groupAllByDomain,
    syncSubtree,
    reparentAfterMove,
    childrenOf: (tab) => childrenOf(tab),
    toggleCollapse,
    indentTab,
    outdentTab,
    state: () => ({
      tabs: gb.tabs.length,
      levels: gb.tabs.map((t) => levelOf(t)),
      domains: gb.tabs.map((t) => baseDomainOf(t)),
      parents: Array.from(parents).filter(([c]) => isOpen(c)).length,
      collapsed: collapsed.size,
      groupByDomain: prefGroupDomain(),
    }),
  };

  try {
    Services.prefs.addObserver(PREF_ON, () => layout());
    Services.prefs.addObserver(PREF_CLOSE_CHILDREN, () => {});
  } catch (e) {
    /* 观察者失败不影响主流程 */
  }

  const start = () => {
    buildMenu();
    if (!restore()) {
      layout();
    }
  };

  if (gb.tabs.length > 1) {
    start();
  } else {
    // 会话恢复期间：等标签都回来再算层级，否则数量对不上就不复原
    let tries = 0;
    const tick = () => {
      tries++;
      if (gb.tabs.length > 1 || tries > 40) {
        start();
      } else {
        window.setTimeout(tick, 250);
      }
    };
    window.setTimeout(tick, 250);
  }
})();
