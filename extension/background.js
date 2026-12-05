/* 莲阅 · 新标签页接管（强兜底）
 *
 * 背景：Firefox 153 下 chrome_url_overrides.newtab 未生效，
 * 所以改由 tabs API 主动接管，覆盖三条路径：
 *   1. 启动时扫描已有标签
 *   2. 新建标签（含创建时还没有 url 的情况）
 *   3. 标签导航到 about:newtab / about:home
 *
 * 配合 pref browser.newtabpage.enabled=false，火狐自己的新标签页不再渲染。
 */

const NEWTAB = browser.runtime.getURL("newtab.html");

// 自检标记：写进 storage，便于外部确认后台脚本确实跑起来了
browser.storage.local.set({ lianyueBgStartedAt: Date.now() }).catch(() => {});

function isNativeNewTab(url) {
  if (!url) return true;
  return (
    url === "about:newtab" ||
    url === "about:home" ||
    url.startsWith("about:newtab") ||
    url.startsWith("about:home")
  );
}

async function take(tabId, url, allowBlank) {
  if (!isNativeNewTab(url)) {
    if (!(allowBlank && (url === "about:blank" || url === ""))) return;
  }
  try {
    await browser.tabs.update(tabId, { url: NEWTAB });
  } catch (e) {
    /* 标签可能已关闭 */
  }
}

/* 1. 启动扫描 */
(async () => {
  try {
    const tabs = await browser.tabs.query({});
    for (const t of tabs) {
      if (isNativeNewTab(t.url)) await take(t.id, t.url, false);
    }
  } catch (e) {}
})();

/* 2. 新建标签 */
browser.tabs.onCreated.addListener((tab) => {
  if (!tab.url && !tab.pendingUrl) {
    setTimeout(async () => {
      try {
        const t = await browser.tabs.get(tab.id);
        await take(t.id, t.url, true);
      } catch (e) {}
    }, 80);
    return;
  }
  take(tab.id, tab.url || tab.pendingUrl, true);
});

/* 3. 导航到原生新标签页 */
browser.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) take(tabId, info.url, false);
});

/* 4. 右键菜单（叠加层功能，不依赖内核改动）
 *   - 选中文字 → 用莲阅搜索
 *   - 链接 → 复制 Markdown / 复制地址 / 隐私窗口打开 */
function copyText(text) {
  return new Promise(async (resolve) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return resolve(true);
      }
    } catch (e) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      resolve(true);
    } catch (e) {
      resolve(false);
    }
  });
}

(function initMenus() {
  if (!browser.menus) return;
  const build = () => {
    browser.menus.removeAll().then(() => {
      browser.menus.create({
        id: "ly-search-selection",
        title: "用莲阅搜索「%s」",
        contexts: ["selection"],
      });
      browser.menus.create({ id: "ly-sep", type: "separator", contexts: ["link"] });
      browser.menus.create({
        id: "ly-copy-md",
        title: "复制为 Markdown 链接",
        contexts: ["link"],
      });
      browser.menus.create({
        id: "ly-copy-plain",
        title: "复制链接地址",
        contexts: ["link"],
      });
      browser.menus.create({
        id: "ly-open-private",
        title: "在隐私窗口打开",
        contexts: ["link", "tab"],
      });
    }).catch(() => {});
  };
  build();
  if (browser.runtime.onInstalled) browser.runtime.onInstalled.addListener(build);
})();

if (browser.menus && browser.menus.onClicked) {
  browser.menus.onClicked.addListener(async (info, tab) => {
    const id = info.menuItemId;
    if (id === "ly-search-selection" && info.selectionText) {
      try {
        await browser.search.search({ query: info.selectionText, disposition: "NEW_TAB" });
      } catch (e) {}
      return;
    }
    if (id === "ly-copy-md" && info.linkUrl) {
      const label = info.linkText || info.linkUrl;
      await copyText("[" + label + "](" + info.linkUrl + ")");
      return;
    }
    if (id === "ly-copy-plain" && info.linkUrl) {
      await copyText(info.linkUrl);
      return;
    }
    if (id === "ly-open-private") {
      const url = info.linkUrl || (tab && tab.url);
      if (url && url.startsWith("http")) browser.windows.create({ url, incognito: true });
    }
  });
}
