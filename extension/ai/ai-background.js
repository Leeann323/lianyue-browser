/* 莲阅 AI 助手 · 后台
 *
 * 独立于「莲阅新标签页」扩展（lianyue@lianyue.local）。
 * 负责：
 *   1. AI 右键菜单（只有开启 AI 后才出现）
 *   2. 菜单 / 侧栏 / 设置页触发的「打开莲阅 AI」请求（写 ly_ai_pending → 打开侧栏）
 *   3. 来自标签页扩展（新标签页上的「✦ 问 AI」按钮）的跨扩展消息：
 *        - { type: "ly-ai-status" } → { enabled: boolean }
 *        - { type: "ly-ai-open", action } → 打开侧栏并执行动作
 */

const AI_CFG_KEY = "ly_ai_config";
const AI_PENDING_KEY = "ly_ai_pending";
const TAB_EXT_ID = "lianyue@lianyue.local";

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

/* 1. AI 右键菜单 */
(function initMenus() {
  if (!browser.menus) return;
  const build = async () => {
    const aiOn = await isAiEnabled();
    try {
      await browser.menus.removeAll();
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

/* 2. 本扩展内部消息（面板 / 设置页 / ai-core.js） */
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

/* 3. 跨扩展消息（来自标签页扩展的新标签页「✦ 问 AI」按钮） */
if (browser.runtime && browser.runtime.onMessageExternal) {
  browser.runtime.onMessageExternal.addListener((msg, sender) => {
    if (!sender || sender.id !== TAB_EXT_ID) return undefined;
    if (!msg) return undefined;
    if (msg.type === "ly-ai-status") {
      return isAiEnabled().then((on) => ({ ok: true, enabled: on }));
    }
    if (msg.type === "ly-ai-open") {
      return isAiEnabled().then((on) => {
        if (!on) return { ok: false, reason: "disabled" };
        return queueAiAction(msg.action || "open", {
          text: msg.text || "",
          title: msg.title || "",
          url: msg.url || "",
        }).then(() => ({ ok: true }));
      }).catch(() => ({ ok: false }));
    }
    return undefined;
  });
}
