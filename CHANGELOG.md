# 变更记录

## v0.1beta — 过滤清单换血 · 通用第一方广告位清理 · `$redirect=` · 拦截对拍基线 · 莲阅·清改商标改色

这一版**不动内核**（仍是官方 Firefox ESR 153.9.0），只换过滤引擎那一层：清单、引擎、许可说明，外加把「拦截到底有没有用」
从口头说法变成可复跑的测量。

> **名称与版本号（本版起）**：官方 ESR 血统这条线定名 **「莲阅·清」（LianQing）**，分支 `line-0.1`，版本号从 **0.1** 起编（本版 = 0.1beta，tag `v0.1beta`）；Waterfox 血统的 1.0 线（`line-1.0`）定名 **「莲阅·源」（LianYuan）**，版本号仍为 1.0beta 系列不变。

### 商标与配色（莲阅·清 专属，与 1.0 线「莲阅·源」区分）

- **新商标「清荷」**：墨青圆角底 + 一瓣尖荷 + 两片圆叶 + 水面两道清波，青碧色系；`assets/icon/lianyue.svg` / `preview-512.png` / `lianyue.ico` / `png/*` 全套重画，`patch-brand.py` 会把 omni.ja 里 55 处品牌图、磁贴、PDF 插画、exe 图标一并换成新商标（1.0 线的五瓣尖莲不再出现）。
- **新主题「青碧」**：窗口底色 `#eef6f5`、主色 `#1b7f7a`（1.0 线是 `#f7f8fa` / `#2f8f86`）、顶部 2px 青碧细线、竖标签淡青底 + 选中左侧青碧竖条；新标签页底色 `#e7f3f1`、圆角 14px、图标换「清荷」；AI 侧栏同套青碧。
- **设置页**：「莲阅」面板改名「莲阅·清」+ 身份条「莲阅·清 · 0.1 线 · 官方 Firefox ESR 153.9.0」；强调色三选改「清碧 / 荷青 / 墨碧」（pref 名仍 `lianyue.accent.{jade,lotus,ink}`，无需迁移）。


### 过滤清单：停用 Waterfox 遗留表，引擎重编
- `lists/manifest.json` 里 `waterfox-unbreak.txt` 改为 `enabled: false`（Waterfox 时代遗留，整张表只有 **1 条规则**，
  却是唯一一张 MPL 授权、与我们自编引擎无关的表）。清单从 **22 张降到 21 张**，规则数 **206,620 → 206,619**。
- 重编引擎：`engine.bin` **9.05 MB**，sha256 `452366a682d54d70…`；`tracker-domains.txt` 996 KB / 48,359 个追踪域；
  编译 872 ms（`node scripts/build-engine.mjs`，同一份清单可复现）。
- 重打拦截扩展 XPI **4.39 MB**（含 `engine.bin` / `tracker-domains.txt` / `engine-meta.json`），
  `LICENSE-ghostery-adblocker` 由 `gen-notices.py` 重新生成（21 张表的许可与来源、12 个运行时依赖），`--check` 通过。

### 清单季度更新有了流水（不用再手工 curl）
- 新增 `scripts/fetch-lists.py`：按 `lists/manifest.json` 里的 url 抓清单，逐张报 **规则数 / 字节数 / 有没有变化**；
  `--check` 退出码 **0 最新 / 3 有新版 / 2 抓取失败**，可直接进 CI 判断。
- 只碰 `lists/*.txt`，**不替你重编引擎** —— 故意拆成两步，让「清单换了」和「引擎重编了」在操作记录里各占一行，漏哪一步一眼看得出来。
- Runbook 新增**第 8 节「过滤清单季度更新」**：四步命令（fetch → build-engine → build-adblock-ext → gen-notices）+ 重打包 + 5 条常见失败处置。

### 清单流水真跑了一次（顺手修掉一个 404）

- `python -X utf8 scripts\fetch-lists.py --check` 跑通：**21 张表全部抓到**（EasyPrivacy 与 AdGuard 各超时一次后自动重试成功），
  **退出码 3**（21 张都有新版），合计规则 206,619 → 752,844。
- 修掉一个 404：uBO 的 uAssets 把 `link-shorteners.txt` 改名成 **`ubo-link-shorteners.txt`**，
  `lists/manifest.json` 里的 `url` 跟着换（本地文件名不动）。许可表里印着这个 url，
  所以重跑了 `gen-notices.py`，并**因此重打了一次包**：字节 143,647,489 → **143,656,673**，
  sha256 `C9A16188…` → `4B2F354E…` → `2DC7E87C…` → `659DA593…` → `D5A89B2D…`（这一版重打了四次：修许可表里的 url、加 M3.1 / `$redirect`、加 P3-4b、内核改名收尾）**（`check-upgrade` 仍 29/4/0，`smoke-8` 仍 8/8）。
- 加两道护栏：抓取超时 **60 s → 150 s**（AdGuard 那张表已经 19 MB，60 s 必超时）；
  某张表新版体积 ≥1.5 倍或 ≤0.5 倍时打一行「体积异动」提示。
- **有一张表故意没更**：`adguard-tracking-protection.txt` 上游把 tracking-parameters 并进来了，
  2,820 条 → 547,528 条、187 KB → 19 MB（101 倍），其中绝大多数是 `$removeparam` 参数改写规则，
  而我们的引擎只做「拦请求」。整张吃进去只会让 `engine.bin` 胖 18 MB，所以留旧版，
  理由与「真要更怎么试」写进 `docs/RUNBOOK-QUARTERLY.md` 第 8 节。

### 通用第一方广告位清理（M3.1）

拦截扩展版本从 **v0.2.0 升到 v0.3.0**（多了通用清理、`$redirect=` 处理、设置页开关）。

清单是按域名拦第三方广告网络的，中文站有一半广告位是**第一方域名自己发**（`pgg.people.com.cn`、
`ad_300`、`adB1_big` 这种）。拦不到请求，就只能从 DOM 下手——但「class 里带 ad 就藏」会误伤正文
（`read` / `head` / `lead` 全中）。所以做成三条同时满足才藏：

1. **名字**：id/class 按分隔符切成词元后**精确命中**广告词（`ad` / `ads` / `advert` / `sponsor` / `guanggao` / `gg`），
   或 `ad{b,s,v}数字`（`adB1_big`）、`gg+短词`（`ggtl` / `ggtlsx`）这两种中文站常见写法；
2. **是空的**：`innerText` ≤ 40 字、`textContent` ≤ 200 字（前者跳过被 CSS 藏的节点，后者挡住长列表），
   且不含 `article/h1/h2/video/form/table`、链接 ≤ 8 个；
3. **装着东西**：至少有一个 `img` / `iframe` / `video` / `ins`（挡掉「类名哈希里碰巧有 gg」的布局容器，
   澎湃的 `.vscrollViewport__gGZHh` 就是这么被排除的）；只有链接没有图的「宣传条」不算（中新网那 4 条
   `.advert_red` 频道推广）。

命中后打 `data-ly-ad="1"` 并 `display:none`，分三轮扫描（DCL 后 0.3 s / load 后 1.8 s / 5 s）。
**实测**（8 站，扩展默认态）：人民网 4 块（`pgg.people.com.cn` 通栏 banner）、网易 2、新浪 13、
中新网 2；澎湃 / 苏宁 / 虎扑 / 知乎 0（它们的广告位要么是第三方 iframe，网络层就拦了，
要么没有稳定的名字特征）。被藏的块 textContent 全是 0 字或纯图，没有一块是正文。
开关在「莲阅拦截 → 设置 → 通用第一方广告位清理」，默认开、关掉刷新即生效。

### `$redirect=` 规则真的会用上了

以前引擎返回 `res.redirect` 时一律按 `cancel` 处理——`noopjs` 这类规则的效果是「给页面一段空脚本」
而不是「请求失败」，两者对页面的影响完全不同（拦掉会让站点的兜底分支跑起来，有的站直接白屏）。
现在：

- `scripts/fetch-resources.py` 扫 `lists/*.txt` 里真正用到的 `$redirect=` 目标（**15 个名字**），
  只从 uBlock Origin 的 `resources.json`（180 KB）裁出这 13 份资源（**12 KB**）写进 `build/resources.json`；
- `build-engine.mjs` 在序列化前 `engine.updateResources()`，把资源编进 `engine.bin`
  （`engine-meta.json` 多了 `redirectResources: 13`）；
- 扩展侧遇到 `res.redirect.dataUrl` 就 `redirectUrl` 过去，不再 `cancel`；主文档仍走拦截页。
- 自检：在页面里插 `<script src="https://askdriver.com/x.js">`（命中 `||askdriver.com^$redirect=noopjs,script`），
  **脚本 onload、onerror 不触发**，说明拿到的是 29 字节的空脚本。

### 拦截对拍有了基线（M4）
- 新增 `scripts/bench-adblock.py`：同一浏览器实例内用 `AddonManager` 启停 `lianyue-adblock`，**20 站 × 5 次**，**逐站配对**（同一站紧挨着跑「关 → 开」，反而比整轮交替更能抵网络漂移），
  奇偶轮把配对顺序倒过来；关缓存、关预取、测量前热身一遍。
- 计量不靠页面自报：请求数与按主机聚合同样取自内核 `nsIHttpActivityDistributor`，
  **下行字节用一个本地 CONNECT 计量代理逐字节数**（页面侧 `transferSize` 拿不到跨域字节；
  而内核 socket 活动上报的是「本连接累计值」，直接相加会把 8.7 MB 的文件算成 7 GB —— 用校准脚本证实后才换的方案）。
- 产物：`docs/baseline-adblock-20x5.json`（原始样本 + 逐站中位数）、`docs/P2-M4-REPORT.md`（判据与结论）。

**跑出来的基线**（20 站 × 5 轮逐站配对，200 条样本）：
请求数 **4161 → 2692（-35.3%）**，13/20 站下降 ≥5%（汽车之家 -71%、凤凰网 -55%、网易 -55%、新浪 -51%）；
下行字节 **102.6 MB → 90.2 MB（-12.1%）**，8/20 站下降、4 站小幅反涨（最大 IT之家 +7.3%；中文站不少广告是第一方域名，本来就拦不到）；
DCL 跨站中位数 **1064 → 851 ms（-20%）**，20 站里只有 2 站变慢（新浪 +262 ms、虎扑 +575 ms，属页面自身兜底分支）；
广告位元素 93 → 58（旁证）。详见 `docs/P2-M4-REPORT.md`。

### 定版前又复跑了一次（6 站 × 1 轮，确认换引擎没退化）

`python scripts/bench-adblock.py --runs 1 --sites 6 --tag p9sanity --refresh`：请求 **2281 → 1184（-48.1%）**、
下行字节 **46.7 → 35.0 MB（-25.0%）**、DCL 6 站里 0 站变慢，三条判据全 PASS，无崩溃重启。
（这次是换了 `$redirect=` 与通用清理之后跑的，页面没有因为「不拦改成重定向」而变慢或报错。）

顺手加了个护栏：`bench-adblock.py` 带 `--tag` 时结果落到 `.cache/bench-<tag>.json`，
不会再像这次一样把 `docs/baseline-adblock-20x5.json` 覆盖掉（覆盖后已按原口径从
`.cache/p8-bench-partial-run.json` 的 200 条样本逐站重算，数字与报告完全一致：
4161 → 2692 / 102.6 → 90.2 MB / DCL 1064.5 → 851.5 / 广告位 93 → 58）。

### 树状标签收尾（P3-4b：拖拽联动 / 按域名归组 / 记住折叠）

- **拖拽联动子树**：拖父标签时，整棵子树当**一个整块**跟着走——末尾放不下就把父标签往前挪
  （`syncSubtree()`，用 `reordering` 标志挡住自己触发的 `TabMove` 递归）。拖子标签落到同站标签后面会
  **重新认父**，落到别处就与父断开（不会连带把别人的子树拆散）。
- **按域名归组**：新标签载入后，如果它的父亲和它不同域，会自动挂到「该站第一个根标签」下
  （从 A 站页面点开 B 站链接，就归到 B 站那棵树里；没有同站根标签则保持挂在原页下面）。
  另有右键「莲阅：按域名归组全部标签」一键重整。开关：`lianyue.tabs.tree.groupByDomain`（默认开，
  设置页「莲阅」面板里有）。
- **记住折叠状态**：`lianyue.tree.saved` 从 version 1 升到 **2**，除「每层几级」外还存 `folded` 位；
  重启后折叠的父标签还是折着的（标签数量对不上仍旧不猜，退回扁平——宁可丢状态也不乱挂）。
- 验证脚本 `.cache/p10-test-tree.py`：本地起两个域名（127.0.0.1 / localhost）共 5 个标签，
  断言「归组后 3 根 + 2 子且层级连续」「拖拽后子树紧跟父标签」「`folded` 落盘且 `restore()` 复原」。
  三种断言全过；`smoke-8` 8/8、`check-upgrade` 29/4/0（设置页复选框 70 → 71，多了归组开关）。

### 内核改名收尾：双击不再报「程序目录不完整」、不再有第二条黑屏入口

用户报了两个症状：一是双击 `lianyue.exe` 弹「找不到 lianyue-core.exe。程序目录不完整，请重新解压整个压缩包」
（被理解成「压缩路径有问题」），二是打开后一个**黑窗口**。

- **根因**：`rebuild-portable.py` 少了「改名」这一步。启动器写死找同目录的 `lianyue-core.exe`，
  而 `prepare` 只照搬官方 `firefox.exe`，于是包里有内核、启动器却看不见——它报的「目录不完整」是真的。
- **黑窗口**：`private_browsing.exe` / `firefox.exe` 是另一条入口，走它们不带 `-profile`，落到空白页；
  这套配色下空文档是深色背景（`layout.css.prefers-color-scheme.content-override=2`），看着就是黑屏。
- **修法（流水线新增 `kernel` 步骤，`prepare`/`brand` 之后、`launcher` 之前）**：
  - `firefox.exe` → `lianyue-core.exe`（`os.replace` 原子改名）
  - 删 `firefox.exe.sig`（改名后签名对不上）、`firefox.VisualElementsManifest.xml` → `lianyue-core.VisualElementsManifest.xml`
    （Windows 只认「和 exe 同基名」的磁贴清单）
  - 清掉安装版/自更新零件 **14 项**：`private_browsing.exe` 及其 manifests、`default-browser-agent.exe`、
    `updater.exe` / `updater.ini` / `update-settings.ini`、`precomplete` / `removed-files`、
    `uninstall\`、`desktop-launcher\`、`maintenanceservice*.exe`、`installation_dir_layout\`
  - 步骤末尾自检：**包里不许再有 firefox 命名的文件/目录**，有就直接记 FAIL
- **启动器报错重写**：三种现场各给一句人话——在压缩包里直接双击（Windows 只把 exe 解到 `%TEMP%`，同目录没有内核，
  提示先完整解压）／目录里只有 `firefox.exe`（旧版或拼装不完整的包）／真缺文件（重解压）。
- **校验**：`check-upgrade.py` 新增「内核命名」一项，并把 `lianyue-core.exe` 列进结构必需文件；
  `smoke-8.py` / `bench-adblock.py` / `verify-ui-items.py` 里写死的 `firefox.exe` 换成内核名探测
  （先找 `lianyue-core.exe`，退回 `firefox.exe`，旧包仍然能测）。改完 `check-upgrade` **PASS 30 / WARN 4 / FAIL 0**、
  `smoke-8` **8/8**。
- **双击实测**：把新 zip 解到临时目录、`Start-Process lianyue.exe`（等同双击）→ 内核起 10 个进程，
  主窗口 `MozillaWindowClass` 1293×813 最大化；启动页是 `moz-extension://…/newtab.html`，标题「新标签页」，
  正文含常用站快捷入口。用 Marionette 让 **Gecko 自己截图**：平均亮度 239.8、近黑像素 0%（不是黑屏）；
  对照同一套配色下的 `about:blank`：平均亮度 28 —— 这就是用户看到的那个「黑窗口」。

### 界面那几处「一眼就不对」：侧栏 / 俩莲阅 AI / 启动大图标 / 设置页

- **侧栏展不开**：老逻辑把「已经纠正过」写成 `lianyue.sidebar.kicked` 落在 `prefs.js` 里，
  构建机跑过一次之后这个标记就跟着出厂 profile 发到用户机器 —— 用户那边一看「已经 kicked」，
  再也不展开侧栏。改成**每个窗口试一轮、不落盘**（`WeakSet` 记窗口），用户自己收起
  （`sidebar.visibility=hide-sidebar`）仍然不插手。
- **出厂 profile 不再带构建机的脏状态**：`step_profile` 改成**白名单**——只留
  `chrome/` + `extensions/*.xpi` + `user.js`，其余（`prefs.js` / `*.sqlite` / `parent.lock` /
  `gmp-widevinecdm`（23 MB）/ `storage` / `sessionstore*` …）一律删掉。上一版包里躺了 38 项运行时文件。
- **俩「莲阅 AI」**：侧栏工具表 `sidebar.main.tools` 默认是
  `lianyue-ai@lianyue.local,bookmarks,history,syncedtabs,aichat` —— 那个 `aichat` 是官方内置的
  AI 侧栏，标题跟着 `brandShortName` 走，也显示成「莲阅 AI」，和我们的扩展并排就是「俩莲阅 AI」。
  现在启动时把 `aichat` 从工具表里摘掉，策略层锁死 `browser.ml.chat.enabled` / `browser.ml.enable`。
- **启动时的大图标（骨架屏）**：`browser.startup.preXulSkeletonUI` 关掉 —— 窗口没画出来之前先闪一张
  「大图标 + 灰块」的骨架窗口，冷启动看着就像卡住。
- **设置页裁掉原版那堆**：上游 ESR 153 有 16 栏，莲阅里一半是死的（策略层已经关掉或锁死）。
  裁完只剩 **主页与启动 / 搜索 / 隐私与安全 / 莲阅 / 下载 / 关于**（常规那一栏上游自己拆开藏了），
  藏掉的是：账户与同步、密码与自动填写、外观、标签页与浏览、AI 控制、权限与数据、无障碍、语言、
  莲阅实验室（原 Firefox Labs）。栏内再按 `moz-fieldset` 的 `data-l10n-id` 整组藏：IP 保护推广、
  DNS over HTTPS、代理/连接设置、Firefox 数据收集、证书、更新入口、AI/智能窗口、翻译、性能、
  GPC/DNT/Relay 那一组；设置页顶部那条「设置改版」推广条（`moz-promo`）也一并隐藏。
  实现是**纯 CSS**（`preferences-patch.js` 里注入一段 style），元素一渲染就生效，不靠观察 DOM。
- **验收**（Marionette 实测，不是看代码）：设置页导航只剩 8 个按钮（含「扩展和主题」「帮助」）；
  `moz-promo` 全部 `display:none`；隐私栏 4 组（IP 保护 / DoH / 连接设置 / 非技术隐私）实测已藏；
  `sidebar.main.tools` 不含 `aichat`、侧栏 AI 按钮只剩「莲阅 AI」；`preXulSkeletonUI=false`；
  包内 `profile\` 里没有 `prefs.js`；侧栏 `sidebar-main` 实测 `expanded`、260px。
  `check-upgrade` 30/4/0、`smoke-8` 8/8。

### 侧栏那个开关：工具栏里补回来，侧栏自己也长了一个「« / »」

用户连着两轮说「侧栏展开按键依旧没有」。这次把根因摸到底了 —— **工具栏上根本没有那个按钮**：

- **为什么没有**（`.cache/p24-navbar.py` 实测）：全新 profile 第一次启动时，上游那个「重置隐私浏览」
  的引导会往工具栏加一个按钮，顺手把整套 nav-bar 布局写进 `browser.uiCustomization.state`。
  写的那一刻侧栏 revamp 的部件还没注册完，于是 `sidebar-button` 压根没进布局 ——
  `CustomizableUI.getWidgetIdsInArea("nav-bar")` 里就 8 个 id，没有它。
  （旧包之所以「看着有」，是因为构建机 profile 里残留的 `prefs.js` 恰好带着一份含它的布局；
  白名单一清，用户拿到的就是「没有按钮」的那份。）
- **顺带排掉一条死路**：`SidebarController.toggle()` / `.hide()` / `.show()` 在
  `sidebar.visibility=always-show` 下**全是空操作**（`.cache/p17-api.py` 逐个调用，侧栏纹丝不动），
  只有真的点 `#sidebar-button` 才会在 260px ↔ 50px 之间切。所以新按钮不去改状态，而是把点击派发给它。
- **新增 `chrome://lianyue/content/sidebar-toggle.js`**（AutoConfig 在 `browser-delayed-startup-finished` 注入）：
  - 往侧栏自己的底栏（`sidebar-main` 的 shadow 里 `.buttons-wrapper`，即「定制侧栏 / 历史 / 书签 / 莲阅 AI」那一排）
    最右边加一个常驻箭头按钮：展开时是 **«**（收起侧栏），收起成 50px 图标条后是 **»**（展开侧栏），
    提示文字与 `aria-label` 跟着翻；`MutationObserver` 盯 `expanded` 属性，`setInterval` 5 秒内兜底重挂。
  - `ensureToolbarButton()`：每次窗口起来检查一次，`sidebar-button` 不在 nav-bar 布局里就用
    `CustomizableUI.addWidgetToArea("sidebar-button", "nav-bar")` 补回去（已经在就什么都不做）。
- **实测**（`.cache/p21-verify.py`）：按钮 `32×32 @ 228,768`、`display` 可见；点一下侧栏 **260 → 50**
  （按钮跑到 `18,768`，标签「展开侧栏」）；再点回 **50 → 260**（标签「收起侧栏」）；`toolbarBtn: true`。

### 启动那张大图标（骨架屏）改成三层都关

`browser.startup.preXulSkeletonUI` 之前只在 policies（default）和 AutoConfig（default 分支）里关，
而骨架屏是在偏好树完全落地**之前**就决定画不画的 —— 层数再多，也可能赶不上。这次三层一起压：

1. **内核默认值**：`patch-omni.py` 新增 `patch_startup_prefs()`，把 `browser/omni.ja` 里
   `defaults/preferences/firefox.js` 的 `pref("browser.startup.preXulSkeletonUI", true);` 改成 `false`
   （上游结构一变、找不到那行，打包时会直接报出来）；
2. `policies.json` 里的 default 值（原有）；
3. 出厂 `profile/user.js` 里写 `user_pref("browser.startup.preXulSkeletonUI", false);`（`pin_uuids()` 顺带写）。

### 隐私上报的收件人写在设置页明面上

用户的要求很具体：**「隐私允许不是发给我，是给火狐发，这个在设置里强调一下就好」**。

- 「隐私与安全」栏顶部加一条说明卡（绿边、`role="note"`）：标题就是
  **「这些数据只发给 Mozilla（火狐），不发给莲阅」**，正文三句：收数据的是 Mozilla 不是莲阅；
  莲阅出厂时已把遥测 / 崩溃上报 / 建议 / 内置 AI 全部关掉并在策略里锁死（`toolkit.telemetry.enabled`、
  `datareporting.healthreport.uploadEnabled` 都是 false，灰掉≠坏了）；凡写「向 Mozilla 发送…」的，收件人就是 Mozilla。
- 「莲阅」面板新增一组**「数据去向」**，同样的口径再说一遍。
- 上一轮把 `data-collection` 整组藏了，这次**不藏**（藏起来像在瞒着用户），改成把话说清楚。
  （实测这一版 ESR 在 `DisableTelemetry` 策略下自己就不渲染那一组，所以页面上看到的是说明卡，
  不是一堆上报开关。）

### 本版产物
- `LianYue-0.1beta-win64.zip`：**135.83 MB / 142,429,262 字节**，sha256 `B4A768265E7AE77A421907B93E640AE22373E2527C55A2303A8BA451A8204E0F`（75 文件 / 12 目录；比上一版少了 14 个安装版零件）。
- `engine.bin` 9.05 MB（`452366a682d54d70…`）、拦截 XPI 4.39 MB（v0.3.0）；`check-upgrade`：**PASS 30 / WARN 4 / FAIL 0**（多的一项就是「内核命名」）；`smoke-8`：**8/8**。
- 旧版本不覆盖：`LianYue-1.0beta-win64\`、`LianYue-1.1beta-win64\` 原样保留，0.1beta 是新目录新包。

## v1.1beta — 设置页重写 · 外观开关层 · 竖标签树状嵌套 · 65 项外观开关

### 设置页里多了「莲阅」分类
- 官方 ESR 的设置页（`about:preferences`）不整文件覆盖，改成 **原文 + 一行 script 注入**：`omni.ja` 里 `preferences.xhtml` 末尾插 `<script src="chrome://lianyue/content/preferences-patch.js">`，分类按钮和面板由这个脚本自己挂（Waterfox 的 `waterfox/settings/*` 在 ESR 上不存在，照搬会白屏）。
- 面板内容：强调色（青瓷 / 藕荷 / 墨灰）、竖向标签页、侧栏自动隐藏、纳入标题栏、界面密度、书签工具栏，外加 **14 个外观开关**（工具栏纯平、地址栏加高 / 居中、标签页直角 / 紧凑 / 隐藏关闭按钮 / 选中标签用强调色 / 隐藏「+」、侧栏加宽、面板直角、细滚动条、去掉投影），带筛选框。`about:preferences#lianyue` 可直达。
- 面板显隐自己接管：原生 `search()` 只认注册过的 `setting-pane`，普通 div 会被它隐藏且不再打开，所以监听 `#categories` 点击和 `paneshown` 事件手动同步。
- 界面密度下拉以前写了不生效：`lianyue.cfg` 里 `lockPref("browser.uidensity", 0)` 把它锁死了，已改 `pref()`（只写默认值），实测 0 → 1 可写。
- 版本号不再两处不一致：打包时 `--version` 会同步替换 `lianyue.cfg` 里的 `lianyue.version`。

### 外观开关层（pref → 根元素 class → CSS）
- 实测这一版 ESR **`@media (-moz-bool-pref: "…")` 在浏览器窗口里永不匹配**（连值为 true 的 pref 都是 false），所以不做纯 CSS 方案：AutoConfig 读登记表 → 状态写成 `<html class="ly-xxx">` → `appearance.css` 用 `:root.ly-xxx` 接样式。**改完立刻生效，不用重启**。
- 单一来源 `chrome/lianyue/ui-registry.json`（开关 / pref / 默认值 / class / 标题 / 说明），三处消费：AutoConfig（`lianyue.cfg`）、样式（`chrome/lianyue/appearance.css`）、设置页。新增开关只改 JSON + CSS 两处。
- 打包会整目录复制 `chrome/lianyue/`；`check-upgrade.py` 新增 `check_appearance`：漏写 CSS 规则 / pref 重名 / 缺 `@import` 都会在打包检查里报 FAIL。
- 全部开关默认关闭，出厂观感不变；14 项逐项对拍全通过。详见 `docs/P3-2-REPORT.md`。

### 竖向标签页：首启不再是一列图标（P3-3）
- 旧逻辑用的 `SidebarController._state.launcherExpanded`（Waterfox 时代）在这一版已经不成立，且跑在窗口 load 之后 —— 结果首启侧栏只有 50px 图标条，标签标题看不见。
- 摸清这一版模型：`sidebar.visibility = "always-show" | "hide-sidebar" | "expand-on-hover"` 才是意图开关；而 `SidebarState.loadCurrentState()` 在 `command` 为空时最后一定 `hide()`，把 `launcherExpanded` 打回 false（配置层无解）。
- 改成三段：① AutoConfig 加载时（窗口还没开）把 `sidebar.visibility` 纠正成 `always-show`，用 `lianyue.sidebar.ready` 标记只做一次；② 窗口起来后一次性调 `_state.updateVisibility(true, true)` 把面板展开（`show("viewTabs")` / `updateUIState()` 实测都无效）；③ 设置页把「侧栏自动隐藏」（`sidebar.autoHide`，这一版不读）换成「侧栏显示方式」下拉 + 「悬停展开侧栏」。
- 实测：删掉 prefs/会话模拟全新用户 → 侧栏 260px 展开、竖向标签在左、横向标签栏高度 0、标签标题「新标签页」可见；坏状态（visibility=hide-sidebar 且无标记）首启自动纠正、第二次不再插手；设置页下拉 260 → 0 → 260 当场生效。
- `check-upgrade.py` 新增 `check_sidebar`（旧字段、缺 `sidebar.visibility`、policies 默认值都会报）。详见 `docs/P3-3-REPORT.md`。

### 内核里的狐狸全部换掉（P3-6）
- 官方 ESR 的 Firefox 品牌图形散在四个地方，只改 `branding/` 看不见的地方还会露狐狸：**78 项全量替换**——`branding/` 14 项（about-logo、about.png、icon16~128、document.ico、两个字标）、`omni.ja` 里名字带 `firefox`/`fox` 的图形 39 项 + 手工点名 4 项（标签条上的 Firefox View 图标、侧栏图标、账户头像、newtab 首页 Logo、`fox-with-*` 引导插画、devtools 的 aboutdebugging 图标、设置页「设为默认浏览器」卡片里的狐狸吉祥物 Kit、about:home 启动 Logo）、磁盘 7 项（Windows 磁贴 4 张 + 2 个 manifest 背景色 + PDF 错误页插画）、11 个 exe 的图标。
- 新增 `scripts/patch-brand.py`：位图从 `assets/icon/preview-512.png` 按目标尺寸重生成（非正方形居中贴透明画布，不拉伸）；矢量**保留原 `width/height/viewBox`**、把莲花按 `min(w,h)/512` 缩放居中画进去（≤32px 的 UI 图标去掉深色圆角底，id 加条目名前缀防冲突）；exe 走 `rcedit --set-icon`。`--check` 做 78 项逐项对拍。
- 顺手修了两个会咬人的底层问题：① `apply_jar` 写回时沿用条目原始时间戳（原本 `writestr` 用当前时间，同样的输入每次产出不同字节，谈不上可复现构建）；② PIL 生成的 PDF 把 `CreationDate` 钉成固定值（等长替换，不动交叉引用偏移），否则 PDF 的字节对拍永远 FAIL。
- 运行时实测（Marionette，chrome 上下文 `fetch()` 比对长度+校验和）：12 个 `chrome://` 资源全部吐出我们写进 jar 的字节，`brand.properties` 读出「莲阅 / 莲阅浏览器」，窗口标题「莲阅浏览器」，侧栏 260px、竖标签照常；PDF 插画 `pages:1, errorVisible:false`。另外用「橙色像素」判据扫了 5 个页面的截图（标志主色 `#ff7139`/`#ffbd4f` 一带），从 4369 个采样点降到 0 —— 多出来的那批就是设置页里的狐狸吉祥物 Kit。
- 流水线接上：`rebuild-portable.py` 新增 `icons` 步骤（`omni` 之后），`check-upgrade.py` 新增 `check_brand_assets()`（内部调 `patch-brand.py --check`，报 FAIL 即判打包失败）。有意不动的：Mozilla 服务 logo、营销插画、`xul.dll` 里的 `appName/vendor` 编译期常量。详见 `docs/P3-6-REPORT.md`。

### 竖标签树状嵌套（P3-4）
- 从某个标签打开的新标签，**自动缩进成它的子标签**（14px 一级，最多 6 级），父标签行首多一个折叠三角，一键收起整棵子树；右键菜单多了「折叠/展开子标签」「缩进为上一个标签的子标签」「提升一级」。
- 内核这一版**没有可复用的树模型**（实测：`tab.openerTabId` 是扩展层概念，XUL `<tab>` 上没有；`aria-level` 只服务无障碍，没有缩进样式），所以自研数据层：`TabOpen` 时把「上一个活动标签」记为父（实测 `TabOpen` 早于选中切换），父子关系存在脚本里，渲染**只加三个属性**（`ly-level` / `ly-has-children` / `ly-tree-hidden`），样式全在 `chrome/lianyue/tabs-tree.css`：缩进用 `margin-inline-start`、折叠用 `display:none`（不改 `tab.hidden`，不碰内核标签计数与会话）。
- 折叠三角是 append 到 `<tab>` 上的绝对定位 `<image>`（不塞 `.tab-stack`，那是内核重绘地盘），点击走 `#vertical-tabs` 事件委托 + `stopPropagation`，点三角不会顺手切标签。
- 关掉父标签时，剩下的孩子挂到**爷爷**名下（子树不断裂）；可选 `lianyue.tabs.tree.closeChildren` 连子标签一起关（默认关）。重启复原：把「每层几级」存进 `lianyue.tree.saved`，**只有标签数量完全对得上**才按下标套用，对不上就退回扁平（宁可平铺，也不乱挂）。
- 实测：1/2/3/4 级的行 x=0/14/28/42、宽 260/246/232/218，三角 x=2/16/30 与网站图标（33）不重叠；折叠后 3 个后代 rect 归零、可见标签 1 个，展开还原 4 个；关中间层后子树自动上提一级；开关关掉属性/三角全清、开回来层级重现；设置页新增两行复选框，点击即时写 pref。
- 打包：`patch-omni.py` 新增 `chrome/lianyue/content/tabs-tree.js`，`lianyue.cfg` 用 15 行 observer 在 `browser-delayed-startup-finished` 注入（`<script>` 必须 `createElementNS` XHTML 命名空间，XUL 文档里 `createElement("script")` 不会执行）；`check-upgrade.py` 新增 `check_tabs_tree()`。详见 `docs/P3-4-REPORT.md`。

### 外观开关从 14 项扩到 65 项（P3-5）
- 分组从 4 组变 6 组：**工具栏 14 · 地址栏 13 · 标签页 15 · 侧栏 8 · 面板与菜单 10 · 界面细节 5**。新增的都是能一眼看出差别的东西：隐藏前进键 / 标签列表键 / 扩展键 / 书签栏 / 主菜单键、工具区加内距、小号图标、图标改色与圆角、地址栏浅灰填充 / 直角 / 更圆 / 粗边 / 无边框 / 等宽字 / 小字 / 字距 / 压扁、隐藏安全标识与页面动作图标、大号下拉结果、标签隐藏网站图标、标题居中 / 等宽 / 加粗 / 放大 / 变淡、标签贴顶 / 行加高 / 子标签竖线 / 小圆角 / 不投影 / 无边框、侧栏收窄 / 纯白底 / 行间距 / 顶部留白 / 右侧留白、新建键直角、菜单悬停改色、关闭按钮变圆 / 变小、关掉界面过渡、界面用西文优先……
- **每个开关自带一条机器信号**：登记表里多一个 `probe`（`sel`/`host` + `prop` + `off`/`on`，`!` 前缀表示「必须不含」）。新增 `scripts/verify-ui-items.py` 逐项对拍——「全关 → 量 → 只开这一项 → 量 → 复原」，还要求关态值≠开态值（防规则空转）。实测 **65/65 通过**，注入通道 174 个 shadow root 全部拿到样式。
- **新增 shadow DOM 注入通道**：侧栏底部图标条、菜单内部容器与滚动条这类节点在 Shadow DOM 里，`userChrome.css` 照不到、`::part()` 也改不到。新增 `chrome://lianyue/content/ui-inject.js`（窗口起来后把 `ui-shadow.css` 整段写进匹配 host 的 shadow root，MutationObserver + 弹窗事件 + 4 次延时重扫补齐懒建的部件）。**实测推翻了自己前面的结论**：ESR 153 的 shadow 里 `:host-context(.ly-xxx)` 一律不匹配（`[class*=…]` 写法也不匹配），但 `:host(.ly-xxx)` 正常 —— 所以改成「AutoConfig 写 `<html>` class → ui-inject 把这类 class 镜像到 host 元素 → `:host()` 接」，切开关只改 class，样式表只注入一次。5 个开关（隐藏图标条 / 隐藏分隔线 / 菜单贴边 / 菜单大字 / 菜单不显示滚动条）只有这条路做得出来。
- 顺手治了「开关点了没反应」的两个根因：① 优先级 —— 白壳规则里有 `#vertical-tabs …[selected] .tab-background`、`#urlbar:is([focused],[open]) > .urlbar-background` 这种，`:root.ly-x` 压不住（`urlbar.filled`、`misc.flat-tab-border` 首轮就是这么丢的），统一改成 `:root#main-window.ly-x` 并把 `#vertical-tabs` / `#urlbar` 写进选择器；② 基线 —— 关态得先量出来再定期望值，图标框其实是 32px、菜单容器圆角本来就是 0（圆角画在 `panel::part(content)` 上），两条按想象写的第一版当场被对拍打回。
- 打包：`patch-omni.py` 新增 `ui-inject.js` / `ui-shadow.css` 两个条目，`lianyue.cfg` 新增第三个 observer 注入 `ui-inject.js`；`check-upgrade.py` 的 `check_appearance` 改成按 65 项 + `scope` 分别核对 `appearance.css` / `ui-shadow.css` / `ui-inject.js` 的 `SHADOW_CLASSES` / jar 条目，缺一个就 FAIL。整包 `check-upgrade --mode esr` = PASS 22 / WARN 6 / FAIL 1（唯一 FAIL 是测试包没跑 launcher，缺 `lianyue.exe`）。详见 `docs/P3-5-REPORT.md`。

### 1.1beta 成品包重建 + 三处收尾（P4）
- **正式包重建**：从官方 ESR 153.9.0 内核包整链重跑（`prepare → brand → launcher → omni → icons → policy → profile → zip`），10 步 0 错误。产物 `LianYue-1.1beta-win64\`（86 文件 / 16 目录）+ `LianYue-1.1beta-win64.zip` **136.99 MB / 143,635,827 字节**，sha256 `56B988F5A3C0FF4D2A8F21856452C4804B8919D87AC6B48D81AC23A9E8CE5C62`（此后 P3-7 文案清扫、P4 换用干净内核源、P2 随包许可说明又各重建过一次，最终体积 143,647,695 字节 / 89 文件 / sha256 `B10E9BB015C45107FD2EC4AE41AED64B35D5F4D25CA7DB1331E4C258000DF7E7`）。zip 是目录直接打包，两者解开后逐文件同源。
- **检查口径改了（0 FAIL 的关键）**：`check-upgrade.py` 的 omni 覆盖表原来解析 `apply-omni-overrides.ps1`（Waterfox 时代），于是 ESR 上根本不存在的 `waterfox/settings/*.mjs`（2）、`localization/*/browser/waterfox/appearance.ftl`（2）、`chrome/browser/skin/classic/browser/lepton/*.svg`（7）被当成「11 处需要重定向」，而真正新增的 `chrome/lianyue/content/*` 四条又查不到。现在改成读 `scripts/patch-omni.py` 的 `ESR_BROWSER_MAP` / `ESR_ROOT_MAP`（流水线实际执行的表），并把 11 条死条目从 ps1 里删掉（保留空 `$errorMap` 变量名，`$errorRootMap` 继续管 toolkit 那三张插画）。另外补两条「真装上了没」的检查：`preferences.xhtml` 里有没有 `chrome://lianyue/content/preferences-patch.js`、`chrome.manifest` 里有没有 `content lianyue`。1.1beta 包检查：**PASS 23 / WARN 5 / FAIL 1 → PASS 28 / WARN 4 / FAIL 0**。
- **包体卫生：不再夹带 jar 备份**：`patch-omni.py` 默认会写 `omni.ja.orig`，而 `zip` 步骤照单全收 —— 1.0beta/1.1beta 的 zip 里其实各躺了两份 `omni.ja.orig`（root + browser，约 30.8 MB）。现在 `omni` 步骤传 `--no-backup`，`zip` 步骤再加一层兜底（跳过 `*.orig` / `*.ly` / `startupCache`）。zip 体积 174,406,159 → **143,635,827 字节**（P3-7 文案清扫后为 143,635,847），文件数 88 → 86。
- **`lianyue.cfg` 清残留**：7 处 `waterfox` 字样（章节名、更新器注释、Lepton 主题注释、升级浮层注释）改成中性说法，并删掉一条 ESR 上不存在的 `lockPref("waterfox.blocker.remoteResourcesEnabled")` —— `check-upgrade` 的「文本文件残留 waterfox 字样」从 WARN 转 PASS，`node --check` 通过。
- **冒烟（在 `%TEMP%` 的临时副本上跑，成品目录不动）**：`scripts/verify-ui-items.py` **65/65**；shadow 注入通道 174 个 root、97/97 拿到样式、css 2313 字节；启动后窗口标题「莲阅浏览器」、竖标签 260px、连开 3 个标签自动挂成 2/3/4 级（树状嵌套）、`about:preferences` 里 70 个复选框与莲阅面板注入正常。
- 剩下 4 条 WARN 都是既有的、已判定的：两个扩展的 MV3 说明、包内无内置过滤清单（官方 ESR 正常）、没有原生竖向标签资源（侧栏自研）。另有一条观察：Marionette 里 `Services.appinfo.name` 仍是 `Firefox`（`xul.dll` 编译期常量，P3-6 已列为有意不动，窗口标题与 `brand.properties` 都是莲阅）。

### 界面文案清扫：错误页、功能名不再自称 Firefox（P3-7）
- 清点：成品包两个 jar 里 `Firefox` 字面量一共 **487 处**，但绝大多数是代码标识符（遥测探针名、JSON schema、类名、UA 串、注释），真正**会显示给用户**的只有 zh-CN 本地化里的 53 行 / 17 个文件。
- 只动其中「界面自称」的部分，共 **7 个条目**：错误页标题与正文（`appstrings.properties` 两份，13 处 → 莲阅浏览器）、`brandings.ftl` 里四个功能名（建议 / 主页 / 视图 / 实验室）、默认书签文件夹名与「定制…」书签、引导浮层标题、开发者工具提示、扩展页推荐说明（2 处）。
- **刻意不动的**：`brand.ftl` 的商标声明（Firefox 与 Firefox 标志是 Mozilla 商标）、`migrationWizard.ftl` 的「从 Firefox 导入」、`about:license` / `about:rights` / 致谢，以及 Mozilla 真实服务名（Monitor / Send / Screenshots / Profiler / Translations / Focus / Relay）、扩展名 Firefox Color、Firefox Nightly 书签。
- 规则表写在 `scripts/patch-omni.py` 的 `L10N_RULES` 里，用**「条目 + ASCII 行首锚点」**定位——中文原文一个字都不手抄（抄错就静默不生效），改完幂等：再跑一次不会重复替换。`--check` 会逐条报「已落实 / 未落实」，受保护条目反向核对（里面必须还有 `Firefox`）。
- `check-upgrade.py` 新增 `check_l10n()`：7 条规则全部落实 + 2 个受保护条目原样才 PASS。1.1beta 包现在是 **PASS 29 / WARN 4 / FAIL 0**。
- 运行时验证（Marionette，chrome 上下文直接问字符串包，也就是错误页渲染时用的那一份）：`locale=zh-CN`，`connectionFailure` = 「莲阅浏览器无法建立到 %S 服务器的连接。」，`fileNotFound`、`deniedPortAccess`、toolkit 的 `networkProtocolError` 同样已是莲阅，`brand.properties` 读出「莲阅 / 莲阅浏览器」。

### 固化流程：月度检查 + 8 项冒烟 + 季度 Runbook（P4）
- **查版本**：新增 `scripts/check-esr.py`，问 `product-details.mozilla.org` 的 `FIREFOX_ESR`，与本地版本对比。退出码 `0` 最新 / `3` 有新版 / `2` 查不到（网络问题不能当「没事」）。本地版本依次取 `--current` → 包里的 `build-info.json` → 仓库里的 `build/kernel.json`（新增，跟版本一起提交）。
- **取内核源**：新增 `scripts/fetch-esr.py`。Mozilla 对 Windows 只发 `Firefox Setup <ver>esr.exe`（**没有 zip 分发**），这个装包本身是 libarchive 能读的 7z SFX —— **Windows 自带的 `tar` 就能解**，不用装 7-Zip。脚本会校验 `platform.ini` 的 Milestone、记 BuildID 与安装包 sha256，产出 `.cache\esr\firefox-<ver>-win64\` 直接喂给 `rebuild-portable.py`。
- **8 项冒烟**：新增 `scripts/smoke-8.py` —— 启动 / 竖标签 / 树状标签 / 设置页 / 外观开关（文档树 + shadow 各一条）/ 界面文案 / 品牌图 / 扩展锁定。它自己 robocopy 一份包、临时开 marionette、跑完删掉，**不碰成品目录**。1.1beta 上 **8/8**。
- **CI**：`.github/workflows/esr-monthly.yml`（每月 1 日 + 手动触发）：查版本 →（有新版才动）装 PIL/rcedit、打扩展、取内核、重建、`check-upgrade`（有 FAIL 就停）、`smoke-8`、上传产物、**建草稿 Release**。只产草稿，发布仍是人的动作。
- **Runbook**：`docs/RUNBOOK-QUARTERLY.md` —— 5 步 + 常见失败处置表（omni miss / preferences.xhtml 骨架变了 / 外观掉项 / 侧栏 API 变了 / 文案规则失效 / 品牌图新增），外加三条红线（不编译内核、不自动发布、不动商标与许可证）。
- **顺手发现的两件事**：
  - **包该从干净内核源建，不该从旧包建**。之前 `--source` 用的是 `.cache/p1/LianYue-esr153.zip`（一个早先的成品包），里面的 `omni.ja` 条目时间戳是 2026-12-19（P3-6 之前 `writestr` 用了「当前时间」的老产物）；换成一手的 `.cache/esr/firefox-153.9.0-win64` 后，条目时间戳是上游的 1980-01-01。**新的 1.1beta 包是从干净源建的**。
  - **可复现性实测**：同一份干净源连建两次，86 个文件里 **85 个逐字节相同**，只有 `lianyue.exe` 不同（.NET Framework 的 `csc` 会给 PE 打时间戳）。要严格对拍就排除这一个文件。
- 季度更新的实际耗时（模拟）：查版本 10 秒 + 取源 40 秒（复用已下载安装包）+ 重建 3 分 10 秒 + `check-upgrade` 40 秒 + `smoke-8` 1 分 20 秒 ≈ **6 分钟机器时间**，加人工改三处记录约 16 分钟。

### 随包许可说明：把第三方许可见得着（P2 余项）
- `NOTICE.md` 整份重写：原来那份还写着 Waterfox 6.7.9、`waterfox.exe → lianyue-core.exe`、
  `rebrand.ps1`，全是旧路线的事实。现在按 ESR 实况写清楚：上游版本与 `SourceStamp`、
  我们动过的每一层（PE 资源 / `application.ini` / omni 重打包 79 项图形 + 7 条文案 + `chrome://lianyue` 内容包 / AutoConfig / policies / 出厂 profile / 三个扩展）、
  MPL 的源码可得性怎么满足、商标声明为什么必须原样保留（它写在 `L10N_PROTECT` 里）。
- 新增 `LICENSE-ghostery-adblocker`（**由脚本生成**）：拦截扩展用到的 12 个运行时依赖（`@ghostery/adblocker` 系列 + `@remusao/*` 全 MPL-2.0，`tldts` MIT 附全文）、
  22 条过滤清单的许可与来源、MPL-2.0 的源码位置说明。生成器 `scripts/gen-notices.py` 读
  `lists/manifest.json` + `build/engine-meta.json` + `node_modules` 里的实际版本，`--check` 可判断是否过期。
- 打包：`policy` 步骤把 `NOTICE.md` / `LICENSE` / `LICENSE-ghostery-adblocker` 拷到包根目录（解压就能看到，
  不用先开浏览器翻 `about:license`）；`check-upgrade` 的「关键文件」从 8 项扩到 **11 项**。
- 这版包：89 文件 / 143,647,695 字节 / sha256 `B10E9BB015C45107FD2EC4AE41AED64B35D5F4D25CA7DB1331E4C258000DF7E7`；`check-upgrade` 仍是 PASS 29 / WARN 4 / FAIL 0。
- 顺带记一个待办：过滤清单里还留着上游带来的 `waterfox-unbreak.txt`（MPL-2.0），
  在 ESR 上基本没用，下次重编 `engine.bin` 时一并停用。

## v1.0beta — 外部 Agent 接入（默认关闭）：隐私优先 · 本地 MCP 桥 ＋ 开放自动化 · WebDriver BiDi

### 新标签页默认加入作者站点「莲渡文汇」（收尾）
- 内置「莲阅新标签页」的默认快捷入口（`DEFAULTS`）**第一项**改为作者的站点 `https://leeann.is-a-fullstack.dev/`（名称「莲渡文汇」）；同时删掉默认里的 arXiv，**出厂正好 8 个入口、两行 4 列**，不多不少。用户仍可在「编辑 → 添加/修改/删除」里自行调整（存在 `localStorage` 的 `ly_quick`，不影响出厂默认）。
- 站点侧确认：整站是纯静态（HTML 6 KB + CSS 14 KB，无外链字体/图片/脚本，GitHub Pages 带缓存头），浏览器端不需要任何额外优化。首次实测时该域名返回的是 `*.github.io` 通配证书（浏览器报 `SSL_ERROR_BAD_CERT_DOMAIN`），GitHub Pages 重新签发后已恢复：现证书 `CN=leeann.is-a-fullstack.dev`（Let's Encrypt YR1，有效期到 2027-03-19），浏览器直接打开正常。
- **「打不开」的页面插画换成莲花**：把内核里所有错误页插画（证书错误 `security-error.svg`、连不上 `error-connection-failure.svg`、域名不存在 `error-server-not-found.svg`、地址错误 `error-malformed-url.svg` + toolkit 版、证书链错误 `blue-berror.svg`、崩溃 `error-tab-crashed.svg`、恢复会话 `error-session-restore.svg`、欢迎回来 `welcome-back.svg`、断网 `no-connection.svg`）全部替换成莲阅的五瓣莲花 SVG（莲青渐变，`overrides/omni/ly-*.svg`，由 `scripts/gen-lotus-svg.py` 按各自 viewBox 生成，`scripts/apply-omni-overrides.ps1` 写入两个 omni.ja），错误页上不再出现内核自带的狐狸插画。
- 包体：`LianYue-1.0beta-win64.zip` 140,429,240 字节（133.92 MB），sha256 `0B21B352A2AA67F6B0409C9157993456DB3E4B7F9167EB8209264BF1BC25B22D`。

### 这一版的核心
给外部 Agent 开两条二选一的接入线路：默认**关闭**，需要时到「莲阅设置 → 外部 Agent 接入」里选，**默认推荐更安全的隐私线路**。

### 做了什么
- **设置页整理为「莲阅设置」**：一、AI 助手（原样保留）；二、外部 Agent 接入（三张路线卡片：关闭（默认）/ **隐私优先 · 本地 MCP 桥**（推荐）/ **开放自动化 · WebDriver BiDi**）。卡片下有「为什么切到 / 切走 BiDi 都会自动重启？」说明框；应用按钮随状态变「应用（即时生效）」或「应用并自动重启浏览器」；切 BiDi 时弹「正在重启莲阅浏览器…（不是闪退）」遮罩。
- **隐私优先 · 本地 MCP 桥（随包附带 `lianyue-mcp.exe`，不需要另外下载）**：
  - 新增 C# 单文件 MCP 服务器 `lianyue-mcp.exe`（66 KB，.NET Framework 4.x，无第三方依赖；`scripts/mcp/LianYueMcp.cs` + `scripts/build-mcp.ps1`）；默认 MCP **stdio**（一行一条 JSON-RPC），`--http` 时同一端口 `POST /mcp` 提供 Streamable HTTP（`Authorization: Bearer <令牌>`），`--serve` 调试，`GET /health`。
  - 浏览器**不监听任何端口**：内置扩展（`mcp-bridge.js`）用原生 WebSocket **主动连出去**到 `ws://127.0.0.1:<端口>/bridge?token=…`，3 秒重试；桥每 20 秒 `ping`，扩展回 `pong` 并调一次扩展 API 重置 MV3 事件页空闲计时（实测静置 75 秒仍连通）。
  - **14 个工具、三级权限**：仅读取（`status/list_tabs/active_tab/read_page/get_selection`）→ 导航（+`open_url/navigate/activate_tab/close_tab/go_back`）→ 完全控制（+`click/type/wait_for/evaluate`）；可选**域名白名单**（只对完全控制类生效）；本地**审计日志**（最近 80 条）；隐私窗口标签页扩展看不到，天然隔离；`lianyue_evaluate` 因为内容脚本沙箱继承扩展 CSP（禁 `eval`），改为往页面注入内联 `<script>` 执行再读回 JSON。
  - manifest 显式声明 `content_security_policy.extension_pages = "script-src 'self'; object-src 'self';"`（去掉 Firefox MV3 默认的 `upgrade-insecure-requests`，否则 `ws://127.0.0.1` 会被升级成 `wss://` 连不上）。
  - 桌面 Firefox 扩展没有 `tabs.captureTab`，所以工具里**不含截图**（截图走 BiDi）。
  - 设置页 MCP 面板：端口 / 令牌（自动生成 32 位、可重新生成）/ 权限级别 / 白名单 / 实时状态 / 「复制 MCP 配置」（command 路径用占位符 `<你的莲阅目录>`）/ 接入步骤 / 审计日志。
- **开放自动化 · WebDriver BiDi（开关式）**：
  - 打开后启动器给内核加 `--remote-debugging-port 9222`，Remote Agent 在 `ws://127.0.0.1:9222/session` 提供标准 BiDi（无鉴权，设置页有安全提醒）。注意 Firefox 的 Remote Agent **没有** `/json/version` 之类的 HTTP 接口（404），设置页状态用 HTTP 探测端口是否在监听。
  - **切换自动重启一次**：页面发 `https://lianyue-agent.invalid/bidi?on=..&port=9222&restart=1` → `lianyue.cfg` observer 取消请求并写 `profile\lianyue-agent.json`，写 `profile\lianyue-restart.request`，设 `browser.sessionstore.resume_session_once=true`，1.3 秒后 `nsIAppStartup.quit(eAttemptQuit)` 正常退出 → 启动器看门人删掉请求文件、用新配置重新拉起（实测约 3.5 秒，标签页恢复）。
  - 启动器 `lianyue.exe`：读 `lianyue-agent.json` 决定是否加 `--remote-debugging-port`；常驻看门人（按 `lianyue-core.exe` 进程计数判断退出，**不依赖** Windows 上不会自动删除的 `parent.lock`）；支持 `--bidi` / `--bidi=9223` / `--no-bidi` / 环境变量 `LIANYUE_BIDI` 一次性覆盖。
  - `lianyue.cfg` 关掉 `network.websocket.delay-failed-reconnects`（Firefox 默认会对刚失败的主机推迟 WebSocket 重连），重试稳定 3 秒。
- **扩展 0.4.0 → 0.5.0**（12 → 14 个文件）：新增 `mcp-bridge.js`、`agent-settings.js`；manifest 加 `options_ui`、显式 CSP、`background.scripts` 加 `mcp-bridge.js`；`ai-settings.html` / `ai.css` 整理为「莲阅设置」。
- **内置扩展拆分为两个**：原来一个 `lianyue@lianyue.local` 装着「新标签页 + AI 助手 + 外部 Agent 接入」，现在拆成两个独立扩展；标签页那部分**锁死**，AI 那部分**可以随时禁用或卸载**：
  - **莲阅新标签页** `lianyue@lianyue.local`（v1.0.0，6 个文件：`manifest.json` / `background.js` / `newtab.html` / `newtab.css` / `newtab.js` / `icon.svg`）：新标签页接管、主页搜索引擎切换、基础右键菜单（用莲阅搜索 / 复制为 Markdown 链接 / 复制链接地址 / 在隐私窗口打开）。
  - **锁死机制**：`policies.json` 新增 `"Extensions": {"Locked": ["lianyue@lianyue.local"]}`。Gecko 在算扩展权限时会因此去掉 `PERM_CAN_DISABLE` / `PERM_CAN_UNINSTALL`，`about:addons` 里这张卡片**没有开关、也没有「…」菜单**（只剩说明和详细信息），API 层面也禁用/卸载不了；同时继续用 `ExtensionSettings`（`*` → blocked，只放行两个莲阅扩展）保证它是随包预置的那一份。UUID 仍是 `8a015735-e046-4e3a-90e8-519bc860c0a5`，出厂首页 `moz-extension://…/newtab.html` 不动。
  - **莲阅 AI 助手** `lianyue-ai@lianyue.local`（v1.0.0，11 个文件：`ai-core.js` / `ai.css` / `ai-panel.*` / `ai-settings.*` / `agent-settings.js` / `mcp-bridge.js` / 新增 `ai-background.js` / `icon.svg` / `manifest.json`）：AI 侧栏（`sidebar_action`）、AI 设置页「莲阅设置」（`options_ui`，也是本扩展的选项页）、外部 Agent 接入（MCP 桥 / BiDi 开关）、AI 右键菜单、MCP 桥后台。可选、默认关闭，**可以在 `about:addons` 里随时禁用或卸载**；UUID 固定为 `63f5ec30-d61b-455e-b885-d831b71ed6e4`。
  - **跨扩展协作**：新标签页右上角的「✦ 问 AI」按钮不再读自己扩展的 `storage.local.ly_ai_config`（拆分后配置在 AI 扩展里），改为 `browser.runtime.sendMessage("lianyue-ai@lianyue.local", {type:"ly-ai-status" | "ly-ai-open"})`；AI 扩展用 `runtime.onMessageExternal` 应答（只接受 `lianyue@lianyue.local` 发来的消息，并检查 AI 开关），AI 扩展被禁用或 AI 未开启时按钮自动隐藏（新标签页在加载/获得焦点/切回可见时重新询问一次）。
  - 出厂 `prefs.js`：`extensions.webextensions.uuids` 里同时固定两个扩展的 UUID，`extensions.installedDistroAddon.*` 两条都在；`profile\extensions\` 里是两个 xpi（6 个文件 + 11 个文件）。
- **包体命名 V1.0beta**：`LianYue-1.0beta-win64\` + `LianYue-1.0beta-win64.zip`（133.99 MB / 140,429,240 字节，sha256 `0B21B352A2AA67F6B0409C9157993456DB3E4B7F9167EB8209264BF1BC25B22D`）；`build-info.json` version=1.0beta；PE 版本 1.0.0.0。

## v0.9.2 — 在 0.9.1 基础上新增可选 AI 助手（线路三，默认关闭）

### 这一版的核心
0.9.1 试用期装过 4 个 GitHub 插件（沉浸式翻译 / SingleFile / MarkDownload / Dark Reader），**全部撤掉**：包体回到 133.96 MB，`profile\extensions\` 只剩莲阅新标签页插件一个。同时把「线一：修干净」做掉一半。

### 做了什么
- **只留内置插件**：删掉 4 个第三方 xpi（连同 `distribution\extensions\` 那条不生效的路线）。
- **莲阅插件锁死 + 两个真 bug**：
  - 随包预置 + `extensions.autoDisableScopes=0` + `extensions.enabledScopes=15` + `xpinstall.signatures.required=false`，冷启动即 `active=true`。
  - **UUID 断链**：清理脚本的正则里带了 `probe2/probe3` 两个测试插件 id，而 `extensions.webextensions.uuids` 是一整行 JSON，于是整行被删 → 插件重启后拿到新 UUID，首页 `moz-extension://8a015735…/newtab.html` 指向不存在的地址 → **冷启动白页**。修法：把 `8a015735-e046-4e3a-90e8-519bc860c0a5` 固定写回出厂 `prefs.js`，并修掉清理脚本的误伤正则。
  - **后台脚本崩溃**：manifest 少了 `storage` 权限，`background.js` 第一行 `browser.storage.local` 就抛 `TypeError`，后面的「接管新标签页 / 右键菜单」全没跑 → 补上 `storage`。
- **默认搜索引擎**：出厂默认引擎设为 `bing`（`profile\search.json.mozlz4` 的 `metaData.defaultEngineId`）；`policies.json` 里**不再写 `SearchEngines`**，用户在设置里改成哪个引擎就用哪个（见下方「0.9.1 修补」）。
- **清水狐残留**：`waterfox.VisualElementsManifest.xml` → `lianyue.VisualElementsManifest.xml`（背景 `#20123a` 水狐紫 → `#ffffff` 纯白、深色字）；`application.ini` 的 `RemotingName=waterfox` → `lianyue`。
- **插件白名单**：`policies.json` 加 `ExtensionSettings`：`*` → `blocked`，只放行 `lianyue@lianyue.local`。

### 0.9.1 修补：三个真 bug（用户反馈后修的）

0.9.1 首次发布后暴露了三个 bug，根因都在上面「修好了两个真 bug」之后才显形：

1. **主页点「设置」没反应 / 弹回主页面**
   - 根因：补上 `storage` 权限后 `background.js` 终于跑起来了，里面 `tabs.onCreated` 监听对每个新建标签等 80ms，发现还没 URL 就把它改成新标签页——`about:preferences`（设置）和 `target=_blank` 链接打开的新标签页都被劫持。
   - 修法：`background.js` 改成**保守接管**——只在标签 URL 真的是 `about:newtab` / `about:home` 时才换成莲阅新标签页，删掉 `onCreated` 的 80ms 超时劫持；新标签页优先由 `chrome_url_overrides.newtab` 接管。
2. **默认搜索引擎改成别的却还是必应**
   - 根因：`policies.json` 的 `SearchEngines.Default` 写成了 `莲阅`，但搜索引擎列表里**根本没有叫「莲阅」的引擎**（地址栏「使用 莲阅 搜索」只是 FTL 静态文案）。政策指向不存在的引擎 → 默认引擎被清空 → 一律回落列表第一个 Bing，用户改 Google 也没用。
   - 修法：删掉 `policies.SearchEngines`；出厂 `search.json.mozlz4` 默认设 `bing`。实测把默认改成 `google` 后重启仍是 `google`。
3. **点开一个网页后再点另一个会弹出新标签页**
   - 根因同第 1 条：`onCreated` 劫持把链接新开的标签改成了新标签页。
   - 修法同第 1 条。新标签页内搜索不再硬编码必应，统一走 `browser.search.search()` 使用用户当前默认引擎。

| 项目 | 结果 |
| --- | --- |
| 新标签页 | `newtab.html` 表单 `action` 去掉必应；`newtab.js` 用 `browser.search.search` + `CURRENT_TAB` |
| 设置页 | 启动加参数 `about:preferences` 实测保持打开，不被劫持（会话恢复里 `newtab.html` + `about:preferences` 两标签并存） |
| 默认引擎 | 冷启动 `defaultEngineId=bing`；写成 `google` 后再冷启动仍为 `google` |
| 控制台 | 无扩展报错（仅剩官方政策 `Preference not allowed for stability reasons` 提示，无害） |

### 本轮新增：主页 / 隐私页搜索切换 + 隐私状态卡片 + 关于页莲阅版本

- **主页（莲阅新标签页）加搜索引擎切换条**：搜索框下方一排胶囊按钮（内置引擎 Qwant / Bing / DuckDuckGo / Google / Mojeek，隐藏 Ecosia——其官网会 301 到 Bing，切了看起来仍像必应）。点按钮即切换默认引擎：扩展页面没有 `search.setDefault` API，发一个 `https://lianyue-search.invalid/set-engine?name=...` 请求，由 `lianyue.cfg` 的 `http-on-modify-request` observer 拦截取消并调用 `SearchService.setDefault()`。manifest 增加对应 `host_permissions`。
- **设置 → 隐私页同样加默认搜索引擎卡片**：放在「隐私与安全」标题下方（新版设置页的隐私面板是 `setting-pane[data-category="panePrivacy"]`，内容渲染在其内部 `<section>` 里，卡片插在 `moz-page-header` 后），按钮样式与主页一致，点击直接 `SearchService.setDefault(engine, CHANGE_REASON.USER)`。
- **设置 → 搜索页隐藏默认引擎切换组**：`setting-group[groupid="defaultEngine"] { display: none !important; }`（CSS 追加到 `preferences.css`）；**「添加搜索引擎」按钮与搜索快捷方式列表等其它搜索设置保持原样可见**（`searchShortcuts` 组含 `addEngineButton` 实测可见可用），新添加的引擎也会出现在主页/隐私页切换条里。
- **隐私页只读隐私状态卡片**：实时读取 `browser.contentblocking.category`、`privacy.trackingprotection.enabled`、`network.cookie.cookieBehavior`、`dom.security.https_only_mode`、DNT/GPC、保存密码、遥测、自动更新、扩展安装策略共 8 行，只读展示。
- **关于页显示莲阅版本**：`about-firefox.mjs` 新增 `lianyueAbout` 组（排在关于页首位），显示「莲阅版本 0.9.1」+「内核 Gecko 153.8.0 · 作者手动发版」，版本读 `lianyue.version` pref（`lianyue.cfg` 里 `pref("lianyue.version", "0.9.1")`）。
- 中英文 FTL（`zh-CN/en-US-preferences.ftl`）补齐以上全部字符串；`apply-omni-overrides.ps1` 补上 `about-firefox.mjs` 映射与卡片 CSS（幂等）。
- 出厂 `profile\prefs.js` 清掉旧 4 插件残留（`installedDistroAddon.*`、旧 `uuids` 条目、工具栏残留按钮、旧 `sidebar.installed.extensions`）、删掉旧的 `browser.urlbar.placeholderName=Qwant` 与失效的 `browser.policies.runOncePerModification.setDefaultSearchEngine="莲阅"`；`build-info.json` notes 改成准确描述。

### 0.9.1 修补 2：主页搜索框文字跟随引擎 + 表单字体根因 + 隐私窗口默认引擎
- **主页搜索框占位文字现在跟随默认引擎**：原来 `newtab.html` 里写死 `placeholder="莲阅搜索"`，切换引擎后搜索框还是显示「莲阅搜索」；现在 `newtab.js` 在渲染/切换引擎时把占位文字更新为「使用 <引擎名> 搜索」（拿不到引擎列表时兜底「莲阅搜索」）。
- **字体显示不出来的根因**：`<input>` / `<button>` 是表单控件，Gecko 默认不继承页面字体（走系统 `-moz-field` / 按钮默认字体），而页面字体栈第一位又是 macOS 专用的 `-apple-system`；占位文字和引擎按钮可能落到不含对应字形的回退字体上。修复：字体栈改为 `"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif`，并在 CSS 里给 `#q`、`.engines .eng`、`.editbar button` 显式 `font: inherit`。
- **隐私窗口默认引擎不一致**：Firefox 默认 `browser.search.separatePrivateDefault=true`（隐私窗口单独用另一套默认引擎）。之前切换只改了普通窗口默认引擎，隐私窗口仍用旧引擎（搜索框/按钮文案和实际引擎都不一致）。修复：`lianyue.cfg` 里 `lockPref("browser.search.separatePrivateDefault", false)`，让隐私窗口共用同一默认引擎；同时在搜索切换桥和隐私页卡片切换时同步 `browser.urlbar.placeholderName.private`，启动时也做一次同步。

### 0.9.1 修补 3：主页搜索引擎按钮可自由管理（隐藏/显示、排序、自定义）
- **主页「⚙ 管理」面板**：主页引擎切换条末尾新增「⚙ 管理」按钮，可对内置引擎点「隐藏 / 显示」、用 ▲▼ 调整按钮顺序、添加自定义搜索引擎（名称 + 搜索网址，`%s`/`{q}` 代表搜索词，未写占位符自动追加 `?q=`）、编辑/删除自定义引擎，以及「恢复默认显示与顺序」（自定义引擎保留）。
- **配置存主页 `localStorage`（`ly_engines_v1`）**：隐藏列表、排序、自定义引擎都只影响主页按钮条，不动浏览器真实引擎列表；点内置引擎仍通过 `lianyue.cfg` 桥切换 `SearchService` 默认引擎，自定义引擎只在主页搜索框使用（按模板网址在当前标签页打开）。
- **版本**：插件 manifest 0.3.1 → 0.3.2；`newtab.html` 增管理面板结构，`newtab.css` 增管理面板样式（含 forced-colors 兜底），`newtab.js` 增引擎配置读写、排序/隐藏、自定义引擎增删改、自定义引擎搜索模板。

### 0.9.1 修补 4：面板字体颜色根因修复 + 自定义引擎搜索地址纠正（百度）
- **面板 / 下拉菜单字体发灰根因修复**：`panel` / `menupopup` 按自身 `color-scheme` 解析设计令牌，系统深色时 `--text-color` 变成近白，而 userChrome 又把面板底色压成纯白 → 搜索引擎下拉菜单文字几乎看不见。`userChrome.css` 给 `panel` / `menupopup` / `#urlbar-results` / `#mainPopupSet` 强制 `color-scheme: light`，并明确设定 `--text-color` 等文字令牌，修复文字发灰。
- **百度等自定义引擎先跳首页再搜一遍根因修复**：原来只填首页地址会在末尾机械补 `?q=`，百度不认该参数。现在要求搜索网址含 `%s` / `{q}`；只填百度 / 搜狗 / 360 / 知乎 / B站 / 微博 / 豆瓣 / 淘宝 / 京东 / 维基 / GitHub / YouTube 等常见站点首页时按域名自动换成正确的搜索地址（如 `https://www.baidu.com/s?wd=%s`）；其他无占位符网址直接报错提示，不再静默跳到首页。旧配置里已添加的自定义引擎加载时自动纠正。
- **管理面板「常用」一键添加**：百度 / 搜狗 / 360搜索 / 知乎 / B站 / 微博 / 豆瓣 / 淘宝 / 维基百科。
- **版本**：插件 manifest 0.3.2 → 0.3.3。

### 0.9.1 修补 5：隐私浏览页重新设计 + 去掉隐私图标里的 Waterfox 商标
- **隐私浏览页（about:privatebrowsing）画风重做**：整页换成莲阅浅莲青风格（浅青白渐变 + 柔和径向光晕、原创 84px 莲花 logo `pbm-logo.svg`、深色标语、白色圆角搜索框与说明卡片、隐藏重复标题与推广位）；原狐狸尾巴装饰 `fox-tail.svg` 换成柔和莲瓣水印；修复 Nova 下白底白字与深蓝紫搜索条问题。
- **隐私相关图标里的 Waterfox 商标清理**：`browser\VisualElements\PrivateBrowsing_150.png` / `_70.png` 与 `VisualElements_150.png` / `_70.png` 重绘为原创莲花（jade 圆角底白莲 / 深色底青莲），不再含 Waterfox「W」；`chrome/toolkit/skin/classic/global/icons/indicator-private-browsing.svg` 去紫色改莲青；隐私标签页 favicon `privatebrowsing/favicon.svg` 改为莲阅 jade 莲花。
- **隐私窗口白壳统一**：覆盖 Lepton 默认开启的 `userChrome.theme.private` 紫色私密主题（侧栏底部 `#322560`、地址栏聚焦环紫色、深紫菜单），隐私窗口沿用莲阅白壳与莲青强调色。
- **同步脚本**：`apply-omni-overrides.ps1` 增加 4 个隐私页 override 映射 + 工具包隐私指示图标；`.cache/sync-091e.py` 的 overrides 同步加入 `.svg` 后缀。

### 0.9.2 新增：可选 AI 助手（线路三，默认关闭）
- **版本与包名**：产品版本号 0.9.1 → **0.9.2**（`build-info.json`、`lianyue.cfg` 的 `lianyue.version`、`lianyue.exe` 文件版本 0.9.2.0、关于页）；成品包改名为 `LianYue-0.9.2-win64.zip`，目录 `LianYue-0.9.2-win64\`。
- **内置扩展升级到 0.4.0**：新增 `sidebar_action` 侧栏面板（莲阅 AI）、`scripting` 权限与 `http(s)` 主机权限；新增 6 个文件 `ai-core.js` / `ai-panel.html` / `ai-panel.js` / `ai-settings.html` / `ai-settings.js` / `ai.css`。
- **默认关闭**：出厂没有任何 AI 入口，不配置不联网；开启后在 AI 设置页填 OpenAI 兼容服务地址（预设 DeepSeek / OpenAI / 通义千问 / Kimi / 智谱 / 本地 Ollama / 自定义）、模型名与 API Key（只存本机 `storage.local`，可显示/清空、可测试连接）。
- **入口**：侧栏「总结本页 / 翻译选中 / 解释选中」+ 输入框提问（SSE 流式渲染、可停止/清空）；新标签页「✦ 问 AI」按钮（直接 `sidebarAction.open()` 打开侧栏，失败回退独立面板页）；右键「莲阅」子菜单增加四项 AI 动作。
- **页面正文提取**：`executeScript` 克隆 body 去噪音（script/style/nav/header/footer/aside/form 等），优先 article/main/[role=main]，默认截断 6000 字（可调）；选中文字优先。
- **容错**：读取内置页 / 出错页时给出中文提示；关闭 AI 后按钮与菜单自动消失；mock 服务本地实测通过。

### 产物
- `LianYue-0.9.2-win64.zip` = **75 文件 / 13 目录，140,440,369 字节（133.93 MB）**，`sha256 = F1E3C067D10F766B500BCCBCF09CC19EBE22FDF1F2375053B9D9BDCB1B970880`，`7z t` → `Everything is Ok`
- 修补 5 实测：`-private-window about:privatebrowsing` 为新莲阅隐私页（莲花 logo + 白色搜索框/说明卡片 + 深色标语），隐私窗口外壳白壳莲青，favicon 与任务栏/窗口 VisualElements 图标均为原创莲花、无 Waterfox「W」
- 冷启动实测：莲阅新标签页带引擎切换条（Bing 高亮）+ 「使用 莲阅 搜索」占位符 + 仅 1 个 app-profile 插件且 active；默认引擎 `defaultEngineId=bing`；设置隐私页显示搜索引擎卡片（切 DuckDuckGo 后 `search.json` 变为 ddg）、只读隐私状态卡片 8 行；关于页显示「莲阅版本 0.9.1 / 内核 Gecko 153.8.0」；设置搜索页默认引擎组隐藏、添加搜索引擎按钮仍可见；控制台无 JS 报错
- 修补 6 实测（本地 mock OpenAI，不打外网）：设置页保存后侧栏副标题实时更新为「mock-model · 127.0.0.1:8765」；「测试连接」→「连接成功（20 ms），模型回复：ok」；测试文章页「总结本页」提取正文并流式回复、「翻译选中 / 解释选中」带上选中文本（58 字）、输入框提问正常；新标签页「✦ 问 AI」直接打开侧栏；右键「莲阅」子菜单出现 AI 项；出错页显示中文失败提示

## v0.9 — 去掉自动更新，回到作者手动发版

### 这一版的核心决定
自动更新**不做**。做过一版更新器（见下），能跑通，但下载通道在这边的网络环境下不可用，塞进包里只是给人一个用不了的按钮，所以整块删掉。

### 做过又被删掉的「莲阅更新器」
给后来的人省点事，记录一下这条路走过哪、卡在哪：
- 实现：`LianYueUpdater.exe`（`--check` / `--ui` / `--apply` / `--rollback`），读自己的 `latest.json`（`version` / `url` / `mirrors` / `sha256` / `size` / `pubDate` / `notes`），校验 SHA-256，只替换程序文件并硬跳过 `profile\`、`_updates\`、`_update_backup\`、`update-feed.json`、`*.old`，更新前备份到 `_update_backup\` 可回滚；启动器启动时 `--check`（上限 1.5 秒）+ 发现新版 `--ui`；还加了多源镜像回退、断点续传、以及「源太慢（15 秒不到 48 KB）就换源」的保护。
- 功能验证通过：沙盒里 0.8.3 → 0.9，`--check`=2 → `--apply` `replaced=67 failed=0`，`profile\` 逐字节未变，`update-feed.json` 保留，再 `--check`=0；`--ui` 对话框、`--rollback` 都验过。
- 卡点：**下载通道**。实测（同一台机器、同一时段）GitHub release 直连 **15–19 KB/s**，`ghfast.top` 镜像 77–207 KB/s，其余常用镜像连不上；整包 134 MB，等于十几分钟到两小时，而且长连接容易中途被掐。要真正可用得自建国内 CDN（对象存储），为一个自用浏览器不值当。
- 顺带修掉的真 bug：.NET Framework 默认不开 TLS 1.2，更新器拉 `https://github.com/...` 会报「未能创建 SSL/TLS 安全通道」→ 加 `ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072`。
- 结论：**作者手动发版，用户解压覆盖**。已经发出去的 0.9 包里不含更新器、不含 `update-feed.json`，GitHub Release 也只保留成品包一个资产。

### 这一版实际改动
- **启动器精简**：`LianYueLauncher.cs` 去掉 `TryUpdate()` / `RunAndWait()` / `*.old` 清理，只保留「用 `-profile` 拉起内核 + 转发参数」，`lianyue.exe` 45.5 KB → 44.5 KB，启动不再等网络。
- **出厂 profile 再清一轮**：`app.update.lastUpdateTime.*`、`toolkit.telemetry.cachedClientID` / `cachedProfileGroupID`、`datareporting.dau.*`、`browser.region.update.updated`、`browser.startup.couldRestoreSession.count`、`.startup-incomplete`、`times.json`、`sessionCheckpoints.json`；`sidebar.backupState` 保持启动即展开。
- **版本号 0.9**：目录 `LianYue-0.9-win64`、`build-info.json`、`profile\extensions.json` 路径、快捷方式、`lianyue.exe` 的 PE 资源（0.9.0.0）对齐。
- **构建脚本**：`scripts\make-dist-zip.ps1`（`7z -mx=5` 出成品包，排除缓存 / 会话 / sqlite / 日志 / `_updates\*` / `*.old`，不传参数自动取 `D:\English_Road` 下最新的 `LianYue-*-win64`）；`build-launcher.ps1` 参数化（`-App` / `-Version`，不传就读 `build-info.json`）；更新器专用的 `build-updater.ps1` / `make-update-package.ps1` / `make-latest-json.ps1` 已随更新器一起删掉。
  - 踩坑：PowerShell 的 `param()` 必须是脚本里第一个语句（前面不能有 `$ErrorActionPreference = 'Stop'`），否则报「赋值表达式中出现意外标记」。
- **build-info.json 文案**：`notes` 原来写着「首个带自带更新器的版本」，改成「不做自动更新、升级靠作者发新包、覆盖时保留 `profile\`」；为此重新打包（140,470,106 → 140,470,158 字节）并重新上传，`sha256` 随之更新为 `B1C67D6F…95DBCC`。
- **产物**：`LianYue-0.9-win64.zip` = **81 文件 / 24 目录，140,470,158 字节（133.96 MB）**，`sha256 = B1C67D6F8740F0D8B13251E84144F9B7331CBCF461A02946CBCD716F9095DBCC`，`7z t` → `Everything is Ok`。
- **GitHub Release v0.9** 只保留一个资产：`LianYue-0.9-win64.zip`（更新包 / `latest.json` 已删除）。
- 验证：解压到空目录冷启动，侧栏展开、新标签页正常、无任何更新弹窗；启动 ~2 秒。

## v0.8.4 — 默认竖直标签页 + 侧栏字体根因 + 只留中英语言包

### 默认竖直标签页（启动就是展开的标签列表）
- `distribution\policies.json`（全部 `Status: "default"`，用户仍可改）：
  ```json
  "sidebar.revamp": true,
  "sidebar.verticalTabs": true,
  "sidebar.visibility": "always-show",
  "sidebar.autoHide": false,
  "sidebar.width": 260
  ```
- **启动即展开**：`SidebarState.launcherExpanded` 不跨会话持久化，默认值是 `false`，所以哪怕上面五个 pref 都对了，新装 / 清过 profile 的第一次启动仍然是 **95px 图标 rail**（只有 favicon，没有标题）。真正被读取的是 `sidebar.backupState` 这个 JSON 串（`SidebarManager.getBackupState()` → `SidebarState.loadCurrentState()`），所以把它钉成展开：
  ```json
  "sidebar.backupState": {
    "Value": "{\"command\":\"\",\"panelOpen\":false,\"bookmarksExpandedFolders\":[],\"launcherExpanded\":true,\"launcherVisible\":true,\"launcherWidth\":260,\"expandedLauncherWidth\":260}",
    "Status": "default"
  }
  ```
  `profile\prefs.js` 里也写了同一份（user 值），双保险；用户自己折叠后浏览器写回的 user 值优先。
- `browser.newtab.preload = false`（default）：启动时预加载 about:newtab 的浏览器与首标签换位会偶发白屏（实测 3 次里 1 次），关掉预加载后连续多次启动均正常。

### 「竖直标签页字体显示不出来」的两个根因
1. **配色**：系统是深色时，侧栏/标签条按 `light-dark()` 取深底；旧 `userChrome.css` 给**横向**标签条定的 `#6b7280` 浅灰字被 `!important` 一起套到竖直标签条上 → 灰字压黑底，标题等于消失。
2. **根本没有字**：侧栏停在 95px 折叠 rail，只画 favicon，不画标题（见上一节）。

修法（`profile\chrome\userChrome.css`，用户样式表的 `!important` 能压过 Lepton 作者 sheet 的 `!important`）：
```css
:root {
  color-scheme: light !important;
  --win-sidebar-bgcolor: #f7f8fa !important;
  --win-text-color: #1f2328 !important;
  --sidebar-background-color: #f7f8fa !important;
  --sidebar-text-color: #1f2328 !important;
}
#sidebar-main, #sidebar-box, #sidebar, .sidebar-panel { background-color: var(--ly-bg) !important; color: var(--ly-text) !important; }
#vertical-tabs, #tabbrowser-tabs[orient="vertical"] { --tab-color: #44505c !important; --tab-selected-textcolor: #1f2328 !important; background-color: var(--ly-bg) !important; }
```
实测（系统深色 `AppsUseLightTheme=0`）：侧栏纯白、标签标题「新标签页」黑字清晰、右键菜单中文正常。

### 首屏：真正打开莲阅新标签页（不是内置 Activity Stream）
- 上一版把 `browser.startup.homepage` 锁成 `about:newtab`，以为扩展的 `chrome_url_overrides.newtab` 会接管。**实测这个构建并不会**：`about:newtab` 走 `AboutNewTabRedirector.newChannel()`，直接吐内置 Activity Stream 页；扩展的 override 只是把 `AboutNewTab.newTabURL` 改掉，只有「Ctrl+T / 新建标签页」这类调用方读 `newTabURL` 时才生效。结果首屏是内置页（我们又锁了 topsites/highlights/snippets，看起来就是一片深色空白）。
- 修法：homepage 锁成
  ```json
  "browser.startup.homepage": "moz-extension://8a015735-e046-4e3a-90e8-519bc860c0a5/newtab.html"
  ```
  这个 UUID 在 `profile\prefs.js` 的 `extensions.webextensions.uuids` 里已固定（不含绝对路径，换目录/换机器都可用）。
- 地址栏观感：新增两条 userChrome 规则 `#identity-box.extensionPage { display: none !important; }` 和 `#urlbar[pageproxystate="invalid"] #identity-box`，去掉首屏那个「扩…)」扩展标识。
- 顺手修占位符：`browser.urlbar.placeholderName` 从「莲阅搜索」改成「莲阅」——模板本身是「使用 {name} 搜索」，原来显示成「使用莲阅搜索搜索」。

### 语言包裁剪：只留中文 + 英文
- 两个 `omni.ja` 只保留 `localization/zh-CN` 与 `localization/en-US`，其余 140 个语言目录全部删除（按条目 NoCompression 逐条重建）：
  | 文件 | 条目 | 体积 |
  | --- | --- | --- |
  | `omni.ja` | 23013 → **9153** | 146,264,527 → **70,106,544**（-72.63 MB） |
  | `browser/omni.ja` | 32951 → **12091** | 155,188,603 → **93,389,544**（-58.94 MB） |
- 合计 **省 131.6 MB**；`7z t` 两个 jar 均 `Everything is Ok`；启动、设置页（账户与同步 / 默认浏览器）中文正常。

### 出厂 profile 清理
- 删掉 51 条测试/自动化残留 pref（`focusmanager.testmode`、`dom.max_script_run_time=0`、`dom.disable_open_during_load=false`、`%(server)s` 假遥测/扩展 URL、`geo.provider.testing`、`sanity-test.*`、`security.fileuri.strict_origin_policy=false` 等），这些会让浏览器「允许弹窗 / 不报卡死 / 连假服务器」，不该随包发出去。
- 默认窗口尺寸 1280×820（原 xulstore 是 720×491）。
- 删除 `profile\sessionstore-backups`、`sessionCheckpoints.json`、测试用的 `diag.html`，出厂是干净的首启状态。

### 版本号 0.8.4
- 目录 `LianYue-0.8.3-win64` → `LianYue-0.8.4-win64`；`build-info.json` 版本 0.8.4 并写 notes；`profile\extensions.json` 里 `path` / `rootURI` 同步改新目录；`莲阅浏览器.lnk` 重新指向新目录的 `lianyue.exe`。

### 出厂 profile 深度清理 + 地址栏占位符锁定
- `profile\prefs.js` 再清掉 77 条「机器专属 / 每次启动都会变」的值：`sanity-test.*`、`app.update.lastUpdateTime.*`、`app.update.migrated.updateDir3.*`、`toolkit.telemetry.cachedClientID/ProfileGroupID`、`datareporting.dau.*`、`browser.contextual-services.contextId*`、`browser.newtabpage.activity-stream.impressionId`、`dom.push.userAgentID`、`identity.fxaccounts.account.device.name`（里面是「<机器名> 在 … 上使用的莲阅」，不该跟着分发包走）、`waterfox.blocker.globalStats`、`security.notification_enable_delay` 等。分发包里不再带别人的画像/机器名。
- 删掉运行期目录：`jumpListCache`、`settings`、`shader-cache`、`storage`、`datareporting`、`extension-store*`、`gmp-gmpopenh264`、`security_state`、`safebrowsing`、`bookmarkbackups`、`waterfox-blocker`、`sessionstore-backups`、`*_cache.json`、`addonStartup.json.lz4`、`AlternateServices.bin`、`SiteSecurityServiceState.bin` 等（首次启动自动重建）。`extensions/`、`extensions.json`、`prefs.js`、`xulstore.json`、`search.json.mozlz4` 保留。
- **占位符被策略改回 Bing 的坑**：policies 里 `"SearchEngines": {"Default": "Bing"}` 会在启动后把 `browser.urlbar.placeholderName` 写成 `"Bing"`，于是地址栏变成「使用 Bing 搜索，或者输入网址」。只改 user 值 / `lianyue.cfg` 默认值都会被盖掉 → 改成在 policies 里 **locked**：
  ```json
  "browser.urlbar.placeholderName": { "Value": "莲阅", "Status": "locked" },
  "browser.urlbar.placeholderName.private": { "Value": "莲阅", "Status": "locked" }
  ```
- 打包：`7z a -tzip -mx=5` 加上更严的 `-xr!` 排除（缓存 / 会话 / sqlite-wal / jumpListCache / 上述运行期文件），产出 **81 文件夹条目 / 13 层目录、140,468,172 字节（133.96 MB）**（当时不含更新器，最终包见本节末），`sha256 = 53C60A21E364C6D0D41C938C7FC929E94DC767D692C01F5CC7EF650C7947A1B4`，`7z t` → `Everything is Ok`。
- 复测：把 zip 解压到空目录当「全新用户」冷启动 → 白外壳 + 竖直标签展开（「新标签页」「新建标签页」标题可读）+ 莲阅新标签页 + 占位符「使用 莲阅 搜索，或者输入网址」；停留 45 秒再退出，占位符不回退。

### 设置页改造：账户页变「浏览器」、Feeds 移出、密度删除、色彩方案重做、网站语言裁剪
- **账户与同步 → 「浏览器」**：`identity.fxaccounts.enabled = false`（locked）让 `account` / `accountDisabled` / `sync` 三个设置组整体隐藏；`preferences.js` 的 `CONFIG_PANES.sync` 与 `preferences.xhtml` 的 `#category-sync` 换成新消息 `lianyue-pane-browser-title` + `category-general.svg`，页面只留「默认浏览器 / 导入浏览器数据 / 配置文件 / 备份」四组；工具栏与主菜单里的 FxA 入口用 `userChrome.css` 兜底隐藏。
  - 踩坑 1：不能整块删掉 sync pane —— 默认浏览器、导入数据、配置文件、备份都挂在这个 pane 上，删了就没地方「设为默认浏览器」。
  - 踩坑 2：`preferences.js` 的 `init_all()` 在 settings-redesign 下会强制给 `#category-sync` 覆盖 `data-l10n-id` 与 `iconSrc`，只改 xhtml 会被盖回去（第一次改完仍是人像图标 + 空白标题）。
  - 踩坑 3：页头 `<moz-page-header>` 需要带 `.heading` 的 Fluent 消息，`pane-general-title` 只有普通值，渲染成空字符串（只剩图标），所以新建了同时带 `.heading` / `.title` 的消息。
- **Feeds 从设置里移出**：`WaterfoxSettingsPanes.mjs` 删掉 `paneFeeds` 的 pane 配置与 `category-feeds` 导航按钮创建块（连同按需注入的 `browser/waterfox/feeds-preferences.ftl`）。**说明**：Feeds 是 Waterfox 内置设置页、不是扩展，`about:addons` 里从来没有它，所以没法真正「搬到扩展与主题」；入口仍是工具栏的订阅按钮，只是设置页不再出现。
- **界面密度删除**：`waterfoxAppearance.mjs` 删掉 `waterfox-density` 的 setting 与 item（`browser.uidensity` 只留 default 0），「浏览器样式」下面只剩 nova / proton / photon。
- **色彩方案重做**：原 12 色依赖 AMO 主题 `waterfox-dynamic-theme@browserworks.org`（离线必坏、还要联网装主题），换成莲阅自带三色 —— 莲青 `#2f8f86` / 藕荷 `#b9668a` / 墨莲 `#414f5c`，纯本地 CSS 变量、不联网；同时删掉该组所有 `supportPage: "waterfox-…"`，页面上不再有跳水狐支持页的「详细了解」。
  - 设置页链路：`waterfoxAppearance.mjs` 在文档根写内联 `--lianyue-accent*`（覆盖 `preferences.css` 的兜底值），并 `Services.prefs.addObserver("lianyue.accent.", …)`；`preferences.css` 把 `--color-accent-primary` / `--button-background-color-primary*` / `--focus-outline-color` / `--link-color*` / `--tab-selected-outline-color` 映射到这几个变量。
  - 浏览器窗口链路：`lianyue.cfg`（AutoConfig）监听 `lianyue.accent.*`，把 `--ly-accent*` 写到 `navigator:browser` 根元素；`userChrome.css` 再映射 `--color-accent-primary`、地址栏聚焦边框、竖直标签选中底色。
  - 踩坑：`@media (-moz-bool-pref: …)` 在这个构建里完全不评估（author sheet 和 user sheet 都插了 magenta 描边探针，截图里都没有），所以配色只能走「JS 写内联变量」。
- **「网站语言」列表裁剪**：设置页那个语言下拉来自根 `omni.ja` 的 `res/language.properties`（287 条 `xx.accept=true`），跟语言包无关；只留 `zh-cn / zh-tw / zh-hk / en-us / en-gb / en` 六条（文件 127 字节），「添加语言」下拉不再列 180 多种语言。
- **彻底关掉自动更新（防止被上游更新成 Waterfox）**：三层保险
  1. `distribution\policies.json` 新增官方策略 **`DisableAppUpdate: true`**（`UpdateService` 直接短路，`about:preferences` 的更新区也消失）；
  2. 同一份 policies 里把 `app.update.url` / `url.manual` / `url.details` 锁成空串，`app.update.enabled` / `auto` / `background.enabled` / `service.enabled` / `staging.enabled` / `langpack.enabled` / `checkInstallTime` 全部 `locked=false`（共 60 条 Preferences）；
  3. `lianyue.cfg`（AutoConfig）里再加 11 条 `lockPref("app.update.*")` —— 即使有人删掉 `policies.json`，更新检查也发不出去。
  另外确认过：便携版没有 `MozillaMaintenance` 服务、没有 Waterfox/Mozilla 计划任务（后台更新器没有注册入口），`updates\` 目录不存在，`application.ini` 的 `[AppUpdate] URL=` 为空。
- **首启动侧栏兜底展开**：实测新解压的便携版第一次打开时侧栏是 95px 折叠态 —— 上游 `sidebar.backupState` 预置值在部分首启动路径里会被忽略，并回写成 `launcherExpanded:false, launcherWidth:47`。于是在 `lianyue.cfg`（AutoConfig）里加 `lyExpandSidebar()`：窗口 `load` 后若 launcher 仍是折叠态，调 `SidebarController._state.updateVisibility(true, true)` 展开，并用 `lianyue.sidebar.expanded` 标记「每个 profile 只做一次」——之后完全尊重用户自己的收起/展开，不会每次启动都强行展开。
- **顺手关掉「您的浏览器正由组织管理」横幅**：出厂 `policies.json` 只是用来预置默认值，不是企业托管，所以 `preferences.js` 的 `maybeDisplayPoliciesNotice()` 直接 return，设置页顶部不再有那条灰条。
- 重新打包：**81 文件条目 / 13 个目录，140,468,172 字节（133.96 MB）**（当时不含更新器，最终包见本节末），`sha256 = 53C60A21E364C6D0D41C938C7FC929E94DC767D692C01F5CC7EF650C7947A1B4`，`7z t` → `Everything is Ok`；zip 里的两个 `omni.ja` 与磁盘版本逐字节一致。
- 验证：从新包解压到空目录首启动，`about:policies` 显示 `DisableAppUpdate = true`，`about:config` 里 `app.update.auto` / `app.update.background.enabled` / `app.update.checkInstallTime` 均带锁图标且为 false。
- 验证：从 zip 解压到空目录首启动，侧栏直接是展开态（标签标题可见）；另外三色配色、语言下拉、设置页都复测过。
- 验证：语言下拉只剩中英 6 项；设置首栏变齿轮 +「浏览器」；「浏览器样式」下无界面密度；三色配色实测（设置页聚焦框 / 按钮 / 导航胶囊 + 浏览器地址栏聚焦边框都随色切换）；Feeds 导航项消失；顶部无「由组织管理」横幅。

### 莲阅更新器：0.8.4 起自带自更新（只换程序文件，绝不动 profile）
- **为什么自己写**：Firefox / Waterfox 的更新走 MAR + Mozilla 私钥签名，重打包的产物永远验不过；而且它一更新就是把莲阅改回 Waterfox。所以上游更新器彻底关掉（三层保险，见上一节），换成自己的通道。
- **`LianYueUpdater.exe`**（`updater\LianYueUpdater.cs`，csc + WinForms，60 KB）：
  - `--check` 静默检查（退出码 2 = 有新版本）、`--ui` 弹对话框、`--apply <zip>` 手工套包、`--rollback` 回滚、`--version`。
  - 只认自己的 `latest.json`（`version` / `url` / `sha256` / `size` / `pubDate` / `notes`），**校验 SHA-256**，对不上就删包报错，不碰安装目录。
  - 替换清单硬编码跳过：`profile\`、`_updates\`、`_update_tmp\`、`_update_backup\`、`update-feed.json`、`update-skipped.txt`、`update.log`、`*.old` —— **用户的书签 / 设置 / 历史 / 密码 / 扩展一行都不写**。
  - 被占用的文件（`lianyue.exe` 自己）先改名 `.old` 再写入；启动器下次启动时清掉 `*.old`。
  - 更新前把程序文件备份到 `_update_backup\`，坏了可以 `--rollback`。
  - 检查结果缓存 6 小时（`_updates\check-cache.txt`），**本地版本一变缓存立即作废**，不会「更新完还提示更新」。
- **`lianyue.exe` 启动器重写**：启动前先 `LianYueUpdater.exe --check`，**最多等 1.5 秒**（超时就杀进程直接开浏览器，断网不会卡启动）；退出码 2 才调 `--ui` 弹窗。更新完成后由启动器继续用新文件拉起内核，避免二次启动竞态。
- **`update-feed.json`**：更新源配置（`feed` / `enabled` / `timeoutMs` / `keepDownloads`），默认指向 `https://github.com/Leeann323/lianyue/releases/latest/download/latest.json`；仓库还没发布时 404 会被静默忽略（实测 `update.log` 里只有一行 `feed fetch failed: 404`）。
- **`scripts\make-update-package.ps1`**：用 `robocopy` 出「只含程序文件」的更新包（排除 profile / 运行期目录 / 日志 / `*.old` / 用户自己的 `update-feed.json`），压平铺 zip，同时生成 `latest.json`（版本号读 `build-info.json`，说明文字读 `-NotesFile`）。
  - 踩坑：PowerShell 里**逗号优先级高于 `+`**，用 `@('  "version": "' + $ver + '",')` 拼 JSON 会把值拆成独立数组元素、`-join` 后再插一层换行 → 改成 here-string 模板 + `.Replace()`。
- 端到端验证：沙盒里把版本改成 0.8.3，用本地 `file:///` feed + 真更新包跑 `--check`（退出码 2）→ `--apply`（`replaced=67 failed=0`，版本变 0.8.4，`profile` 里的标记文件与 `prefs.js` 一字未改，`update-feed.json` 保留）→ 再 `--check`（退出码 0）。
- 真机验证：安装目录双击 `lianyue.exe`，1.8 秒出窗口、侧栏展开、无更新源时不弹任何框；`--ui` 对话框截图确认标题 / 副标题 / 说明框 / 三个按钮排版正常（顺手去掉说明框的全选高亮：`TabStop=false` + `Select(0,0)`）。
- 重新打包（含 `LianYueUpdater.exe` + 新 `lianyue.exe` + `update-feed.json`）：**83 文件条目 / 24 个目录，140,506,567 字节（134.00 MB）**，`sha256 = 5ED3AD0D1A29C1FF58DF76AEF909EA43BB808F8D3C820EA8BD0C4D084AD89010`，`7z t` → `Everything is Ok`。
- 说明文档：`docs\UPDATE.md`（更新器原理 / `latest.json` 格式 / 发布流程 / 回滚 / 排错）。

## v0.8.3 — B 方案：omni.ja 全量品牌化 + 中文界面补齐

### 去水狐化：界面里所有会跳到 waterfox.com 的入口全部拆掉
- **目标**：用户点「帮助」「关于」「更新失败 → 更多信息」「隐私声明」等任何地方，都不再被送到 Waterfox 的站点。
- **清理清单**（直接在 `browser\omni.ja` 里改写 8 个条目）：
  - `defaults\preferences\00-general.js`：`app.support.baseURL` → 本项目仓库（「帮助」入口）
  - `defaults\preferences\firefox-branding.js`：`app.update.url.manual` / `app.update.url.details` / `app.releaseNotesURL` / `.aboutDialog` / `.prompt` / `startup.homepage_override_url` 等 7 个 waterfox.com 链接 → 空值（点了不再跳转）
  - `defaults\preferences\01-services.js`：`extensions.systemAddon.update.url` → 空，并关掉 systemAddon 静默更新
  - `defaults\preferences\04-dns.js`：`network.trr.ohttp.relay_uri`（Waterfox 的 OHTTP 中继）→ 空
  - `chrome\browser\content\browser\aboutDialog.xhtml`：底部「条款 / 隐私」两个链接删除；社区链接改指本项目；整段被注释掉的 `contributeDesc`（`buymeacoffee.com/waterfox` 捐款 + `github.com/BrowserWorks/waterfox`）删除
  - `chrome\browser\content\browser\search\BrowserSearchEngines.json`：删掉 Waterfox 的 `wps` 引擎，所有引擎的 `urls.suggestions`（指向 `search.waterfox.com/autocomplete`）删除 → 保留 6 个引擎，地址栏建议不再回传 Waterfox
  - `chrome\browser\content\browser\waterfox\settings\waterfoxDataCollection.mjs`：设置 →「数据收集」那页的隐私声明链接 → 本项目仓库
  - `modules\internal\RemoteResources.sys.mjs`：广告拦截器的两个远程规则包地址（`aus.waterfox.com`）→ 空；同时在 `lianyue.cfg` 里 `waterfox.blocker.remoteResourcesEnabled = false`，只用随包内置规则，不再连 waterfox 服务器
- **复查**：全量扫描两个 jar 的文本条目（js / mjs / xhtml / ftl / properties / html / css / json），含 `waterfox|browserworks` 的 URL 从 17 个降到 **1 个**：`about:buildconfig` 里的 SourceStamp 提交链接（MPL-2.0 要求的源码溯源，只在「构建信息」页显示，不会主动弹出），保留。

### 删掉「打开新网页后弹出来的那个界面」
- **是什么**：Waterfox 的**大版本升级浮层**（消息 id `WATERFOX_153_UPGRADE`）。大版本第一次启动时，它会自己开一个 `about:home` 标签页，再弹一个介绍「外观 / 标签页 / 拦截器 / 搜索」的浮层；浮层标题用的是 Waterfox 自带的 Archivo 西文字体（只有拉丁字形，中文标题会掉字形、串字体 —— 看着就是「字体显示错误 / 显示不出来」）。
- **修法**：`lianyue.cfg` 里锁死
  ```js
  lockPref("browser.startup.upgradeDialog.enabled", false);
  lockPref("browser.startup.upgradeDialog.version", 999);
  ```
  前者关开关，后者把「已展示过的版本号」顶到 999，将来 Waterfox 再抬版本也不会重弹。
- **代码位置**：`modules\BrowserGlue.sys.mjs` 的 `_maybeShowDefaultBrowserPrompt()` → `_showUpgradeDialog()`，`WaterfoxUpgradeMessage.enabled` 读的就是上面那个 pref；`DIALOG_VERSION = 153`。

### 字体：这一版没有改动任何字体设置
- 复查结果：`chrome\userChrome.css` 与 `newtab.css` 里没有 `font-family`；两个 jar 的 zh-CN 语言包共 11,997 条 l10n id，与界面里实际用到的 `data-l10n-id` 一一对得上（只差 3 条：`about:buildconfig` / `safeMode` / iCloud 密码弹窗，平时看不到），没有「中文为空」的条目。
- 实测标签页右键菜单 15 项（含「关闭标签页(C)」「刷新标签页(R)」「批量关闭标签页(M)」…）全部正常显示。所以「关闭标签页字体显示不出来」不是 l10n 缺字，最可能是上面那个升级浮层的排版/字体问题 —— 它现在已经被整个关掉了。

### 设置页：删掉「版本更新」，页面风格只留「跟随系统」
- **版本更新整段消失**：`about:preferences#about` 里那一整块（当前版本状态、安装方式、自动下载/检查更新、更新历史）是 `preferences\config\about-firefox.mjs` 注册的 `updates` 组。**不能删注册**——`preferences.xhtml` 里有 hidden 占位 `<html:setting-group groupid="updates">`，`SettingGroupManager.get("updates")` 找不到会 throw，整页渲染失败（之前把 `appearance` 组删掉就遇到过整页空白）。所以改成在 `chrome\browser\skin\classic\browser\preferences\preferences.css` 追加：
  ```css
  setting-group[groupid="updates"] { display: none !important; }
  ```
  实测「关于莲阅」页只剩「莲阅支持 / 获取帮助」。副作用：这一页不再显示版本号（版本号在「帮助 → 关于莲阅」和 `about:support` 里仍然可见）。
- **页面风格只剩跟随系统**：界面上原来有两个三选一的「明暗风格」控件，现在都拆掉，默认一律跟随系统。
  1. Firefox 的「网站外观」（自动 / 浅色 / 深色，写 `layout.css.prefers-color-scheme.content-override`）：`preferences\config\appearance.mjs` 里删掉 `control: "moz-visual-picker"` 那个 item（5820 → 4591 字节），保留 `appearance` 组的注册（否则同样整页崩）。
  2. Waterfox 的「主题模式」（系统主题 / 亮色模式 / 暗色模式，写 `browser.theme.waterfox.mode`）：`waterfox\settings\waterfoxAppearance.mjs` 里删掉 `waterfox-theme-mode` item（16522 → 16197 字节），同一个组里的「主题配色」色板（默认 / 烟灰 / 灰白 / 太阳 / …12 色）保留，仍可选。
- **默认值也钉在跟随系统**（`distribution\policies.json`，locked）：
  ```json
  "browser.theme.content-theme": 2,                            // 网页跟随系统明暗（关键开关）
  "layout.css.prefers-color-scheme.content-override": 2,        // 网站外观 = 跟随系统
  "browser.theme.toolbar-theme": 1                              // 外壳永远浅色（莲阅白）
  ```
  `browser.theme.waterfox.mode` 不写用户值，它的默认值就是 `"system"`（`WaterfoxThemeColors` 里 `DEFAULT_MODE = "system"`），没选中任何配色时连 Waterfox 动态主题都不挂载，完全走原厂默认。
- **文案跟着改**：`localization\{zh-CN,en-US}\browser\waterfox\appearance.ftl` 里「色彩方案」的说明原来写着「…以及是否跟随系统改变主题」（控件没了，话说一半），改成「选择莲阅的色彩方案；明暗始终跟随系统。」
- **白天/黑天实测**（`prefers-color-scheme` 测试页，改 `HKCU\...\Themes\Personalize\AppsUseLightTheme` 后广播 `WM_SETTINGCHANGE` 再冷启动）：
  - 系统深色（`AppsUseLightTheme=0`）→ 网页显示 **DARK 深色页面**，外壳（标签栏 / 工具栏 / 地址栏）仍是莲阅白；
  - 系统浅色（`AppsUseLightTheme=1`）→ 网页显示 **LIGHT 浅色页面**，外壳同样白色；
  - `about:` / `chrome://` 内部页（设置页等）在系统深色下仍保持白底黑字，靠 `profile\chrome\userContent.css` 的 `:root { color-scheme: light !important; }`（配合 policies 里已开的 `toolkit.legacyUserProfileCustomizations.stylesheets`）。
- **下次构建不复发**：新增 `scripts\apply-omni-overrides.ps1` + `overrides\omni\`（存 4 个改好的文件 + CSS 追加规则），对任意 `browser\omni.ja` 重放同样的改动；改完记得删 `<profile>\startupCache`，否则旧 JS 模块还在缓存里。

### 首页：解压到别的目录不再变死页面
- **问题**：`distribution\policies.json` 里 `browser.startup.homepage` 被写成了**构建机的绝对路径** `file:///D:/English_Road/.../dist/LianYue-0.8.3/newtab/newtab.html`，而且是 `locked`。别人把 zip 解压到任何别的目录，这个路径不存在 → 开窗就是错误页，且因为被锁定，用户改不回来。
- **根因**：`scripts/rebrand.ps1` 在打包收尾时用 `$out`（构建机输出目录）拼出 `$homeUrl` 再写进 policies.json，每打一次包就把源文件里正确的 `about:newtab` 覆盖掉。所以「手改源文件」的修法下次构建会失效。
- **修法**：
  - `scripts/rebrand.ps1` 不再拼绝对路径，固定写 `about:newtab`（内置新标签页已被我们的扩展用 `chrome_url_overrides.newtab` 接管，所以 `about:newtab` 就是莲阅新标签页，且可移植）；
  - `dist\LianYue-0.8.3\distribution\policies.json` 已改回 `about:newtab`；
  - 打包排除清单里补了 `profile\compatibility.ini`（记录构建机 `LastAppDir`）与 4 个运行期 sqlite（`formhistory` / `protections` / `storage` / `storage-sync-v2`，打包时被进程占用，且属于个人数据）。
- **验证**：把 zip 解压到全新目录（`.cache\ziptest3`）双击 `lianyue.exe` → 直接是莲阅新标签页（搜索框 / 8 个快捷方块 / 「编辑」/ 页脚标语），不是错误页；再把 `profile\extensions.json` 里的扩展路径改成不存在的盘符模拟「另一台机器」→ Firefox 自己修复路径，页面照常。



### 窗口边框：去掉四周白圈和顶上那条黑线
- **现象**：窗口四边各有一条 4px 的纯白圈，白圈内侧还有一条近黑（`#08121f`）的 1px 线；窗口最顶上另有一条 3px 深色带。
- **根因**（`browser.nova.enabled` 新布局）：
  - `#browser` 带 `padding: var(--chrome-window-gap)`，内容块 `.browserContainer` 带 `1px solid var(--chrome-content-separator-color)` 和圆角；
  - 之前把 `#browser` 强制成 `#ffffff`，这圈 padding 就成了白圈；
  - `--chrome-content-separator-color` 跟着**系统深色主题**算成 `#08121f`，卡片边就成了一条黑线；
  - 窗口顶上那条深色带是 `body` 底色（同样来自深色主题）。
- **修法**（只改颜色，不动宽度与圆角，布局仍是原厂 Nova）：
  - `#browser` 底色改 `--ly-bg`（`#f7f8fa`，与工具栏同色）→ 白圈消失；
  - `:root` / `body` 底色改 `--ly-bg` → 顶部深色带消失；
  - `--chrome-content-separator-color` 改 `--ly-border`（`#e3e6ea`）→ 黑线变浅灰细线；
  - `#appcontent` / `#tabbrowser-tabbox` / `#tabbrowser-tabpanels` 底色改透明，避免圆角处露出白角。
- **另一条漏网的黑线**：窗口非最大化时，工具箱顶上有一条 `0.5px` 的 `ActiveBorder` 顶线，来自 Waterfox 的 Lepton 主题 `lepton/chrome/compatibility.css`（`border-top: 0.5px solid rgb(47,47,47) !important`，由 `userChrome.compatibility.os` 控制）。作者样式的 `!important` 在层叠里压过用户样式表的 `!important`，CSS 盖不住，所以改在 `lianyue.cfg` 里关掉这个兼容模块（Win11 上它只影响这一条线）。
- **验证**：实测 1200×820 普通窗口与最大化两种状态，从外到内依次是「窗口阴影 → `#f7f8fa` 4px 外圈 → `#e3e6ea` 1px 细线 → 内容」，纯白与近黑像素为 0。



### 商标清理边界：只清「会被弹出来」的地方
- **审计方法**：把 `omni.ja` / `browser\omni.ja` 里 23,013 + 32,951 个条目全解压，按大小写敏感匹配 `\bWaterfox\b` 和 `水狐`，再单独统计厂商名 `BrowserWorks`（Waterfox 的公司名，属于同一族商标）。
- **审计结果**：zh-CN + en-US 里 `Waterfox` 只剩 **2 个文件 / 4 处**，都是 `brand.ftl` 的 `trademarkInfo`（关于 → 许可信息里的商标归属声明）；其余 1,645 个文件、5,963 处都在 **其它 140 个语言包**里。
- **真正没清的是厂商名 `BrowserWorks`**：1,567 个文件、2,977 处，其中 zh-CN 有 **17 个文件**是用户真能看到的（证书错误页、附加组件页、应用菜单「尝试 BrowserWorks 的其他保护工具」、地址栏建议、默认收藏夹、about:support / about:telemetry / aboutMozilla、`BrowserWorks Monitor/VPN` 等）。
- **处理**：`rebrand-omni.ps1` 的 zh-CN / en-US 批量规则各加一条 `BrowserWorks → 莲阅 / LianYue`，只作用于这两个语言的可见文案；本次对两个 jar 直接补跑，zh-CN 共 **17 个文件 / 35 处**改写。
- **明确保留（不干扰正常使用，不动）**：
  - `trademarkInfo`（商标声明，MPL/商标合规要求，只在「许可信息」里出现，不会弹出）
  - `license.html`、`buildconfig.html`（许可全文与构建信息）
  - `application.ini` 的 `RemotingName=waterfox`、`SourceRepository` / `SourceStamp`
  - pref / 目录级的内部标识：`waterfox-blocker-*`、`browser.migration.waterfox_version`、`profile\waterfox-blocker\`
  - 其它 140 个语言包（界面语言被策略锁定为 zh-CN，不切语言就看不到）
- **验证**：复扫 zh-CN + en-US，`Waterfox` / `BrowserWorks` 仅剩两个 `brand.ftl` 的 `trademarkInfo`；启动实测首页、设置页、证书页均正常。

### 对比度：改回「只动原厂变量」
- 之前那套「图标统一 `#2a3138` + `fill-opacity: 1` + 失焦不变淡 + 禁用态 45% + 标题栏按钮全部重写」覆盖了 Firefox 自己的状态样式，属于改得多、容易和上游打架的写法。
- 现在 `chrome/userChrome.css` 只留 **一条**：
  ```css
  :root { --toolbarbutton-icon-fill: #3a4550 !important; }
  ```
  这就是上游浅色主题本来用的上色机制，只把颜色调深一档；`fill-opacity`、焦态、禁用态、hover、窗口按钮字形一律交回浏览器自己管。
- 实测（2200×1520 @200% DPI）：首页、设置页、后退/前进/刷新/「+」/窗口三键均正常可辨，且没有再出现某颗按钮固执地过深或过浅。
- 新标签页那套（底色 700 级深色 + 白字 ≥4.5:1）保留 —— 那是我们自己的页面，不涉及覆盖上游样式。

### 对比度修复：主页面快捷入口 + 工具栏按钮
- **现象**：新标签页上快捷入口的小方块、以及工具栏的刷新 / 「+」新标签 / 标签页图标 / 右上角最小化-最大化-关闭，会一会儿清楚、一会儿发灰，看着像「对比度老变」。
- **原因 1（页面）**：快捷入口方块底色来自 `newtab.js` 的 `PALETTE`，是浅粉彩（`#d9c48a`、`#b8bcc4`、`#7ec8c8` …），白字压上去只有 1.9:1～2.4:1；颜色又按名字哈希取，改个名字就换色，所以每块深浅还不统一。
  - 现在改成 700 级深色（`#0f766e` / `#1d4ed8` / `#6d28d9` / `#b45309` / `#0369a1` / `#9d174d` / `#155e75` / `#374151`），白字全部 ≥ 4.5:1（WCAG AA）；首字母加粗到 700，方块补 1px 内描边。
- **原因 2（浏览器外壳）**：Waterfox 浅色主题把工具栏图标的 `fill-opacity` 压到 ~0.5，再叠上我们的 `#f7f8fa` 浅灰底；窗口失焦时浏览器还会再降一档不透明度 —— 同一颗按钮就「有时看得见、有时看不见」。
  - `chrome/userChrome.css` 新增「图标对比度」段：图标统一 `#2a3138`、`fill-opacity: 1`、失焦不再变淡；只有真正的 disabled 按钮（没有历史的上一页/下一页）保留 45% 灰，留下「能不能点」的区分。
  - 顺带修好：标签页 favicon 不再半透明；按 Alt 弹出的菜单栏文字用 `#1f2328`；窗口关闭按钮 hover 时图标转白。
- **验证**：headless 截 `newtab.html`（1000×700）+ 实机窗口截图（2200×1520，200% DPI）修前修后对比，方块文字与工具栏图标都由「灰到看不清」变成深色可读；zip 内 `newtab/newtab.css`、`profile/chrome/userChrome.css` 的 MD5 与源文件一致。

### 发布包修正（zip 结构与卫生）
- **之前 zip 里多套了一层目录**：`LianYue-0.8.3-win64.zip` 解压出来是 `dist\LianYue-0.8.3\...`，因为打包时用的是绝对路径 `(Join-Path $out "*")`。改为 `Push-Location $out` 之后用 `"*"` 打包，解压即可得到扁平根目录（`lianyue.exe` 就在第一层）。
- **打包时混进了 profile 的运行期数据**：缓存 `cache2`(43 MB)、`startupCache`(19.5 MB)、`storage`(14 MB)、`waterfox-blocker`(18.5 MB)、`safebrowsing`、`security_state`、`places.sqlite`/`favicons.sqlite`(各 5 MB)、`cookies.sqlite`、`logins.db`、`key4.db` 等全部被打进 zip，条目数 1172。现已在 `scripts\rebrand.ps1` 的 zip 步骤加 `-xr!` 排除清单，条目数降到 129，体积 **231 MB → 160 MB**（也解释了 0.7.4 的 181.6 MB 与 231 MB 的差额）。
- **发布包不再携带个人数据**：去掉 `places.sqlite` 后，首次启动会按 `omni.ja` 的默认收藏夹重建（正好是「莲阅」那一组：必应 / 知乎 / 哔哩哔哩 / 维基百科 / GitHub）。
- **验证**：把 zip 解到 `.cache\ziptest` 后直接双击解压出来的 `lianyue.exe`，进程以 `lianyue-core.exe -profile <解压目录>\profile` 启动，窗口标题「新标签页 — 莲阅浏览器」，`browser/omni.ja`(155,261,568 B) 与 `omni.ja`(146,264,599 B) 在 zip 内与磁盘逐字节同尺寸。

### B 方案做了什么（内核层品牌化）
- 之前只改了「A 路线」能碰到的地方（exe 资源、application.ini、覆盖层）。这次直接重打包 Gecko 的 `omni.ja`，把内核里残留的 Waterfox 品牌换成莲阅：
  - `localization/{zh-CN,en-US}/branding/brand.ftl`：整份重写（品牌名 + 商标归属声明）
  - `chrome/*/locale/branding/brand.properties`：**142 个语言**全部重写为 `莲阅 / 莲阅浏览器`（切语言也不会变回 Waterfox）
  - `chrome/{zh-CN,en-US}/locale/browser/appstrings.properties`：错误页文案（「莲阅无法在 %S 找到该文件。」等，zh-CN 12 条 / en-US 12 条）
  - `localization/zh-CN/**`、`chrome/zh-CN/**`：批量 `Waterfox` / `水狐` → 莲阅
  - `localization/en-US/**`、`chrome/en-US/**`：批量 `Waterfox` / `Firefox` → LianYue
  - 根 `omni.ja`（toolkit）里的 zh-CN 文案同样处理（aboutAddons / aboutTelemetry / brandings / global appstrings）
- 图片全部换成莲花素材：`about-logo.png` / `@2x` / `.svg`、`about-logo-private.png` / `@2x`、`about.png`、`icon16/32/48/64/128.png`、`about-wordmark.svg`、`firefox-wordmark.svg`（新做的单色字标 `assets/icon/lianyue-wordmark.svg`，跟随 `context-fill`）、`background.svg`（新做的浅色 about 背景 `assets/icon/lianyue-background.svg`）
- `default-bookmarks.html`：Waterfox 收藏夹（官网 / Source / BrowserWorks / BlueSky / Mastodon / Reddit）整块换成莲阅收藏夹（必应 / 知乎 / 哔哩哔哩 / 维基百科 / GitHub）
- `onboarding.html` 的 `alt="Waterfox"` → `alt="莲阅浏览器"`

### 中文界面补齐（上游 zh-CN 只译了一半）
- 上游 zh-CN 的 `waterfox/*.ftl` 有大量缺口，设置界面会整段回退英文。这次按「缺什么补什么」补齐：
  - `tabs.ftl`：整份重写（「标签页与浏览」面板全中文，分组名改为「莲阅标签页」）
  - `appearance.ftl` +161 条（界面密度、配色名称、界面自定义 100+ 项）
  - `tree-tabs.ftl` +38、`passwords.ftl` +26、`aboutcfg.ftl` +31、`aboutDialog.ftl` +10、`onboarding.ftl` +33、`privacy.ftl` +3、`settings.ftl` +1、`private-tabs.ftl` +1
- 新增 `assets/i18n/zh-CN/{replace,append}/` 目录：`replace/` 整份替换、`append/` 只补缺失键，全部由 `scripts/rebrand-omni.ps1` 写回 jar，以后继续加译文只需往目录里放文件
- 中文排版：原文里 Waterfox 两侧的空格在换成中文后成了噪音，脚本自动去掉紧贴中文的 `莲阅 ` / ` 莲阅`，以及 `{ -brand-short-name }` 与中文之间的空格（显示为「莲阅更新时遇到问题」而不是「莲阅 更新时遇到问题」）
- **仍会回退英文**：`feeds.ftl`（RSS 阅读器 47 条）、`feeds-preferences.ftl`（47 条）、`icloud-*.ftl`（106 条，Apple 平台专用，Windows 上不出现）

### 脚本重构
- `scripts/rebrand-omni.ps1` 从「只改 3 个文件」扩成完整 B 流水线：批量规则替换 → 品牌文件整份重写 → 图片 → 收藏夹 → 上游开关 → i18n 覆盖 → **残留复查**（跑完列出 zh-CN / en-US 里还剩多少 Waterfox 字样，除商标归属声明外应为 0）
- 幂等：重复运行结果一致；加 `-Backup` 才留 `omni.ja.orig`（默认不留，省 150 MB）
- 修掉一个坑：`Get-ZipBytes` 对 0 字节条目返回 `$null`（PowerShell 会把空数组变成 null），导致给空 ftl 补译文时崩——改用 `,$array` 强制当一个对象返回

### 升级体验
- 锁定首页的 URL 带版本目录，升级后旧会话里的 `file:///.../LianYue-旧版本/newtab/newtab.html` 会变成错误页。`rebrand.ps1` 现在继承旧 profile 时会清掉 `sessionstore*`，升级后直接打开新首页（书签 / 历史 / 密码照旧保留）

### 验证
- headless 截图：`about:preferences#tabsBrowsing`（全中文 +「莲阅标签页 / 莲阅独家功能」）、`#appearance`（密度、烟灰 / 暮色 / 泻湖等配色名、界面自定义全中文）、`#privacy`（「莲阅安全改进推荐 / 更新莲阅」，空格已修）、`#general`（默认浏览器提示里是莲花图标）
- 双击 `lianyue.exe`（无参数）→ `lianyue-core.exe -profile ...\profile`，窗口标题「新标签页 — 莲阅浏览器」
- 产物：`dist\LianYue-0.8.3` + `LianYue-0.8.3-win64.zip`（231 MB，profile 从 0.7.4 逐版继承）

---

## v0.7.4 — 新标签页对比度重做（换路子，不再原地微调）

### 问题
- 0.7.2 只是把卡片从「白底 + 极浅描边」改成「浅灰底 + 稍深描边」，仍然属于**临界对比**：屏幕亮度、缩放、色彩配置一变就又糊回背景色

### 做法：反转明暗关系 + 三层保险
1. **页面底色改成浅灰 `#eef3f5`，卡片改成纯白 `#fff`**——不再靠描边区分，而是靠明暗对比，这是任何显示器都不会丢失的差异
2. 描边加深到中灰 `#a7b4bf`，再叠 `0 1px 2px + 0 2px 10px` 双层阴影（描边 + 阴影两条轮廓，掉一条还剩一条）；hover 变青色描边 + 上浮 1px
3. 搜索框改纯白 + 中灰描边 + 阴影，聚焦加青色 3px 光环；「编辑」按钮改白底胶囊 + 描边 + 阴影；「＋」虚线块加深到 `#9fadb9`
4. `color-scheme: light`（CSS + meta 双写）——系统深色模式不会再把输入框/按钮的 UA 配色调暗
5. `@media (forced-colors: active)` 兜底——Windows 高对比度模式下用 `Canvas/CanvasText/Highlight` 系统色，不会变成一片同色
6. **HTML 内联兜底样式**——万一外部 `newtab.css` 没加载（被拦、路径变了、文件丢了），页面仍是「浅灰底 + 白底控件 + 可见描边」，不可能回到「按钮和背景同色」

### 构建
- `scripts/rebrand.ps1` 新增「校验叠加层文件已同步」：构建末尾比对 `extension\newtab.*`、`chrome\userChrome.css` 与 `dist\LianYue-*\newtab\`、`profile\extensions\...\`、`profile\chrome\` 里的副本哈希，不一致就黄色告警——防止「改了源文件但成品没跟上」这类假修复
- 0.7.4（Waterfox 153.8.0），profile 从 0.7.3 继承

### 验证
- headless 截图 `dist\LianYue-0.7.4\newtab\newtab.html`：浅灰页面、白色卡片、清晰描边与阴影、白底「编辑」胶囊按钮
- 4 处部署副本哈希全部一致

---

## v0.7.3 — 双击 lianyue.exe 即可启动（加原生启动器）

### 变更
- 之前双击 `lianyue.exe` 会落进 `%APPDATA%\Waterfox` 的默认配置，看到的是「原味 Waterfox」（深色、英文、没有白主题和九宫格）——因为 Firefox 系内核必须用 `-profile` 指向便携配置
- 现在拆成两层：
  - `lianyue.exe`（45 KB）= 自带启动器，用 Windows 自带的 `csc.exe` 编译（`scripts/launcher/LianYueLauncher.cs`），无额外运行时依赖
  - `lianyue-core.exe`（1.7 MB）= Gecko 内核本体
- 启动器做的事：取自身目录 → 调 `lianyue-core.exe -profile "<目录>\profile"` → 转发用户参数（比如双击 `.html`、命令行传网址）→ 自己立即退出
- `lianyue.cmd`、目录内的 `莲阅浏览器.lnk`、桌面快捷方式都改成「目标 = lianyue.exe、不带参数」

### 行为验证
- 从 `C:\` 目录直接运行 `dist\LianYue-0.7.3\lianyue.exe`（无任何参数）：进程变成 `lianyue-core.exe -profile D:\...\LianYue-0.7.3\profile`，窗口标题「新标签页 — 莲阅浏览器」
- 再点一次：不弹「配置已被占用」，在同一个内核进程里新开一个窗口（走 Gecko 的 remoting）
- 启动器在找不到 `lianyue-core.exe` 时弹中文错误框，不会静默失败

### 构建
- `scripts/rebrand.ps1` 新增：编译启动器（`csc /target:winexe /win32icon:lianyue.ico`）→ `rcedit` 打版本信息与图标（两份 exe 都打）→ 生成无参数快捷方式
- 找不到 `csc.exe` 时自动退化为老方案（内核直接叫 `lianyue.exe`，快捷方式带 `-profile`），构建不会因此中断
- 0.7.3（Waterfox 153.8.0），profile 从 0.7.2 继承

### 已知限制
- 「设为默认浏览器」这条仍不可靠：Windows 注册的是正在运行的内核 exe（`lianyue-core.exe`），系统传链接给它时不会带 `-profile`，会落到 `%APPDATA%\LianYue` 的新配置（策略、品牌在，但没有白主题/九宫格）。结论：用桌面快捷方式或 `lianyue.exe` 打开，别把它设为系统默认浏览器
- 启动器无数字签名，首次运行可能被 SmartScreen 提示「未知发布者」

---

## v0.7.2 — 新标签页按钮对比度修复

### 修复
- 新标签页（本地启动页 + 内置扩展页）里「按键和背景一个颜色」：九宫格卡片原来是 `#fff` 白底 + `#e3e6ea` 极浅描边，落在同样纯白的页面上几乎看不见；「编辑」按钮更是 `background:transparent; border:0`，只剩一行灰字
  - 卡片改为浅灰底 `--card:#f7f9fb` + 加深描边 `--border-strong:#d2d8e0` + 1px 阴影，`hover` 变白底 + 青色描边 + 微阴影
  - 「编辑」改为白底圆角胶囊按钮（带描边与阴影），`hover` 变青
  - 「＋」添加块改虚线深描边 + hover 变青；删除「×」加深描边 + hover 变红
  - 补 `:focus-visible` 键盘焦点环
  - `:root` 加 `color-scheme: light`，避免系统深色模式下浏览器给表单控件的 UA 配色调成深色
- 顺带把 `--dim` 从 `#6b7280` 调到 `#5b6470`，卡片标签字更清楚

### 构建
- 0.7.2（Waterfox 153.8.0），profile 从 0.7.1 继承；zip 约 181 MB
- 验证：headless 截图对比 0.7.1 / 0.7.2 的 `file://` 启动页，按钮与卡片均可见

---

## v0.7.1 — 打开「新标签页自动归组」

### 新增（功能）
- **新标签页自动归入来源分组**（Waterfox 自带，默认关闭 → 本版默认开启）
  - 实现在 `browser/omni.ja` 的 `modules/TabGrouping.sys.mjs`，开关是 `browser.tabs.autoGroupNewTabs`
  - 行为：从某个分组内的标签页点开的新页，自动并入同一个分组，并且默认排在「打开它的标签页」后面
  - 边界：只对**已存在的分组**生效（不会凭空按站点新建分组）；分组折叠时新页不进组；会话恢复期间暂停归组
  - 相关 pref：`.placement`（after/first/last）、`.delayEnabled` + `.delayMs`（延迟归组以便用 `Ctrl+\`` 取消）、`.bypassShortcut`（默认 `Alt+Shift+T`，开一个不归组的普通标签页）
  - 用户开关位置：设置 → 标签页与浏览 → 「标签页自动分组」
  - 关掉后写回 `profile/prefs.js`，不会被默认值反复重置

### 新增（构建）
- `scripts/rebrand-omni.ps1` 增加两步，每次重建自动执行：
  1. 把 `defaults/preferences/03-features.js` 里 `autoGroupNewTabs` 的默认值 `false` 改成 `true`（若上游已改成 `true` 则跳过；若找不到该行则告警跳过，不中断构建）
  2. 给 `localization/zh-CN/browser/waterfox/tabs.ftl` 补 6 条自动归组的中文文案（上游只带 en-US）

### 修复
- `scripts/rebrand.ps1 -KeepProfile`：版本号变化时 `dist\LianYue-<新版本>\profile` 还不存在，原来会静默跳过继承、丢掉书签/历史/密码；改为自动回落到 `dist` 下最新的旧版本目录作为继承源

### 验证
- `about:preferences#tabsBrowsing` 截图确认：「标签页自动分组」区块出现、开关为开、全部中文
- 窗口标题仍为「新标签页 — 莲阅浏览器」，扩展与白主题正常

### 备注
- Firefox 官方的「智能标签页分组（Smart Tab Grouping）」是另一套东西：只在分组编辑面板里做「AI 建议加入哪些标签页」，要求 `browser.ml.enable` + 4 个 pref，且 `SmartTabGrouping.isAllowed()` 写死 `appLocaleAsBCP47.startsWith("en")`，中文界面下需改 `omni.ja` 里的 `.mjs` 才能用；本版**未**启用

---

## v0.2.0-p2 — Waterfox 基座转向（当前）

### 决策
- **放弃 Firefox 基座**。删除 `dist/` 全部 Firefox 产物与 P3 打包脚本 `scripts/build.ps1`。
- 保留莲花图标与「莲阅浏览器」名称。
- 改为 **P2：以 Waterfox 源码为基底做最小 fork**，产出 `lianyue.exe`。

### 新增
- `build/branding/lianyue/` 全套品牌定义：
  - `configure.sh`：`MOZ_APP_NAME=lianyue`、应用 ID `{7d1f3c2a-…-5f6a2d8e4b70}`、更新通道 `lianyue`
  - `branding.nsi`：安装包显示名「莲阅浏览器 / 莲阅」
  - `branding.rc`：exe 图标、`OriginalFilename=lianyue.exe`、`ProductName=莲阅浏览器`
  - `content/`：14 个构建系统硬编码资源（default16/32/48/64/128.png、newtab.png、about-logo.png、notification-16/32/64.png、lianyue.ico、document.ico、about-wordmark.svg）
- `scripts/check-env.ps1`：六项门禁（VS / Rust / git / 磁盘 / 内存 / 核数）
- `scripts/build-p2.ps1`：clone Waterfox tag → 铺品牌 → 改 `confvars.sh` → 把 `lianyue.cfg` 的 `lockPref` 转成 `pref` 追加进 `firefox.js`
- `scripts/inject-overlay.ps1`：编译产物 → 便携版（叠加层 + profile + `lianyue.cmd`）
- `docs/P2-SETUP.md`：硬件清单、七步流程、维护流程、五个坑

### 复用（未改动）
- `lianyue.cfg` / `defaults/pref/lianyue-autoconfig.js` / `distribution/policies.json` / `chrome/userChrome.css` / `extension/` / `assets/icon/`

### 状态
- 本机环境不达标：VS 未装、Rust 未装、git 未装、D 盘仅 30.8 GB → **P2 需换机器编译**
- 内存 15.7 GB（达标）、8 逻辑核（达标）

---

## v0.1.x — Firefox 基座 P3（已废弃）

- 官方 Firefox ESR + `distribution/policies.json` + autoconfig + `userChrome.css` + 内置扩展的叠加层方案
- 已验证：策略全量激活、`userChrome.css` 生效、扩展加载成功、侧栏 248px 渲染正常、莲花新标签页出图
- 未解决：`chrome_url_overrides.newtab` 在 153 上不生效（已用本地 `file://` 启动页兜底）
- 整条产线随 Firefox 基座一并废弃，相关脚本已删除

### 保留的可复用结论
- PowerShell 5.1 下 `.ps1` 必须带 UTF-8 BOM，否则中文注释按 GBK 解码会吞引号导致解析失败
- Firefox 读 `policies.json` 时遇到 BOM 会整份忽略 → 必须用 `UTF8Encoding($false)` 写
- `sidebar.visibility` 不可锁成 `always-show`，否则左上角展开按钮失效
- `sidebar.revamp=true` 会把侧栏变成 110px 窄条 → fork 里保持 `revamp=false` + `verticalTabs=false`
