# 莲阅浏览器 / LianYue Browser

基于 **Waterfox（Gecko / Firefox ESR 血统）** 的 Windows 优先生产力 + 隐私浏览器。
品牌名 **莲阅浏览器**，可执行文件 **`lianyue.exe`**，配色「清莲青 + 静谧深蓝」，全白主题（不用亚克力 / Mica）。
自有莲花图标与自有名称，不涉及 Firefox / Waterfox 商标。

---

## 三条路线

| 路线 | 做法 | 状态 |
|---|---|---|
| **A**（不改编译） | 官方 Waterfox 安装包 → 改名 + `rcedit` 改 PE 资源 + `application.ini` + 叠加层（cfg / pref / policies / profile） | ✅ 从 0.5 起一直在用 |
| **B**（A + omni.ja） | 在 A 之上重打包内核 `omni.ja`：品牌字符串、界面图片、错误页文案、默认收藏夹、上游功能默认值、zh-CN 缺失译文 | ✅ 0.8.3 已完整实施 |
| **P2**（最小 fork 编译） | `mach bootstrap` / `build` / `package`，仓库内只维护脚本与品牌层 | ⏸ 脚本保留，本机环境不达标（缺 VS2022 / Rust / 磁盘），未跑通 |

一句话：**A + B 已经能出可用的便携版；P2 只是「以后想改内核代码」的备用路线。**

---

## 现在到哪一步了

- 当前产物：`dist\LianYue-0.8.3\` + `LianYue-0.8.3-win64.zip`（约 160 MB，便携，解压双击 `lianyue.exe` 即用）
- zip 打包规则：在应用目录内打包（根目录扁平，不会多套一层 `dist\LianYue-<版本>\`），并排除 `profile` 下的 `cache2` / `startupCache` / `storage` / `waterfox-blocker` 与 `places.sqlite` 等缓存及个人数据；发布包不会夹带构建机的历史、收藏、Cookie、密码
- 基座：Waterfox 6.7.9 / Gecko 153.8.0
- 双击 `lianyue.exe` 直接进自己的 profile（`lianyue.exe` 是 45 KB 启动器，`lianyue-core.exe` 是内核）
- 界面语言锁中文（`zh-CN`），界面文案已补齐（除 RSS 阅读器与 Apple 专用部分，见「已知限制」）
- 内核零 Waterfox 字样：设置页、关于页、错误页、about:config、关于对话框均为「莲阅」

---

## 目录结构

```
lianyue/
├─ dist/                            构建产物（LianYue-<版本>/ + zip）
├─ scripts/
│  ├─ rebrand.ps1                   A 路线主流水线：解包 → 改名 → rcedit → ini → 叠加层 → profile → zip
│  ├─ rebrand-omni.ps1              B 方案：重打包 omni.ja（品牌 + 图片 + 中文文案），跑完自带残留复查
│  ├─ launcher/LianYueLauncher.cs   lianyue.exe 启动器源码（csc 编译，指向 -profile 后拉起内核）
│  ├─ build-p2.ps1                  P2：clone Waterfox + 铺品牌
│  ├─ inject-overlay.ps1            P2：编译产物 → 便携版
│  ├─ check-env.ps1                 P2 六项环境门禁
│  └─ make-icons.ps1                svg → png → ico
├─ assets/
│  ├─ icon/                         莲花图标（svg / ico / 16~256 png / 单色字标 / about 背景）
│  └─ i18n/zh-CN/
│     ├─ replace/                   整份替换的 ftl（tabs.ftl）
│     └─ append/                    只补缺失键的 ftl（appearance / tree-tabs / passwords / …）
├─ build/branding/lianyue/          P2 用的品牌定义（configure.sh / branding.nsi / branding.rc / content/）
├─ lianyue.cfg                      autoconfig 正文（首行必须是注释）
├─ defaults/pref/lianyue-autoconfig.js
├─ distribution/policies.json       企业策略：遥测 / Studies / Pocket / 账号全关，严格跟踪保护，白主题锁定，字体…
├─ chrome/userChrome.css            白主题 + 去书签栏 + 扁平化（靠 CSS 变量与 !important）
├─ extension/                       内置扩展：纯净新标签页（莲花 + 必应搜索 + 九宫格）
└─ docs/P2-SETUP.md                 P2 编译手册
```

---

## 构建一个便携版

```powershell
# 重建当前版本（默认从上一版继承 profile）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\rebrand.ps1 -Version 0.8.4 -KeepProfile

# 从干净基底重建（不继承 profile）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\rebrand.ps1 -Version 0.8.4
```

`rebrand.ps1` 会依次做：解包基座 → `waterfox.exe` 改名 `lianyue-core.exe` → 用 `csc` 编译启动器为 `lianyue.exe` → `rcedit` 打图标与版本信息 → 改 `application.ini` → 调 `rebrand-omni.ps1` 重打包两个 `omni.ja` → 铺策略层 → 建便携 `profile`（继承旧数据时清掉 `sessionstore*`）→ 写本地启动页并锁定 homepage → 校验叠加层副本哈希 → 打 zip。

`rebrand-omni.ps1` 可以单独跑：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\rebrand-omni.ps1 -AppDir "dist\LianYue-0.8.3"
```

它就是 B 方案的完整实现：批量品牌替换 → `brand.ftl` / `brand.properties`（142 语言）整份重写 → 14 张图片 → 默认收藏夹 → `autoGroupNewTabs` 默认开启 → zh-CN 译文覆盖 → 残留复查（除商标归属声明外应为 0）。幂等，可重复跑；加 `-Backup` 才留 `omni.ja.orig`。

---

## 中文界面怎么维护

界面文案都在 `assets/i18n/zh-CN/`：

- `replace/browser/waterfox/tabs.ftl` —— 整份替换（上游 zh-CN 只译了一半，这里给完整版）
- `append/browser/waterfox/*.ftl` —— 只把目标 jar 里还没有的键追加上去，不动已有译文

往这两个目录里放同名 ftl 就会在下一次构建时写进 `omni.ja`，脚本会打印「补齐 xx 条 / 已有 yy 条跳过」。

---

## 上游更新怎么跟

- 换基座版本只要改 `rebrand.ps1` 里的下载源与版本号，重跑一次；A/B 两层都不碰源码
- 叠加层（`lianyue.cfg` / `policies.json` / `userChrome.css` / `extension/`）与基座无关，可单独验证
- `rebrand-omni.ps1` 对上游改名有防护：找不到 `autoGroupNewTabs` 默认值、找不到收藏夹块、找不到某个 ftl 都会黄色告警而不是崩掉；跑完的「残留复查」会列出还剩多少 Waterfox 字样
- 上游新增的 zh-CN 缺口会出现在「zh-CN 仍会回退英文」那一行报告里

---

## 已知限制

- **RSS 阅读器（Feeds）与 iCloud 密码仍是英文**：`feeds.ftl` / `feeds-preferences.ftl` 共 94 条未译；`icloud-*.ftl` 106 条是 Apple 平台专用，Windows 上不出现
- **非中文语言包没有做品牌替换**：界面语言被策略锁定为 `zh-CN`，所以默认只会看到中文；若手动切到德语 / 俄语 / 日语等，界面里仍是上游的 Waterfox / BrowserWorks 字样（约 1645 个文件）。商标归属声明、许可全文、构建信息与内部 pref 名按合规要求保留
- **设为默认浏览器**：免签名 exe 在注册时会把**内核** `lianyue-core.exe` 记成浏览器，且不带 `-profile`——从系统链接打开会落到默认配置。真要做得干净，需要 NSIS 安装包 + 代码签名（OV / EV）
- **任务栏固定图标**可能不与运行中的窗口合并（外壳与内核是两个 exe）
- `userChrome.css` 的选择器会随版本漂移，升级后哪条失效就改哪条，别推翻重写
- 侧栏宽度硬编码 248 px；免签名加载依赖 `xpinstall.signatures.required=false`（已被策略锁定）
- 便携版升级会清掉 `sessionstore`（换版本后旧 `file://` 首页路径失效），书签 / 历史 / 密码保留

---

## 来源与许可

- **这是什么**：对 **Waterfox 6.7.9**（应用/Gecko 版本 `153.8.0`，BuildID `20261122144342`）官方 Windows x64 发布包的**品牌化重打包**，**没有重新编译引擎**
- **上游**：Waterfox <https://github.com/BrowserWorks/waterfox>（SourceStamp `4416ccc3421edf75265e987fa8e693a2639322c4`）→ 内核 Gecko `153.8.0`，源自 Mozilla Firefox <https://github.com/mozilla-firefox/firefox>
- **许可**：本仓库自有部分（scripts / chrome / extension / assets / 启动器源码）为 **MPL 2.0**，全文见 [`LICENSE`](LICENSE)；随包分发的 Gecko/Waterfox 二进制同为 MPL 2.0（完整第三方清单在安装目录 `license.txt` 与 `about:license`）
- **我们改了什么**：只动 PE 资源、`application.ini`、重打包的 `omni.ja`（品牌串/图片/收藏夹/中文补齐）与叠加层（AutoConfig、policies、默认 profile）。逐条清单见 [`NOTICE.md`](NOTICE.md)
- **商标**：Mozilla / Firefox / Waterfox 是各自所有者的商标；本项目与其无隶属关系、未获背书，产品名为**莲阅 / LianYue**，图标为自绘莲花，发布包内保留上游 `trademarkInfo` 声明
- **担保**：按 MPL 2.0 §6–7「现状」提供，不附带任何担保

> 二次分发请换成自己的名称与图标，并保留 `LICENSE` 与 `NOTICE.md`。
