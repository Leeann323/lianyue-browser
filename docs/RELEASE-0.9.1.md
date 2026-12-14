# 莲阅浏览器 0.9.1（Windows x64 · 便携版）

- **版本**：0.9.1（上游 Waterfox 6.7.9 / Gecko 153.8.0，BuildID 20261122144342）
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`
- **更新方式**：**作者手动发版**，没有自动更新。升级是下新的完整包，把程序文件覆盖到旧目录，`profile\` 原地保留。

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-0.9.1-win64.zip` | 151.55 MB（158,912,920 字节） | `5BB15A113E84CCD49B1757350EF5392A5D560BC0156B1B4EF1406E0A984B9958` |

## 这一版做了什么

### 1. 莲阅新标签页插件「锁死」

0.9 里这个插件是随包放在 `profile\extensions\` 的，Gecko 会把侧载进来的未签名插件当「外来插件」**自动禁用**（`extensions.autoDisableScopes` 默认 15），结果新标签页悄悄退回水狐的必应页。0.9.1 从三个方向堵住：

- 插件改由**随包预置** + 出厂 `prefs.js`，`extensions.autoDisableScopes` 锁为 `0`、`extensions.enabledScopes` 锁为 `15` —— 不再自动禁用
- `lianyue.cfg` 里 `xpinstall.signatures.required` 锁为 `false`（随包插件是 GitHub 直发的未签名包，AMO 在国内返回 451）
- 首次启动即 `active=true`，不需要用户去 `about:addons` 手动启用

实测：解压到空目录冷启动 → `extensions.json` 里 `lianyue@lianyue.local` 直接 `active=True / userDisabled=False`，新标签页就是莲阅的（莲阅搜索框 + 站点磁贴 + 莲花图标）。

### 2. 集成 4 个插件（都取 GitHub 星数最高的开源发行版）

| 插件 | 版本 | 仓库 | 星数 | 作用 |
| --- | --- | --- | --- | --- |
| 沉浸式翻译 | 1.36.4 | `immersive-translate/immersive-translate` | 20.0k | 中英对照翻译整页/PDF/字幕 |
| SingleFile | 1.47.1 | `gildas-lormeau/SingleFile` | 23.2k | 整页连图带样式存成单个 HTML，内容提取/存档 |
| MarkDownload | 3.4.0 | `deathau/markdownload` | 4.1k | 网页正文转 Markdown（含 YAML front-matter） |
| Dark Reader | 4.9.137 | `darkreader/darkreader` | 22.7k | 强制夜间模式，白壳之外的补充 |

四个都是纯前端（无原生组件）插件，不接管代理、不上报数据；全部放在 `profile\extensions\` 里预置，首启动即生效。

### 3. 版本号 0.9.1

目录 `LianYue-0.9.1-win64`、`build-info.json`、`lianyue.exe` 的 PE 资源（0.9.1.0）、`莲阅浏览器.lnk` 全部对齐。0.9 的内容全部保留（竖直标签页启动即展开、纯白外壳、莲青/藕荷/墨莲三色、设置页「账户与同步 → 浏览器」、中英双语）、不做自动更新这条也保留。

## 踩过的坑（给以后省时间）

1. **`distribution\extensions\` 在全新 profile 上不安装**。Firefox 153 只在已有 `extensions.json` 时才对 distro 目录做差异更新，空 profile 冷启动一个都不装 —— 所以最终改成把 xpi 预置进 `profile\extensions\`。
2. **xpi 文件名必须等于 manifest 里的 `browser_specific_settings.gecko.id`**。名字对不上时 Gecko 直接跳过，连 `extensions.json` 记录都不写（排查时一度误判成「不支持 MV2」，用最小 MV2/MV3 对照插件才排除）。
3. 应用作用域 `<安装目录>\browser\extensions\` 在这套 Gecko 上不扫描，放了也不加载 —— 只能用 profile 作用域。
4. `taskkill /F` 会留下 `profile\parent.lock`，下次启动直接不吭声地退出；打包前必须删掉。

## 怎么升级到新版本（手动）

```text
1. 下载 LianYue-0.9.1-win64.zip，解压到别的位置
2. 关掉浏览器（任务管理器里确认没有 lianyue-core.exe）
3. 把新目录里的程序文件覆盖到旧目录
4. 双击 lianyue.exe
```

**老用户想保住自己的插件/书签设置**：只覆盖程序文件，别覆盖 `profile\extensions\` 里的东西；新包里的 5 个插件会随包重新出现。

## 验证记录

- `7z t LianYue-0.9.1-win64.zip` → `Everything is Ok`（79 文件 / 13 目录）
- 解压到空目录冷启动：5 个插件全部 `active=True`，新标签页是莲阅页，无更新弹窗，无「由组织管理」横幅
- 启动 ~2 秒；包内 `updat*` 命中 0（自动更新链路依旧不存在）

## 已知限制

- 4 个第三方插件是**未签名**发行版（AMO 在本机网络返回 451），因此 `xpinstall.signatures.required` 被锁成 `false`；代价是「任意未签名扩展都能被手动安装」，所以同时把 `xpinstall.enabled` 留默认、不引导用户从网页装扩展
- 插件可以被用户在 `about:addons` 里**手动禁用**（Gecko 没有「禁止禁用」的开关），但不会被自动禁用，也确实删不掉包内的 xpi 之外没有任何兜底
- 没有安装包/注册表操作，卸载 = 删目录；升级靠手动换包
- `about:buildconfig` 里仍有一条 Waterfox / 水狐源码地址（MPL-2.0 源码要求）
