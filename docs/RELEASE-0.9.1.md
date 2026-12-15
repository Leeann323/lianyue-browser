# 莲阅浏览器 0.9.1（Windows x64 · 便携版）

- **版本**：0.9.1（上游 Waterfox 6.7.9 / Gecko 153.8.0，BuildID 20261122144342）
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`
- **更新方式**：**作者手动发版**，没有自动更新。升级是下新的完整包，把程序文件覆盖到旧目录，`profile\` 原地保留。

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-0.9.1-win64.zip` | 133.97 MB（140,475,819 字节（133.97 MB）） | `1531E2332151FFB621B1D93AD659287B2282FCCA8931B61592148580EA246A94` |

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
- **关于页显示莲阅版本**：关于页首组显示「莲阅版本 0.9.1」与「内核 Gecko 153.8.0 · 作者手动发版」。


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

## 验证记录

- `7z t LianYue-0.9.1-win64.zip` → `Everything is Ok`（75 文件 / 13 目录，140,475,819 字节（133.97 MB），sha256 `1531E2332151FFB621B1D93AD659287B2282FCCA8931B61592148580EA246A94`）
- 解压到空目录**冷启动**：直接是莲阅新标签页（莲花 + 莲阅搜索 + 8 个磁贴），地址栏「使用 莲阅 搜索」；`extensions.json` 里 `app-profile` 只有 `lianyue@lianyue.local` 且 `active=True`
- 默认引擎：冷启动 `defaultEngineId=bing`；改成 `google` 后再冷启动仍为 `google`
- 启动参数 `about:preferences` 实测保持打开，不被劫持
- 控制台无 `browser.storage is undefined` 报错；包内 `updat*` 命中 0（自动更新链路依旧不存在）
- 新 UI 实测：主页引擎条 Bing 高亮、点 DuckDuckGo 后 `search.json` `defaultEngineId=ddg`；隐私页卡片可见且点击可切换；隐私状态卡片 8 行；关于页「莲阅版本 0.9.1 / 内核 Gecko 153.8.0」；设置搜索页默认引擎组隐藏而「添加搜索引擎」按钮可见
- 修补 2 实测：切换 DuckDuckGo 后主页搜索框占位文字变为「使用 DuckDuckGo 搜索」；`placeholderName.private` 同步为 DuckDuckGo；`browser.search.separatePrivateDefault` 锁定 false；冷启动 Bing 时占位文字为「使用 Bing 搜索」；控制台无 JS 报错
- 修补 3 实测：主页点「⚙ 管理」打开面板；添加自定义引擎「知乎」（https://www.zhihu.com/search?q=%s）成功；点「隐藏」Google 后主页胶囊立即消失；▲ 调整顺序后胶囊顺序同步；点「知乎」胶囊后主页占位文字变为「使用 知乎 搜索」且面板当前项高亮同步；面板内自定义引擎可编辑/删除；控制台无 JS 报错

## 怎么升级到新版本（手动）

```text
1. 下载 LianYue-0.9.1-win64.zip，解压到别的位置
2. 关掉浏览器（任务管理器确认没有 lianyue-core.exe）
3. 把新目录里的程序文件覆盖到旧目录
4. 双击 lianyue.exe
```

**老用户注意**：如果之前把 4 个第三方插件装到了 `profile\extensions\`，覆盖时不要保留旧目录里的这些 xpi（新包里已不含）；其余 `profile\` 数据（书签/密码/设置）覆盖不覆盖都行。

## 已知限制

- 插件在 `about:addons` 里仍可被**手动禁用**（Gecko 没有「禁止禁用」的开关），但不会被自动禁用，重启也不会跑掉
- 没有安装包/注册表操作，卸载 = 删目录；升级靠手动换包
- `about:buildconfig` 里仍有一条 Waterfox / 水狐源码地址（MPL-2.0 源码要求）
