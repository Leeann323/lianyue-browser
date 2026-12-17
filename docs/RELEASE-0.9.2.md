# 莲阅浏览器 0.9.2（Windows x64 · 便携版）

- **版本**：0.9.2（上游 Waterfox 6.7.9 / Gecko 153.8.0，BuildID 20261122144342）
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`
- **更新方式**：**作者手动发版**，没有自动更新。升级是下新的完整包，把程序文件覆盖到旧目录，`profile\` 原地保留。
- **这一版相对 0.9.1 的新增**：**可选 AI 助手（线路三，默认关闭）**——内置扩展 0.3.3 → 0.4.0，新增 AI 侧栏 / AI 设置页 / 新标签页「✦ 问 AI」/ 右键 AI 菜单；其余内容与 0.9.1 相同。详见第 10 条。

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-0.9.2-win64.zip` | 133.93 MB（140,440,369 字节） | `F1E3C067D10F766B500BCCBCF09CC19EBE22FDF1F2375053B9D9BDCB1B970880` |

## 这一版做了什么

### 1. 只保留内置插件（第三方插件已全部撤掉）

0.9.1 期间试装过 4 个 GitHub 插件（沉浸式翻译 / SingleFile / MarkDownload / Dark Reader），**本版全部移除**：包体回到 133.96 MB，`profile\extensions\` 里只剩莲阅自己的新标签页插件。想用插件的用户自行从扩展站安装（记得本版 `xpinstall.signatures.required` 为 `false`，未签名扩展也能装）。

### 2. 莲阅插件「锁死」并修好两个真 bug

0.9 里这个插件会被 Gecko 当「外来侧载插件」自动禁用（`extensions.autoDisableScopes` 默认 15），新标签页于是退回水狐的必应页。0.9.1 的做法：

- xpi 随包预置在 `profile\extensions\`，`lianyue.cfg` 锁 `extensions.autoDisableScopes=0`、`extensions.enabledScopes=15`、`xpinstall.signatures.required=false`
- 修 **UUID 断链**：清理脚本曾把 `extensions.webextensions.uuids` 整行删掉，插件拿到新 UUID，而首页仍指向旧 UUID 的 `moz-extension://…/newtab.html` → 冷启动白页。现在把 `8a015735-e046-4e3a-90e8-519bc860c0a5` 固定在出厂 `prefs.js` 里
- 修 **后台脚本崩溃**：manifest 缺 `storage` 权限，`background.js` 第 15 行 `browser.storage` 未定义直接抛错，接管新标签页的逻辑没跑 → 已补上 `storage` 权限

### 3. 线一：把「干净」变成可见的承诺

| 项目 | 结果 |
| --- | --- |
| 默认搜索引擎 | 不新建「莲阅」定制引擎，直接用内置引擎列表（Bing / DuckDuckGo / Google / Mojeek / Qwant；Ecosia 因官网 301 跳 Bing 在切换界面隐藏）；出厂默认 `bing`，`policies.json` 不再写 `SearchEngines`，主页或隐私页改哪个就用哪个 |
| 水狐残留 | `waterfox.VisualElementsManifest.xml` → `lianyue.VisualElementsManifest.xml`（配色同时由水狐紫 `#20123a` 改为纯白 `#ffffff` / 深色字）；`application.ini` 的 `RemotingName=waterfox` → `lianyue` |
| 插件白名单 | `policies.json` 加 `ExtensionSettings`：`*` 一律 `blocked`，只放行 `lianyue@lianyue.local`（防止用户从网页装上任意扩展） |

### 4. 修补 0.9.1 初版的三个 bug

- **主页点设置没反应 / 弹回主页面**、**点开网页后再点一个弹出新标签页**：根因是 `background.js` 的 `tabs.onCreated` 80ms 超时劫持——新建标签还没 URL 就被改成新标签页，`about:preferences` 和链接新标签都被劫持。现改为保守接管：只在 URL 真的是 `about:newtab` / `about:home` 时才替换，删掉 `onCreated` 劫持。
- **改默认搜索引擎仍出必应**：根因是 `policies.json` 的 `SearchEngines.Default` 写了不存在的引擎名「莲阅」，默认引擎被清空后一律回落 Bing。现删除该政策，默认引擎设为内置的 Bing；用户改 Google 等后会正常持久化。
- 新标签页内搜索不再硬编码必应，统一走 `browser.search.search()` 用当前默认引擎。


### 5. 主页 / 隐私页搜索引擎切换 + 隐私状态卡片 + 关于页版本

- **主页切换条**：莲阅新标签页搜索框下方新增引擎胶囊条（Qwant / Bing / DuckDuckGo / Google / Mojeek），点一下即改默认搜索引擎；当前引擎高亮，新标签页聚焦时自动刷新。
- **隐私页切换卡片**：设置 → 隐私与安全页面顶部同样有「默认搜索引擎」卡片，直接调用 `SearchService.setDefault()` 切换。
- **设置 → 搜索页去掉重复的切换入口**：隐藏 `defaultEngine` 组，但保留搜索快捷方式列表与「添加搜索引擎」按钮（以及其它搜索设置），新添加的引擎会自动出现在主页/隐私页的切换条里。
- **隐私状态只读卡片**：隐私页实时显示跟踪保护强度、Cookie 策略、仅 HTTPS、DNT/GPC、保存密码、遥测、自动更新、扩展安装策略 8 项当前状态。
- **关于页显示莲阅版本**：关于页首组显示「莲阅版本 0.9.2」与「内核 Gecko 153.8.0 · 作者手动发版」。


### 6. 主页搜索框文字跟随引擎 + 表单字体修复 + 隐私窗口默认引擎

- **主页搜索框占位文字跟随默认引擎**：切换引擎后立即从「莲阅搜索」更新为「使用 DuckDuckGo 搜索」这样的文案；刷新/重新聚焦新标签页时也会重新同步。
- **表单字体根因修复**：输入框与按钮默认不继承页面字体（Gecko 对表单控件使用系统控件字体），页面原字体栈又包含仅 macOS 有效的 `-apple-system`，导致占位文字/按钮文字可能回退到不含对应字形的字体。现改为跨平台字体栈并给输入框、引擎按钮、编辑按钮显式 `font: inherit`。
- **隐私窗口共用默认引擎**：锁掉 `browser.search.separatePrivateDefault`，切换默认引擎时同步隐私窗口地址栏占位符（`browser.urlbar.placeholderName.private`），隐私窗口与普通窗口使用同一个引擎。

### 7. 主页搜索引擎按钮可自由管理

- **主页「⚙ 管理」面板**：主页引擎切换条末尾新增「⚙ 管理」按钮，点开后可以：
  - 用 ▲ / ▼ 调整引擎按钮顺序；
  - 对内置引擎点「隐藏 / 显示」（被隐藏的引擎仍保留在面板里，随时可恢复显示）；
  - 「添加」自定义搜索引擎（填名称 + 搜索网址，`%s` 或 `{q}` 代表搜索词；没写占位符会自动在末尾补 `?q=`）；
  - 自定义引擎支持「编辑 / 删除」；
  - 「恢复默认显示与顺序」一键还原（自定义引擎保留）。
- **配置保存在主页 `localStorage`（`ly_engines_v1`）**：不影响浏览器真实引擎列表；内置引擎点选仍走 `lianyue.cfg` 桥调用 `SearchService.setDefault()` 切换浏览器默认引擎，自定义引擎只在主页搜索框使用（直接按模板网址在当前标签页打开结果）。
- 默认仍隐藏 Ecosia（会 301 到必应），但可在面板里重新显示。

### 8. 面板字体颜色修复 + 自定义引擎（百度）搜索地址纠正

- **下拉菜单 / 面板字体发灰的根因**：`<panel>` / `<menupopup>` 在 Gecko 里按自己的 `color-scheme` 解析设计令牌（不跟随 `:root` 上强制设置的 light）。系统为深色时，面板里的 `--text-color` 仍解析成深色方案的近白前景，而莲阅的 userChrome 又把面板背景压成纯白 —— 近白字压白底，搜索引擎下拉菜单（Qwant / Bing / … / Bookmarks / Tabs / History / Actions / Settings）看起来就是「字体显示不出来」。修复：userChrome.css 给 `panel`、`menupopup`、`#urlbar-results`、`#mainPopupSet` 强制 `color-scheme: light` 并显式设定 `--text-color` / `--text-color-deemphasized` / `--panel-list-color`，文字立刻恢复为深色。
- **添加百度后先跳首页再搜一遍的根因**：主页自定义引擎只填 `https://www.baidu.com` 这类首页地址时，原来会机械地在末尾补 `?q=`，百度不认这个参数，于是打开的是首页还得再搜一次。修复：改为「搜索模板」校验 —— 网址必须含 `%s`（或 `{q}`）才作为搜索地址；只填常见站点首页（百度 / 搜狗 / 360 / 知乎 / B站 / 微博 / 豆瓣 / 淘宝 / 京东 / 维基 / GitHub / YouTube 等）会按域名自动换成该站点的真实搜索地址（如 `https://www.baidu.com/s?wd=%s`）；其他网址不带 `%s` 时直接提示报错，不再静默跳到首页。已存在的旧自定义引擎在加载时也会自动纠正。
- **常用引擎一键添加**：主页管理面板新增「常用：百度 / 搜狗 / 360搜索 / 知乎 / B站 / 微博 / 豆瓣 / 淘宝 / 维基百科」预设按钮，点一下即以正确搜索地址添加（同名会提示）。
- 插件 manifest 0.3.2 → 0.3.3。

### 9. 隐私浏览页重做 + 去掉隐私图标里的 Waterfox 商标

- **隐私浏览页（about:privatebrowsing）重做画风**：整页换成莲阅浅莲青风格 —— 浅青白渐变背景 + 柔和径向光晕；原紫色 mask 图标换成 84px 原创莲花 logo（`pbm-logo.svg`）；标语「不在设备上留痕迹」改为清晰深色；搜索框改为白色圆角卡片（边框 `#b9cfca`，聚焦莲青 `#2f8f86`）；底部说明改为白色圆角卡片并隐藏重复标题；隐藏推广位；大号狐狸尾巴剪影（`fox-tail.svg`）换成柔和莲瓣水印。原文件在 Nova 下白底白字、深蓝紫搜索条、紫色图标的问题一并消失。
- **隐私标签页 favicon**：`chrome/browser/skin/classic/browser/privatebrowsing/favicon.svg` 换成莲阅 jade 圆底 + 白莲花（16×16 同款），标签上不再出现 Waterfox 图标。
- **图标里的 Waterfox 商标清理**：
  - `browser\VisualElements\PrivateBrowsing_150.png` / `PrivateBrowsing_70.png`（隐私窗口任务栏/窗口图标）：原来是在紫色 mask 里嵌了青色 Waterfox「W」，重绘为 jade 渐变圆角底 + 白色莲花；
  - `browser\VisualElements\VisualElements_150.png` / `VisualElements_70.png`（普通窗口/快捷方式图标）：原来只有 Waterfox「W」，重绘为深色圆角底 + 青蓝渐变莲花；
  - `chrome/toolkit/skin/classic/global/icons/indicator-private-browsing.svg`（工具栏隐私指示图标）：去紫色 `#8000D7`，改为莲青渐变圆底 + 白色 mask；
  - `chrome/browser/skin/classic/browser/privatebrowsing/fox-tail.svg`（隐私页大号装饰剪影）：替换为莲瓣水印。
- **隐私窗口外壳沿用莲阅白壳**：Waterfox/Lepton 默认开启 `userChrome.theme.private`，用 `:root[privatebrowsingmode="temporary"]` 的 `!important` 令牌把隐私窗口变成紫底紫框（侧栏底部 `#322560`、地址栏聚焦环紫色 `rgb(172,112,255)`、菜单深紫）。`userChrome.css` 用带 id 的高优先级选择器把隐私窗口的 `--toolbar-bgcolor` / `--lwt-accent-color` / `--focus-outline-color` / `--menu-*` 等令牌钉回莲阅白 + 莲青，并在隐私窗口内同样强制面板/菜单为浅色令牌。
- **打包与仓库同步**：`apply-omni-overrides.ps1` 增加上述 4 个隐私页文件与工具包隐私指示图标映射；`sync-091e.py` 的 overrides 同步后缀补上 `.svg`，使 4 个新 SVG 也进入 GitHub 仓库。

### 10. 可选 AI 助手（线路三，默认关闭）

- **定位**：莲阅内置扩展（manifest 0.3.3 → **0.4.0**）新增一个「可选 AI 助手」。**出厂默认关闭**：不打开开关就不显示任何入口、不发任何网络请求、不写 API Key；配置只存本机扩展存储（`browser.storage.local` 的 `ly_ai_config`）。
- **怎么开启**：侧栏/面板右上角「设置」打开 AI 设置页（`ai-settings.html`）：打开开关 → 选预设（DeepSeek / OpenAI / 通义千问 / Kimi / 智谱 / 本地 Ollama / 自定义）或手填 Base URL → 填模型名 → 填 API Key（可显示/清空）→ 保存；「测试连接」用一次 20 秒超时的非流式请求（`请只回复：ok`）验证配置。接口按 OpenAI 兼容的 `/chat/completions` 调用（SSE 流式，非流式兜底）。
- **怎么用**：
  - **AI 侧栏**：Firefox 原生 `sidebar_action` 面板（左侧工具栏底部的莲青莲图標），面板里有「总结本页」「翻译选中」「解释选中」三个快捷按钮、输入框提问（Enter 发送，Shift+Enter 换行）、停止 / 清空。
  - **新标签页入口**：开启后，主页「编辑」旁出现「✦ 问 AI」按钮，点击直接打开 AI 侧栏（新标签页本身就是扩展页面，直接调用 `sidebarAction.open()`，打不开时回退为独立面板标签页）。
  - **右键菜单**：开启后「莲阅」子菜单多出「莲阅 AI：总结选中内容 / 翻译选中内容 / 解释选中内容 / 总结当前网页」四项。
  - **页面正文提取**：只有点按钮时才会读取：用 `scripting.executeScript` 克隆 `body` 去掉 script/style/nav/header/footer/aside/form 等噪音，优先取 `article` / `main` / `[role=main]`；正文默认截取 6000 字（可在设置里改）；选中文字优先于正文（翻译 / 解释）。
- **隐私与容错**：API Key 只保存在本机扩展存储，不上传到任何莲阅服务器（莲阅也不存在这样的服务器）；读取失败（内置页面 / 出错页）时面板显示中文错误提示而不是静默失败；关闭 AI 后新标签页按钮与右键菜单项自动消失。
- **新增文件**：`ai-core.js`（配置 / 预设 / OpenAI 兼容流式请求 / 页面提取）、`ai-panel.html/js`（侧栏面板）、`ai-settings.html/js`（设置页）、`ai.css`（统一浅莲青样式）；`manifest.json` 增加 `sidebar_action`、`scripting` 权限与 `http(s)` 主机权限，`background.js` 增加 AI 菜单与消息入口，`newtab.html/js/css` 增加「✦ 问 AI」按钮。

## 验证记录

- `7z t LianYue-0.9.2-win64.zip` → `Everything is Ok`（75 文件 / 13 目录，140,440,369 字节（133.93 MB），sha256 `F1E3C067D10F766B500BCCBCF09CC19EBE22FDF1F2375053B9D9BDCB1B970880`）
- 解压到空目录**冷启动**：直接是莲阅新标签页（莲花 + 莲阅搜索 + 8 个磁贴），地址栏「使用 莲阅 搜索」；`extensions.json` 里 `app-profile` 只有 `lianyue@lianyue.local` 且 `active=True`
- 默认引擎：冷启动 `defaultEngineId=bing`；改成 `google` 后再冷启动仍为 `google`
- 启动参数 `about:preferences` 实测保持打开，不被劫持
- 控制台无 `browser.storage is undefined` 报错；包内 `updat*` 命中 0（自动更新链路依旧不存在）
- 新 UI 实测：主页引擎条 Bing 高亮、点 DuckDuckGo 后 `search.json` `defaultEngineId=ddg`；隐私页卡片可见且点击可切换；隐私状态卡片 8 行；关于页「莲阅版本 0.9.2 / 内核 Gecko 153.8.0」；设置搜索页默认引擎组隐藏而「添加搜索引擎」按钮可见
- 修补 2 实测：切换 DuckDuckGo 后主页搜索框占位文字变为「使用 DuckDuckGo 搜索」；`placeholderName.private` 同步为 DuckDuckGo；`browser.search.separatePrivateDefault` 锁定 false；冷启动 Bing 时占位文字为「使用 Bing 搜索」；控制台无 JS 报错
- 修补 3 实测：主页点「⚙ 管理」打开面板；添加自定义引擎「知乎」（https://www.zhihu.com/search?q=%s）成功；点「隐藏」Google 后主页胶囊立即消失；▲ 调整顺序后胶囊顺序同步；点「知乎」胶囊后主页占位文字变为「使用 知乎 搜索」且面板当前项高亮同步；面板内自定义引擎可编辑/删除；控制台无 JS 报错
- 修补 4 实测：搜索引擎下拉菜单（Qwant/Bing/DuckDuckGo/Ecosia/Google/Mojeek + Bookmarks/Tabs/History/Actions/Settings）文字恢复深色清晰可读；管理面板「常用」一键添加百度得到 `https://www.baidu.com/s?wd=%s`；只填 `https://www.baidu.com` 也自动纠正为同一搜索地址；填 `https://example.com`（无 %s）被拒绝并提示；点百度胶囊后主页占位符变为「使用 百度 搜索」
- 修补 5 实测：`-private-window about:privatebrowsing` 截图确认新隐私页为浅莲青设计（莲花 logo + 深色标语 + 白色搜索框 + 白色说明卡片 + 无狐狸尾巴剪影），文字清晰可读；隐私窗口侧栏底部与菜单恢复莲阅白壳、地址栏聚焦环为莲青；标签页 favicon 为莲阅 jade 莲花；`browser\VisualElements\PrivateBrowsing_*.png` 与 `VisualElements_*.png` 已换成原创莲花图标且不再含 Waterfox「W」；`7z t` 通过（75 文件 / 13 目录）


- 修补 6 实测（用本地 mock OpenAI 服务验证，不打真实外部网络）：设置页保存配置后侧栏副标题实时变为「mock-model · 127.0.0.1:8765」；「测试连接」返回「连接成功（20 ms），模型回复：ok」；打开测试文章页点「总结本页」提取正文（标题 + 网址 + 275 字正文）并以 SSE 流式收到回复；拖选正文后「翻译选中」「解释选中」正确带上 58 字选中文本；输入框提问 Enter 发送正常；新标签页出现「✦ 问 AI」按钮，点击直接打开 AI 侧栏；右键选中文字出现「莲阅」子菜单（用莲阅搜索 / 莲阅 AI：总结·翻译·解释选中内容）；读取出错页时面板显示「读取当前页失败…」中文提示；`7z t` 通过（75 文件 / 13 目录）

## 怎么升级到新版本（手动）

```text
1. 下载 LianYue-0.9.2-win64.zip，解压到别的位置
2. 关掉浏览器（任务管理器确认没有 lianyue-core.exe）
3. 把新目录里的程序文件覆盖到旧目录
4. 双击 lianyue.exe
```

**老用户注意**：如果之前把 4 个第三方插件装到了 `profile\extensions\`，覆盖时不要保留旧目录里的这些 xpi（新包里已不含）；其余 `profile\` 数据（书签/密码/设置）覆盖不覆盖都行。

## 已知限制

- 插件在 `about:addons` 里仍可被**手动禁用**（Gecko 没有「禁止禁用」的开关），但不会被自动禁用，重启也不会跑掉
- 没有安装包/注册表操作，卸载 = 删目录；升级靠手动换包
- `about:buildconfig` 里仍有一条 Waterfox / 水狐源码地址（MPL-2.0 源码要求）
