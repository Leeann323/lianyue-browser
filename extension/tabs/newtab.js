/* 莲阅 · 纯净新标签页
 * 这个页面主要跑在 file://（首页），没有 browser.* API，
 * 所以快捷入口用 localStorage 自管，搜索用原生表单兜底。
 */

const form = document.getElementById("searchForm");
const input = document.getElementById("q");
const grid = document.getElementById("grid");
const editBtn = document.getElementById("editBtn");

const hasSearchApi =
  typeof browser !== "undefined" && browser && browser.search && browser.search.search;

/* ---------------- 搜索引擎切换 ---------------- */
const engineBar = document.getElementById("engines");
const ENGINES_KEY = "ly_engines_v1";
const DEFAULT_HIDDEN = ["Ecosia"]; // Ecosia 会把搜索重定向到必应，默认不展示（可在管理面板重新显示）
const DEFAULT_PLACEHOLDER = input ? input.placeholder || "莲阅搜索" : "莲阅搜索";

let cfg = loadEngineCfg();
let builtinEngines = [];
let engineList = []; // 主页当前展示的（已排序、已过滤）引擎
let currentKey = "";
let currentEngine = "";
let panelOpen = false;

/* 常见站点的正确搜索模板。
 * 为什么需要它：只填网站首页（例如 https://www.baidu.com）时，
 * 百度并不认 ?q= 参数，会先落到首页再让用户搜一遍。
 * 这里按域名把「首页网址」自动纠正/补全成真正的搜索地址。 */
const HOST_TEMPLATES = {
  "baidu.com": "https://www.baidu.com/s?wd=%s",
  "sogou.com": "https://www.sogou.com/web?query=%s",
  "so.com": "https://www.so.com/s?q=%s",
  "bing.com": "https://www.bing.com/search?q=%s",
  "google.com": "https://www.google.com/search?q=%s",
  "zhihu.com": "https://www.zhihu.com/search?q=%s",
  "bilibili.com": "https://search.bilibili.com/all?keyword=%s",
  "weibo.com": "https://s.weibo.com/weibo?q=%s",
  "douban.com": "https://www.douban.com/search?q=%s",
  "taobao.com": "https://s.taobao.com/search?q=%s",
  "jd.com": "https://search.jd.com/Search?keyword=%s",
  "github.com": "https://github.com/search?q=%s",
  "youtube.com": "https://www.youtube.com/results?search_query=%s",
  "wikipedia.org": "https://zh.wikipedia.org/w/index.php?search=%s",
  "arxiv.org": "https://arxiv.org/search/?query=%s&searchtype=all",
  "scholar.google.com": "https://scholar.google.com/scholar?q=%s",
  "duckduckgo.com": "https://duckduckgo.com/?q=%s",
  "mojeek.com": "https://www.mojeek.com/search?q=%s",
  "qwant.com": "https://www.qwant.com/?q=%s",
  "x.com": "https://x.com/search?q=%s",
  "twitter.com": "https://x.com/search?q=%s",
  "reddit.com": "https://www.reddit.com/search/?q=%s",
  "stackoverflow.com": "https://stackoverflow.com/search?q=%s",
};

/* 管理面板里的常用引擎一键添加 */
const PRESET_ENGINES = [
  { name: "百度", url: "https://www.baidu.com/s?wd=%s" },
  { name: "搜狗", url: "https://www.sogou.com/web?query=%s" },
  { name: "360搜索", url: "https://www.so.com/s?q=%s" },
  { name: "知乎", url: "https://www.zhihu.com/search?q=%s" },
  { name: "B站", url: "https://search.bilibili.com/all?keyword=%s" },
  { name: "微博", url: "https://s.weibo.com/weibo?q=%s" },
  { name: "豆瓣", url: "https://www.douban.com/search?q=%s" },
  { name: "淘宝", url: "https://s.taobao.com/search?q=%s" },
  { name: "维基百科", url: "https://zh.wikipedia.org/w/index.php?search=%s" },
];

function hasQueryPlaceholder(url) {
  return /%s|\{q\}/.test(url);
}

/* 把用户填的网址规范成搜索模板：
 * - 有 %s / {q}：只补全协议；
 * - 没占位符但是已知站点（百度等）：自动换成该站点的搜索模板；
 * - 其他情况返回 null（调用方提示用户补 %s，避免又跳到首页）。 */
function normalizeCustomUrl(rawUrl) {
  let u = String(rawUrl || "").trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  if (hasQueryPlaceholder(u)) return u;
  let host = "";
  try {
    host = new URL(u).hostname.replace(/^www\./i, "").toLowerCase();
  } catch (e) {
    return null;
  }
  for (const h of Object.keys(HOST_TEMPLATES)) {
    if (host === h || host.endsWith("." + h)) {
      return HOST_TEMPLATES[h];
    }
  }
  return null;
}

function loadEngineCfg() {
  const def = { hidden: DEFAULT_HIDDEN.slice(), order: [], custom: [], customId: "" };
  try {
    const raw = localStorage.getItem(ENGINES_KEY);
    if (!raw) return def;
    const obj = JSON.parse(raw) || {};
    const custom = Array.isArray(obj.custom)
      ? obj.custom
          .filter(x => x && typeof x.id === "string" && typeof x.name === "string" && typeof x.url === "string")
          .map(x => {
            if (hasQueryPlaceholder(x.url)) return x;
            const fixed = normalizeCustomUrl(x.url);
            return fixed ? { id: x.id, name: x.name, url: fixed } : x;
          })
      : [];
    return {
      hidden: Array.isArray(obj.hidden)
        ? obj.hidden.filter(x => typeof x === "string")
        : def.hidden.slice(),
      order: Array.isArray(obj.order)
        ? obj.order.filter(x => typeof x === "string")
        : [],
      custom,
      customId: typeof obj.customId === "string" ? obj.customId : "",
    };
  } catch (e) {
    return def;
  }
}

function saveEngineCfg() {
  try {
    localStorage.setItem(ENGINES_KEY, JSON.stringify(cfg));
  } catch (e) {}
}

async function getEngines() {
  if (typeof browser === "undefined" || !browser.search || !browser.search.get) {
    return [];
  }
  try {
    const list = await browser.search.get();
    return list || [];
  } catch (e) {
    return [];
  }
}

function customTemplateUrl(tpl, raw) {
  const q = encodeURIComponent(String(raw || "").trim());
  const u = String(tpl || "").trim();
  if (u.indexOf("%s") >= 0) return u.replace(/%s/g, q);
  if (u.indexOf("{q}") >= 0) return u.replace(/\{q\}/g, q);
  return u + (u.indexOf("?") >= 0 ? "&" : "?") + "q=" + q;
}

/* 完整引擎列表（含被隐藏的内置引擎），供管理面板与排序使用 */
function buildAllEngines() {
  const all = [];
  const seen = new Set();
  builtinEngines.forEach(e => {
    if (!e || !e.name || seen.has(e.name)) return;
    seen.add(e.name);
    all.push({
      key: "b:" + e.name,
      kind: "builtin",
      name: e.name,
      isDefault: !!e.isDefault,
      hidden: cfg.hidden.indexOf(e.name) >= 0,
    });
  });
  cfg.custom.forEach(c => {
    all.push({
      key: "c:" + c.id,
      kind: "custom",
      id: c.id,
      name: c.name,
      url: c.url,
      hidden: false,
    });
  });
  if (cfg.order.length) {
    const pos = new Map(cfg.order.map((k, i) => [k, i]));
    all.sort((a, b) => {
      const ia = pos.has(a.key) ? pos.get(a.key) : 1e9;
      const ib = pos.has(b.key) ? pos.get(b.key) : 1e9;
      return ia - ib;
    });
  }
  return all;
}

function visibleEngines() {
  return buildAllEngines().filter(e => !e.hidden);
}

/* 扩展没有改默认引擎的 API：发一个 .invalid 请求，由 lianyue.cfg 里的桥拦截并
 * 真正调用 SearchService.setDefault；然后轮询确认结果。 */
async function applyDefaultEngine(name) {
  try {
    fetch("https://lianyue-search.invalid/set-engine?name=" + encodeURIComponent(name), {
      mode: "no-cors",
      cache: "no-store",
    }).catch(() => {});
  } catch (e) {}
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 120));
    const list = await getEngines();
    if (list.some(e => e.name === name && e.isDefault)) {
      return true;
    }
  }
  return false;
}

function updatePlaceholder() {
  if (!input) return;
  const text = currentEngine ? "使用 " + currentEngine + " 搜索" : DEFAULT_PLACEHOLDER;
  if (input.placeholder !== text) input.placeholder = text;
  input.setAttribute("aria-label", text);
}

function renderEngines() {
  if (!engineBar) return;
  engineBar.textContent = "";
  engineList.forEach(eng => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "eng" + (eng.key === currentKey ? " active" : "");
    btn.textContent = eng.name;
    btn.title = eng.kind === "custom"
      ? "仅主页使用自定义搜索引擎：" + eng.name
      : "设为默认搜索引擎：" + eng.name;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", eng.key === currentKey ? "true" : "false");
    btn.addEventListener("click", async () => {
      if (eng.key === currentKey || btn.disabled) return;
      if (eng.kind === "custom") {
        cfg.customId = eng.id;
        saveEngineCfg();
        syncSelection();
        return;
      }
      cfg.customId = "";
      saveEngineCfg();
      currentKey = eng.key;
      currentEngine = eng.name;
      updatePlaceholder();
      renderEngines();
      await applyDefaultEngine(eng.name);
      await refreshEngines();
    });
    engineBar.appendChild(btn);
  });
  const manage = document.createElement("button");
  manage.type = "button";
  manage.className = "eng eng-manage" + (panelOpen ? " active" : "");
  manage.textContent = "⚙ 管理";
  manage.title = "隐藏/显示、排序、添加或删除主页搜索引擎";
  manage.setAttribute("aria-expanded", panelOpen ? "true" : "false");
  manage.addEventListener("click", () => {
    panelOpen = !panelOpen;
    renderPanel();
    syncSelection();
  });
  engineBar.appendChild(manage);
}

/* 根据当前配置重新计算选中项并渲染 */
function syncSelection() {
  engineList = visibleEngines();
  let sel = null;
  if (cfg.customId) {
    sel = engineList.find(e => e.kind === "custom" && e.id === cfg.customId) || null;
  }
  if (!sel) sel = engineList.find(e => e.kind === "builtin" && e.isDefault) || null;
  if (!sel) sel = engineList.find(e => e.kind === "builtin") || engineList[0] || null;
  if (sel && sel.kind !== "custom" && cfg.customId) {
    cfg.customId = "";
    saveEngineCfg();
  }
  currentKey = sel ? sel.key : "";
  currentEngine = sel ? sel.name : "";
  updatePlaceholder();
  renderEngines();
  if (panelOpen) renderPanel();
}

async function refreshEngines() {
  builtinEngines = await getEngines();
  syncSelection();
}

/* ---------------- 主页搜索引擎管理面板 ---------------- */
const panel = document.getElementById("enginePanel");
const epList = document.getElementById("epList");
const epName = document.getElementById("epName");
const epUrl = document.getElementById("epUrl");
const epMsg = document.getElementById("epMsg");
const epClose = document.getElementById("epClose");
const epAdd = document.getElementById("epAdd");
const epReset = document.getElementById("epReset");

function setEpMsg(text, isError) {
  if (!epMsg) return;
  epMsg.textContent = text || "";
  epMsg.className = "ep-msg" + (isError ? " is-error" : "");
}

function moveEngine(key, dir) {
  const keys = buildAllEngines().map(e => e.key);
  const i = keys.indexOf(key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return;
  const tmp = keys[i];
  keys[i] = keys[j];
  keys[j] = tmp;
  cfg.order = keys;
  saveEngineCfg();
  syncSelection();
  renderPanel();
}

function toggleHidden(eng) {
  if (eng.kind !== "builtin") return;
  const i = cfg.hidden.indexOf(eng.name);
  if (i >= 0) cfg.hidden.splice(i, 1);
  else cfg.hidden.push(eng.name);
  saveEngineCfg();
  syncSelection();
  renderPanel();
}

function editCustom(id) {
  const c = cfg.custom.find(x => x.id === id);
  if (!c) return;
  const name = prompt("引擎名称", c.name);
  if (name === null) return;
  const url = prompt("搜索网址（%s 代表搜索词）", c.url);
  if (url === null) return;
  const n = name.trim();
  const u = url.trim();
  if (!n || !u) {
    setEpMsg("名称和网址都不能为空", true);
    return;
  }
  c.name = n;
  c.url = /^https?:\/\//i.test(u) ? u : "https://" + u;
  saveEngineCfg();
  syncSelection();
  renderPanel();
  setEpMsg("已修改：" + c.name, false);
}

function removeCustom(id) {
  const i = cfg.custom.findIndex(x => x.id === id);
  if (i < 0) return;
  const name = cfg.custom[i].name;
  cfg.custom.splice(i, 1);
  if (cfg.customId === id) cfg.customId = "";
  cfg.order = cfg.order.filter(k => k !== "c:" + id);
  saveEngineCfg();
  syncSelection();
  renderPanel();
  setEpMsg("已删除：" + name, false);
}

function addCustomEngine(nameArg, urlArg) {
  const name = String(nameArg !== undefined ? nameArg : (epName ? epName.value : "")).trim();
  const rawUrl = String(urlArg !== undefined ? urlArg : (epUrl ? epUrl.value : "")).trim();
  if (!name) {
    setEpMsg("请填写名称", true);
    if (epName) epName.focus();
    return;
  }
  if (!rawUrl) {
    setEpMsg("请填写搜索网址", true);
    if (epUrl) epUrl.focus();
    return;
  }
  if (cfg.custom.some(c => c.name === name)) {
    setEpMsg("已经有同名引擎：" + name, true);
    return;
  }
  const url = normalizeCustomUrl(rawUrl);
  if (!url) {
    setEpMsg("网址里要有 %s 作为搜索词占位，例如 https://www.baidu.com/s?wd=%s，否则只会打开网站首页", true);
    if (epUrl) epUrl.focus();
    return;
  }
  const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  cfg.custom.push({ id, name, url });
  const keys = buildAllEngines().map(e => e.key).filter(k => k !== "c:" + id);
  keys.push("c:" + id);
  cfg.order = keys;
  saveEngineCfg();
  if (epName) epName.value = "";
  if (epUrl) epUrl.value = "";
  syncSelection();
  renderPanel();
  setEpMsg("已添加：" + name + "（搜索地址：" + url + "）", false);
}

function buildPresetRow() {
  const host = document.getElementById("epPresets");
  if (!host) return;
  host.textContent = "";
  const lb = document.createElement("span");
  lb.className = "ep-preset-label";
  lb.textContent = "常用：";
  host.appendChild(lb);
  PRESET_ENGINES.forEach(p => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ep-preset";
    b.textContent = p.name;
    b.title = p.url;
    b.addEventListener("click", () => addCustomEngine(p.name, p.url));
    host.appendChild(b);
  });
}

function renderPanel() {
  if (!panel || !epList) return;
  panel.hidden = !panelOpen;
  if (!panelOpen) return;
  epList.textContent = "";
  const all = buildAllEngines();
  all.forEach((eng, idx) => {
    const li = document.createElement("li");
    li.className = "ep-item" + (eng.hidden ? " is-hidden" : "") + (eng.key === currentKey ? " is-active" : "");

    const nm = document.createElement("span");
    nm.className = "ep-name";
    nm.textContent = eng.name;
    li.appendChild(nm);

    const tag = document.createElement("span");
    tag.className = "ep-tag";
    if (eng.kind === "custom") tag.textContent = "自定义";
    else if (eng.hidden) tag.textContent = "已隐藏";
    else if (eng.key === currentKey) tag.textContent = "当前";
    else tag.textContent = "内置";
    li.appendChild(tag);

    const ops = document.createElement("span");
    ops.className = "ep-ops";

    const up = document.createElement("button");
    up.type = "button";
    up.className = "ep-op";
    up.textContent = "▲";
    up.title = "上移";
    up.disabled = idx === 0;
    up.addEventListener("click", () => moveEngine(eng.key, -1));
    ops.appendChild(up);

    const down = document.createElement("button");
    down.type = "button";
    down.className = "ep-op";
    down.textContent = "▼";
    down.title = "下移";
    down.disabled = idx === all.length - 1;
    down.addEventListener("click", () => moveEngine(eng.key, 1));
    ops.appendChild(down);

    if (eng.kind === "builtin") {
      const eye = document.createElement("button");
      eye.type = "button";
      eye.className = "ep-op ep-text";
      eye.textContent = eng.hidden ? "显示" : "隐藏";
      eye.title = eng.hidden ? "在主页显示这个引擎" : "从主页隐藏这个引擎";
      eye.addEventListener("click", () => toggleHidden(eng));
      ops.appendChild(eye);
    } else {
      const ed = document.createElement("button");
      ed.type = "button";
      ed.className = "ep-op ep-text";
      ed.textContent = "编辑";
      ed.addEventListener("click", () => editCustom(eng.id));
      ops.appendChild(ed);

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "ep-op ep-text ep-del";
      rm.textContent = "删除";
      rm.addEventListener("click", () => removeCustom(eng.id));
      ops.appendChild(rm);
    }

    li.appendChild(ops);
    epList.appendChild(li);
  });
}

if (epClose) {
  epClose.addEventListener("click", () => {
    panelOpen = false;
    renderPanel();
    syncSelection();
  });
}
if (epAdd) {
  epAdd.addEventListener("click", () => addCustomEngine());
}
if (epName) {
  epName.addEventListener("keydown", ev => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (epUrl) epUrl.focus();
    }
  });
}
if (epUrl) {
  epUrl.addEventListener("keydown", ev => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      addCustomEngine();
    }
  });
}
if (epReset) {
  epReset.addEventListener("click", () => {
    cfg.hidden = DEFAULT_HIDDEN.slice();
    cfg.order = [];
    cfg.customId = "";
    saveEngineCfg();
    syncSelection();
    renderPanel();
    setEpMsg("已恢复默认显示与顺序（自定义引擎仍保留）", false);
  });
}

/* ---------------- 搜索 ---------------- */
function currentEngineObj() {
  return engineList.find(e => e.key === currentKey) || null;
}

async function search(raw) {
  const q = String(raw || "").trim();
  if (!q) return true;
  const cur = currentEngineObj();
  if (cur && cur.kind === "custom") {
    try {
      window.location.assign(customTemplateUrl(cur.url, q));
      return true;
    } catch (e) {}
  }
  if (hasSearchApi) {
    try {
      const props = { query: q, disposition: "CURRENT_TAB" };
      if (currentEngine && !(cur && cur.kind === "custom")) props.engine = currentEngine;
      await browser.search.search(props);
      return true;
    } catch (e) {}
  }
  return false;
}

function goSearch(q) {
  // 兜底：browser.search 不可用时再试一次 API，仍失败就停在原地（不再硬编码必应）
  if (!q.trim()) return;
  const cur = currentEngineObj();
  if (cur && cur.kind === "custom") {
    try {
      window.location.assign(customTemplateUrl(cur.url, q.trim()));
    } catch (e) {}
    return;
  }
  if (typeof browser !== "undefined" && browser.search && browser.search.search) {
    const props = { query: q.trim(), disposition: "CURRENT_TAB" };
    if (currentEngine && !(cur && cur.kind === "custom")) props.engine = currentEngine;
    browser.search.search(props).catch(() => {});
  }
}

if (form) {
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const ok = await search(input.value);
    if (!ok) goSearch(input.value);
  });
}
if (input) {
  input.addEventListener("keydown", async (ev) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const ok = await search(input.value);
    if (!ok) goSearch(input.value);
  });
}

/* ---------------- 快捷入口 ---------------- */
const KEY = "ly_quick";
/* 每个快捷入口的方块底色。
 * 规则：底色必须让白色首字母有 ≥ 4.5:1 的对比度（WCAG AA），
 * 所以全部用 700 级深色；不再用以前那套浅粉彩（白字几乎看不见）。
 * 取值跟名字哈希绑定，同一个站点永远是同一个颜色。 */
const PALETTE = ["#0f766e", "#1d4ed8", "#6d28d9", "#b45309", "#0369a1", "#9d174d", "#155e75", "#374151"];

const DEFAULTS = [
  /* 作者自己的站点，放在第一位 */
  { n: "莲渡文汇", u: "https://leeann.is-a-fullstack.dev/" },
  { n: "Google", u: "https://www.google.com" },
  { n: "Bing", u: "https://www.bing.com" },
  { n: "GitHub", u: "https://github.com" },
  { n: "知乎", u: "https://www.zhihu.com" },
  { n: "B站", u: "https://www.bilibili.com" },
  { n: "学术", u: "https://scholar.google.com" },
  { n: "维基", u: "https://zh.wikipedia.org" },
  { n: "arXiv", u: "https://arxiv.org" }
];

let items = [];
let editing = false;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    items = raw ? JSON.parse(raw) : DEFAULTS.slice();
    if (!Array.isArray(items)) items = DEFAULTS.slice();
  } catch (e) {
    items = DEFAULTS.slice();
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch (e) {}
}

function hostOf(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch (e) {
    return "";
  }
}

function letterOf(name, url) {
  const s = (name || hostOf(url) || "?").trim();
  return s.charAt(0).toUpperCase();
}

function colorOf(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function render() {
  const parts = [];
  items.forEach((it, i) => {
    const c = colorOf(it.n || hostOf(it.u));
    parts.push(
      '<a class="tile" href="' + it.u + '" data-i="' + i + '" title="' + it.u + '">' +
        '<span class="dot" style="background:' + c + '">' + letterOf(it.n, it.u) + "</span>" +
        '<span class="nm">' + (it.n || hostOf(it.u)) + "</span>" +
        (editing ? '<button class="rm" data-rm="' + i + '" title="删除">✕</button>' : "") +
      "</a>"
    );
  });
  if (editing) {
    parts.push('<button class="tile add" id="addTile">＋<span class="nm">添加</span></button>');
  }
  grid.innerHTML = parts.join("");
  editBtn.textContent = editing ? "完成" : "编辑";
}

load();
render();

if (editBtn) {
  editBtn.addEventListener("click", () => {
    editing = !editing;
    render();
  });
}

if (grid) {
  grid.addEventListener("click", (ev) => {
    const rm = ev.target.closest("[data-rm]");
    if (rm) {
      ev.preventDefault();
      ev.stopPropagation();
      items.splice(Number(rm.dataset.rm), 1);
      save();
      render();
      return;
    }
    if (ev.target.closest("#addTile")) {
      ev.preventDefault();
      const name = prompt("名称（例如：掘金）");
      if (!name) return;
      const url = prompt("网址（例如：https://juejin.cn）", "https://");
      if (!url) return;
      items.push({ n: name.trim(), u: url.trim() });
      save();
      render();
      return;
    }
    if (editing) {
      // 编辑态下点方块是改，不是跳
      const t = ev.target.closest("[data-i]");
      if (t) {
        ev.preventDefault();
        const i = Number(t.dataset.i);
        const name = prompt("名称", items[i].n || "");
        if (name === null) return;
        const url = prompt("网址", items[i].u || "");
        if (url === null) return;
        items[i] = { n: name.trim(), u: url.trim() };
        save();
        render();
      }
    }
  });
}


/* ---------------- 莲阅 AI 入口（可选功能，默认关闭） ----------------
 * AI 助手在独立的扩展「莲阅 AI 助手」（lianyue-ai@lianyue.local）里。
 * 这里只通过扩展间消息问它「开没开」「帮我打开」：
 *   - 没安装 / 被用户禁用 / AI 关闭 → 按钮隐藏
 *   - 开启 → 显示「✦ 问 AI」，点击后由 AI 扩展打开侧栏面板
 */
const aiBtn = document.getElementById("aiBtn");
const AI_EXT_ID = "lianyue-ai@lianyue.local";
const hasExtApi =
  typeof browser !== "undefined" && browser && browser.runtime && browser.runtime.sendMessage;

if (aiBtn && hasExtApi) {
  const setAiVisible = (on) => { aiBtn.hidden = !on; };
  const syncAiBtn = () => {
    try {
      Promise.resolve(browser.runtime.sendMessage(AI_EXT_ID, { type: "ly-ai-status" }))
        .then((res) => setAiVisible(!!(res && res.ok && res.enabled)))
        .catch(() => setAiVisible(false));
    } catch (e) { setAiVisible(false); }
  };
  syncAiBtn();
  // AI 开关在 AI 扩展的设置页里改；回到新标签页时再问一次状态
  window.addEventListener("focus", syncAiBtn);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) syncAiBtn();
  });
  let aiLastClickAt = 0;
  aiBtn.addEventListener("click", async () => {
    const now = Date.now();
    if (now - aiLastClickAt < 800) return;
    aiLastClickAt = now;
    try {
      const res = await browser.runtime.sendMessage(AI_EXT_ID, { type: "ly-ai-open", action: "open" });
      if (res && res.ok === false) setAiVisible(false);
    } catch (e) {
      setAiVisible(false);
    }
  });
}

/* ---------------- 初始化搜索引擎切换 ---------------- */
buildPresetRow();
updatePlaceholder();
refreshEngines();
window.addEventListener("focus", refreshEngines);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshEngines();
});
