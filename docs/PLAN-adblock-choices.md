# 现有拦截器水平评估 + 可搬运的引擎清单

日期：2026-12-19　结论：**现在这个「挺好使」——它就是 Brave Shields 那套引擎 + uBO 级别的清单**；
但缺 uBO 的几项高级能力。若要换基座，有 2 个 MPL-2.0 的引擎可以直接搬，能省掉大半自研工作量。

---

## 1. 现有拦截器到底是什么水平

| 维度 | 实况 | 评价 |
|---|---|---|
| 匹配引擎 | Brave 的 `adblock-rust`（`adblock` crate，编译进 xul.dll，3024★，2026-12-19 仍在更新） | 一线水平，快且省内存 |
| 清单 | 22 个：EasyList / EasyPrivacy / EasyList Cookie / uBO filters（含 2020–2026 年度）/ uBO unbreak / AdGuard Tracking / Peter Lowe / 资源滥用 / 短链 | ≈ uBO 默认订阅水平 |
| 规则量 | 206,620 条（网络 135,758，cosmetic 72,048，正则仅 36） | 够用 |
| UI 完整度 | 每站点暂停/白名单、按域名计数、广告/追踪/弹窗分类明细、徽章、节省流量统计、清单管理器（分类+搜索+刷新时间）、自定义清单 URL、**「我的过滤规则」（uBO 语法、导入导出）**、拦截页显示命中规则、「仍然加载」、合作伙伴放行 | 接近 Brave Shields，明显强于多数轻量拦截器 |
| 脚本片段 | 支持（scriptlet 相关 25 处引用） | 有 |
| 程序化隐藏 | 支持 `:has-text` / XPath / `replace=` / `important` | 有 |

**短板（对比 uBO）**
1. 没有**元素选择器/吸管**（点一下就藏某元素）；
2. 没有**请求日志/动态过滤**（uBO 的「动态过滤」面板）；
3. 没有**严格屏蔽**（uBO 的 strict blocking，"我就要拦，页面坏就坏"）；
4. 部分 uBO 高级选项疑似不支持：`$removeparam`、`$csp`、`$permissions`、`$header`、`$method`、`$denyallow`、`badfilter`（JS 层源码里没看到解析痕迹，需实测确认）；
5. 反反广告（anti-adblock 绕过）基本没有；
6. 不跨设备同步规则。

一句话：**日常使用够好，接近付费产品水平；只有重度用户会觉得不如 uBO。**

---

## 2. 能搬过来的引擎（已核实许可与形态）

| 引擎 | 许可 | 语言/形态 | 现成产物 | 能力 | 搬过来的代价 |
|---|---|---|---|---|---|
| **ghostery/adblocker**（原 Cliqz/`@cliqz/adblocker`） | **MPL-2.0** | TypeScript | ✅ `adblocker-webextension`（34 个文件）、`adblocker-electron`、`adblocker-content`、`adblocker-extended-selectors` | 网络+cosmetic+脚本注入+预序列化引擎；Ghostery 生产在用 | **最低**：接线 8–12 人日 |
| **brave/adblock-rust** | **MPL-2.0** | Rust | ⚠️ `js/` 是 **neon（Node N-API）** 绑定，**没有 wasm 产物**；要自己编一次 `wasm32` | 与现包**完全相同**的引擎 | 中：Rust 工具链一次性 3–5 人日 + 接线 10 人日 |
| gorhill/uBlock | **GPL-3.0** | JS | 完整扩展 | 最强（动态过滤/日志/吸管/严格屏蔽/反反广告/脚本片段生态，70,356★） | 高：GPL 传染 + 需开源修改 + 与「不捆绑第三方插件」冲突 |
| AdguardTeam/tsurlfilter | **GPL-3.0** | TypeScript | 库 | 接近 uBO | 高：同上，生态较弱 |
| Firefox 内置 ETP（Disconnect 清单） | MPL | 内核自带 | ✅ 免费 | 只挡追踪器不挡广告 | 零成本，可作兜底层 |

> 清单数据许可：EasyList 系 = CC BY-SA 3.0；uBO 清单（uAssets）= **GPL-3.0**；AdGuard = GPL-3.0。
> 现在的水雾包在分发 GPL 清单，自研产品要不要继续需你拍板。

---

## 3. 两条最划算的路

### 路线 A（推荐）：搬 `ghostery/adblocker` 进自研内置扩展
- 它是**专为 WebExtension 设计**的库，官方就有 webextension 包 → 我们的拦截器 = 自有扩展 + 该引擎，锁定方式跟现有两个扩展一样（policies `Extensions.Locked`）。
- 自带「预序列化引擎」格式 → 我们要做的「编译期」工作它已经做了（省 5–8 人日）。
- 支持网络 + cosmetic + 脚本注入，能力不低于现包；若要补「吸管/日志」，扩展层自己写即可。
- 代价：~12–18 人日（含清单接线、面板 UI 移植、对拍）。
- 风险：仍是扩展层 → 每请求一次跨进程（与 uBO 同级别，可接受）。

### 路线 B（行为零回归）：`adblock-rust` 编成 wasm 塞进特权 JS
- 引擎与现在**同一个 crate**，规则语义 100% 一致 → 对拍几乎不用做。
- 需一次性 Rust→wasm 构建（`adblock` crate 是纯 Rust，wasm32 目标理论可行，**无官方产物，需验证**）。
- 运行在特权 JS（AutoConfig / 内置 actor）→ 无扩展指纹、无每请求 IPC。
- 代价：~15 人日 + 一次工具链搭建；风险集中在 wasm 能否在 chrome 特权 JS 里加载。

### 自研匹配器
只在前两条都被否掉时才做（49–66 人日，见 `PLAN-adblock-engine.md`）。

---

## 4. 建议

1. **短期（换基座时）**：走路线 A —— 12–18 人日拿到「不比现在差」的拦截器，还顺手补齐了自研匹配器的活。
2. **中期（想要比现在更好）**：在扩展层补 3 个 uBO 有而我们没有的：元素选择器、请求日志、`$removeparam/$csp` 支持。
3. **别碰**：直接捆绑 uBO（GPL-3.0 传染 + 违反你自己的「不捆绑第三方插件」约束）。真要它的能力，就 fork 深层改名并开源修改部分。

---

## 5. 需要你决定的两件事

1. 拦截器做成**扩展**（好搬、好维护、可锁）还是**特权内置 JS**（无指纹、更快但代码自己写）？
2. 清单要不要继续内置 GPL-3.0 的 uBO 系列？（建议：内置 CC 系，GPL 系改「可选订阅」）
