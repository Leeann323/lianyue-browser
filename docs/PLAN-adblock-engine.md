# 自研广告拦截器 — 技术思路（评估稿，未实施）

日期：2026-12-19　前置：`PLAN-detach-waterfox.md` 路线丙（官方 ESR 二进制，免编译）
目的：用**自己的匹配引擎**替换编译在 `xul.dll` 里的 `nsIWaterfoxBlockerEngine`（Rust `adblock` crate），其余全部保留。

---

## 0. 关键判断：要重写的只有「网络匹配」，不是整个功能

拆开现有实现（已核实）：

| 层 | 现有实现 | 规模 | 换基座后 |
|---|---|---|---|
| 网络请求匹配 | C++ 组件 `@waterfox.com/waterfox-blocker-content-policy;1` + Rust `adblock` crate（在 xul.dll/sandbox 里） | 无法复用 | **← 唯一需要重写的部分** |
| 元素隐藏（cosmetic） | `WaterfoxBlockerChild.sys.mjs` **纯 JS**：选择器注入、程序化规则（:has-text 等）、generic-hide 观察器、脚本片段早注入、MutationObserver | 1,556 行 | **基本可直接移植**（MPL 头保留） |
| 面板/徽章/拦截页 UI | `WaterfoxBlockerPanel.sys.mjs` + `blockedPage.xhtml/js` + CSS + FTL 文案 | ~40 KB | 可直接移植 |
| 清单数据 | 22 个清单 / 8.4 MB / 206,620 条规则 | — | 直接复用 |
| 设置页（清单勾选、自定义规则） | 3 个 dialog（xhtml/js/css）+ `waterfoxAdBlocking.mjs` | — | 移植即可 |

所以工程量 ≈ **一个「清单编译器 + 网络匹配器 + 接线层」**，不是从零造一个 uBO。

**清单真实构成（本次统计）**

| 类型 | 条数 | 备注 |
|---|---|---|
| 网络规则合计 | **135,758** | 其中例外 `@@` **5,357**、正则 **36**（极少，成本可忽略） |
| 元素隐藏规则 | **72,048** | 光 `easylist-cookie` 就 26,104 条 |
| 全部规则 | 206,620 | 8.4 MB 纯文本 |
| 高频 `$` 选项 | third-party 6,820 / domain 4,977 / script 4,575 / doc 3,245 / popup 3,134 / removeparam 2,708 / image 1,680 / redirect 891 | 决定 v1 必须支持哪些语义 |

> 结论：135k 网络规则远超浏览器 `declarativeNetRequest` 的静态规则上限量级，**必须自带匹配器**；但正则只有 36 条，说明**可以不依赖正则引擎**，用「锚点 token 索引 + 子串查找」就能覆盖。

---

## 1. 三个可用的注入点（按「性能/可靠性」排序，都要先做半日 spike）

| 方案 | 机制 | 每请求开销 | 可靠性 | 说明 |
|---|---|---|---|---|
| **A. 特权 JS 注册 `nsIContentPolicy`** | 在内容进程 `shouldLoad` 里返回 REJECT | **零 IPC**，最接近原生 | ❓ 老 API，需验证 ESR 上 JS 组件还能否注册进 `content-policy` 类目 | 能用就是最优解；用不了就否掉 |
| **B. `nsIURIClassifier.registerCallback`** | 借用 SafeBrowsing 频道分类器，回调里 cancel channel | 低（原生侧调度） | ❓ 需验证 JS 回调是否仍开放、能否 cancel | Waterfox 自身也引用了 `nsIURIClassifier`，路线同源 |
| **C. WebExtension `webRequest.onBeforeRequest`（blocking）** | 扩展父进程匹配后 block/redirect | 每请求一次跨进程往返（~0.5–1 ms） | ✅ uBO 已验证可行，ESR 上 blocking webRequest 仍支持 | **兜底方案，v1 就用它** |

推荐策略：**v1 用 C 保证能跑起来**，同时并行 spike A/B；A 或 B 通了就在 v2 换成它，性能直接上一个台阶。注意 A/B 走「内置特权 JS」= 天然符合「只保留内置插件、不捆绑第三方插件」的约束。

评估结论不需要编译内核 —— 这三条都是 JS/WebExtension 层的事。

---

## 2. 引擎设计（编译期 + 运行期）

### 2.1 编译期（Python，我们已有工具链，产物随包发布）

```
22 个 .txt ──解析──> 归一化 ──分类──> 4 类结构 ──序列化──> blocker.bin（单个 ArrayBuffer）
```

分类规则：
1. **host-only**（`||ads.example.com^` 之类，占比预计 55–65%）→ 排序哈希表 `uint32[]` + 标志位，O(1) 查。
2. **pattern**（含路径/通配）→ 锚点 token 索引：每条取 1 个「稀有 token」（最长且不在停用词表的字母数字串），`token→ruleId[]`；
3. **regex**（仅 36 条）→ 单独数组，预编译 `RegExp`；
4. **cosmetic**（72k）→ 通用选择器集合 + 按域名分组的专用选择器；程序化规则（`:has-text` 等）单独存成 JSON 片段（现有 child 已能消费这种结构）。

产物格式（读进来就直接用，零解析）：
```
magic "LYBLK1" | version | counts[5] |
hostTable:   uint32 hash[] (sorted) ‖ uint16 flags[]
tokenTable:  uint32 hash[] (sorted) ‖ uint32 off, uint16 cnt ‖ ruleIdx[]
rules:       struct{ patternOff, patternLen, optionsMask, domainOff, domainLen, action }
stringPool:  UTF-8 拼接
cosmetic:    genericCss 段 ‖ 每站点 hash→[off,len]
```
预计编译后体积 4–6 MB（jar 里还会再压缩），加载 = `fetch(chrome://.../blocker.bin)` → `arrayBuffer()`，无 JSON 解析、无 GC 抖动。

### 2.2 运行期（每请求流水线）

```
URL 小写化/去 fragment → 取 host
  ① host 表查 3 层后缀（ads.x.com → x.com → com）→ 命中即出结论（含例外）
  ② 未命中 → 取 2–3 个 token 查桶 → 候选规则（通常 < 20 条）
  ③ 逐条子串比对 + options 判定（third-party / 类型 / domain 限定 / ~例外）
  ④ 例外规则（`@@`）优先于阻断，命中即放行并记忆
  ⑤ 结果写入 LRU 缓存（key: host+path 前缀+type+1p/3p）
```
- 第三方判定：从 channel 的 `loadingPrincipal`/`triggeringPrincipal` 与文档 origin 比较，按 eTLD+1。
- `$redirect` / `$removeparam`（3,599 条）：v2 再做，走 webRequest 的 redirect / 重写 URL。
- 目标性能：host 命中 ≤ 5 µs；未命中全流程 ≤ 150 µs；缓存命中 ≤ 10 µs。单页 100 请求合计 < 5 ms（不含 IPC）。

### 2.3 元素隐藏（复用现有 JS）

直接移植 `WaterfoxBlockerChild.sys.mjs` 的思路：父进程算好「本站选择器集合」→ 通过消息推给子进程 → 子进程 `insertRule` 注入 + generic-hide 的 MutationObserver 增量处理。这部分**逻辑已经存在，属于搬代码不是写代码**。

---

## 3. 分阶段落地与验收

| 阶段 | 内容 | 工期 | 验收 |
|---|---|---|---|
| **v0 骨架** | 清单解析器 + host 表 + `webRequest` 阻断（不区分类型/第三方） | 8–10 人日 | 20 个广告站肉眼可见拦截生效；每请求 < 300 µs |
| **v1 可用** | 全 4 类规则 + options（third-party/类型/domain/例外）+ LRU 缓存 + 面板/徽章接线 | 18–24 人日 | 对拍召回 ≥ 99%、误杀 0；LCP 退化 ≤ 3% |
| **v2 对齐** | 元素隐藏全量 + 程序化规则 + 脚本片段 + redirect/removeparam + 拦截页 | 15–20 人日 | 与现包并排对比，20 个站点广告元素数差 ≤ 2% |
| **v3 提速** | A/B 注入点替换（去 IPC）+ 自定义规则 UI + 每站点开关 | 8–12 人日 | 每请求 < 60 µs，页面加载差异 ≤ 1% |

合计 **49–66 人日**，比上一轮估的 30–60 略高（因为把 cosmetic 与 UI 接线算进去了）。

---

## 4. 「怎么证明跟原来一样」——对拍方法

1. **正样本自动生成**：对 135k 条网络规则反向造 URL（按 pattern 填占位符），要求新引擎命中 ≥ 99.5%（剩余差异逐条人工判定是否规则本身已废弃）。
2. **负样本**：采集 10,000 个正常站点子资源 URL（从浏览记录/公开 Top 站抓首屏资源），误杀必须为 0。
3. **真实站点 A/B**：20 个广告密集站，指标 = 广告元素数（DOM 计数）、第三方请求数、LCP、控制台报错数。
4. **回归基线**：现在这个包还能跑，先录一份「旧引擎决策日志」当黄金数据（趁没换基座，这是最后的机会窗口）。

---

## 5. 必须先验证的 5 个技术风险（每个半日～1 日）

| # | 风险 | 验证方式 | 若失败 |
|---|---|---|---|
| R1 | JS 能否注册 `nsIContentPolicy` / `uriClassifier` 回调 | 在现包 `AutoConfig` 里注册，看 debug 日志是否有 `shouldLoad` 回调 | 退回 webRequest（方案 C） |
| R2 | 目标 ESR 上 blocking `webRequest` 是否仍允许 | 装一个最小扩展发一个 block 请求 | 只能走 DNR（功能缩水） |
| R3 | 135k 规则 JS 匹配的真实耗时 | 写 200 行 benchmark，跑真清单 | 上 token 索引 / 缩表 / 换 A/B |
| R4 | 内存占用（常驻 + 每进程） | 测 `about:memory` | 规则分片懒加载 |
| R5 | 清单许可 | EasyList = CC BY-SA 3.0；uBO 清单 = **GPLv3**；AdGuard = GPLv3 | 默认只内置 CC 许可清单，GPL 清单改为「用户可选订阅」 |

> R5 需要你拍板：现在的水雾包已经在分发 GPLv3 清单，自研产品要不要继续这么干。最省事的合规做法是**只捆绑 EasyList + EasyPrivacy + Peter Lowe（CC 系），uBO 系列作为可下载订阅**。

---

## 6. 建议的启动顺序

1. **先做 R1/R3 两个 spike（1.5 天）**——它们决定「架构能不能省掉 IPC」和「JS 够不够快」，其余都建立在结论上。
2. 若 R1 通过 → 直接按 A 方案写引擎，v1 就能零 IPC；若不通 → 用 C 方案，靠 DNR 快筛补偿。
3. 无论走哪条，都**先用现包录一份决策日志**当对拍基线（这一步拖久了就没机会了）。
