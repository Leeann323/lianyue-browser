# 搬运 Ghostery 引擎重做拦截器 —— 思路总结

日期：2026-12-19　状态：方案已实施（M0–M3 完成，实测见 `P2-REPORT.md`）
决策：不再自研匹配引擎，改用 **`@ghostery/adblocker` v2.20.3（MPL-2.0，TypeScript）**，
做成我们自己的内置扩展，替换编译在 `xul.dll` 里的 C++/Rust 引擎。

---

## 1. 一句话架构

```
构建期（Node 脚本，一次性/每次发版）
  22 个清单 txt ──@ghostery/adblocker──> ENGINE.bin（序列化引擎，含规则+cosmetic+分类标签）
                                              │
运行期（我们自己的新扩展 lianyue-adblock@lianyue.local）
  ① webRequest.onBeforeRequest（blocking）→ engine.match() → block / redirect 到拦截页
  ② 命中计数 + 分类 → 徽章 / 面板 / 设置页
  ③ 内容脚本注入 cosmetic 规则（engine.getCosmeticsFilters()）
                                              │
设置页/面板（沿用现有 XHTML+CSS+FTL 的结构，或先用扩展 popup 简化版）
```

**关键点：匹配逻辑一行不用自己写，我们只写「接线 + 界面 + 数据管道」。**

---

## 2. 为什么这条路最省

| 项 | 自研匹配器 | 搬 Ghostery |
|---|---|---|
| 匹配器 + 规则解析 | 做（20–30 人日） | 0 |
| 编译期格式/序列化 | 做（5–8 人日） | 0（自带 `serialize/deserialize`） |
| cosmetic 引擎 | 搬现有 JS（5 人日） | 0（`getCosmeticsFilters` 现成） |
| 接线 + UI + 对拍 | 20–25 人日 | **~19 人日** |
| 合计 | **49–66 人日** | **~19 人日** |

且行为上限更高：它支持 `$removeparam`、`$csp`、`$redirect`、脚本注入、扩展选择器 —— 正好补上现包的 4 个短板。

---

## 3. 组件划分

| 组件 | 内容 | 说明 |
|---|---|---|
| 新扩展 `lianyue-adblock@lianyue.local` | manifest(MV2) + background(esbuild 打成一个经典脚本) + content script + popup/options | 用 policies `Extensions.Locked` 同另两个扩展一起锁死 |
| `engine.bin` | 序列化后的引擎（22 清单） | 打进 XPI，启动反序列化 1–2 s（实测） |
| 构建脚本 `scripts/build-adblock-engine.mjs` | 拉清单 → 打分类标签 → 编译 → 序列化 → 输出 engine.bin + 元数据 | 放仓库，发版时跑一次 |
| 宿主侧接线 | policies 增加锁定项；出厂 profile 里放 XPI | 复用现有机制，零改动 |
| 面板 UI | v1：扩展 popup；v2：接回原生面板（XHTML/CSS/FTL 已在包里） | 分两步降低风险 |

---

## 4. 功能对齐表（现有 12 项行为 → 新实现）

| 现有功能 | 新做法 | 复用度 |
|---|---|---|
| 每站点拦截计数 + 徽章 | webRequest 计数 → `browserAction.setBadgeText` | 新写，简单 |
| 每站点暂停 / 白名单 | `storage.local` 存 host 集合，匹配前短路 | 新写，简单 |
| 分类明细（广告/追踪/弹窗） | 构建期给每条规则打 `category`，用命中规则的原文反查 | **需专门做**（见 §5.1） |
| 拦截页（显示 URL + 命中规则 + 仍然加载） | `onBeforeRequest` 返回 `{redirectUrl: blocked.html?...}` | 复用现有页面结构 |
| 清单管理器（分类/搜索/启停/刷新时间/上次更新） | 用构建期元数据 + 扩展 options 页 | 重写 UI，逻辑简单 |
| 自定义清单 URL | 运行时 fetch → `engine.update()` | 引擎原生支持 |
| 「我的过滤规则」（uBO 语法，导入导出） | `parseFilters()` 合并进引擎（每次改动重建内存引擎 ~200 ms） | 引擎原生支持 |
| 脚本片段注入（scriptlet） | 引擎的 `getScriptlets`/注入规则 | 引擎原生支持 |
| 程序化隐藏（`:has-text` 等） | 直接由引擎生成 CSS | 比现包更全 |
| 节省流量统计 | v1 只报条数；v2 按类型平均大小估算 | 降级，可接受 |
| 合作伙伴放行（Waterfox 的变现功能） | **不做**（本来就应该去掉） | 丢弃 |
| 升级提示/冲突检测（与第三方拦截扩展共存） | 不做（我们不允许装第三方拦截扩展） | 丢弃 |

---

## 5. 三个必须专门处理的技术点

### 5.1 广告 / 追踪 / 弹窗三分类
Ghostery 只返回「命中哪条规则」，不分类。做法：**构建期给每条规则打标签**（按清单来源）：
EasyList / EasyList Cookie / uBO annoyances → 广告；EasyPrivacy / AdGuard Tracking / uBO privacy → 追踪；规则含 `$popup` → 弹窗。
输出 `ruleText → category` 映射表，运行期用命中规则原文反查（哈希表，O(1)）。

### 5.2 拦截页要显示「命中规则」
`onBeforeRequest` 里拿到 `engine.match()` 的结果后，redirect 时把 `url` + 规则文本塞进查询串（要限长/转义），拦截页读出展示 —— 和现在行为一致。

### 5.3 cosmetic 早注入（避免闪一下）
`getCosmeticsFilters()` 在 `webNavigation.onCommitted` / content script 的 `document_start` 调用，CSS 用 `insertRule` 一次性注入；generic 规则单独一份长期样式表。现包 child 里的 generic-hide 观察器逻辑可直接借鉴。

---

## 6. 体积与性能预算

| 项 | 预算 | 说明 |
|---|---|---|
| 引擎 bundle（esbuild + minify） | 250–400 KB | ESM 包需打成 IIFE（`background.scripts` 不支持 module） |
| engine.bin（22 清单序列化） | 4–8 MB | XPI 压缩后约 3–5 MB；包体从 133.92 MB 变 ~137 MB，可忽略 |
| 启动反序列化 | ≤ 2 s（后台，不阻塞首屏） | 需实测；超标就懒加载 + 先跑内置精简引擎 |
| 每请求匹配 | ≤ 150 µs | 与 uBO 同级 |
| 每页额外耗时 | ≤ 3% LCP | 对拍验收 |

---

## 7. 里程碑（合计 ~19 人日）

| 阶段 | 内容 | 人日 | 验收 |
|---|---|---|---|
| **M0 探针** | 装包 → 用现有 22 清单编译 → 量 bin 体积/编译时间/内存/反序列化耗时 → 跑 benchmark | **2** | 数据达标才继续 |
| M1 骨架 | MV2 扩展 + engine 打包 + webRequest block + 徽章计数 | 4 | 20 个广告站看得见拦截 |
| M2 对齐 | 白名单/暂停、三分类、拦截页、清单管理器、自定义规则 | 6 | 与现包并排对比功能不缺项 |
| M3 cosmetic | 选择器注入 + 程序化规则 + 脚本片段 + 早注入 | 4 | 页面残留广告元素差 ≤ 2% |
| M4 打包验收 | policies 锁定、出厂 profile、XPI、对拍 20 站、体积/性能报告 | 3 | 全指标达标，进 CHANGELOG |

---

## 8. 风险与验证（每条都能半天内验）

| # | 风险 | 验证 | 兜底 |
|---|---|---|---|
| R1 | 20 万条规则编译内存/时间过大 | M0 直接测 | 构建期跑，运行期只反序列化；必要时拆「核心包 + 可选包」 |
| R2 | 反序列化启动慢 | M0 测 | 懒加载 + 首屏用 host-only 快表 |
| R3 | 跨进程 webRequest 开销 | M0 benchmark | 用 `types` 过滤减少事件；后续可换特权 JS |
| R4 | cosmetic 闪屏 | 肉眼 + 截图对比 | document_start 注入 |
| R5 | ESM 打包踩坑 | M1 起手就验证 | esbuild `--format=iife` |
| R6 | 许可署名不全 | 发版前 checklist | 见 §9 |

---

## 9. 许可与品牌（必须做）

- 引擎是 **MPL-2.0**：随包附 `LICENSE`（Ghostery 的），README/关于页写「过滤引擎基于 MPL-2.0 开源项目」，并给出**源码获取地址**。
- 我们只 bundle 未修改的 dist → 不需要公开我们自己的代码；**一旦改了引擎源码，改动部分必须以 MPL-2.0 公开**。
- 品牌：不出现 Ghostery / uBlock / Brave 的名称与图标；设置页统称「莲阅拦截」。
- 清单归属：EasyList 系 CC BY-SA 3.0、uBO uAssets GPL-3.0 —— 内置时保留来源声明；建议 GPL 系改为「可选订阅」以彻底避开争议。

---

## 10. 回滚与并行

- 新拦截至多是个扩展 → **出问题就禁用/删 XPI**，不影响内核与另两个扩展。
- 旧包（含 C++ 引擎）保留在本地，作为对拍黄金基线；对拍脚本输出报告存档。
- 上线策略：先做成「可选内置扩展」跑两周，确认无回归再锁定进 policies。

---

## 11. 立刻可以做的三件事（都在 M0 里）

1. `npm pack @ghostery/adblocker` → 量 dist 体积与依赖树；
2. 用现有 22 个清单跑一次编译 → 记录 bin 大小、编译耗时、峰值内存、反序列化耗时；
3. 用 1,000 条真 URL 跑匹配 benchmark → 每请求 µs、召回/误杀初测。

这三步 2 天内出数据，决定这条路线是否照原样推进。
