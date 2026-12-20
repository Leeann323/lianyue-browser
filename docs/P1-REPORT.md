# P1 裸移植报告：官方 Firefox ESR 153.9.0

日期：2026-12-19　结论：**通过（决策点放行）** —— 官方 ESR 上莲阅的外壳、策略、两个扩展、错误页莲花全部可用。

产物：`.cache\p1\LianYue-esr153.zip` 139,360,320 字节（81 文件 / 15 目录）
sha256：`A7741DBEB85C9672BCC5DFB1C30CDD6E713805739A437ED2D3EE7EB33C903B69`

---

## 1. 怎么拿到内核

官方 153.9.0esr 的 win64 目录**只有 .exe/.msi，没有 zip**（zip 渠道已停）。
所以走：下载 `Firefox Setup 153.9.0esr.exe`（86 MB）→ 7-Zip 解 NSIS 自解压（`7zS.sfx`）→ 得到 `core/`。
内核版本 153.9.0 / BuildID 20261202012535 / 源码 `hg.mozilla.org/releases/mozilla-esr153`。

---

## 2. 最大的技术坑：ESR 的 omni.ja 是「优化布局」

| | Waterfox 的 omni.ja | 官方 ESR 的 omni.ja |
|---|---|---|
| 布局 | 标准 zip（中央目录在尾部） | **4 字节前缀 + 中央目录在文件头** |
| Python `zipfile` | 可读 | `BadZipFile: Bad magic number for central directory` |
| .NET `ZipFile`（现有 PS1 用的） | 可用 | 同样失败 |

→ 新增 `scripts/omni_tool.py`（纯 Python，两种布局都能读写）：

```
python scripts/omni_tool.py list    <jar>          # 列条目（自动识别布局）
python scripts/omni_tool.py has     <jar> <entry>…
python scripts/omni_tool.py apply   <jar> <map.json> --skip-missing
python scripts/omni_tool.py normalize <jar>        # 转成标准 zip
```

**这是换内核路线上必须换掉的工具**：原来的 `apply-omni-overrides.ps1`（.NET ZipFile）在官方 ESR 上根本跑不了。
（该 PS1 已顺手加了 `-Include / -SkipMissing / -SkipCssAppends` 三个参数，仍可继续用于 Waterfox 包。）

---

## 3. 26 处 omni 覆盖的落点结果

| jar | 命中 | 说明 |
|---|---|---|
| `browser/omni.ja` | **10 / 21** | 11 处 miss 全部属于 Waterfox 自有命名空间（`waterfox/`、`lepton/`、`appearance.ftl`） |
| `omni.ja`（root） | **5 / 5** | 错误页插画、私有窗口指示图、语言表全部命中 |

ESR 的错误页只用 3 张 toolkit 插画：`security-error.svg`、`no-connection.svg`、`error-malformed-url.svg`，
路径与我们的莲花完全一致 → **错误页莲花零改动生效**（Waterfox 那 7 张 lepton 图在 ESR 上不存在也不需要）。

### 但有一个必须警惕的「假命中」

`preferences.xhtml`、`preferences.js`、`preferences.ftl`、`appearance.mjs` 这些文件在 ESR 上**路径完全一样**，
可我们 `overrides/omni/` 里放的是 **Waterfox 版**（引用了 `waterfox/` 面板与 lepton）。
如果照旧覆盖 → ESR 的设置页会被换成 Waterfox 的壳 → 直接坏。

**结论：设置页不能只换路径，必须在 P3 重写一版「Firefox 原生结构 + 我们的补丁」。**
这是 P1 最重要的发现，避免了后面埋雷。

---

## 4. 实测：能跑起来

用官方 ESR 内核 + 我们的品牌/策略/扩展，实际启动结果：

| 检查项 | 结果 |
|---|---|
| 启动 | ✅ 正常，`browserVersion 153.9.0`，UA `…rv:153.0 Gecko/20100101 Firefox/153.0` |
| AutoConfig | ✅ 生效（profile 里出现 `lianyue.version = "1.0beta"`） |
| 两个扩展 | ✅ 均被 ESR 接受并加载（未签名 sideload 通过，签名检查已被 lianyue.cfg 关掉） |
| 新标签页 | ✅ 标题「新标签页」，8 个入口（莲渡文汇 / Google / Bing / GitHub / 知乎 / B站 / 学术 / 维基），搜索框存在，背景 `rgb(238,243,245)` |
| 语言 | ✅ zh-CN |
| 产物体积 | 139.4 MB（现包 140.4 MB，基本同级） |

---

## 5. 两个必须写进流程的坑（都已在 P1 踩到并解决）

1. **AutoConfig 钩子要自己带**：ESR 包里没有 `defaults/pref/lianyue-autoconfig.js`，
   没有它 `lianyue.cfg` 不会被执行。已把该文件放进仓库，并加入 `rebuild-portable.py` 的 `policy` 步。
2. **扩展 UUID 是按 profile 生成的**：实测这个 profile 里的 UUID 是 `15bdf6b7-…`，
   而 policies 里的主页写死 `moz-extension://8a015735-…/newtab.html`。
   两者对不上 → 主页打不开（第一次就撞上了）。
   → **出厂 profile 必须把 `extensions.webextensions.uuids` 钉进 prefs.js**，这一点要在 P4 做成自动检查。

---

## 6. P1 交付物

| 文件 | 说明 |
|---|---|
| `scripts/omni_tool.py` | 新：omni.ja 读写（兼容两种布局） |
| `scripts/rebuild-portable.py` | 改：`policy` 步带上 AutoConfig 钩子 |
| `scripts/apply-omni-overrides.ps1` | 改：加 `-Include / -SkipMissing / -SkipCssAppends` |
| `defaults/pref/lianyue-autoconfig.js` | 新：AutoConfig 钩子（随包必需） |
| `.cache/p1/LianYue-esr153/` | 可运行的裸移植版本（ESR 153.9.0） |

---

## 7. 下一步

- **P2 拦截器（19 人日）**：先 M0 探针（装 `@ghostery/adblocker`、用 22 个清单编译、量体积/耗时/内存）。
- **P3 功能层**：把「设置页重写」列为第一项（因为 P1 已证明它是硬骨头），再做外观与竖标签。
