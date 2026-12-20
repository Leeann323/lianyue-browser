# P2 报告：自研拦截器（搬运 Ghostery 引擎）

日期：2026-12-19 ｜ 阶段：P2（M0–M3 完成，M4 部分完成）
产物：`build/xpi|lianyue-adblock@lianyue.local.xpi`（4.38 MB，MV2）＋ `build/engine.bin`（9.04 MB）＋ `build/tracker-domains.txt`（996 KB）

---

## 0. 结论先说

| 项 | 结果 |
|---|---|
| 引擎搬运 | ✅ `@ghostery/adblocker` v2.20.3（MPL-2.0）编译进 MV2 扩展，无需改内核 |
| 网络拦截 | ✅ 端到端跑通：真实站点上 3 个站点分别拦到 36 / 50 / 16 个请求 |
| 主文档拦截 | ✅ 命中后跳 `blocked.html?url=&rule=`，页面显示被拦 URL 与命中规则，「仍然加载」一次性放行 |
| 三分类 | ✅ 广告 / 追踪 / 弹窗分开计数（追踪用 48,359 条域名后缀索引，弹窗看 `$popup`） |
| 站点放行 | ✅ 暂停后命中 +0，恢复后 +15 |
| 自定义规则 | ✅ 运行时 `FiltersEngine.parse()` 编译，保存即生效、清空即失效 |
| 元素隐藏（cosmetic） | ✅ 每页注入 21 KB CSS；⚠️ 通用规则只有 708 条（引擎「安全子集」），覆盖面偏窄 |
| 性能 | 匹配 23.6–31.2 µs/请求、反序列化 15–36 ms、加载后 +10 MB 内存 —— 全部在预算内 1/5 以下 |
| 出厂可用性 | ✅ 三件事都补齐了：policies 白名单、profile 带 XPI、**UUID 钉死**（新标签页不再白屏） |

一句话：**拦截骨架完全能用，剩下的是「覆盖率调优 + 出厂打包」，不是技术风险。**

---

## 1. 架构

```
lianyue/lists/*.txt (22 个清单, 8.4 MB)
        │  scripts/build-engine.mjs  (esbuild 之外的一次性编译, 904 ms)
        ├──► build/engine.bin           9.04 MB  引擎序列化（网络 + cosmetic 索引）
        ├──► build/tracker-domains.txt  996 KB   48,359 条追踪器域名（三分类用）
        └──► build/engine-meta.json              清单表/规则数/掩码（设置页展示）

extension/adblock/  ── scripts/build-adblock-ext.mjs (esbuild --format=iife, 267 kB) ──► build/xpi/*.xpi
  manifest.json      MV2, webRequestBlocking, <all_urls>
  background.mjs     引擎加载 / 匹配 / 计数 / 分类 / 徽章 / 消息接口
  cosmetic.js        document_start 内容脚本：要 CSS → 插 <style>
  popup.html/js      本页拦截数 + 三分类 + 在本站暂停
  blocked.html/js    拦截落地页 + 仍然加载
  options.html/js    内置清单表 + 自定义规则 + 放行站点管理
  debug.html/js      自检页（探针 + 计数器 + 最近 50 条命中）
```

数据流：`webRequest.onBeforeRequest(blocking)` → `Request.fromRawDetails()` → `engine.match()` → 命中则 `{cancel:true}`（主文档改 `{redirectUrl}`）。cosmetic 走另一条：内容脚本 → `runtime.sendMessage` → `engine.getCosmeticsFilters()` → 回 CSS。

---

## 2. M0 基准（已复核，未变）

| 指标 | 数值 | 预算 | 余量 |
|---|---|---|---|
| 编译清单 | 904–935 ms | 构建期，不计 | — |
| engine.bin | 9.04 MB（gzip 4.08 MB） | — | 随包 |
| 反序列化 | 15–36 ms | 2 s | 55× |
| 单请求匹配 | 23.6 µs（无关 31.2 µs） | 150 µs | 6× |
| 加载后内存 | 47→57 MB（+10 MB） | +60 MB | 6× |
| cosmetic | 0.089 ms/站点，平均 21 KB CSS | — | — |
| 3,000 域名规则生效率 | 61.6% | — | 与 Ghostery 官方一致 |

---

## 3. M1：端到端拦截（三处验证）

1. **子资源** —— 自检页自己发三个 fetch：

   | 探针 | 结果 | 命中规则 |
   |---|---|---|
   | `securepubads.g.doubleclick.net/tag/js/gpt.js` | 被拦 | `||doubleclick.net^$xhr,redirect=noop.txt` |
   | `www.googletagmanager.com/gtag/js` | 被拦 | `||googletagmanager.com^/gtag/js$script,xhr,...` |
   | `cdn.jsdelivr.net/npm/left-pad`（对照） | 200 正常 | — |

   计数：`seen=3 / matched=2`。

2. **主文档** —— `browsingContext.navigate` 到 `https://doubleclick.net/`，上下文 URL 直接变成
   `moz-extension://56ed00e0-…/blocked.html?url=https%3A%2F%2Fdoubleclick.net%2F&rule=%7C%7Cdoubleclick.net%5E`，
   页面标题「莲阅拦截」，被拦 URL 与规则 `||doubleclick.net^` 都正确显示。

3. **放行** —— 拦截页「仍然加载」走一次性 `bypassOnce` 集合，不会自锁成死循环。

> 卡了两轮的真正原因是 **policies.json 把扩展挡在门外**（见 §7.1），不是 webRequest 不工作。

---

## 4. M2：三分类 / 放行 / 自定义规则 / 设置页

真实站点实测（首屏 6–8 秒内）：

| 站点 | 请求数 | 命中 | 分类分布 |
|---|---|---|---|
| www.sina.com.cn | +230 | **+36** | ads 15 / trackers 24 |
| www.sohu.com | +130 | **+50** | ads 4 / trackers 46 |
| www.163.com | +131 | **+16** | ads 5 / trackers 45 |

- **暂停**：`www.163.com` 放行后再开一次 → 命中增量 **+0**；恢复 → **+15**。
- **放行的语义修正**：原来按「请求主机名」判断，导致暂停本站只放行本站自己的请求，第三方广告照样拦。
  现改为按「该标签页当前站点」判断（`tabHost`，主文档请求时更新），符合用户直觉。
- **自定义规则**：自检页写入 `||lianyue-probe.invalid^` → 该请求立刻被拦（日志标 `自定义`）→ 还原为空。
- **设置页**：22 行清单表（类别/规则数/大小）、汇总「22 个清单 / 206,620 条规则 / 引擎 899」、自定义规则框、放行站点列表全部渲染正常。

三分类实现：`$popup` 选项 → 弹窗；请求主机命中 `tracker-domains.txt`（EasyPrivacy / AdGuard Tracking / uBO Privacy 里的纯域名规则，48,359 条，后缀匹配 3–4 次哈希查找）→ 追踪；其余 → 广告。

---

## 5. M3：元素隐藏（cosmetic）

- `cosmetic.js` 在 `document_start`（含子框架）向后台要 CSS，`<style data-lianyue="cosmetic">` 注入。
- 4 个站点实测：每页 1 个 style 标签、**21,348 字符**、708 个选择器，后台计数 `cosmetic calls/sites = 18/18`。
- 动态插入测试：往页面塞 13 个典型广告 class，命中 `#div-gpt-ad-*` 这类属性选择器 1/13。
  → **机制正确、覆盖率偏窄**：引擎的「基础样式表」只收不带 un-hide 冲突的通用规则（Ghostery 的保守设计），
  而我们清单里有 29,217 条通用 cosmetic 规则，只被采用 708 条。

**改进路线（M3.1，估 2–3 人日，可选）**：构建期自己抽一份「通用 CSS 层」（约 300–700 KB），只在顶层框架注入，
再用 `#@#` 例外规则做站点级回退。风险：过宽的 `[class*="ad"]` 类规则会打坏站点，需要白名单兜底。

> 注：引擎拒绝为 `127.0.0.1` / `localhost` 返回任何 cosmetic（域名合法性检查），所以本地测试页这条路不通，改用真实站点 + 动态插入元素验证。

---

## 6. M4：性能对拍（初测，噪声大）

同 4 个站点，装/不装扩展各跑一遍（单次取样，网络抖动明显）：

| 站点 | 装（wall / 资源） | 不装（wall / 资源） |
|---|---|---|
| sina | 4046 ms / 239 | 1708 ms / 244 |
| sohu | 589 ms / 88 | 17956 ms / 153 |
| 163 | 957 ms / 103 | 1182 ms / 199 |
| zhihu | 3473 ms / 103 | 1973 ms / 102 |

结论：方向不一致（sohu/163 变快，sina/zhihu 变慢），**单次取样不足以下结论**。
正式 M4 需要：每项 5 次取样取中位数、固定缓存状态（每次清空）、用 LCP 而非 wall time
（当前环境 `performance.getEntriesByType('largest-contentful-paint')` 拿不到，需 `PerformanceObserver(buffered:true)` 且注入时机更早）。
资源数上 sina 239→244、163 103→199，说明拦截确实减少了第三方请求。

**M4 待办**：20 个广告站 × 5 次取样，对比「Waterfox 原版拦截器」的拦截量（需从 Waterfox 侧读计数，成本高，建议改为与 uBO 静态清单理论值对拍）。

---

## 7. 踩到并修掉的问题

### 7.1 policies.json 的 `*: blocked` 会把自家扩展挡死（最重要）
`ExtensionSettings` 里 `"*": {"installation_mode": "blocked"}`，只放行了 `lianyue@` 与 `lianyue-ai@`。
新扩展丢进 `profile/extensions` 后 **完全不被加载**（`extensions.json` 里没有、`prefs.js` 里没有 UUID），
表现为「webRequest 一次都没触发、seen=0」，极易误判成引擎问题。
→ `distribution/policies.json` 已加 `lianyue-adblock@lianyue.local: allowed`；`check-upgrade.py` 新增该检查（缺失直接 FAIL）。

### 7.2 无签名扩展能装，是因为 policies 锁了 `xpinstall.signatures.required=false`
所以出厂必须保持这条 pref，否则三个 XPI 全部失效。

### 7.3 `browser.runtime.id` 在扩展页面里返回的是 **扩展 ID**，不是 UUID
自检页显示 `extension uuid: lianyue-adblock@lianyue.local`；真正的 `moz-extension://<uuid>/` 要从 `prefs.js` 的
`extensions.webextensions.uuids` 里取（本例 `56ed00e0-29fc-49bf-9bf6-573f1012e067`）。

### 7.4 MV2 扩展页面之间可以直接 `tabs.create` 互开，省掉 BiDi 无法 navigate 到 `moz-extension://` 的限制
调试通道最终方案：**dev 构建时 `--define:__M1_DEV__=true`，background 启动后自己开 `debug.html`**，
BiDi 只负责读文本。比「命令行传 URL」稳得多（后者在本环境根本没打开）。

### 7.5 引擎对 `redirect=` 规则返回 `res.redirect`，当前一律按 `cancel` 处理
影响：`redirect=noop.txt` 这类规则从「替换成空文件」退化成「直接拦掉」。视觉上更干净，但有站点依赖占位资源尺寸，
后续可选实现（需要 Ghostery 的 resources 包，约 +200 KB）。

### 7.6 `engine.getBaseRules` 只有 708 条选择器
见 §5，属引擎设计取舍，非 bug。

### 7.7 新增扩展必须同时改三处，否则「装上了但没反应」
1. `distribution/policies.json` 的 `ExtensionSettings` 加 `allowed`（否则 `*: blocked` 直接挡死，见 §7.1）；
2. `build/xpi/` 里放 XPI（`rebuild-portable.py` 的 profile 步会把整个目录拷进包）；
3. 扩展 UUID —— 现在由 `rebuild-portable.py` 用 `uuid5("lianyue:" + 扩展ID)` 推导后写进 `profile/user.js`，
   并在 `policies.json` 的主页地址里使用同一个值（`lianyue@lianyue.local` → `4d8de53f-0d9b-5634-bbfc-79336c7bca69`）。
   `check-upgrade.py` 现在会验这三点（`adblock` / `uuid_pinning` 两组检查）。

---

## 8. 文件清单（新增/改动）

| 文件 | 说明 |
|---|---|
| `scripts/build-engine.mjs` | 新增。清单 → engine.bin / tracker-domains.txt / engine-meta.json，带抽样自检 |
| `lists/manifest.json` + `lists/*.txt` | 新增。22 个清单的元数据（名称/类别/许可/来源）+ 数据本体 |
| `scripts/build-adblock-ext.mjs` | 改。加 `LY_M1_DEV=1` dev 构建（自动开自检页，输出到 `build/xpi-dev/`）、拷 `tracker-domains.txt`/`engine-meta.json`/`cosmetic.js`/`options.*` |
| `extension/adblock/src/background.mjs` | 重写。三分类 + 自定义规则引擎 + cosmetic 接口 + 放行语义修正 + 自检通道 |
| `extension/adblock/src/cosmetic.js` | 新增。document_start CSS 注入 |
| `extension/adblock/src/options.html/js` | 新增。清单管理器 + 自定义规则 + 放行站点 |
| `extension/adblock/src/debug.html/js` | 新增/改。探针自检（含自定义规则往返） |
| `extension/adblock/manifest.json` | 改。v0.2.0，加 content_scripts（document_start，all_frames）+ options_ui |
| `distribution/policies.json` | 改。放行 `lianyue-adblock@lianyue.local` |
| `scripts/check-upgrade.py` | 改。新增 `check_adblock()`（XPI 是否随包 / MV2 / engine.bin / 策略放行）与 `check_uuid_pinning()`（user.js ↔ policies 主页 UUID 一致性） |
| `scripts/rebuild-portable.py` | 改。profile 步新增 `pin_uuids()`：按扩展 ID 推导稳定 UUID 写 `profile/user.js`；build-info 主页地址同步 |
| `.cache/m1-selftest.py`, `m1-mainframe.py`, `m2-verify.py`, `m3-cosmetic.py`, `m3-hide-inject.py`, `m4-perf.py` | 新增。各阶段 BiDi 验证脚本 |

---

## 9. 复现步骤

```powershell
# 1) 编译引擎（清单改了才需要重跑，约 1 分钟）
node lianyue\scripts\build-engine.mjs

# 2) 打扩展（出厂版）
node lianyue\scripts\build-adblock-ext.mjs
#    → lianyue\build\xpi\lianyue-adblock@lianyue.local.xpi

# 3) 打 dev 版（会自动弹自检页）
$env:LY_M1_DEV='1'; node lianyue\scripts\build-adblock-ext.mjs
#    → lianyue\build\xpi-dev\lianyue-adblock@lianyue.local.xpi

# 4) 验证（会自动杀进程/启浏览器/读页面，跑完要再看结果）
python lianyue\.cache\m2-verify.py
python lianyue\.cache\m3-hide-inject.py

# 5) 包体检
python lianyue\scripts\check-upgrade.py --package lianyue\.cache\p1\LianYue-esr153
```

出厂打包时 `rebuild-portable.py` 的 profile 步会把 `build/xpi/*.xpi` 全拷进 profile —— 只要 XPI 放在那儿就自动随包。
注意 `build/xpi/` 要凑齐三个 XPI（新标签页 `lianyue@`、AI `lianyue-ai@`、拦截 `lianyue-adblock@`）；少哪个包就缺哪个。

---

## 10. 下一步（P2 收尾 / P3 前必须做的）

1. ~~**出厂 profile 钉 UUID**~~ ✅ **已完成**（见 §7.7）：`rebuild-portable.py` 的 profile 步会按
   `uuid5("lianyue:" + 扩展ID)` 生成 `profile/user.js`，`policies.json` 主页同步改成 `4d8de53f-…`。
   实测：启动后标签页 URL 就是 `moz-extension://4d8de53f-…/newtab.html`，标题「新标签页」，29 个入口正常。
   以后加新扩展只需重建包，UUID 自动推导，不需要手改任何常量。
2. **M3.1 通用 CSS 层**（可选，2–3 人日）。
3. **M4 正式对拍**：20 站 × 5 次、固定缓存、LCP 用 `PerformanceObserver(buffered)`。
4. **清单更新策略**：`lists/*.txt` 现在是快照，需要在季度 Runbook 里加一步「拉新清单 → build-engine → 重新打 XPI」。
5. **许可合规**：随包放 `LICENSE-ghostery-adblocker`（MPL-2.0）+ 源码位置说明；uBO 系清单标「GPL-3.0 可选订阅」，
   内置只保留 CC 系（当前 EasyList/EasyPrivacy 是 CC BY-SA 3.0 / GPL-3.0 双许可，可直接内置）。
