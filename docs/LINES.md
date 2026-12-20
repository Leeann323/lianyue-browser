# 两条支线：1.0（莲阅·源）与 0.1（莲阅·清）

莲阅浏览器有两条**并行**的支线，在同一个仓库的两个分支上，**交替更新、互不合并**。

| | **1.0 线 · 莲阅·源**（LianYuan） | **0.1 线 · 莲阅·清**（LianQing） |
| --- | --- | --- |
| 分支 | `line-1.0` | `line-0.1` |
| 内核 | Waterfox 6.7.9（Gecko 153.8.0） | **官方 Firefox ESR 153.9.0** |
| 做法 | 改名 + `rcedit` + `omni.ja` 重打包 + 叠加层（不编译内核） | 改名 + `rcedit` + `omni.ja` 覆盖 + 企业策略 + 出厂 profile（不编译内核） |
| 广告拦截 | Waterfox **内核自带**的 Rust 拦截引擎 + 22 张清单 | **自研 WebExtension 拦截**（MV2，`engine.bin` 9.05 MB，21 张清单） |
| 界面 | Waterfox 原生 树形标签 + Lepton 外观 + 莲阅配色 | Nova 竖标签（侧栏 260px）+ 树状嵌套 + 65 项外观开关 + 设置页裁剪 |
| 别的特色 | Feeds（RSS）、iCloud 密码、外部 Agent 接入（本地 MCP 桥 / WebDriver BiDi） | 侧栏展开/收起按键、界面密度、强调色、启动无骨架屏、隐私上报收件人明示 |
| 版本号 / tag | `1.0beta` → `v1.0beta`、`v1.0beta2` …（不变） | `0.1beta` → `v0.1beta`、`v0.1beta2` … |
| 产物 | `LianYue-1.0beta-win64.zip`（约 134 MB） | `LianYue-0.1beta-win64.zip`（135.57 MB） |

> 说明：0.1 线的前身是 1.1beta / 1.2beta（已归档，旧目录与旧 tag 原样保留不删）。
> 从这一版起，莲阅·清线的产品版本号从 **0.1** 起编；1.0 线（莲阅·源）仍沿用 1.0beta 系列不变。

## 为什么两条都留

- **1.0 线（莲阅·源）**赢在「功能厚」：内核里有现成的 Rust 拦截引擎、树形标签、Feeds、iCloud 密码，
  还有外部 Agent（MCP 桥 / BiDi）那套 —— 这些在 0.1 线里重做代价很大。
- **0.1 线（莲阅·清）**赢在「跟得紧、干净」：内核就是官方 Firefox ESR，Mozilla 的 ESR 安全更新直接吃；
  界面/设置页是自己重做的（裁掉了原版那些死项），拦截改成可独立升级的扩展。

## 交替更新的约定

1. **一次只动一条线**：要么在 `line-1.0` 上改并打 `v1.0*`，要么在 `line-0.1` 上改并打 `v0.1*`，
   两个分支之间**不做 merge / rebase**（内核与目录结构都不一样）。
2. **版本号不跨线**：1.0 线只在 `1.0*` 里升，0.1 线只在 `0.1*` 里升；下载页按 tag 找包。
3. **公共资产各自一份**：`extension/tabs`（新标签页）这类两边共用的东西，改一份时记得手工同步到另一条线
   （两条线各自的 `extension/` 版本可能不同）。
4. **`main` 分支只是落地页**（这份说明 + 索引），不放源码；`checkout line-1.0` / `line-0.1` 才是源码。
5. 发版：先打 tag 再建 Release（Release 资产 = 对应版本的 zip）。历史 Release 不删，回滚就是下旧 zip。

```bash
# 看两条线
git branch -a
git checkout line-1.0        # 1.0 线（莲阅·源）源码
git checkout line-0.1        # 0.1 线（莲阅·清）源码

# 在 0.1 线上改完、发新版（示例）
git checkout line-0.1
# …改代码…
git commit -am "feat: ..."
git tag v0.1beta2 && git push origin line-0.1 --tags
```
