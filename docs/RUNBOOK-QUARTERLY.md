# 季度更新 Runbook（1/4/7/10 月各一次，1 小时左右）

内核是**官方 Firefox ESR**，Mozilla 每月给 ESR 推一个小版本（`.N`），安全修复都在里面。
我们的规矩：**季度整包更新**；遇到「已在野利用」级别的公告 → 48 小时内插队发一次。
产品版本号**不跟着内核升**（`0.1beta` → `0.1beta r2` 这种），内核版本写在 `build-info.json` 与「关于莲阅」里。

---

## 0. 一句话流程

```
查 ESR → 取内核源 → 重建 → check-upgrade（静态） → smoke-8（动态） → 改三处版本记录 → 发草稿 → 人工点发布
```

CI（`.github/workflows/esr-monthly.yml`）每月 1 日自动做前四步并挂一个**草稿** Release；人只需要看结果 + 发布。

过滤清单（22 张表 / 20 万条规则）是另一条线：清单更新不影响内核，按 **第 8 节**单独走一遍（15 分钟），
同样与内核更新同一天做。

---

## 1. 查有没有新版（1 分钟）

```powershell
python -X utf8 scripts\check-esr.py --package "D:\English_Road\LianYue-0.1beta-win64"
python -X utf8 scripts\check-esr.py            # 读 build\kernel.json（仓库里跟版本走）
```

- 退出码 `0` 最新 / `3` 有新版 / `2` 查不到（网络问题，**别当成没事**，重试或手动看
  <https://product-details.mozilla.org/1.0/firefox_versions.json> 的 `FIREFOX_ESR`）。
- 输出里会直接把下面几步的命令拼好，照抄即可。

## 2. 取内核源（5–10 分钟，多是下载时间）

```powershell
python -X utf8 scripts\fetch-esr.py --version 153.10.0
```

- Mozilla 对 Windows 只发 `Firefox Setup <ver>esr.exe` / `.msi`，**没有 zip 分发**；
  这个脚本用 Windows 自带的 `tar`（libarchive 能读 7z SFX）解包，不需要装 7-Zip。
- 产物：`.cache\esr\firefox-<ver>-win64\`（+ `source.json` 记 BuildID、文件数、安装包 sha256）。
- 自动校验：`platform.ini` 的 Milestone 必须等于要的版本，否则退出码 3。

## 3. 重建（10 分钟）

```powershell
python -X utf8 scripts\rebuild-portable.py `
  --source ".cache\esr\firefox-153.10.0-win64" `
  --out    "D:\English_Road\LianYue-0.1beta-win64" `
  --version "0.1beta" --force
```

9 步：`prepare → brand → kernel → launcher → omni → icons → policy → profile → zip`。
`kernel` 那一步把内核从官方名 `firefox.exe` 改成 `lianyue-core.exe`（启动器只认这个名字），并清掉安装版/自更新零件
（`updater*`、`uninstall\`、`maintenanceservice*`、`private_browsing.exe`、`default-browser-agent.exe` 等），
最后自检「包里不许再有 firefox 命名的文件」。**换新内核时这一步千万别跳过**，跳过就会双击报「找不到 lianyue-core.exe」。
可以只跑某几步做实验（`--only omni,zip`），但**发版必须整链跑**（`--force` 前会清空输出目录）。

## 4. 静态检查 + 动态冒烟（20 分钟）

```powershell
python -X utf8 scripts\check-upgrade.py --package "D:\English_Road\LianYue-0.1beta-win64"
python -X utf8 scripts\smoke-8.py       --package "D:\English_Road\LianYue-0.1beta-win64"
```

- `check-upgrade` 期望：**FAIL 0**。WARN 里 4 条是老面孔（MV3 说明 ×2、无内置过滤清单、无原生竖标签资源），
  出现**新的** WARN 要逐条看。
- `smoke-8` 期望：**8/8**。它自己复制一份包、临时开 marionette、跑完删掉，不会弄脏成品目录。
- 深入验证（可选，慢）：`python scripts\verify-ui-items.py --package <包>` → 65/65 外观开关。

### 常见失败与处置

| 症状 | 原因 | 处置 |
|---|---|---|
| `check-upgrade` → omni「N 处需要重定向」 | 上游改了 jar 条目路径 | 用 `.cache/p4-omni-miss.py` 一类脚本列出 miss，调整 `scripts/patch-omni.py` 的 `ESR_BROWSER_MAP` / `ESR_ROOT_MAP`（**别改 `apply-omni-overrides.ps1`，那是 Waterfox 时代的表**） |
| `preferences.xhtml 里找不到 </html:body>` | 上游改了设置页骨架 | 打开 jar 里那份 `preferences.xhtml` 找新的插入点，改 `patch_preferences_xhtml()` |
| 外观 65 项掉几条 | 上游改了类名/令牌 | 先跑 `verify-ui-items.py` 看掉哪条，再改 `appearance.css` 选择器并把 `ui-registry.json` 的 `probe` 基线一起更新 |
| 树状/竖标签失效 | 侧栏 API 变了 | 看 `sidebar.visibility` 还在不在；`ui-inject.js` 的 `HOSTS` 与 `SHADOWS` 可能要对新结构 |
| 文案清扫报 FAIL | 上游删了某条字符串 | 把 `patch-omni.py` 里 `L10N_RULES` 的对应规则删掉（条目不存在就别硬改） |
| 品牌图 79 项有 MISS | 上游加了新的狐狸插画/改了路径 | 跑 `python scripts\patch-brand.py --check --package <包>` 看清单，把新条目加进 `patch-brand.py` 的 `EXTRA_IMAGES` |
| 双击 `lianyue.exe` 弹「找不到 lianyue-core.exe / 程序目录不完整」 | 重建时跳过了 `kernel` 步骤（包里有 `firefox.exe`、没有 `lianyue-core.exe`）；或者用户是在压缩包里直接双击（Windows 只把 exe 解到 `%TEMP%`，同目录没有内核） | 重跑 `--only kernel,zip` 重打包；用户侧提示「先完整解压再双击 lianyue.exe」 |
| 包内又出现 `firefox.exe` / `private_browsing.exe` | `kernel` 步骤没跑，或有人手工还原了官方名 | `check-upgrade.py` 的「内核命名」会直接报 FAIL；重跑 `--only kernel,zip` |

## 5. 改三处版本记录 + 发版（15 分钟）

1. `build/kernel.json` → `upstreamVersion` 改成新内核版本（CI 靠它判断「有没有新版」）。
2. `CHANGELOG.md` → 顶部加一段：新内核版本、`check-upgrade` 与 `smoke-8` 结果、修了什么。
3. `docs/RELEASE-<产品版本>.md` → 表格里的 zip 体积与 sha256（重建日志里都有）、内核版本。
   顺手看 README「当前产物」那行。

然后：把 `dist\LianYue-<版本>-win64.zip`（或 CI 草稿里的那个）发出去，**旧包留在 Release 里**并标注「旧内核，不推荐」——回滚就是让用户下旧包覆盖程序文件，`profile\` 不动。

---

## 6. 硬规则与红线

- **不编译内核**：只做 rename + `omni.ja` 覆盖 + `policies.json` + 出厂 `profile`，所以内核能一直跟官方安全更新走。
- **不自动发布**：CI 只产草稿；发布是人的动作（有 FAIL / 冒烟没过就不发）。
- **不动商标与许可证**：`brand.ftl` 的商标声明、`about:license` / `about:rights` / 致谢是 `L10N_PROTECT`，任何「清 Firefox 字样」的改动都不许碰它们。
- **48 小时规则**：出现「已在野利用」的公告，跳过季度窗口直接插队。
- **回滚优先**：任何一版出问题，先让用户退回上一个包，再定位原因（不要指望自动更新）。

## 7. 一次季度更新的实际耗时（2026-12-19 模拟记录）

| 步骤 | 耗时 |
|---|---|
| 查版本 | 10 秒 |
| 取内核源（复用已下载的安装包） | 40 秒 |
| 重建（10 步） | 3 分 10 秒 |
| check-upgrade | 40 秒 |
| smoke-8 | 1 分 20 秒 |
| 改三处记录 + 打包核对 | 10 分钟 |
| **合计** | **约 16 分钟**（含人工） |

---

## 8. 过滤清单季度更新（15 分钟，和内核更新同一天做）

清单是活的：EasyList / uBO 一周改几版，广告主换域名。清单本体在仓库里（`lists\*.txt`，
约 8.6 MB，21 张表），更新它最大的坑不是下载，而是**换了清单忘了重编 `engine.bin`**——
包里跑的还是旧引擎，而许可说明里写的却是旧条数。

```powershell
python -X utf8 scripts\fetch-lists.py --check      # 退出码 3 = 有新版；0 = 都最新
python -X utf8 scripts\fetch-lists.py              # 抓下来覆盖 lists\*.txt（会报每张表的规则数/字节变化）
python -X utf8 scripts\fetch-resources.py          # 裁 $redirect 资源 → build\resources.json（清单换了才需要）
node scripts\build-engine.mjs                      # 重编 build\engine.bin + build\engine-meta.json
node scripts\build-adblock-ext.mjs                 # 重打拦截扩展 XPI
python -X utf8 scripts\gen-notices.py              # 刷新 LICENSE-ghostery-adblocker
python -X utf8 scripts\gen-notices.py --check      # 期望 0（不然包里许可说明是旧条数）
python -X utf8 scripts\rebuild-portable.py --in build\xpi --only profile,zip
python -X utf8 scripts\check-upgrade.py --package "D:\English_Road\LianYue-0.1beta-win64"
```

- 前置：`.cache\p2\node_modules` 里要有 `@ghostery/adblocker` 与 `esbuild`（跑过 `scripts\build-p2.ps1` 就有；
  换机器就先补 `npm install`）。
- 确认点三个：`build\engine-meta.json` 的 `filters`（规则条数）、`engineSha256`、`engineBytes` 都变了；
  XPI 里确实打进了新的 `engine.bin`；`check-upgrade` 仍然 **FAIL 0**。
- `fetch-lists.py` 只碰 `lists\*.txt`，不替你重编引擎——这是故意的：让「清单变了」和「引擎重编了」
  在你的操作记录里是两步，漏了哪一步一眼能看出来。
- 0.1beta 已做掉的旧待办：`waterfox-unbreak.txt` 从 `enabled: true` 改成 `false`（只有 1 条规则，
  是 Waterfox 时代的遗留），清单从 22 张降到 21 张、规则 206,620 → 206,619，`LICENSE-ghostery-adblocker`
  与 `NOTICE.md` 里那张表跟着少了一行。
- **`fetch-lists.py` 会替你盯体积**：某张表新版体积 ≥1.5 倍或 ≤0.5 倍时打一行「体积异动」提示。
  目前踩到的就是 `adguard-tracking-protection.txt`（上游把它和 tracking-parameters 并成一张，
  2,820 条 → 547,528 条、187 KB → 19 MB，101 倍）。这张表**暂不整张更新**：其中绝大多数是
  `$removeparam` 参数改写规则，我们的引擎只做「拦请求」，吃进去多半只让 `engine.bin` 胖 18 MB。
  真要更新就 `--only adguard` 单抓 → 重编 → 看 `engine-meta.json` 的 `engineBytes` 涨多少再决定。

| 症状 | 原因 | 处置 |
|---|---|---|
| `build-engine.mjs` 报找不到 `@ghostery/adblocker` | 依赖没装 / `LY_MODULES` 指错 | 看 `.cache\p2\node_modules`，或 `set LY_MODULES=...` 指过去 |
| `fetch-lists.py --check` 退出码 2 | 某张表抓不下来（CDN 抽风 / 被墙） | 重试；连续失败就 `--only <表名>` 单独抓，别整批覆盖 |
| 某张表 404 | 上游改了文件名（uAssets 2026 年把 `link-shorteners.txt` 改名 `ubo-link-shorteners.txt`） | 去 <https://github.com/ublockorigin/uAssets/tree/master/filters> 看现名，改 `manifest.json` 里的 `url`（本地文件名可以不动），然后 `python scripts\gen-notices.py` 刷新许可表（许可表里印着 url） |
| 某张表体积暴涨（日志里有「体积异动」） | 上游并表了（例：`adguard-tracking-protection` 并进 tracking-parameters 后 101 倍） | 先 `--only <表名>` 单抓 + 重编，看 `engine-meta.json` 的 `engineBytes`；不值得就留着旧版，并在本文件记一行理由 |
| `gen-notices.py --check` 报过期 | 忘了重生成 | `python -X utf8 scripts\gen-notices.py` |
| 广告还在、拦截像没生效 | `engine.bin` 没进 XPI | 解 XPI 看根目录有没有 `engine.bin`，重跑 `build-adblock-ext.mjs` |
| 某些站被误拦（白屏/功能坏） | 清单更新带来的误伤 | 记下域名与命中的规则，优先等上游修（uBO quick-fixes 一般几天内跟进） |
