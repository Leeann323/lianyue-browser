# 莲阅浏览器 0.8.3（Windows x64 · 便携版）

基于 **Waterfox 6.7.9**（应用 / Gecko `153.8.0`，BuildID `20261122144342`）官方 Windows x64 发布包的
**品牌化重打包**，没有重新编译引擎。

## 下载

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-0.8.3-win64.zip` | 160.13 MB | `B1DAE7C0E959D5189DCC9782CAB33037E5B8CCE27C37DC101541D0A89F8AE5CE` |

解压后直接双击 **`lianyue.exe`** 即可，无需安装、不写注册表。想放桌面就给它建个快捷方式。

## 这个版本做了什么

**内核层品牌化（B 路线 = A 路线 + `omni.ja` 重打包）**

- 设置页、关于页、错误页、`about:config`、关于对话框里不再出现任何 Waterfox 字样
- `brand.ftl` 与 **142 个语言**的 `brand.properties` 全部改写为「莲阅 / 莲阅浏览器」，切语言也不会变回 Waterfox
- 14 张图片换成自绘莲花：about logo、wordmark、私有窗口 wordmark、窗口图标 16/32/48/64/128、about 对话框背景
- 默认收藏夹换成本项目的（必应 / 知乎 / 哔哩哔哩 / 维基百科 / GitHub）

**中文界面补齐**

上游 zh-CN 只译了一半，以下面板原本会回退英文，现在全部中文：

- 标签页与浏览（含上游「标签页自动合并/智能分组」的全部选项）
- 外观（界面密度、烟灰 / 暮色 / 泻湖 等配色、100+ 项界面自定义）
- 树状标签页、密码、about:config、关于对话框、引导页、隐私

**上游自带的智能分组默认打开**

`autoGroupNewTabs = true` —— 新标签页会自动归入打开它的那个标签所在的组，
在「设置 → 标签页与浏览 → 莲阅标签页」里可以关掉。

**对比度修复**

- 新标签页快捷入口的小方块：底色从浅粉彩换成 700 级深色，白字对比度 ≥ 4.5:1（WCAG AA）
- 工具栏的刷新 / 「+」/ 标签页图标 / 窗口三键：图标统一墨色 `#2a3138`，`fill-opacity: 1`，窗口失焦也不再变淡

**商标清理**

- 中文界面里 Waterfox 的厂商名 `BrowserWorks` 全部清掉（证书错误页、附加组件页、应用菜单、地址栏建议、默认收藏夹、about:support 等 17 个文件 / 35 处）
- 保留「关于 → 许可信息」里的商标归属声明，以及许可全文、构建信息、内部 pref 名（这些是 MPL / 商标合规要求，也不会在正常使用中弹出）

**发布包卫生**

- zip 根目录扁平（不再多套一层 `dist\LianYue-0.8.3\`）
- 打包时排除 `cache2` / `startupCache` / `storage` / `waterfox-blocker` / `places.sqlite` 等运行期缓存与个人数据：231 MB → 160 MB
- 首次启动会按默认收藏夹重建（发布包不夹带构建机的历史、Cookie、密码）

**窗口边框（白圈 / 黑线）**

- 去掉窗口四周的 4px 白圈和内侧那条 `#08121f` 黑线：`#browser` / `:root` / `body` 底色改成与工具栏同色，`--chrome-content-separator-color` 改成浅灰 `#e3e6ea`
- 去掉非最大化窗口顶上那条 0.5px 深色 `ActiveBorder` 线（Waterfox Lepton 主题的 Win10 兼容补丁，用 `userChrome.compatibility.os` 关掉；作者 `!important` 盖不住用户样式表）
- 布局仍是原厂 Nova 结构（4px 外框 + 圆角内容块），只改颜色，不动宽度与圆角


**首页可移植性（死页面）**

- `distribution\policies.json` 里锁定的 `browser.startup.homepage` 之前是构建机的绝对路径（`file:///D:/…/dist/LianYue-0.8.3/newtab/newtab.html`），解压到别的目录就成了改不回来的错误页；现在固定为 `about:newtab`（内置新标签页由我们的扩展接管，等于莲阅新标签页）
- 顺手修掉 `scripts/rebrand.ps1` 里「每次打包又把绝对路径写回去」的问题，避免下次构建复发
- 打包排除 `profile\compatibility.ini`（构建机路径）与 4 个占用中的运行期 sqlite


## 系统要求

- Windows 10 1809 及以上 / Windows 11，x64
- 解压后约 540 MB，首次启动会再生成约 100 MB 的 profile

## 已知限制

- **RSS 阅读器（Feeds）与 iCloud 密码面板仍是英文**：前者是 Waterfox 自带的小众功能，后者是 macOS 专用，Windows 上不出现
- **设为系统默认浏览器不干净**：免签名 exe 注册时会把内核 `lianyue-core.exe` 记成浏览器，且不带 `-profile`。要做得干净需要 NSIS 安装包 + 代码签名
- 任务栏固定图标可能与运行中的窗口不合并（外壳与内核是两个 exe）
- 便携版升级会清掉 `sessionstore`（旧版本的首页 `file://` 路径会失效），书签 / 历史 / 密码保留

## 许可与来源

- 本项目自有部分（脚本、样式、扩展、图标、启动器源码）：**MPL 2.0**
- 随包的 Gecko / Waterfox 二进制与 `omni.ja` 数据：**MPL 2.0**（完整第三方清单见安装目录 `license.txt` 与 `about:license`）
- 上游：Waterfox <https://github.com/BrowserWorks/waterfox>（SourceStamp `4416ccc3421edf75265e987fa8e693a2639322c4`）→ Gecko 源自 Mozilla Firefox <https://github.com/mozilla-firefox/firefox>
- Mozilla / Firefox / Waterfox 是各自所有者的商标，本项目与其无隶属关系；发布包保留了上游的商标归属声明
- 详细改动清单见仓库里的 [`NOTICE.md`](../NOTICE.md)

按 MPL 2.0 §6–7，本软件按「现状」提供，不附带任何担保。
