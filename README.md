# 莲阅浏览器 / LianYue Browser

Windows 优先的便携隐私浏览器，品牌名「莲阅」，可执行文件 `lianyue.exe`。
做法都是**把上游官方便携包重打包**（改名 + `rcedit` PE 资源 + `omni.ja` 覆盖 / 重打包 + 企业策略 + 出厂 `profile`，**不编译内核**），所以能跟着上游吃安全更新。

本仓库（默认分支 `main`）**只是落地页**：说明两条支线、放索引。源码全在下面两个分支里。

## 两条支线

同一仓库、两个分支，**交替更新、互不合并**（详细约定见 [`docs/LINES.md`](docs/LINES.md)）。

| | **1.0 线 · 莲阅·源**（LianYuan） | **0.1 线 · 莲阅·清**（LianQing） |
| --- | --- | --- |
| 源码分支 | [`line-1.0`](https://github.com/Leeann323/lianyue-browser/tree/line-1.0) | [`line-0.1`](https://github.com/Leeann323/lianyue-browser/tree/line-0.1) |
| 内核 | Waterfox 6.7.9（Gecko 153.8.0） | **官方 Firefox ESR 153.9.0** |
| 做法 | 改名 + `rcedit` + `omni.ja` 重打包 + 叠加层 | 改名 + `rcedit` + `omni.ja` 覆盖 + 企业策略 + 出厂 profile |
| 广告拦截 | Waterfox **内核自带**的 Rust 拦截引擎 + 22 张清单 | **自研 WebExtension 拦截**（MV2，`engine.bin` 9.05 MB，21 张清单） |
| 界面 | Waterfox 原生树形标签 + Lepton 外观 + 莲阅配色 | Nova 竖标签（侧栏 260px）+ 树状嵌套 + 65 项外观开关 + 设置页裁剪 |
| 别的特色 | Feeds（RSS）、iCloud 密码、外部 Agent 接入（本地 MCP 桥 / WebDriver BiDi） | 侧栏「« / »」展开/收起按键、界面密度、强调色、启动无骨架屏、隐私上报收件人明示 |
| 版本号 / tag | `1.0beta` → `v1.0beta`、`v1.0beta2` …（不变） | `0.1beta` → `v0.1beta`、`v0.1beta2` … |
| 产物 | `LianYue-1.0beta-win64.zip`（约 134 MB） | `LianYue-0.1beta-win64.zip`（135.57 MB） |

> 0.1 线「莲阅·清」的前身是 1.1beta / 1.2beta（已归档，旧目录与旧 tag 原样保留不删）；自 0.1beta 起版本号从 **0.1** 起编。
> 1.0 线「莲阅·源」沿用 1.0beta 系列版本号不变。

## 下载

- 全部版本在 **[Releases](https://github.com/Leeann323/lianyue-browser/releases)**，历史版本不删，回滚就是下旧 zip。
- 0.1 线（莲阅·清）最新：[v0.1beta](https://github.com/Leeann323/lianyue-browser/releases/tag/v0.1beta) → `LianYue-0.1beta-win64.zip`
- 1.0 线（莲阅·源）最新：[v1.0beta](https://github.com/Leeann323/lianyue-browser/releases/tag/v1.0beta) → `LianYue-1.0beta-win64.zip`

**怎么用**：解压 zip 到任意目录（例如 `D:\LianYue`），双击 `lianyue.exe` 即用。便携，不写注册表；`profile\` 就在目录里，备份 / 迁移直接拷整个目录。
**没有自动更新**（设计如此）：升级就是下载新 zip，把程序文件覆盖过去，`profile\` 原地保留（换内核同样）。

## 分支与 tag 一览

```
main            落地页（本文件 + docs/LINES.md + CI 工作流），不放源码
line-1.0        1.0 线「莲阅·源」源码（Waterfox 6.7.9 血统），tag：v1.0*
line-0.1        0.1 线「莲阅·清」源码（官方 Firefox ESR 153.9.0 血统），tag：v0.1*
```

```bash
git checkout line-1.0     # 1.0 线（莲阅·源）源码
git checkout line-0.1     # 0.1 线（莲阅·清）源码
```

## 交替更新的约定（摘要）

1. 一次只动一条线：在 `line-1.0` 上改就打 `v1.0*`，在 `line-0.1` 上改就打 `v0.1*`；两个分支之间**不做 merge / rebase**。
2. 版本号不跨线；发版 = 先打 tag 再建 Release，Release 资产就是对应版本的 zip。
3. 公共资产（如 `extension/tabs` 新标签页）两边各自一份，改一份时记得手工同步到另一条线。
4. `main` 只做落地页，不接业务代码。

完整约定、备份/同步命令见 [`docs/LINES.md`](docs/LINES.md)。

## 自动化

`main` 上的 `.github/workflows/esr-monthly.yml` 每月 1 日 03:00 UTC（也可手动 `workflow_dispatch`）：
固定 checkout `line-0.1`，查最新官方 ESR → 取内核 → 重建便携包 → `check-upgrade` 静态检查 + 8 项冒烟 → **只建草稿 Release**，发布仍由人工点 Publish。细则见 `line-0.1` 分支的 `docs/RUNBOOK-QUARTERLY.md`。

## 许可

本仓库代码以 `line-0.1` / `line-1.0` 分支内的 `LICENSE` 为准（Mozilla Public License 2.0）。
第三方组件许可与来源清单见各分支的 `NOTICE.md`、`LICENSE-ghostery-adblocker`。莲阅是独立重打包项目，与 Mozilla、Waterfox 无隶属关系；Firefox、Waterfox 是其各自所有者的商标。
