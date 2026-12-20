# 莲阅浏览器 0.9（Windows x64 · 便携版）

- **版本**：0.9（上游 Waterfox 6.7.9 / Gecko 153.8.0，BuildID 20261122144342）
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`
- **更新方式**：**作者手动发版**，没有自动更新。要升级就下新的完整包，把程序文件覆盖到旧目录，`profile\` 原地保留。

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-0.9-win64.zip` | 133.96 MB（140,470,158 字节） | `B1C67D6F8740F0D8B13251E84144F9B7331CBCF461A02946CBCD716F9095DBCC` |

## 这一版做了什么

1. **不做自动更新（明确的设计决定）**
   - 上游 Firefox / Waterfox 的更新走 MAR + Mozilla 私钥签名，重打包的产物永远验不过，而且一更新就会把莲阅改回 Waterfox —— 所以上游更新通道保持**彻底关闭**：`DisableAppUpdate: true` + `app.update.*` 全部锁死（含更新地址锁成空串）+ `lianyue.cfg` 里 11 条 `lockPref`。
   - 做过一版「莲阅自己的更新器」：`latest.json` + SHA-256 校验、只替换程序文件不碰 `profile\`、多源镜像回退、断点续传、`_update_backup` 回滚，功能本身是通的（沙盒端到端验证过 `replaced=67 failed=0`）。但国内直连 GitHub release 实测只有 **15–19 KB/s**，镜像也就 77–207 KB/s，138 MB 要十几分钟到两小时，用户实际上等不了 —— 于是整块删掉，改回手动更新，不再往包里塞用不上的东西。
   - 现在包里没有 `LianYueUpdater.exe`、没有 `update-feed.json`、没有任何联网检查；启动器也不再调外部程序。
2. **启动器精简**：`lianyue.exe` 从 45.5 KB 缩到 44.5 KB，只做一件事 —— 用 `-profile "<目录>\profile"` 拉起 `lianyue-core.exe` 并转发参数，没有任何更新/联网逻辑。
3. **出厂 profile 再清一轮**：删掉跑测试时写进去的 `app.update.lastUpdateTime.*`、`toolkit.telemetry.cachedClientID`、`datareporting.dau.*`、`browser.region.update.updated`、`browser.startup.couldRestoreSession.count`、`.startup-incomplete`、`times.json`、`sessionCheckpoints.json` 等；`sidebar.backupState` 保持「启动即展开」。
4. **版本号 0.9**：目录 `LianYue-0.9-win64`、`build-info.json`、`profile\extensions.json` 的扩展路径、快捷方式、`lianyue.exe` 的 PE 版本资源（0.9.0.0）全部对齐。
5. **0.8.4 的内容全部保留**：竖直标签页（启动即展开）、纯白外壳、莲青 / 藕荷 / 墨莲三色、设置页「账户与同步 → 浏览器」、Feeds 移出设置、界面密度删除、网站语言只留中英、中英双语言包、设置页无「由组织管理」横幅。细节见 [`RELEASE-0.8.4.md`](RELEASE-0.8.4.md)。

## 怎么升级到新版本（手动）

```text
1. 下载新的完整包，解压到别的位置
2. 关掉浏览器
3. 把新目录里的所有内容覆盖到旧目录（profile\ 除外 / 不覆盖也行）
4. 双击 lianyue.exe
```

最省事的做法：**只保留旧的 `profile\` 目录**，其余全部用新包替换 —— 书签、历史、密码、设置、扩展、窗口布局都在 `profile\` 里，原样搬过去就是熟悉的样子。

## 验证记录

- `7z t LianYue-0.9-win64.zip` → `Everything is Ok`（81 文件条目 / 24 目录，其中 11 个是空的缓存目录，浏览器启动时重建）。
- 解压到空目录冷启动：侧栏直接展开、莲阅新标签页、地址栏占位符「使用 莲阅 搜索，或者输入网址」、无任何更新弹窗。
- 启动耗时 ~2 秒（没有更新检查，启动器不再等网络）。
- 包内确认无更新器残留：`LianYueUpdater.exe` / `update-feed.json` / `_updates` / `*.old` / `update.log` 全部不在。

## 已知限制

- 没有安装包 / 没有注册表操作，卸载 = 删目录。
- 升级要手动换包（这次的取舍见上面第 1 条）。
- `about:buildconfig` 里仍有一条 Waterfox / 水狐源码地址（MPL-2.0 源码要求，正常渠道不可见）。
