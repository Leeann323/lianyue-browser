# 莲阅浏览器 1.1beta（Windows x64 · 便携版）

> **本版已归档**：1.1beta 的目录与 zip 保留不动（旧版本不覆盖），后续版本见 `docs/RELEASE-0.1beta.md`。

- **版本**：1.1beta（上游 **官方 Firefox ESR 153.9.0**，BuildID 20261202012535）
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`
- **更新方式**：**作者手动发版**，没有自动更新。升级是下新的完整包，把程序文件覆盖到旧目录，`profile\` 原地保留。
- **这一版相对 1.0beta 的新增**：设置页重写成「莲阅」分类面板（原文 + 一行 script 注入，不整文件覆盖）、外观开关层（pref → `<html class>` → CSS，**改完即时生效**）、竖向标签页、树状嵌套标签、**65 项外观开关**（6 组，每项自带机器信号）、内核里 79 项 Firefox 品牌图形全部换成莲花。详见 `CHANGELOG.md` 的 v1.1beta 一节与 `docs/P3-2 ~ P3-6-REPORT.md`。

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-1.1beta-win64.zip` | 136.99 MB（143,647,695 字节） | `B10E9BB015C45107FD2EC4AE41AED64B35D5F4D25CA7DB1331E4C258000DF7E7` |

**两个包体是什么关系**

`D:\English_Road\LianYue-1.1beta-win64\`（目录，86 文件 / 16 目录）和 `LianYue-1.1beta-win64.zip` 是**同一产物的两种形态**，不是两份构建：

- 目录是流水线的输出目录，zip 是 `scripts/rebuild-portable.py` 的 `zip` 步骤在这个目录里直接打包（根目录扁平，不多套一层），打完把字节数与 sha256 记进 `build/rebuild-report.json`。
- 所以要发出去的是 zip；目录留着是为了能免解压直接试跑、以及能逐文件比对。
- 1.1beta 的 zip 里已经不带 `omni.ja.orig`（1.0beta 时代 `patch-omni.py` 的 jar 备份被一起打包了，白占 30.8 MB），这也是这版 zip 比上一版小的主要原因。

## 这一版做了什么

### 设置页：新增「莲阅」分类（P3-2）

- `about:preferences` 不整文件覆盖，改成 **上游原文 + 末尾插一行 `<script src="chrome://lianyue/content/preferences-patch.js">`**，分类按钮和面板由这个脚本自己挂。
- 面板：强调色（青瓷 / 藕荷 / 墨灰）、竖向标签页、侧栏显示方式、纳入标题栏、界面密度、书签工具栏、外观开关（带筛选框）。`about:preferences#lianyue` 可直达。
- 实测设置页里 70 个复选框、莲阅面板注入正常。

### 外观开关：65 项，六组（P3-5）

工具栏 14 · 地址栏 13 · 标签页 15 · 侧栏 8 · 面板与菜单 10 · 界面细节 5。

- **单一来源** `chrome/lianyue/ui-registry.json`：每条含 `id / pref / default / class / label / hint / scope / probe`，三处消费（AutoConfig 写 class、`appearance.css` 或 `ui-shadow.css` 接样式、设置页画控件）。
- **每项自带机器信号**：`probe` 记录 `getComputedStyle` 的关态 / 开态期望值，`scripts/verify-ui-items.py` 逐项「全关 → 量 → 只开这一项 → 量 → 复原」对拍，还要求关态值 ≠ 开态值（防规则空转）。
- **Shadow DOM 通道**：侧栏底部图标条、菜单内部容器与滚动条在 shadow root 里，`userChrome.css` 照不到。`ui-inject.js` 把 `ui-shadow.css` 写进匹配 host 的 shadow root（递归嵌套，MutationObserver + 弹窗事件 + 4 次延时重扫），并把 `<html>` 上的 `ly-*` class 镜像到 host，样式用 `:host(.ly-xxx)` 接。
- 这一版 ESR 里 `@media (-moz-bool-pref: …)` 在浏览器窗口里永不匹配、`:host-context()` 在 shadow 里也不匹配 —— 两条都是实测否证后才改的方案，细节见 `docs/P3-5-REPORT.md`。

### 竖向标签页 + 树状嵌套（P3-3 / P3-4）

- 首启即 260px 侧栏、竖标签在左、横向标签栏高度 0；`sidebar.visibility` 由 AutoConfig 首次纠正，窗口起来后再展开一次。
- 从某个标签打开的新标签自动缩进成它的子标签（14px 一级，最多 6 级），父标签行首有折叠三角；关掉父标签时子树挂到爷爷名下，不断裂。

### 界面文案清扫（P3-7）

- 两个 jar 里 `Firefox` 一共 487 处，绝大多数是代码标识符；**会显示给用户的只有 zh-CN 的 53 行**，其中 7 个条目属于「界面自称」，已换成莲阅：错误页标题与正文（13 处）、`brandings.ftl` 的四个功能名（建议 / 主页 / 视图 / 实验室）、默认书签文件夹名与「定制莲阅浏览器」书签、引导浮层标题、开发者工具提示、扩展页推荐说明。
- **不动**商标声明（`brand.ftl` 里那句「Firefox 与 Firefox 标志为 Mozilla 基金会的商标」）、「从 Firefox 导入」、`about:license` 与致谢，以及 Mozilla 真实服务名（Monitor / Send / Screenshots / Profiler / Translations / Focus / Relay）。
- 规则在 `scripts/patch-omni.py` 的 `L10N_RULES`，按「条目 + ASCII 行首锚点」定位，幂等；`check-upgrade.py` 的 `check_l10n()` 逐条核对，受保护条目反向核对。

### 内核里的狐狸全部换掉（P3-6）

79 项：`branding/` 14 项、`omni.ja` 里名字带 `fox` 的图形 39 项 + 手工点名 4 项、磁盘 7 项（Windows 磁贴 / manifest / PDF 错误页插画）、11 个 exe 的图标。位图按目标尺寸重生成，矢量保留原 `width/height/viewBox` 缩放居中画莲花。

## 校验结果（1.1beta 成品包）

| 检查 | 结果 |
| --- | --- |
| `scripts/check-upgrade.py --package …` | **PASS 29 / WARN 4 / FAIL 0**（模式 lianyue） |
| omni 落点 | browser 5 处 / root 8 处全部有落点；`preferences.xhtml` 补丁行、`chrome.manifest` 的 `content lianyue` 都在 |
| 品牌资产 | `patch-brand.py --check` 79 项全对 |
| 外观开关 | `verify-ui-items.py` **65/65**；注入通道 174 个 shadow root、97/97 拿到样式 |
| 文案清扫 | 7 条界面文案全部落实，商标声明 / 「从 Firefox 导入」原样；运行时字符串包读出「莲阅浏览器无法建立到 %S 服务器的连接。」 |
| 冒烟 | `scripts/smoke-8.py` **8/8**：启动、竖标签 260px、树状 2/3/4 级、设置页 70 复选框、外观探针（文档树 + shadow）、文案、品牌图、扩展锁定 |

4 条 WARN 都是既有的、已判定的：两个扩展的 MV3 说明（新拦截扩展若要 blocking webRequest 需 MV2 或特权 JS）、包内没有内置过滤清单（官方 ESR 正常，规则在 `lianyue-adblock` 扩展里）、没有原生竖向标签资源（侧栏自研）。

## 随包说明文件

解压后根目录能看到三份说明，不用先开浏览器去翻 `about:license`：

| 文件 | 内容 |
| --- | --- |
| `NOTICE.md` | 上游版本与 `SourceStamp`、我们改过的每一层、MPL 源码可得性、商标声明 |
| `LICENSE` | 本仓库自有部分的 MPL-2.0 全文 |
| `LICENSE-ghostery-adblocker` | 拦截扩展的 12 个依赖（MPL-2.0 / MIT）、22 条过滤清单的许可与来源 |

`LICENSE-ghostery-adblocker` 由 `scripts/gen-notices.py` 生成，清单或依赖一变就能重算（`--check` 判过期）。

## 内核源的由来

这一版的包是**从干净的官方安装包**建的（`scripts/fetch-esr.py` 解 `Firefox Setup 153.9.0esr.exe`），
而不是从上一版成品包增量重打包 —— 后者会把上一版 jar 里的条目时间戳一路带下去。
同一份源连建两次，86 个文件里 85 个逐字节相同（只有 `lianyue.exe` 因 .NET Framework 的 `csc`
打 PE 时间戳而不同）。

## 已知限制

- 没有自动更新（设计如此），升级靠换完整包。
- `Services.appinfo.name` 仍是 `Firefox`（`xul.dll` 里编译期常量，不编译改不了）；窗口标题、`brand.properties`、设置页都是莲阅。
- 界面文案里仍有若干 `Firefox` 字面量（Firefox View / Relay / Labs / 帮助菜单），P3-7 文案清扫会处理。

## 升级 / 试跑

```powershell
# 试跑：直接双击目录里的 lianyue.exe（不用解压 zip）
# 发出去：发 LianYue-1.1beta-win64.zip
# 从 1.0beta 升级：解压新包到新目录，把旧的 profile\ 拷过来（或直接把新程序文件覆盖进旧目录）
```
