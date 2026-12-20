// 莲阅拦截 —— background
// 引擎：@ghostery/adblocker（MPL-2.0）。内置清单在构建期编译成 engine.bin，运行时只反序列化。
// 三分类：$popup 规则 → 弹窗；请求主机命中 tracker-domains.txt → 追踪；其余 → 广告。
import { FiltersEngine, Request } from '@ghostery/adblocker';

const REDIRECT_ENABLED = true;
const TYPES = [
  'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'object',
  'object_subrequest', 'xmlhttprequest', 'xslt', 'ping', 'beacon', 'xml_dtd',
  'font', 'media', 'websocket', 'csp_report', 'imageset', 'web_manifest',
  'speculative', 'json', 'other',
];

let engine = null;
let userEngine = null;              // 用户自定义规则（运行时编译，规则少，代价可忽略）
let trackerDomains = null;          // 追踪器域名后缀集合
let engineLoadedAt = 0;
let engineError = null;
let allowlist = new Set();          // 暂停拦截的站点
let stats = new Map();              // tabId -> { total, ads, trackers, popups, sample:[{url, rule, cat}] }
let seen = 0;                       // 经过 onBeforeRequest 的请求数（自检用）
let matched = 0;                    // 命中总数（自检用）
const debugLog = [];                // 最近 50 条命中（自检用）
const bypassOnce = new Set();       // 拦截页「仍然加载」的一次性放行 URL
let tabHost = new Map();            // tabId -> 当前站点 hostname（放行判断用）
let cosmeticCalls = 0;              // 收到多少次 cosmetics 请求
let cosmeticSites = 0;              // 其中真正注入了 CSS 的次数
let redirected = 0;                 // $redirect= 规则改写的请求数（不拦，换成空脚本/假 API）
let genericOn = true;               // 通用第一方广告位清理（M3.1）开关，默认开
let genericHidden = 0;              // 累计藏掉的元素数（自检用）
const genericSites = new Map();     // hostname -> 藏了几个

const ready = (async () => {
  try {
    const [binRes, domRes] = await Promise.all([
      fetch(browser.runtime.getURL('engine.bin')),
      fetch(browser.runtime.getURL('tracker-domains.txt')),
    ]);
    engine = FiltersEngine.deserialize(new Uint8Array(await binRes.arrayBuffer()));
    const text = await domRes.text();
    trackerDomains = new Set(text.split('\n').filter(Boolean));
    engineLoadedAt = Date.now();
    browser.browserAction.setTitle({ title: '莲阅拦截（规则已加载）' });
  } catch (err) {
    engineError = String(err && err.message ? err.message : err);
    console.error('[lianyue-adblock] engine load failed', err);
  }
})();

loadUserRules();

async function loadUserRules() {
  try {
    const { userRules } = await browser.storage.local.get('userRules');
    const text = (userRules || '').trim();
    userEngine = text ? FiltersEngine.parse(text, { enableCompression: false }) : null;
  } catch (err) {
    userEngine = null;
    console.warn('[lianyue-adblock] 自定义规则编译失败', err);
  }
}

function pushDebug(entry) {
  debugLog.push(entry);
  if (debugLog.length > 50) debugLog.shift();
}

function bucket(tabId) {
  let s = stats.get(tabId);
  if (!s) {
    s = { total: 0, ads: 0, trackers: 0, popups: 0, sample: [] };
    stats.set(tabId, s);
  }
  return s;
}

function isTrackerHost(hostname) {
  if (!trackerDomains || !hostname) return false;
  let h = hostname.toLowerCase();
  for (;;) {
    if (trackerDomains.has(h)) return true;
    const i = h.indexOf('.');
    if (i < 0) return false;
    h = h.slice(i + 1);
    if (!h.includes('.')) return false;
  }
}

function classify(url, ruleText) {
  if (/\$popup\b/.test(ruleText)) return 'popups';
  try {
    if (isTrackerHost(new URL(url).hostname)) return 'trackers';
  } catch (_) { /* url 解析失败就当广告 */ }
  return 'ads';
}

function updateBadge(tabId) {
  const s = stats.get(tabId);
  const n = s ? s.total : 0;
  browser.browserAction.setBadgeText({ tabId, text: n ? String(n) : '' });
  browser.browserAction.setBadgeBackgroundColor({ tabId, color: '#2f8f86' });
}

browser.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return {};
    // 主文档：记录该标签页的站点、清零计数（放行判断按「当前站点」而不是请求主机）
    if (details.type === 'main_frame') {
      try { tabHost.set(details.tabId, new URL(details.url).hostname); } catch (_) { /* ignore */ }
      stats.delete(details.tabId);
      updateBadge(details.tabId);
    }
    if (!engine) return {};
    seen += 1;
    if (bypassOnce.delete(details.url)) return {};

    const pageHost = tabHost.get(details.tabId);
    if (pageHost && allowlist.has(pageHost)) return {};
    const reqHost = new URL(details.url).hostname;
    if (allowlist.has(reqHost)) return {};

    const raw = {
      url: details.url,
      type: details.type,
      sourceUrl: details.documentUrl || details.originUrl || '',
      requestId: String(details.requestId),
      tabId: details.tabId,
    };
    let res = engine.match(Request.fromRawDetails(raw));
    let ruleText = res.match && res.filter ? res.filter.toString() : '';
    if (!res.match && userEngine) {
      res = userEngine.match(Request.fromRawDetails(raw));
      if (res.match) ruleText = '自定义 ' + (res.filter ? res.filter.toString() : '');
    }
    if (!res.match) return {};

    const cat = classify(details.url, ruleText);
    const s = bucket(details.tabId);
    s.total += 1;
    s[cat] += 1;
    matched += 1;
    if (s.sample.length < 30) s.sample.push({ url: details.url, rule: ruleText, cat });
    updateBadge(details.tabId);
    pushDebug({ t: Date.now(), url: details.url, rule: ruleText, type: details.type, tabId: details.tabId, cat });

    if (REDIRECT_ENABLED && details.type === 'main_frame') {
      const q = new URLSearchParams({ url: details.url, rule: ruleText });
      return { redirectUrl: browser.runtime.getURL('blocked.html') + '?' + q.toString() };
    }
    // `$redirect=noopjs` 这类规则：拦掉会让页面脚本报「加载失败」并走兜底分支，
    // 换成一段本地空脚本 / 假 API（google-ima.js、chartbeat.js 这些桩）更接近 uBO 的行为。
    // 资源在构建期就塞进 engine.bin（build/resources.json，13 个、约 12 KB）。
    if (res.redirect && res.redirect.dataUrl) {
      redirected += 1;
      return { redirectUrl: res.redirect.dataUrl };
    }
    return { cancel: true };
  },
  { urls: ['<all_urls>'], types: TYPES },
  ['blocking'],
);

// 主文档导航时清零该标签页计数（已并入上方的拦截监听器）
browser.tabs.onRemoved.addListener((tabId) => {
  stats.delete(tabId);
  tabHost.delete(tabId);
});

browser.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg) return false;

  if (msg.type === 'lianyue-adblock-stats') {
    respond({
      ready: !!engine,
      loadedAt: engineLoadedAt,
      stats: stats.get(msg.tabId) || null,
      allowlisted: [...allowlist],
      userRulesOn: !!userEngine,
    });
    return true;
  }

  if (msg.type === 'lianyue-adblock-cosmetics') {
    if (!engine) { respond({ styles: '' }); return true; }
    let hostname = msg.hostname || '';
    let domain = null;
    try {
      const h = new URL(msg.url).hostname;
      hostname = h;
      const parts = h.split('.');
      domain = parts.length >= 2 ? parts.slice(-2).join('.') : h;
    } catch (_) { /* ignore */ }
    if (allowlist.has(hostname) || allowlist.has(domain)) { respond({ styles: '' }); return true; }
    try {
      const res = engine.getCosmeticsFilters({
        url: msg.url,
        hostname,
        domain,
        getBaseRules: msg.top !== false,        // 通用隐藏规则只在顶层框架注入一次
        getInjectionRules: false,               // 需要脚本资源包，v0 不做
        getExtendedRules: false,
        getRulesFromDOM: false,
        getRulesFromHostname: true,
      });
      cosmeticCalls += 1;
      if (res.styles) cosmeticSites += 1;
      respond({ styles: res.styles || '', generic: genericOn && msg.top !== false });
    } catch (err) {
      respond({ styles: '', error: String(err && err.message ? err.message : err) });
    }
    return true;
  }

  if (msg.type === 'lianyue-adblock-generic') {
    // 内容脚本每轮扫描后回报一次：累加自检数字，并按站点记一笔
    const n = Number(msg.hidden) || 0;
    if (n > 0) {
      genericHidden += n;
      const h = msg.hostname || '?';
      genericSites.set(h, (genericSites.get(h) || 0) + n);
    }
    respond({ ok: true });
    return true;
  }

  if (msg.type === 'lianyue-adblock-generic-get') {
    respond({ on: genericOn });
    return true;
  }

  if (msg.type === 'lianyue-adblock-generic-set') {
    genericOn = !!msg.on;
    browser.storage.local.set({ generic: genericOn });
    respond({ ok: true, on: genericOn });
    return true;
  }

  if (msg.type === 'lianyue-adblock-debug') {
    respond({
      ready: !!engine,
      loadedAt: engineLoadedAt,
      error: engineError,
      seen,
      matched,
      allowlist: [...allowlist],
      log: debugLog.slice(-50),
      version: browser.runtime.getManifest().version,
      uuid: browser.runtime.id,
      trackerDomains: trackerDomains ? trackerDomains.size : 0,
      cosmeticCalls,
      cosmeticSites,
      redirected,
      genericOn,
      genericHidden,
      genericTop: [...genericSites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15),
    });
    return true;
  }

  if (msg.type === 'lianyue-adblock-bypass') {
    if (typeof msg.url === 'string') bypassOnce.add(msg.url);
    respond({ ok: true });
    return true;
  }

  if (msg.type === 'lianyue-adblock-pause') {
    if (msg.pause) allowlist.add(msg.host);
    else allowlist.delete(msg.host);
    browser.storage.local.set({ allowlist: [...allowlist] });
    respond({ ok: true, allowlist: [...allowlist] });
    return true;
  }

  if (msg.type === 'lianyue-adblock-get-rules') {
    browser.storage.local.get('userRules').then((v) => respond({ userRules: v.userRules || '' }));
    return true;
  }

  if (msg.type === 'lianyue-adblock-set-rules') {
    const text = String(msg.userRules || '');
    browser.storage.local.set({ userRules: text }).then(async () => {
      await loadUserRules();
      respond({ ok: true, userRulesOn: !!userEngine });
    });
    return true;
  }

  return false;
});

browser.storage.local.get('allowlist').then((v) => {
  allowlist = new Set(v.allowlist || []);
});

browser.storage.local.get('generic').then((v) => {
  if (typeof v.generic === 'boolean') genericOn = v.generic;
});

// M1 开发模式：自动打开自检页（构建时 --define:__M1_DEV__=true 才生效）
if (typeof __M1_DEV__ !== 'undefined' && __M1_DEV__) {
  ready.then(() => browser.tabs.create({ url: browser.runtime.getURL('debug.html') }));
}
