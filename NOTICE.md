# 来源、修改与许可 / Provenance, Modifications & License

莲阅浏览器（LianYue Browser）是**对 Waterfox 官方发布版的品牌化重打包**（rebrand / repack），
没有重新编译 Gecko 引擎。本文件说明：谁的东西是谁的、我们改了哪些文件、许可是什么。

This product is a **rebrand/repack of the official Waterfox release**, not a compiled fork.
Everything below states what came from upstream, what we changed, and under which license.

---

## 1. 上游 / Upstream

| 组件 | 版本 | 来源 |
| --- | --- | --- |
| Waterfox | 6.7.9（应用版本 `153.8.0`，BuildID `20261122144342`） | <https://github.com/BrowserWorks/waterfox>，SourceStamp `4416ccc3421edf75265e987fa8e693a2639322c4`，官方 Windows x64 发布包 |
| Gecko 内核 | `153.8.0` | Mozilla Firefox（MPL 2.0）<https://github.com/mozilla-firefox/firefox> |

`platform.ini` / `application.ini` 里保留了上游的 `SourceRepository` 与 `SourceStamp`，
任何人都能据此取回**与发布包对应的确切源码**。

---

## 2. 我们改了什么 / Modifications

所有改动都在**数据与资源层**，C++/Rust 代码一行未动、也未重新编译：

1. **可执行文件**
   - `waterfox.exe` → `lianyue-core.exe`（内核，仅用 `rcedit` 改了 PE 资源：图标、产品名、公司名、版本信息；代码段未改）
   - 新增 `lianyue.exe`（45 KB 的 C# 启动器，源码：`scripts/launcher/LianYueLauncher.cs`）。它只做一件事：拼上 `-profile <安装目录>\profile -no-remote` 然后启动内核
2. **`application.ini` / `platform.ini`**：`Vendor` / `Name` / `Profile` 改为 LianYue（`RemotingName` 故意保留 `waterfox`，否则任务栏合并与单实例会坏）
3. **`omni.ja` 与 `browser/omni.ja` 重打包**（脚本：`scripts/rebrand-omni.ps1`，素材：`assets/`、`assets/i18n/`）
   - 品牌字符串：`brand.ftl`、142 个语言的 `brand.properties`、`appstrings.properties`（错误页文案）
   - 图片：about 页 logo、wordmark、私有窗口 wordmark、窗口图标、about 对话框背景
   - `default-bookmarks.html`：默认收藏夹换成本项目的（必应 / 知乎 / 哔哩哔哩 / 维基百科 / GitHub）
   - 中文补齐：上游 zh-CN 只译了一半，缺失的 `waterfox/*.ftl` 键在 `assets/i18n/zh-CN/` 里补全
   - 上游自带功能的默认值：`autoGroupNewTabs = true`（标签页自动分组）
4. **叠加层**（不碰内核）
   - `lianyue.cfg`（AutoConfig）+ `defaults/pref/lianyue-autoconfig.js`
   - `distribution/policies.json`（企业策略：关遥测 / 关 Pocket / 关账号 / 强制跟踪保护 / 锁主题 / 关自动更新）
   - 默认 profile：`profile/chrome/userChrome.css`（白主题、图标对比度）、内置扩展 `profile/extensions/lianyue@lianyue.local`（新标签页 + 右键菜单）

> 复现方式见 `README.md`：`scripts/rebrand.ps1`（A 层）+ `scripts/rebrand-omni.ps1`（B 层）。

---

## 3. 许可 / License

- **本仓库里我们自己的东西**（`scripts/`、`chrome/`、`extension/`、`assets/`、`docs/`、启动器源码）：**MPL 2.0**，全文见 [`LICENSE`](LICENSE)
- **随包分发的 Gecko / Waterfox 二进制与 `omni.ja` 数据**：**MPL 2.0** 及上游随附的其它自由软件许可（完整清单在安装目录的 `license.txt`，运行中可打开 `about:license`）
- **MPL 2.0 对重新打包的要求**（源码可得性）：本仓库即"修改版本"的完整来源——被改动的数据文件（`omni.ja` 内的条目）由 `scripts/` + `assets/` 逐条可复现；未改动的编译产物直接对应上表中的 `SourceStamp`
- 商标与图标**不在**许可范围内（见下一节）

---

## 4. 商标 / Trademarks

- **Mozilla**、**Firefox** 是 Mozilla 基金会的商标；**Waterfox** 是 Waterfox / BrowserWorks 的商标
- 本项目与 Mozilla、Waterfox 均**无隶属关系**，也未获得其背书；发布包内保留上游的商标归属声明（`brand.ftl` 的 `trademarkInfo`、`about:license`）未作删改
- 本项目产品名为**莲阅 / LianYue**，图标为自绘莲花，不使用 Firefox / Waterfox 的名称与图标做产品标识
- 如果你要二次分发，请同样换成自己的名字与图标，并保留本文件

---

## 5. 无担保 / No warranty

按 MPL 2.0 第 6–7 条，本软件按**"现状"**提供，不附带任何明示或默示担保（包括适销性、特定用途适用性与不侵权）。
下载、安装、使用风险自负。

---

<!-- English summary:
LianYue Browser is an unofficial rebrand of the official Waterfox 6.7.9 (app/Gecko 153.8.0,
BuildID 20261122144342) Windows x64 build. No engine code was recompiled. Changes are limited to
PE resources of the main executable, application.ini/platform.ini vendor strings, repacked omni.ja
resources (branding strings in 142 locales, images, default bookmarks, zh-CN translations), and an
overlay layer (AutoConfig, enterprise policies, default profile with userChrome.css + a WebExtension).
Our own files are MPL-2.0 (see LICENSE). Upstream source is available at the URLs above.
Not affiliated with or endorsed by Mozilla or Waterfox. Mozilla, Firefox and Waterfox are trademarks
of their respective owners. Provided "as is", without warranty of any kind.
-->
