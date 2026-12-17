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

/* 莲阅 AI（可选）：默认关闭；只有开启后才添加 AI 右键菜单。
 * 菜单点击 → 把动作与选中文字写进 ly_ai_pending → 打开 AI 侧栏面板执行。 */
const AI_CFG_KEY = "ly_ai_config";
const AI_PENDING_KEY = "ly_ai_pending";

async function isAiEnabled() {
  try {
    const got = await browser.storage.local.get(AI_CFG_KEY);
    return !!(got[AI_CFG_KEY] && got[AI_CFG_KEY].enabled);
  } catch (e) {
    return false;
  }
}

async function openAiPanel() {
  try {
    await browser.sidebarAction.open();
    return;
  } catch (e) {}
  try {
    await browser.tabs.create({ url: browser.runtime.getURL("ai-panel.html") });
  } catch (e) {}
}

async function queueAiAction(action, payload) {
  const item = Object.assign({ action, ts: Date.now() }, payload || {});
  try {
    await browser.storage.local.set({ [AI_PENDING_KEY]: item });
  } catch (e) {}
  await openAiPanel();
}

(function initMenus() {
  if (!browser.menus) return;
  const build = async () => {
    const aiOn = await isAiEnabled();
    try {
      await browser.menus.removeAll();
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
      if (aiOn) {
        browser.menus.create({ id: "ly-ai-sep", type: "separator", contexts: ["selection", "page"] });
        browser.menus.create({
          id: "ly-ai-summarize",
          title: "莲阅 AI：总结选中内容",
          contexts: ["selection"],
        });
        browser.menus.create({
          id: "ly-ai-translate",
          title: "莲阅 AI：翻译选中内容",
          contexts: ["selection"],
        });
        browser.menus.create({
          id: "ly-ai-explain",
          title: "莲阅 AI：解释选中内容",
          contexts: ["selection"],
        });
        browser.menus.create({
          id: "ly-ai-page",
          title: "莲阅 AI：总结当前网页",
          contexts: ["page"],
        });
      }
    } catch (e) {}
  };
  build();
  if (browser.runtime.onInstalled) browser.runtime.onInstalled.addListener(build);
  if (browser.runtime.onStartup) browser.runtime.onStartup.addListener(build);
  try {
    browser.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[AI_CFG_KEY]) build();
    });
  } catch (e) {}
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
    if (id === "ly-ai-summarize" || id === "ly-ai-translate" || id === "ly-ai-explain") {
      const action = id === "ly-ai-summarize" ? "summarize" : id === "ly-ai-translate" ? "translate" : "explain";
      await queueAiAction(action, {
        text: info.selectionText || "",
        title: tab ? tab.title || "" : "",
        url: tab ? tab.url || "" : "",
      });
      return;
    }
    if (id === "ly-ai-page") {
      await queueAiAction("summarize", {
        text: "",
        title: tab ? tab.title || "" : "",
        url: tab ? tab.url || "" : "",
      });
      return;
    }
  });
}

/* 来自新标签页 / 面板的消息：打开 AI 侧栏（可带动作） */
if (browser.runtime && browser.runtime.onMessage) {
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== "ly-ai-open") return undefined;
    return queueAiAction(msg.action || "open", {
      text: msg.text || "",
      title: msg.title || "",
      url: msg.url || "",
    }).then(() => ({ ok: true })).catch(() => ({ ok: false }));
  });
}
