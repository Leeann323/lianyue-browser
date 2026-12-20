# P0 准备阶段 完成报告

日期：2026-12-19　范围：立基线 + 两个脚本（不改产品、不碰成品包）

---

## 1. 交付物

| 文件 | 作用 | 状态 |
|---|---|---|
| `scripts/check-upgrade.py` | 包体检 + 基线快照 + 换内核后复查 | ✅ 可用（当前包 0 FAIL） |
| `scripts/rebuild-portable.py` | 换内核 → 出便携包的一条命令流水线 | ✅ 骨架可用（7 步，支持 `--dry-run` / `--only`） |
| `docs/baseline-1.0beta.json` | 1.0beta 基线快照（供后续 diff） | ✅ 已生成 |

`check-upgrade.py` 的覆盖表**直接从 `apply-omni-overrides.ps1` 解析**，不另存一份，避免两边漂移。

---

## 2. 当前包体检结果（基线）

```
PASS 16 / WARN 5 / FAIL 0   → 结论：可以升级
```

| 分区 | 关键数据 |
|---|---|
| 版本 | LianYue 153.8.0 / 内核 Milestone 153.8.0 / build-info upstream Waterfox 153.8.0 |
| 结构 | 关键文件 8/8 |
| omni 覆盖 | browser 21 处、root 5 处，**26 处全部有落点**（共 12,091 / 9,153 条目） |
| 扩展 | 两个 XPI，均 **manifest_version = 3**，各 4 项权限 |
| 策略 | `Extensions.Locked` 生效；`ExtensionSettings` 3 个 ID；锁定 pref 60 项 |
| 拦截 | 22 清单 / 206,620 条规则 / 8.4 MB |
| 品牌残留 | 文本文件仍有 waterfox 字样（application.ini 1、platform.ini 1、build-info 3、lianyue.cfg 8）；二进制 xul.dll 2115 处（构建路径） |

---

## 3. 本阶段新发现的三个事实（会影响后续设计）

1. **现有两个扩展是 MV3。** → 新拦截扩展**不能**跟着用 MV3（MV3 拿不到 blocking `webRequest`），
   必须走 **MV2** 或特权 JS。这直接决定 P2 的形态。
2. **`sidebar_verticaltabs = False`。** 当前 Waterfox 包里没有「原生竖向标签」资源，只有侧栏框架
   （`chrome/browser/content/browser/sidebar/` 存在）。→ P1 拿到官方 ESR 包后要**立刻复测这一项**：
   如果新 ESR 有原生竖向标签，P3 的竖标签就轻；没有就得自研侧栏视图。
3. **二进制里的 waterfox 字符串无法清除**（2115 处，几乎全是构建路径）。
   → 这是「换官方 ESR 内核」的又一个收益：换完自动归零。

---

## 4. 流水线验证

用「假内核目录」跑通了 `prepare → brand → policy → profile → zip` 全链路：

- `application.ini` 重写为 LianYue 且**保留 BuildID/SourceStamp**，段结构不重复（重复运行幂等）；
- `build-info.json` 自动记录「我们的版本 + 上游内核版本」；
- 打包输出 文件数/目录数/字节数/sha256，并写 `build/rebuild-report.json`。

`launcher`（rcedit 图标/版本）与 `omni`（26 处覆盖）两步调用既有 PowerShell 脚本，未在假目录上执行。

---

## 5. 下一步（P1 裸移植，3 人日）

1. 下载官方 Firefox ESR 便携包（Windows x64），校验签名；
2. `python scripts/rebuild-portable.py --source <esr> --out <新目录> --dry-run` → 看计划；
3. 真跑，得到「裸 ESR 版莲阅」；
4. `python scripts/check-upgrade.py --package <新目录> --mode esr` → 看 26 处覆盖里哪几处需要重定向；
5. 重定向覆盖表 → 再跑一遍 → 冒烟 8 项。

**P1 的决策点**：这一步不过，整条路线否掉，回退到继续跟 Waterfox。
