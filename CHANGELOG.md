# 变更记录

## v0.8.3 — B 方案：omni.ja 全量品牌化 + 中文界面补齐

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
