# 莲阅浏览器 0.1beta（Windows x64 · 便携版）

- **版本**：0.1beta（上游 **官方 Firefox ESR 153.9.0**，BuildID 20261202012535，**内核与 1.1beta 相同**）
- **名称与版本号**：本线（官方 ESR 血统）定名 **「莲阅·清」（LianQing）**，分支 `line-0.1`，产品版本号自本版起从 **0.1** 起编；另一条 Waterfox 血统的 1.0 线（`line-1.0`）定名 **「莲阅·源」（LianYuan）**，版本号仍为 1.0beta 系列不变。
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`
- **更新方式**：**作者手动发版**，没有自动更新。升级是下新的完整包，把程序文件覆盖到旧目录，`profile\` 原地保留。
- **这一版改的是「拦截那一层」**：过滤清单停用 Waterfox 遗留表并重编引擎；补上清单季度更新的流水；加了一层通用第一方广告位清理；`$redirect=` 规则从「拦掉」改成「换成空脚本」；并把「拦截到底有没有用」做成可复跑的对拍基线。
- **界面这一版的改动**：侧栏做出了真能用的「展开 / 收起」按键；启动骨架屏（那张大图标）彻底关掉；
  设置页「隐私与安全」顶部写明「上报数据只发给 Mozilla，不发给莲阅」。
- **顺便修掉了双击启动**：内核从 `firefox.exe` 改名为 `lianyue-core.exe`，包内不再有以 `firefox` 命名的文件；
  安装版/自更新零件一并清掉。上一版双击 `lianyue.exe` 会弹「找不到 lianyue-core.exe／程序目录不完整」，
  或者从 `private_browsing.exe` / `firefox.exe` 进去得到一个黑窗口——这两条入口这一版都没有了。

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-0.1beta-win64.zip` | 135.83 MB（142,429,262 字节） | `B4A768265E7AE77A421907B93E640AE22373E2527C55A2303A8BA451A8204E0F` |

**旧版本保留**：`D:\English_Road\LianYue-1.0beta-win64\`、`LianYue-1.1beta-win64\` 两个目录都没动，
0.1beta 是**新目录新包**，不覆盖。回滚就是让用户继续用旧目录里的包（`profile\` 不动）。

**两个包体是什么关系**：`D:\English_Road\LianYue-0.1beta-win64\`（目录，75 文件 / 12 目录）与
同名 `.zip` 是**同一产物的两种形态**——zip 是 `scripts/rebuild-portable.py` 的 `zip` 步骤在目录里直接打包
（根目录扁平、不多套一层），字节数与 sha256 记进 `build/rebuild-report.json`。要发出去的是 zip，目录留着能免解压试跑、逐文件比对。

## 这一版做了什么

### 商标与配色：莲阅·清 专属（与 1.0 线「莲阅·源」区分）

- **新商标「清荷」**：墨青圆角底 + 一瓣尖荷 + 两片圆叶 + 水面两道清波，青碧色系。1.0 线（莲阅·源）是五瓣尖莲，两条线图标一眼可分。omni.ja 里的品牌图、Windows 磁贴、PDF 插画、exe 图标全部换成新商标。
- **新主题「青碧」**：窗口底色 `#eef6f5`（1.0 线 `#f7f8fa`）、主色 `#1b7f7a`（1.0 线 `#2f8f86`）、顶部 2px 青碧细线、竖标签淡青底 + 选中左侧青碧竖条；新标签页底色 `#e7f3f1`、圆角 14px、图标换「清荷」；AI 侧栏与设置页隐私卡同套青碧。
- **设置页**：「莲阅」面板改名「莲阅·清」并加身份条「莲阅·清 · 0.1 线 · 官方 Firefox ESR 153.9.0」；强调色三选改 **清碧 / 荷青 / 墨碧**（pref 名不变）。

### 侧栏的「展开 / 收起」按键（这一版真做出来了）

- **症状**：用户两轮反馈「侧栏展开按键依旧没有」。查下来不是「按钮看不见」，而是**工具栏上真的没有那个按钮**。
- **根因**：全新 profile 第一次启动时，上游「重置隐私浏览」那条引导会往工具栏加一个按钮，
  顺手把整套 nav-bar 布局写进 `browser.uiCustomization.state`；写的那一刻侧栏 revamp 的部件还没注册完，
  于是 `sidebar-button` 没进布局（实测 `CustomizableUI.getWidgetIdsInArea("nav-bar")` 只有 8 个 id，没有它）。
  另外 `SidebarController.toggle()/hide()/show()` 在 `sidebar.visibility=always-show` 下**全是空操作**，
  只有真的点那个工具栏按钮才会在 260px ↔ 50px 之间切。
- **修法**：新增 `chrome://lianyue/content/sidebar-toggle.js`（窗口启动后注入）
  1) 在侧栏自己的底栏（`sidebar-main` 的 shadow 里 `.buttons-wrapper`，就是「定制侧栏 / 历史 / 书签 / 莲阅 AI」那一排）
     最右边加一个常驻箭头：展开时 **«**（收起侧栏），收起成 50px 图标条后 **»**（展开侧栏），提示与 `aria-label` 跟着翻；
  2) 每次窗口起来检查工具栏布局，缺 `sidebar-button` 就用 `CustomizableUI.addWidgetToArea()` 补回去。
- **验收**（Marionette 实测）：按钮 `32×32`、可见；点一下侧栏 **260 → 50px**，再点回 **260px**；工具栏按钮同时存在。

### 启动那张大图标（骨架屏）关掉了

`browser.startup.preXulSkeletonUI` 现在**三层都关**：① 直接改内核默认值
（`browser/omni.ja` 的 `defaults/preferences/firefox.js`，`patch-omni.py` 里做）；② `policies.json` 的 default；
③ 出厂 `profile/user.js`。骨架屏是在偏好树落地之前就决定画不画的，只靠运行时改 pref 不一定赶得上，所以压在最底下那层。

### 「隐私上报是发给 Mozilla，不是发给莲阅」

- 「隐私与安全」栏顶部加了一条说明卡：标题就是**「这些数据只发给 Mozilla（火狐），不发给莲阅」**，
  正文说明收数据的是 Mozilla、莲阅没有服务器也不接收任何数据，且遥测 / 崩溃上报 / 建议 / 内置 AI
  都已关闭并在策略里锁死（灰掉的选项是锁住了，不是坏了）。
- 「莲阅」面板里也加了一组「数据去向」，同一口径。
- 没有把这些选项藏起来 —— 藏起来像在瞒着用户，所以改成把话说清楚。

### 内核改名 + 清安装版零件（双击启动这么快就修了）

- **症状**（用户报的）：双击 `lianyue.exe` 弹「找不到 lianyue-core.exe。程序目录不完整，请重新解压整个压缩包」；
  另一个入口打开是**黑窗口**。
- **根因**：启动器 `lianyue.exe` 写死要找同目录的 `lianyue-core.exe`，而重建流水线 `rebuild-portable.py`
  只照搬官方的 `firefox.exe`，从来没改名——所以包里明明有内核，启动器却看不见。
  「黑窗口」是 `private_browsing.exe` / `firefox.exe` 那条入口：不带 `-profile`，落在空白页，
  这套配色下空文档是深色底，看着就是黑屏。
- **修法**：流水线新增 `kernel` 步骤（`prepare`/`brand` 之后、`launcher` 之前）：
  `firefox.exe` → `lianyue-core.exe`、`firefox.VisualElementsManifest.xml` → `lianyue-core.VisualElementsManifest.xml`，
  删 `firefox.exe.sig`，清掉 `private_browsing.*`、`default-browser-agent.exe`、`updater.exe`/`updater.ini`/`update-settings.ini`、
  `precomplete`/`removed-files`、`uninstall\`、`desktop-launcher\`、`maintenanceservice*.exe`、`installation_dir_layout\`
  共 **14 项**；步骤末尾自检「包里不许再有 firefox 命名的文件/目录」。
- **顺带**：启动器找不到内核时的报错改成三种现场各一句人话（在压缩包里直接双击 → 先完整解压；
  目录里只有 `firefox.exe` → 旧版包；真缺文件 → 重解压）。`check-upgrade.py` 新增「内核命名」一项，
  `smoke-8.py` / `bench-adblock.py` / `verify-ui-items.py` 里的 `firefox.exe` 换成内核名探测（旧包仍可测）。
- **验收**：解压新 zip → `Start-Process lianyue.exe`（等同双击）→ 内核起 10 个进程、主窗口最大化；
  启动页标题「新标签页」，Gecko 自截图平均亮度 239.8（不是黑屏）。`check-upgrade` PASS 30 / WARN 4 / FAIL 0，`smoke-8` 8/8。

### 过滤清单：21 张 / 206,619 条

- `lists/manifest.json` 里 `waterfox-unbreak.txt` 改成 `enabled: false`。整张表只有 **1 条规则**，是 Waterfox 时代的遗留
  （也是唯一一张 MPL 授权、跟我们自编引擎无关的表），留着只是让许可说明多一行。
- 重编 `engine.bin`：**9.05 MB**，sha256 `452366a682d54d70…`；`tracker-domains.txt` 996 KB / 48,359 个追踪域；
  编译 872 ms。同一份清单重编结果可复现（`node scripts/build-engine.mjs`）。
- 重打拦截扩展 XPI：**4.39 MB / 15 个文件**（`engine.bin`、`tracker-domains.txt`、`engine-meta.json` 都在里面），
  随包许可 `LICENSE-ghostery-adblocker` 由 `scripts/gen-notices.py` 重新生成（21 张表的许可与来源、12 个运行时依赖），
  `--check` 通过——包里的说明与包里的引擎条数不会再对不上。

### 清单季度更新有了流水（不用再手工 curl）

新增 `scripts/fetch-lists.py`：按 `lists/manifest.json` 里的 url 逐张抓清单，报**规则数 / 字节数 / 有没有变化**；
`--check` 的退出码 **0 最新 / 3 有新版 / 2 抓取失败**，可以直接进 CI 判断。

它**只碰 `lists/*.txt`，不替你重编引擎**——故意拆成两步：清单换了是一行记录，引擎重编了是另一行，
哪一步漏了一眼能看出来。完整的四步（fetch → build-engine → build-adblock-ext → gen-notices）+ 重打包 + 常见失败处置，
写进了 `docs/RUNBOOK-QUARTERLY.md` **第 8 节**，约 15 分钟。

这一版之前真跑过一次 `--check`（21 张表全部抓到、退出码 3），顺手修了两处：

- uBO 的 uAssets 把 `link-shorteners.txt` 改名成 `ubo-link-shorteners.txt`，`manifest.json` 里的 `url` 跟着换；
  许可表里印着这个 url，所以重新生成了 `LICENSE-ghostery-adblocker`，并**因此重打了一次包**
  （产物 sha256 与字节数见上表）。
- 抓取超时 60 s → 150 s，并对「体积异动」（≥1.5 倍或 ≤0.5 倍）的清单打提示。
  `adguard-tracking-protection.txt` 上游已并表涨到 19 MB / 54.7 万条（101 倍），这一版**仍用旧版**，
  理由见 `docs/RUNBOOK-QUARTERLY.md` 第 8 节。

### 通用第一方广告位清理（M3.1）· `$redirect=` 用上了

- **中文站的第一方广告位**：清单按域名拦第三方，人民网 / 中新网 / 网易 / 新浪这些站的广告位是第一方自己发的，
  拦不到请求。这一版加了一层保守的 DOM 清理：id/class 精确命中广告词元 **且** 视觉上是空块
  （innerText ≤ 40 字、链接 ≤ 8、不含正文/大图/表单）**且** 里面确实装着图/iframe 才收起来，
  分三轮扫描。实测人民网 4 块、新浪 13 块、网易 2 块、中新网 2 块，被藏的全是 0 字纯图块；
  澎湃 / 苏宁 / 虎扑 / 知乎 0 块（它们的广告位是第三方 iframe，网络层已经拦了）。
  开关：莲阅拦截 → 设置 → 通用第一方广告位清理（默认开）。
- **`$redirect=` 规则**：以前一律按「拦掉」处理，现在按 uBO 的语义**换成一段本地资源**——
  `noopjs` 是 29 字节空脚本、`google-ima.js` / `chartbeat.js` 是「假 API」桩。
  资源由 `scripts/fetch-resources.py` 按清单里真正用到的 15 个目标从 uBO 的 `resources.json` 裁出 13 份
  （**12 KB**，不是整包 180 KB），编进 `engine.bin`。自检：页内插 `askdriver.com/x.js` 现在是 onload 而不是 onerror。

### 竖标签树状嵌套收尾（P3-4b）

- 拖父标签时整棵子树跟着走（末尾放不下就往前挪，始终连在一起）；拖子标签落到同站标签后会重新认父。
- 同站的新标签自动挂到该站第一个根标签下（从 A 站页面点开 B 站链接，会归到 B 站那棵树），
  右键另有「按域名归组全部标签」。
- 折叠状态写进 `lianyue.tree.saved`（v2），重启后还折着；标签数量对不上就不猜，退回扁平。
- 开关 `lianyue.tabs.tree.groupByDomain`（设置页「莲阅」面板，默认开）。设置页复选框 70 → 71。

### 拦截对拍基线（M4）

新增 `scripts/bench-adblock.py`：

- **同一浏览器实例**里用 `AddonManager` 启停 `lianyue-adblock`，避免「两个包体互比」夹带环境差异；
- **20 站 × 5 轮，逐站配对**（同一站紧挨着跑「关 → 开」），把网络漂移压到最小；关磁盘/内存缓存、关预取、正式测量前热身一遍；
- 计量不靠页面自报：请求数与按主机聚合同样取自内核 `nsIHttpActivityDistributor`（**被拦掉的请求根本不产生事务**），
  下行字节用一个**本地 CONNECT 计量代理逐字节数**——
  页面侧 `transferSize` 拿不到跨域字节，而内核 socket 活动上报的是「本连接累计值」，
  直接相加会把 8.7 MB 的文件算成 7 GB（用校准文件实测后才定下这个方案）；
- 产物：`docs/baseline-adblock-20x5.json`（原始样本 + 逐站中位数）、`docs/P2-M4-REPORT.md`（判据与结论）。

**基线结果**（20 站 × 5 轮逐站配对，200 条样本）：

| 指标 | 关拦截 | 开拦截 | 变化 |
|---|---|---|---|
| HTTP 事务 | 4161 | 2692 | **-35.3%** |
| 下行字节 | 102.6 MB | 90.2 MB | -12.1% |
| DCL 中位数（跨站） | 1064 ms | 851 ms | **-20%** |
| 广告位元素（旁证） | 93 | 58 | -37.6% |

- 请求数：**13/20 站下降 ≥5%**，最猛的是汽车之家 -71%、凤凰网 -55%、网易 -55%、新浪 -51%（这些站广告全走第三方网络）。
- 字节数只降 12.1%：被拦的多是小体积跟踪信标与脚本，页面主体照旧；人民网 / 中国新闻网 / 澎湃 / 苏宁 / 虎扑 的广告位是**第一方域名**，规则碰不到，降幅 0～3%。
- DCL：**20 站里只有 2 站变慢**（新浪 +262 ms、虎扑 +575 ms，都是被拦脚本后页面走兜底分支），其余持平或显著更快（网易 -88%、IT之家 -73%、博客园 -67%）。
- 细节、判据口径与已知局限见 `docs/P2-M4-REPORT.md`，原始样本在 `docs/baseline-adblock-20x5.json`。

## 升级 / 回滚

- **升级**：解压 0.1beta 的 zip → 把程序文件覆盖到旧目录 → **`profile\` 原地保留**（书签、密码、扩展、窗口布局都在里面）。
  也可以直接用新目录，把旧目录的 `profile\` 拷过来。
- **回滚**：旧包（1.0beta / 1.1beta）原样留着，直接把程序文件覆盖回去即可；`profile\` 不用动。
- 这一版没有动 `omni.ja` 之外的任何内核行为（换内核才需要关心 `docs/RUNBOOK-QUARTERLY.md` 第 1–7 节）。

## 校验

| 检查 | 结果 |
|---|---|
| `python scripts/check-upgrade.py --package ...` | **PASS 29 / WARN 4 / FAIL 0**（WARN 全是老面孔：两个 MV3 提示、无内置清单、无原生竖标签资源） |
| `python scripts/smoke-8.py --package ...` | **8/8**（启动 / 竖标签 260px / 树状 2·3 级 / 设置页 70 复选框 / 外观开关 / 文案 / 品牌图 / 三扩展启用且锁定） |
| 引擎自检（`build-engine.mjs` 内建） | doubleclick 命中、google-analytics 命中并 `redirect=`、jsdelivr 正常放行 |
