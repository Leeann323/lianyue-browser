# 莲阅浏览器 1.0beta（Windows x64 · 便携版）

- **版本**：1.0beta（上游 Waterfox 6.7.9 / Gecko 153.8.0，BuildID 20261122144342）
- **形态**：便携版，解压即用；双击目录下的 `lianyue.exe`，数据只写在 `profile\`
- **更新方式**：**作者手动发版**，没有自动更新。升级是下新的完整包，把程序文件覆盖到旧目录，`profile\` 原地保留。
- **这一版相对 0.9.2 的新增**：**外部 Agent 接入（V1.0beta，默认关闭）**——内置扩展 0.4.0 → 0.5.0，设置页整理为「莲阅设置」，新增两条二选一的接入线路：① **隐私优先 · 本地 MCP 桥**（随包附带 `lianyue-mcp.exe`，不需要另外下载）；② **开放自动化 · WebDriver BiDi**（开关式，切换时自动重启一次）。默认关闭，默认走隐私线路。另外把内置扩展**拆成两个**：「莲阅新标签页」（锁死，不可禁用/卸载）与「莲阅 AI 助手」（可选、可禁用/卸载）。详见第 11 条。

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `LianYue-1.0beta-win64.zip` | 133.99 MB（140,429,240 字节） | `0B21B352A2AA67F6B0409C9157993456DB3E4B7F9167EB8209264BF1BC25B22D` |

> 0.9.2 的改动（内置插件清理与锁死、主页/隐私页搜索引擎切换、隐私浏览页重做、可选 AI 助手等）全部保留，详见 [`RELEASE-0.9.2.md`](RELEASE-0.9.2.md)。

## 这一版做了什么（第 11 条：外部 Agent 接入）

### 11.1 设置页整理为「莲阅设置」，两条线路二选一

- 设置页（`ai-settings.html`）标题改为**莲阅设置**，分两块：**一、AI 助手（可选，默认关闭）**（原样保留）；**二、外部 Agent 接入（可选，默认关闭）**。
- 「外部 Agent 接入」给三张路线卡片，默认选**关闭（默认）**：

| 路线 | 定位 | 机制 |
| --- | --- | --- |
| **关闭（默认）** | 最安全 | 不开放任何给外部调用的通道 |
| **隐私优先 · 本地 MCP 桥**（推荐） | 给 Claude Code / Cursor / Cline / Goose 这类支持 MCP 的 Agent 用 | 内置扩展**主动连出去**到本机回环的 `lianyue-mcp.exe`（MCP 服务器，随包附带），浏览器自己不监听任何端口；令牌校验、三级权限、可选域名白名单、审计日志；**切换即时生效，不需要重启** |
| **开放自动化 · WebDriver BiDi** | 给 Selenium / Puppeteer / 自己写的自动化脚本用 | 打开 Firefox 内核自带的 Remote Agent，在 `ws://127.0.0.1:9222/session` 暴露标准 WebDriver BiDi 协议（**无鉴权**，能力最全，含截图/网络/事件） |

- 卡片下面有一段**「为什么切到 / 切走 BiDi 都会自动重启？」** 的说明（见 11.4）。
- 选中某条路线后，底部出现应用按钮：涉及 BiDi 切换时按钮写「**应用并自动重启浏览器**」，只在 MCP 内部改配置时写「**应用（即时生效）**」；还没改动时只显示「当前选择：…」。

### 11.2 隐私优先 · 本地 MCP 桥（`lianyue-mcp.exe`，随包附带）

- **随包附带，不需要另外下载**：`lianyue-mcp.exe`（66 KB，.NET Framework 4.x 单文件，无第三方依赖）就放在莲阅目录里，和 `lianyue.exe` 同级。`lianyue-mcp.exe` 不读任何配置文件，令牌和端口由 Agent 的 MCP 配置通过命令行参数传入（`--token <令牌> --port <端口>`）。
- **浏览器不监听任何端口**：内置扩展在 `mode=mcp` 时，用原生 `WebSocket` 主动去连 `ws://127.0.0.1:<端口>/bridge?token=…`（`lianyue-mcp.exe` 起的桥）。连不上每 3 秒重试一次；桥每 20 秒发 `ping`，扩展回 `pong`（同时调一次扩展 API 重置 MV3 事件页 30 秒空闲计时），实测静置 75 秒后仍连通。
- **令牌**：设置页首次打开 MCP 面板时自动生成 32 位十六进制令牌（可点「重新生成」）；桥启动时校验，不对一律拒绝。
- **三级权限**（设置页「权限级别」下拉，默认「仅读取」）：

| 级别 | 允许的工具 |
| --- | --- |
| 仅读取 | `lianyue_status`、`lianyue_list_tabs`、`lianyue_active_tab`、`lianyue_read_page`、`lianyue_get_selection`（5 个，全在本地读取） |
| 导航 | 以上 + `lianyue_open_url`、`lianyue_navigate`、`lianyue_activate_tab`、`lianyue_close_tab`、`lianyue_go_back`（10 个） |
| 完全控制 | 以上 + `lianyue_click`、`lianyue_type`、`lianyue_wait_for`、`lianyue_evaluate`（14 个全部） |

- **域名白名单（可选，只对完全控制类工具生效）**：每行一个，如 `example.com`；`example.org` 匹配它和子域名；以点开头 `.docs.example.org` 表示含子域名。留空 = 不限制。不在白名单时点击 / 输入 / 等待 / 执行脚本会返回 `domain_denied`。
- **隐私窗口天然隔离**：Gecko 默认不允许扩展看到隐私窗口的标签页，所以 MCP 桥看不到、也操作不了隐私窗口。
- **审计日志**：每次工具调用（成功/失败、耗时、参数摘要）都记在扩展本地存储（最近 80 条），设置页显示最近 25 条，可一键清空。
- **设置页「复制 MCP 配置」**：一键复制下面这样一段 JSON（命令路径是占位符 `<你的莲阅目录>\lianyue-mcp.exe`，用户换成自己的莲阅文件夹即可）：

```json
{
  "mcpServers": {
    "lianyue": {
      "command": "<你的莲阅目录>\\lianyue-mcp.exe",
      "args": ["--token", "<令牌>", "--port", "18765"]
    }
  }
}
```

- **传输方式**：默认是 MCP **stdio**（一行一条 JSON-RPC，`initialize` / `tools/list` / `tools/call` 等）；`--http` 时同时在同一端口的 `POST /mcp` 上提供 Streamable HTTP（`Authorization: Bearer <令牌>`，不带或带错返回 401）；`--serve` 仅调试用（只起桥不读 stdin）；`GET /health` 返回 `{"ok":true,"bridge":…}`。
- **工具调用超时**：桥给每次调用的等待上限 10 秒（等扩展连上并响应）；扩展侧 14 个工具都不依赖外部网络。
- **`lianyue_evaluate` 的实现细节**：内容脚本沙箱继承扩展的 CSP（`script-src 'self'` 禁 `eval`），所以求值改为往页面里插入一个内联 `<script>` 执行 `(0, eval)(表达式)`，结果写进 `window` 上的 JSON 字符串，再由内容脚本读取（页面自身 CSP 禁止内联脚本时会返回明确的中文错误）。只支持同步求值；表达式返回 Promise 时也会等它回填结果（页面若用 CSP 禁内联脚本则报错）。
- **没有截图工具**：Firefox 桌面版 WebExtension 没有 `tabs.captureTab`（仅 Android 有），所以 14 个工具里不含 `lianyue_screenshot`；要截图请走 BiDi 线路（`browsingContext.captureScreenshot`）。
- **Bridge 消息协议**：桥 → 扩展 `{"type":"call","id":"c1","tool":"lianyue_read_page","args":{…}}`；扩展 → 桥 `{"type":"result","id":"c1","ok":true,"result":{…}}` 或 `{"type":"result","id":"c1","ok":false,"error":"…","code":"denied"}`；扩展连上先发 `{"type":"hello","version":"0.5.0"}`。
- **错误码**：`denied`（权限级别不够）、`bad_args`、`not_found`、`unsupported_page`（只支持 http/https 页面，内置页面和 `about:` 不支持）、`inject_failed`、`domain_denied`、`bridge_not_connected`、`timeout` 等，消息为中文。

### 11.3 开放自动化 · WebDriver BiDi（开关式）

- 打开后，启动器 `lianyue.exe` 给内核加 `--remote-debugging-port 9222`；Firefox 的 Remote Agent 在 **`ws://127.0.0.1:9222/session`** 提供标准 WebDriver BiDi（只监听 127.0.0.1）。
- 该端口**没有鉴权**：开着的时候本机任何程序都能连上来控制浏览器；安全提醒写在设置页的 BiDi 面板里，建议只在需要自动化时临时打开、用完关掉。
- 适配的生态：Selenium、Puppeteer（由 WebDriver BiDi 驱动 Firefox）以及任何会说 WebDriver BiDi 的库。**Playwright 用的是自己改过的 Firefox，连不上标准 Firefox 的 BiDi 端口**；以 Chromium CDP 为入口的 Agent 也接不了（这正是另一条线路 MCP 的价值：MCP 才是 AI Agent 生态的最大公约数）。
- 设置页 BiDi 面板给出连接端点和一个最小 Python 示例（`websocket-client`：`session.new` → `browsingContext.getTree`）。
- 面板里的状态行会自动探测端口是否在监听：**注意 Firefox 的 Remote Agent 不提供 `http://127.0.0.1:9222/json/version`（会 404），也没有其它 `/json/*` HTTP 接口**，只有上面的 WebSocket 端点；所以设置页用 HTTP 探测端口是否在监听（能收到响应即视为在跑）。显示为「● BiDi 正在运行：ws://127.0.0.1:9222/session」或「未启用（BiDi 关闭，端口未监听）」。
- 命令行一次性覆盖（不写配置，调试用）：`lianyue.exe --bidi`（端口取配置，默认 9222）、`lianyue.exe --bidi=9223`、`lianyue.exe --no-bidi`；环境变量 `LIANYUE_BIDI=9222`（或 `1` / `0`）同样可一次性覆盖，命令行优先于环境变量。

### 11.4 为什么切换 BiDi 会自动重启一次（以及为什么不是闪退）

- **根因**：WebDriver BiDi 的调试端口是 Firefox/Gecko 内核的**启动参数**（`--remote-debugging-port`）决定的，内核没有提供「运行时打开或关闭」的开关。所以切换这个开关时，必须让浏览器**正常退出、再由启动器带上新参数重新拉起**。
- **流程**：设置页保存配置 → 界面先弹出「正在重启莲阅浏览器…」遮罩（说明「窗口会关闭并在 2～5 秒后自动重新打开，**这不是闪退**」）→ 扩展页面没有写文件的 API，于是发一个 `https://lianyue-agent.invalid/bidi?on=1&port=9222&restart=1` 请求 → `lianyue.cfg` 的 `http-on-modify-request` observer 取消这个请求，把 `{"bidi":true,"port":9222,"updatedAt":…}` 写进 `profile\lianyue-agent.json`，写 `profile\lianyue-restart.request`，设 `browser.sessionstore.resume_session_once=true`，约 1.3 秒后调 `nsIAppStartup.quit(eAttemptQuit)` 正常退出（先让遮罩露一下脸）→ 启动器 `lianyue.exe` 发现 `lianyue-restart.request`，删掉它、重新读 `lianyue-agent.json`、把浏览器重新拉起（实测约 3.5 秒重新出现并恢复标签页）。
- **启动器看门人**：`lianyue.exe` 拉起内核后常驻后台，等所有 `lianyue-core.exe` 进程退出、且 `profile\lianyue-restart.request` 存在时，才用最新配置重新拉起浏览器（`--bidi` 加端口 / 无则不加）。正常关闭浏览器（没有请求文件）时看门人跟着退出。
- **修掉的两个坑**：
  - Windows 上 `profile\parent.lock` 退出后**不会**自动删除，早期看门人「等锁文件消失」会永远等下去；改为看进程计数（所有 `lianyue-core.exe` 消失并持续 2.4 秒），也顺带修掉「二次启动误判已有实例」的问题（改看是否已有内核进程在跑）。
  - `lianyue.cfg` 里关了 `network.websocket.delay-failed-reconnects`（Firefox 默认会对刚失败过的主机推迟 WebSocket 重连，等待越拖越长），让扩展的 3 秒重试保持稳定，Agent 第一次调工具不必等十几秒才连上。
- **界面上的说明**：设置页「外部 Agent 接入」卡片下方常驻一段黄色说明框「为什么切到 / 切走 BiDi 都会自动重启？」（含 `--remote-debugging-port` 的原因、三步流程、「不是闪退」），重启遮罩里也再强调一次。

### 11.5 内置扩展拆成两个（V1.0beta 收尾）

- **为什么要拆**：以前一个扩展同时管「新标签页」和「AI 助手」，用户不想用 AI 时没法单独关掉它；现在 AI 是可插拔的，标签页那部分是浏览器的门面，必须一直在、也必须不可禁用。
- **莲阅新标签页** `lianyue@lianyue.local`（v1.0.0，6 个文件）：`manifest.json` / `background.js`（新标签页接管 + 基础右键菜单）/ `newtab.html` / `newtab.css` / `newtab.js`（搜索框、主页引擎胶囊条与管理面板、隐私页切换、「✦ 问 AI」入口）/ `icon.svg`。权限只要 `storage,tabs,search,menus`，host 权限只有 `https://lianyue-search.invalid/*`（主页切换默认引擎用的被拦截地址）。
- **锁死（不可禁用 / 不可卸载）**：`policies.json` 新增 `"Extensions": {"Locked": ["lianyue@lianyue.local"]}`。Gecko 在 `AddonInternal.permissions()` 里会据此去掉 `PERM_CAN_DISABLE` / `PERM_CAN_UNINSTALL`，于是 `about:addons` 里这张卡片**没有启用开关、也没有「…」菜单**（禁用/卸载/检查更新都没了），`addon.disable()` / `addon.uninstall()` 在 API 层同样不可用；配合原有的 `ExtensionSettings`（`*` → `blocked`，只放行两个莲阅扩展）、`extensions.autoDisableScopes=0`、`xpinstall.signatures.required=false`，冷启动即启用、也不会被自动禁用。
  - `Extensions.Locked` 是 Firefox 企业策略 `Extensions` 策略里的字段（`Install` / `Uninstall` / `Locked`），本机 Gecko 153 的 `policies-schema.json` 里有；`about:policies` 里没有报错。
- **莲阅 AI 助手** `lianyue-ai@lianyue.local`（v1.0.0，11 个文件）：`ai-core.js` / `ai.css` / `ai-panel.html` / `ai-panel.js`（侧栏面板，`sidebar_action`）/ `ai-settings.html` / `ai-settings.js`（AI 助手设置）/ `agent-settings.js`（外部 Agent 接入设置）/ `mcp-bridge.js`（MCP 桥）/ 新增 `ai-background.js`（AI 右键菜单 + 打开侧栏 + 跨扩展消息）/ `icon.svg` / `manifest.json`。权限 `storage,tabs,menus,scripting`，host 权限 `*://*/*`（抓正文、注入脚本、连你配置的 AI 服务）。可选、默认关闭，**用户可以在 `about:addons` 里随时禁用或卸载**；卸掉之后新标签页照常工作，只是不再有「✦ 问 AI」和 AI 右键菜单。
- **跨扩展协作**：新标签页不再读自己扩展的 `storage.local.ly_ai_config`（拆分后 AI 配置存在 AI 扩展里），改为 `runtime.sendMessage("lianyue-ai@lianyue.local", {type:"ly-ai-status"})`；AI 扩展用 `runtime.onMessageExternal` 应答（校验 `sender.id === "lianyue@lianyue.local"`，并返回 AI 开关状态）。点「✦ 问 AI」时发 `{type:"ly-ai-open"}`，由 AI 扩展写 `ly_ai_pending` 并 `sidebarAction.open()`。AI 扩展被禁用 / 未安装 / AI 关着时，新标签页按钮自动隐藏（页面加载、获得焦点、切回可见时各问一次）。
- 出厂 `prefs.js`：`extensions.webextensions.uuids` 同时固定 `lianyue@lianyue.local` = `8a015735-e046-4e3a-90e8-519bc860c0a5`（首页链接不变）与 `lianyue-ai@lianyue.local` = `63f5ec30-d61b-455e-b885-d831b71ed6e4`；`extensions.installedDistroAddon.*` 两条都在；`profile\extensions\` 是两个 xpi。
- 原来的单扩展 `manifest.json`（`chrome_url_overrides` + `sidebar_action` + `options_ui` 同一个 manifest）不再存在；`mcp-bridge.js` 的 `EXT_VERSION` 升到 `1.0.0`。
- 0.5.0 时代这些实现（`mcp-bridge.js` 约 740 行、`agent-settings.js` 约 570 行、`ai-settings.html` 的路线卡片 / MCP 面板 / BiDi 面板 / 重启遮罩）原样搬进「莲阅 AI 助手」扩展，逻辑没变：

### 11.6 单扩展 0.5.0 的实现细节（现在是「莲阅 AI 助手」扩展里的文件）


- 新增 `mcp-bridge.js`（约 740 行）：`mode=mcp` 且令牌非空时连桥、3 秒重试、20 秒 ping 保活、14 个工具的实现与分派、权限级别 / 白名单 / 审计、把状态写到 `browser.storage.local` 的 `ly_mcp_status`（`off` / `connecting` / `connected` / `retrying` / `bidi`）与审计 `ly_mcp_audit`；配置键 `ly_mcp_config {mode, host, port, token, level, allowedDomains, audit}`。
- 新增 `agent-settings.js`（约 550 行）：莲阅设置页「外部 Agent 接入」的全部逻辑（读写配置、自动生成令牌、脏检测、应用按钮文案、MCP 状态实时刷新、BiDi 端口探测、审计日志渲染、重启遮罩 15 秒兜底提示）。
- `manifest.json`：version 0.5.0；描述改为「纯净新标签页 + 可选 AI 助手与外部 Agent 接入（默认关闭）」；`background.scripts` 改为 `["mcp-bridge.js","background.js"]`；新增 `options_ui`（`ai-settings.html`，新标签页打开）；显式声明 `content_security_policy.extension_pages = "script-src 'self'; object-src 'self';"`。
  - 这个显式 CSP 是必须的：Firefox MV3 默认 CSP 含 `upgrade-insecure-requests`，会把扩展连 `ws://127.0.0.1:18765` 的连接升级成 `wss://` 导致连不上；显式声明后（不含该项）桥才能连通（实测）。
- `ai-settings.html` / `ai.css`：整页整理为「莲阅设置」，新增路线卡片、说明框、MCP 面板（端口 / 令牌 / 权限级别 / 白名单 / 当前状态 / 复制配置 / 接入步骤折叠 / 审计日志）、BiDi 面板、重启遮罩等样式（约 230 行 CSS）。
- `lianyue.cfg`：新增「外部 Agent 接入（设置页开关桥）」observer 段（写 `lianyue-agent.json` / `lianyue-restart.request`、正常退出），以及 `pref("network.websocket.delay-failed-reconnects", false)`；版本 pref 改为 `1.0beta`。
- `lianyue.exe` 启动器（C#，47,616 字节）：支持 `--bidi` / `--bidi=9223` / `--no-bidi` / 环境变量 `LIANYUE_BIDI`；读 `profile\lianyue-agent.json` 决定是否追加 `--remote-debugging-port <port>`；作为看门人常驻并按 `lianyue-restart.request` 自动重启。
- `lianyue-mcp.exe`：新增（`scripts/mcp/LianYueMcp.cs`，`scripts/build-mcp.ps1` 编译部署，PE 版本 1.0.0.0）。

## 验证记录（2026-12-18，本机 2560×1600 / Windows）

- `7z t LianYue-1.0beta-win64.zip` → `Everything is Ok`（**77 文件 / 13 目录，140,429,240 字节（133.99 MB），sha256 `0B21B352A2AA67F6B0409C9157993456DB3E4B7F9167EB8209264BF1BC25B22D`**）；包内 `lianyue.exe` / `lianyue-mcp.exe` / `lianyue.cfg` / `build-info.json` 与构建目录一致；`profile\` 为出厂态（6 个文件 + chrome + 扩展 xpi，两个 xpi（6 个文件 + 11 个文件，均 1.0.0）），没有 `lianyue-agent.json`、没有测试令牌/审计日志
- 出厂冷启动：莲阅设置页 AI 开关为关、外部 Agent 为「关闭（默认）」；点「隐私优先 · 本地 MCP 桥」面板出现并自动生成 32 位令牌，底部按钮为「应用（即时生效）」
- MCP 桥（完全控制）端到端：`lianyue-mcp.exe --token … --port 18765`（stdio）→ `lianyue_status` 返回 `bridgeConnected: true`、`extensionVersion: "1.0.0"`；`lianyue_open_url` 打开本地测试页 → `active_tab` 标题正确 → `read_page` 返回 275 字正文 → `lianyue_evaluate` 返回 `document.title`、对象 `{a:1,b:[1,2],c:"莲"}`、`#lyinput` 的 value → `lianyue_click` 点 `h1` 与 `#lybtn` 成功 → `lianyue_type` 往 `#lyinput` 填入「你好莲阅 MCP」并读回 → `lianyue_wait_for` 找到 `#lyinput` → `go_back` → `close_tab` → `list_tabs` 正常；全程审计日志在设置页可见（含失败记录）
- 权限级别：「仅读取」时 `lianyue_open_url` 返回 `denied`；`read_page` 对 `moz-extension://` 页面返回 `unsupported_page`
- 保活：连上后静置 75 秒仍 `connected`，`list_tabs` 正常（20 秒 ping + 扩展回 pong 顺带调扩展 API 重置空闲计时）
- 重连：关掉 `lianyue-mcp.exe` 后扩展进入 3 秒重试；重新启动 `lianyue-mcp.exe`（或 Agent 第一次调用时自动拉起）后 0.7～3.2 秒内连上；浏览器重启后再跑完整 13 步端到端仍全部通过
- 域名白名单：填 `.example.org` 后 `click/type/wait_for/evaluate` 均返回 `domain_denied`（`read_page` 不受白名单限制），清空后恢复；白名单输入时「应用（即时生效）」按钮正确出现
- `--http`：无鉴权 / 错令牌 `POST /mcp` 返回 401；`initialize` 200、`tools/list` 返回 14 个工具、`tools/call lianyue_list_tabs` 正常、`GET /health` 返回 `{"ok":true,"bridge":true,…}`
- BiDi 开关（关 → 开）：设置页选 BiDi 卡片 → 按钮变「应用并自动重启浏览器」→ 点击后 `profile\lianyue-agent.json` 写入 `{"bidi":true,"port":9222,…}`、`lianyue-restart.request` 被启动器消费删除、浏览器约 3.5 秒后自动重新出现（同一 `lianyue.exe` 进程看门人重拉）；`lianyue-core.exe` 命令行带 `--remote-debugging-port 9222`；原始 WebSocket 客户端连 `ws://127.0.0.1:9222/session` 握手 101，`session.new` 返回 `sessionId`（browserVersion 153.8.0），`browsingContext.getTree` 返回当前标签页上下文，`session.end` 正常；设置页状态变「● BiDi 正在运行：ws://127.0.0.1:9222/session」
- BiDi 开关（开 → 关 / 开 → MCP）：点击后自动重启，9222 端口关闭，`lianyue-agent.json` 变 `"bidi":false`，标签页恢复；再跑 MCP 端到端仍全通
- 启动器覆盖参数：`--bidi` → 9222 开；`--bidi=9223` → 9223 开；`--no-bidi`（配置为 true）→ 无调试端口；`LIANYUE_BIDI=0`（配置为 true）→ 无调试端口；`LIANYUE_BIDI=9224` → 9224 开；无覆盖 + 配置 true → 9222 开

### 双扩展拆分与「锁死」的验证（同日补测）

- 「莲阅新标签页」`lianyue@lianyue.local`：`about:addons` 卡片**没有启用开关、没有「…」菜单**（只能看详细信息），`about:policies` 的「错误」页没有 `Extensions` / `ExtensionSettings` 报错；`extensions.json` 里 `active=true`、`userDisabled=false`。
- 「莲阅 AI 助手」`lianyue-ai@lianyue.local`：`about:addons` 里开关与「…」菜单齐全（可禁用/卸载），选项页指向 `ai-settings.html`。
- 冷启动（出厂 profile）：新标签页正常打开、引擎胶囊条正常；AI 默认关闭，「✦ 问 AI」不显示；`profile\extensions\` 只有两个莲阅 xpi。
- 跨扩展消息：在 AI 设置里勾选「开启莲阅 AI 助手」并保存 → 回到新标签页（加载/聚焦时重新询问）→「✦ 问 AI」出现（截图像素对比：编辑栏区域非背景像素占比 0.1579 → 0.2437）；点击按钮 → AI 扩展打开侧栏（窗口标题变「莲阅 AI」）。把 AI 开关关掉再回新标签页 → 按钮消失（0.2437 → 0.1579）。
- MCP 桥（在 AI 扩展里）端到端 13 步全部通过：`lianyue_status` 返回 `bridgeConnected: true`、`extensionVersion: "1.0.0"`；`open_url` → `active_tab` → `read_page`（275 字）→ `evaluate`（`document.title`、对象、`#lyinput` 的 value）→ `click` / `type`（读回「你好莲阅 MCP」）→ `wait_for` → `go_back` → `close_tab` → `list_tabs`；级别从「仅读取」改成「完全控制」后即时生效。
- BiDi（在 AI 扩展的设置页）：点「应用并自动重启浏览器」→ 浏览器约 5 秒后自动回来、`lianyue-agent.json` 写入 `{"bidi":true,...}`、9222 可连（`session.new` / `getTree` / `session.end` 正常）；再切回「关闭」→ 再重启一次、9222 关闭、`lianyue-agent.json` 变 `{"bidi":false,...}`。

## 怎么升级到新版本（手动）

```text
1. 下载 LianYue-1.0beta-win64.zip，解压到别的位置
2. 关掉浏览器（任务管理器确认没有 lianyue-core.exe、lianyue.exe）
3. 把新目录里的程序文件覆盖到旧目录（新增的 lianyue-mcp.exe 也要一起复制）
4. 双击 lianyue.exe
```

外部 Agent 接入出厂默认关闭，老用户升级后原有 `profile\`（书签 / 密码 / 历史 / 浏览器设置）不受影响；想用哪个线路再到「莲阅设置 → 外部 Agent 接入」里选。

> 注意：AI 设置（服务地址 / 模型 / API Key）和 MCP 令牌都存在**扩展自己的本地存储**里，这一版把 AI 部分挪到了新的扩展 `lianyue-ai@lianyue.local`，所以升级后需要到「莲阅 AI 助手 → 首选项（莲阅设置）」里**重新填一次** AI 配置、重新生成或填入 MCP 令牌；书签、密码、历史、浏览器设置、首页引擎都不受影响。

### 11.7 新标签页默认入口加入作者站点（本次收尾）
- `extension/tabs/newtab.js` 的 `DEFAULTS` 第一项 = `{ n: "莲渡文汇", u: "https://leeann.is-a-fullstack.dev/" }`；同时删掉默认里的 arXiv，出厂新标签页**正好 8 个快捷入口、两行 4 列**。
- 站点实测（curl）：`https://leeann.is-a-fullstack.dev/` 正文 6,239 字节、`assets/style.css` 14,147 字节，无 `@import`/`url()`/外链字体，全站 9 个页面均 200；首字节 1.2～2.5 s（国内直连），静态页无 JS 框架，渲染开销可忽略。
- **站点证书（已修复）**：首次实测时该域名返回 `CN=*.github.io`（不含自定义域名），浏览器报 `SSL_ERROR_BAD_CERT_DOMAIN`；GitHub Pages 重新签发后恢复正常：现证书 `CN=leeann.is-a-fullstack.dev`（Let's Encrypt，2027-03-19 到期），莲阅直接打开 `https://leeann.is-a-fullstack.dev/` 正常（实测标题「莲渡文汇 · 渡一程文字，汇一池清谈」）。

### 11.8 「打不开」的页面插画换成莲花（本次收尾）
- 需求：站点/网络打不开时的提示页上原来是内核自带的狐狸插画，改为莲阅的莲花。
- 做法（不动内核逻辑，只换资源，`scripts/apply-omni-overrides.ps1` 幂等写入两个 `omni.ja`）：
  - `browser/omni.ja`：`chrome/browser/skin/classic/browser/lepton/` 下的 `error-connection-failure.svg`、`error-server-not-found.svg`、`error-malformed-url.svg`、`error-session-restore.svg`、`error-tab-crashed.svg`、`blue-berror.svg`、`welcome-back.svg`；
  - 根 `omni.ja`：`chrome/toolkit/skin/classic/global/illustrations/` 下的 `security-error.svg`（**证书错误页 `net-error-card` 的 `<img>` 用的就是它**）、`no-connection.svg`、`error-malformed-url.svg`。
  - 插画由 `scripts/gen-lotus-svg.py` 按各自 `viewBox`（300×300 / 221.72×184.08 / 220×156 / 140×140 / 60×60）生成五瓣莲花，莲青渐变 `#8CEBD9 → #4FB3A8 → #2C6A93`，与图标、隐私页保持一致。
- 验证：`zipfile` 逐字节比对两个 jar 里的条目 = `overrides/omni/ly-*.svg`；打开 `https://expired.badssl.com/`（证书过期）仍进入「警告：存在安全风险」，截图里插画区域采样到莲青像素 5,887 个、上半偏亮（102,199,186）下半偏深（81,165,169），与莲花渐变方向一致。

## 已知限制

- **MCP 桥**：只支持 http/https 页面（`about:`、扩展页面、出错页不支持）；隐私窗口标签页扩展看不到（天然隔离，不能控制隐私窗口）；不含截图工具（桌面 Firefox 扩展无 `tabs.captureTab`，要截图请走 BiDi）；不含历史/书签工具（未申请 `history`/`bookmarks` 权限）；`lianyue_evaluate` 只做同步求值，页面若用 CSP 禁止内联脚本会报错
- **BiDi**：端口固定 9222、只监听 127.0.0.1、**无鉴权**，开了就代表本机任何程序都能控制浏览器——只在需要时临时打开；Playwright 用的是自己改过的 Firefox，连不上标准 BiDi 端口；切到 / 切走都会自动重启一次（约 3～5 秒，标签页会尽量恢复）
- **莲阅新标签页**已用企业策略 `Extensions.Locked` 锁死（`about:addons` 卡片没有开关、没有「…」菜单，API 也禁用/卸载不了）；**莲阅 AI 助手**按设计可随时禁用或卸载。两者都是 sideload，`about:addons` 里会显示「未通过验证」提醒（未签名，暂时无法消除）
- 没有安装包/注册表操作，卸载 = 删目录；升级靠手动换包
- `about:buildconfig` 里仍有一条 Waterfox / 水狐源码地址（MPL-2.0 源码要求）
