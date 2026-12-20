# 来源、修改与许可 / Provenance, Modifications & License

莲阅浏览器（LianYue Browser）是**对官方 Firefox ESR 发布版的品牌化重打包**（rebrand / repack），
**不编译内核**：只改数据与资源层，`xul.dll` 一行未动。
本文件说明：谁的东西是谁的、我们改了哪些文件、许可是什么。

This product is a **rebrand/repack of the official Firefox ESR release**, not a compiled fork.
Everything below states what came from upstream, what we changed, and under which license.

---

## 1. 上游 / Upstream

| 组件 | 版本 | 来源 |
| --- | --- | --- |
| Firefox ESR（应用与 Gecko 同为 `153.9.0`，BuildID `20261202012535`） | `153.9.0` | <https://github.com/mozilla-firefox/firefox>，官方 Windows x64 `zh-CN` 安装包 |
| 内核 SourceStamp | `f358a201fbf6d2eac0fbb60c7b3cc5a44a864fc2` | 写在 `application.ini` 的 `SourceStamp` 里 |

`application.ini` / `platform.ini` 里保留了上游的 `SourceRepository` 与 `SourceStamp`，
任何人都能据此取回**与发布包对应的确切源码**。

---

## 2. 我们改了什么 / Modifications

全部在**数据与资源层**：

1. **可执行文件**
   - 内核 `firefox.exe` **改名为 `lianyue-core.exe`**（只改文件名与 PE 资源：用 `rcedit` 改图标、产品名、公司名、版本信息；代码段未改）。随包删掉了安装版/自更新零件（`updater.exe`、`update-settings.ini`、`uninstall\`、`maintenanceservice*.exe`、`private_browsing.exe`、`default-browser-agent.exe`、`installation_dir_layout\` 等），发布包里不再有以 `firefox` 命名的文件
   - 新增 `lianyue.exe`（C# 启动器，源码：`scripts/launcher/LianYueLauncher.cs`）。它拼上 `-profile <安装目录>\profile -no-remote` 再拉起内核
2. **`application.ini` / `platform.ini`**：`Vendor` / `Name` / `RemotingName` 改为 LianYue
3. **`omni.ja` / `browser/omni.ja` 重打包**（脚本：`scripts/patch-omni.py`，素材：`overrides/`、`omni-esr/`、`assets/`）
   - 品牌图形与插画（`branding/` 14 项、名字带 `fox` 的图形 39 项 + 手工点名 4 项、Windows 磁贴与 PDF 插画 7 项、包内 6 个 exe 的图标）→ 换成莲阅莲花，脚本 `scripts/patch-brand.py`
   - 界面文案：**7 个条目的「界面自称」**从 Firefox 换成莲阅（错误页标题与正文、`brandings.ftl` 的四个功能名、默认书签、引导浮层标题、开发者工具提示、扩展页推荐说明），规则在 `scripts/patch-omni.py` 的 `L10N_RULES`
   - `preferences.xhtml` 末尾插一行 `<script src="chrome://lianyue/content/preferences-patch.js">`（不整文件覆盖）
   - 新增内容包 `chrome/lianyue/content/`：`preferences-patch.js`（设置页「莲阅」分类）、`tabs-tree.js`（树状标签）、`ui-inject.js` + `ui-shadow.css`（shadow DOM 外观通道），并在 `chrome/chrome.manifest` 注册 `content lianyue`
   - 隐私浏览页样式与图标、隐私浏览指示图标、错误页插画（`security-error` / `no-connection` / `error-malformed-url`）、`res/language.properties`
4. **叠加层**（不进 jar，改运行行为）
   - `lianyue.cfg`（AutoConfig）+ `defaults/pref/lianyue-autoconfig.js`：遥测/实验/推荐位全关、更新器锁死、界面开关写成 `<html class="ly-*">`、在 `browser-delayed-startup-finished` 注入 `chrome://lianyue/content/*`
   - `distribution/policies.json`：企业策略（关遥测 / 关 Pocket / 关账号 / 严格跟踪保护 / 锁主题 / 关自动更新 / 扩展只放行莲阅的）
   - 出厂 `profile\`：`chrome\userChrome.css`、`chrome\userContent.css`、`chrome\lianyue\{appearance.css, tabs-tree.css, ui-registry.json}` + 三个内置扩展 XPI；`user.js` 钉住扩展 UUID
5. **三个内置扩展**（`extension/`）
   - 「莲阅新标签页」`lianyue@lianyue.local`：新标签页 / 主页搜索引擎切换 / 基础右键菜单，**被 policies 锁死**，不可禁用或卸载
   - 「莲阅 AI 助手」`lianyue-ai@lianyue.local`：AI 侧栏、莲阅设置页、外部 Agent 接入（默认关闭），可禁用
   - 「莲阅拦截」`lianyue-adblock@lianyue.local`：基于 `@ghostery/adblocker`（MPL-2.0）的 MV2 拦截扩展，第三方许可见 [`LICENSE-ghostery-adblocker`](LICENSE-ghostery-adblocker)

> 复现方式见 `README.md` 与 `docs/RUNBOOK-QUARTERLY.md`：
> `scripts/fetch-esr.py`（取官方内核）→ `scripts/rebuild-portable.py`（10 步）→
> `scripts/check-upgrade.py` + `scripts/smoke-8.py`（验收）。

---

## 3. 许可 / License

- **本仓库里我们自己的东西**（`scripts/`、`chrome/`、`extension/`、`assets/`、`lianyue.cfg`、`defaults/`、`distribution/`、`docs/`、启动器源码）：**MPL 2.0**，全文见 [`LICENSE`](LICENSE)
- **随包分发的 Gecko / Firefox ESR 二进制与 `omni.ja` 数据**：**MPL 2.0** 及上游随附的其它自由软件许可；完整清单在 `about:license`（也可在安装目录里查 `browser/omni.ja` 的 `about:license` 条目）
- **第三方组件**（拦截引擎与过滤清单）：见 [`LICENSE-ghostery-adblocker`](LICENSE-ghostery-adblocker)
- **MPL 2.0 对重新打包的要求**（源码可得性）：本仓库即「修改版本」的完整来源——被改动的数据文件（`omni.ja` 内的条目）由 `scripts/` + `overrides/` + `assets/` 逐条可复现；未改动的编译产物直接对应上表的 `SourceStamp`
- 商标与图标**不在**许可范围内（见下一节）

---

## 4. 商标 / Trademarks

- **Mozilla**、**Firefox** 是 Mozilla 基金会的商标
- 本项目与 Mozilla **无隶属关系**，也未获得其背书；发布包内**保留**上游的商标归属声明
  （`brand.ftl` 的 `trademarkInfo`：「Firefox 与 Firefox 标志为 Mozilla 基金会的商标」）、
  `about:license`、`about:rights`、致谢页均未删改，且被写进 `scripts/patch-omni.py` 的 `L10N_PROTECT`，
  任何「清 Firefox 字样」的改动都不许碰它们
- 本项目产品名为**莲阅 / LianYue**，图标为自绘莲花，不使用 Firefox 的名称与图标做产品标识
- 如果你要二次分发，请同样换成自己的名字与图标，并保留本文件

---

## 5. 无担保 / No warranty

按 MPL 2.0 第 6–7 条，本软件按**「现状」**提供，不附带任何明示或默示担保（包括适销性、特定用途适用性与不侵权）。
下载、安装、使用风险自负。

---

<!-- English summary:
LianYue Browser is an unofficial rebrand of the official Firefox ESR 153.9.0 Windows x64 build
(BuildID 20261202012535, SourceStamp f358a201fbf6d2eac0fbb60c7b3cc5a44a864fc2). No engine code was
recompiled. Changes are limited to PE resources of the executables (icons/strings), application.ini and
platform.ini vendor strings, repacked omni.ja resources (branding images and illustrations, seven zh-CN
UI strings, a preferences.xhtml script hook, and a new chrome://lianyue content package with the
settings patch, tree tabs and shadow-DOM appearance injector), an overlay layer (AutoConfig
lianyue.cfg, enterprise policies, factory profile), and three bundled WebExtensions (new tab page,
AI assistant, and an ad blocker built on @ghostery/adblocker). Our own files are MPL-2.0 (see LICENSE);
third-party components are listed in LICENSE-ghostery-adblocker. Trademark notices from upstream are
kept intact. Not affiliated with or endorsed by Mozilla. Firefox and Mozilla are trademarks of the
Mozilla Foundation. Provided "as is", without warranty of any kind.
-->
