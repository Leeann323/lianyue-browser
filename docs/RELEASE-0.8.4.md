# 莲阅浏览器 0.8.4（Windows x64 · 便携版）

- **版本**：0.8.4（上游 Waterfox 6.7.9 / Gecko 153.8.0，BuildID 20261122144342）
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`（不放扩散到系统）
- **默认外观**：简体中文界面 + 竖直标签页（侧栏常驻展开，显示标签标题）
- **默认语言**：界面只留 zh-CN / en-US 两套语言包

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-0.8.4-win64.zip`（完整便携包） | 134.00 MB（140,506,567 字节） | `5ED3AD0D1A29C1FF58DF76AEF909EA43BB808F8D3C820EA8BD0C4D084AD89010` |
| `LianYue-0.8.4-win64-update.zip`（更新器用，只含程序文件） | 138.24 MB（144,954,577 字节） | `ca1b360acc6140493f6cf4f3278356aa5fb78f8871e84d819aab1d1847a55fee` |
| `latest.json`（更新源，随 zip 一起传 Release） | 1 KB | — |

> 两个 zip 内容不同：完整包带出厂 `profile\` 与 `update-feed.json`，给人第一次安装用；更新包只含程序文件（67 个文件 / 9 个目录），给已经在用 0.8.x 的人升级用，更新器解压覆盖时不会碰 `profile\`。

## 这一版做了什么

1. **默认竖直标签页**：`sidebar.revamp` / `sidebar.verticalTabs` / `sidebar.visibility=always-show` 全部走 policies 默认值，并补上 `sidebar.backupState` 让它启动即展开 + 260px，而不是第一次启动时那个只显示图标的 95px 窄条。
2. **修竖直标签页字体显示不出来的根因**：系统深色模式时侧栏文字/标签用 `light-dark()` 取了白，落在浅色底上 = 看不见。用 `userChrome.css` 把侧栏底色、文字色、标签色全部改成确定值（浅底 + 深字）修掉。
3. **新标签页统一**：首页、Ctrl+T、新建窗口都是莲阅自己的新标签页（本地 `moz-extension://` 扩展，地址栏不显示一串 uuid）。
4. **只留中英语言包**：删掉另外 140 个语言目录，`omni.ja` 23013→9153 条目（146.3 MB→70.1 MB），`browser\omni.ja` 32951→12091 条目（155.2 MB→93.1 MB），**合计省 131.6 MB**。
5. **设置页：账户与同步 → 「浏览器」**：账户功能用不了就整块隐掉（`identity.fxaccounts.enabled=false`），这一栏改名「浏览器」，只留默认浏览器 / 导入浏览器数据 / 配置文件 / 备份；工具栏头像入口也隐藏。
6. **设置页：Feeds 移出、界面密度删除**：Feeds 不再出现在设置导航里（它是内置设置页而非扩展，入口仍在工具栏订阅按钮）；「浏览器样式」下面的「紧凑/正常/触屏」三档界面密度整项删除。
7. **色彩方案重做**：不再依赖要联网安装的 AMO 主题，改成莲阅自带三色 —— 莲青、藕荷、墨莲，纯本地 CSS 变量，离线可用；同时删掉所有跳水狐支持页的链接。
8. **「网站语言」不再列一长串**：那个下拉读的是 Gecko 自带的全语言表，已裁到 6 条（zh-CN / zh-TW / zh-HK / en-US / en-GB / en），「添加语言」里只剩中英。
9. **出厂 profile 清理 + 地址栏占位符**：删掉遥测/更新/缓存类 pref 与运行期目录，默认窗口 1280×820，无会话/历史/下载记录；地址栏占位符锁定为「莲阅」。
10. **首次启动侧栏就是展开的**：上游预置的 `sidebar.backupState` 在部分首启动路径里会被忽略（新解压的便携版第一次打开只有 95px 图标条），所以在 `lianyue.cfg` 里加了一段兜底：窗口加载后若侧栏仍是折叠态就展开一次，并用标记位保证「每个 profile 只做一次」，之后完全按你自己的开/合状态来。
11. **设置页顶部不再有「由组织管理」横幅**：出厂策略只用来预置默认值，不当企业托管展示。
12. **自动更新被彻底关掉**（重点是别哪天被更新回 Waterfox）：策略层 `DisableAppUpdate: true` + `app.update.*` 全部锁死（含更新地址锁成空串）+ AutoConfig 里 11 条 `lockPref` 兜底；便携版本身也没有维护服务与后台更新计划任务。
13. **莲阅自己的更新器（新）**：上游更新通道关掉之后，换成自己的 `LianYueUpdater.exe` + 重写的启动器 `lianyue.exe`。双击启动时顺手检查（最多等 1.5 秒，断网不卡），有新版本才弹窗，三个按钮「立即更新 / 以后再说 / 跳过此版本」。更新只认自己的 `latest.json` 并校验 SHA-256，**只替换程序文件、绝不碰 `profile\`**（书签 / 历史 / 密码 / 设置全不动），更新前把旧程序备份到 `_update_backup\`，出问题可以 `LianYueUpdater.exe --rollback`。详见 [`UPDATE.md`](UPDATE.md)。

## 顺带解释两个概念

- **界面语言**：靠语言包（`localization/zh-CN`、`localization/en-US`）决定，这一版只有中文和英文可切。
- **网站语言（偏好语言）**：是发给网站的 `Accept-Language` 列表，决定「网站按哪种语言给你返回页面」，跟界面长什么样无关；它原来由 Gecko 自带的全语言表生成，所以会列出上百种，现在只剩中英六条。

## 验证记录

- `7z t omni.ja` / `7z t browser\omni.ja` / `7z t LianYue-0.8.4-win64.zip` 全部 `Everything is Ok`（完整包：83 文件条目 / 24 目录，其中 11 个是空缓存目录，浏览器启动时会自己重建；更新包：67 文件 / 9 目录）。
- 更新器端到端（沙盒 + 本地 `file:///` feed + 真更新包）：`--check` 退出码 2 → `--apply` 结果 `replaced=67 failed=0`，版本 0.8.3 → 0.8.4，`profile\` 里的标记文件与 `prefs.js` 逐字节未变，`update-feed.json` 保留用户配置 → 再 `--check` 退出码 0。
- 启动器真机链路：安装目录双击 `lianyue.exe`，1.8 秒出窗口（含 1.5 秒检查上限），更新源还没发布时 404 被静默忽略（`update.log` 只有一行 `feed fetch failed: 404`），不弹任何框、不拖慢启动。
- 语言页：「添加语言」下拉只剩中英条目；`intl.accept_languages` 默认 `zh-CN, zh, en-US, en`。
- 更新：`about:policies` 显示 `DisableAppUpdate = true`；`about:config` 里 `app.update.auto`、`app.update.background.enabled`、`app.update.checkInstallTime` 带锁且为 false；无 `MozillaMaintenance` 服务、无后台更新计划任务。
- 设置页：首栏是齿轮图标 + 「浏览器」，页内只有默认浏览器 / 导入数据 / 配置文件 / 备份；导航里没有 Feeds；「浏览器样式」下没有界面密度；顶部没有「由组织管理」横幅。
- 色彩方案：切莲青 / 藕荷 / 墨莲三次实测，设置页的聚焦框、导航胶囊、「设为默认」按钮与浏览器地址栏聚焦边框同步变色，默认回到莲青。
- 深色系统主题（`AppsUseLightTheme=0`）下启动：侧栏浅底深字，标签标题清晰可读。
- 从 zip 解压到新目录冒烟（首启动、空 profile 状态）：首页 = 莲阅新标签页、侧栏展开且显示标签标题、地址栏占位符「莲阅」、设置页无「由组织管理」横幅。

## 已知限制

- 新标签页是 `moz-extension://` 页面，地址栏右侧会显示一个扩展标识（已用 `userChrome` 淡化，不影响使用）。
- `about:buildconfig` 里仍有一条 Waterfox / 水狐源码地址（MPL-2.0 源码要求，正常渠道不可见）。
- 色彩方案是「强调色」级别，不改整个窗口底色；界面始终保持浅色，不跟随系统深色。
