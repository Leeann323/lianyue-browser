/* 莲阅 · 新标签页接管（保守版）
 *
 * 只做一件事：把「还停在 about:newtab / about:home」的标签换成莲阅新标签页。
 * 绝对不碰「新建的空白标签」——那会把 about:preferences（设置）和
 * 链接新开的标签一起劫持成新标签页（0.9.1 首个包的真实 bug）。
 */

const NEWTAB = browser.runtime.getURL("newtab.html");

browser.storage.local.set({ lianyueBgStartedAt: Date.now() }).catch(() => {});

function isNativeNewTab(url) {
  return (
    typeof url === "string" &&
    (url === "about:newtab" || url === "about:newtab#" ||
     url === "about:home" || url === "about:home#")
  );
}

async function take(tabId, url) {
  if (!isNativeNewTab(url)) return;
  try {
    await browser.tabs.update(tabId, { url: NEWTAB });
  } catch (e) {}
}

/* 1. 启动扫描：只处理停在原生新标签页的标签 */
(async () => {
  try {
    const tabs = await browser.tabs.query({});
    for (const t of tabs) {
      if (isNativeNewTab(t.url)) await take(t.id, t.url);
    }
  } catch (e) {}
})();

/* 2. 标签导航到原生新标签页（用户按 Ctrl+T / 点 + 时 url 会先落到这里） */
browser.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) take(tabId, info.url);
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
