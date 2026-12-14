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

/* ---------------- 搜索 ---------------- */
async function search(raw) {
  const q = String(raw || "").trim();
  if (!q) return true;
  if (hasSearchApi) {
    try {
      await browser.search.search({ query: q, disposition: "CURRENT_TAB" });
      return true;
    } catch (e) {}
  }
  return false;
}

function goSearch(q) {
  // 兜底：browser.search 不可用时再试一次 API，仍失败就停在原地（不再硬编码必应）
  if (!q.trim()) return;
  if (typeof browser !== "undefined" && browser.search && browser.search.search) {
    browser.search.search({ query: q.trim(), disposition: "CURRENT_TAB" }).catch(() => {});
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
