# P2 编译手册（Waterfox 基座）

> 目标：编出 `lianyue.exe`，品牌、图标、默认配置全部是自己的。
> 前提：**这台机器不满足条件**（无 VS、无 Rust、磁盘仅 30 GB）。以下流程需要在另一台机器上执行。

---

## 一、硬件与软件清单

| 项 | 要求 | 说明 |
|---|---|---|
| 磁盘 | **≥ 100 GB 空闲** | 源码 15 GB + obj 50 GB + 打包产物 |
| 内存 | ≥ 12 GB（16 GB 舒服） | 链接阶段吃满 |
| CPU | ≥ 4 核（8 核约 2–3 小时） | 首次全量构建 |
| OS | Windows 10/11 x64 | |
| Visual Studio | 2022 Community | 勾选 **Desktop development with C++** + Windows 11 SDK |
| MozillaBuild | 4.0+ | 提供 bash / make / perl / unix 工具 |
| Rust | 不要手装 | 由 `mach bootstrap` 装指定版本 |
| Git | 任意版本 | 克隆源码 |

安装顺序：VS2022 → Git → MozillaBuild → （Rust 留给 bootstrap）

---

## 二、执行流程

### 1. 环境自检

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-env.ps1
```

六项全绿再往下。

### 2. 取源码 + 打品牌补丁

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-p2.ps1 -WaterfoxTag 6.7.9
```

脚本做四件事：

1. `git clone --depth 1 --branch 6.7.9` 到 `..\lianyue-build\waterfox-6.7.9`
2. 把 `build\branding\lianyue` 复制进 `browser\branding\lianyue`
3. 往 `browser\confvars.sh` 追加 `MOZ_BRANDING_DIRECTORY=browser/branding/lianyue`
4. 把 `lianyue.cfg` 里的 `lockPref(...)` 转成 `pref(...)`，追加到 `browser\app\profile\firefox.js`

### 3. 编译（在 MozillaBuild 的 shell 里）

开始菜单 → **MozillaBuild → start-shell**

```bash
cd /d/lianyue-build/waterfox-6.7.9
./mach bootstrap        # 选 1) Firefox for Desktop
./mach build            # 首次 2-3 小时
./mach package
```

### 4. 注入叠加层

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\inject-overlay.ps1 -Src "..\lianyue-build\waterfox-6.7.9"
```

产出 `dist\LianYue-P2-0.2.0\`，双击 `lianyue.cmd` 启动。

### 5. 验证

| 检查 | 期望 |
|---|---|
| 文件名 | `lianyue.exe` |
| 任务管理器进程 | `lianyue.exe` |
| 安装目录 | `LianYue-P2-0.2.0` |
| `about:support` 应用名 | 莲阅浏览器 |
| profile 目录 | 独立，不和 Waterfox 共用 |
| 界面 | 白底、无横向标签栏、左侧 248px 面板 |
| 启动页 | 白底搜索页 |

---

## 三、每次上游更新怎么维护

```powershell
# 1. 拉新 tag
git fetch --tags
git checkout <新 tag>

# 2. 重打补丁（脚本幂等，会自动跳过已存在的标记）
powershell -File scripts\build-p2.ps1 -SkipClone

# 3. 增量编译
./mach build

# 4. 重新注入
powershell -File scripts\inject-overlay.ps1 -Src "..."
```

**patch 面积只有三处**（branding 目录新增、confvars.sh 一行、firefox.js 追加段落），所以 rebase 冲突率极低。这是 P2 能一个人长期维护的根本原因。

---

## 四、必踩的坑

1. **`mach` 必须在 MozillaBuild 的 shell 里跑**，PowerShell 里会挂。
2. **图标缺任何一个尺寸** → `mach package` 报错或界面空白。`content\` 里已备齐 14 个文件。
3. **`MOZ_APP_ID` 必须是自己的 GUID**，否则会和 Waterfox 共用 profile。已写死在 `configure.sh`。
4. **不要用 `Set-Content -Encoding UTF8` 改 JSON** —— PowerShell 5.1 会写 BOM，Firefox 直接忽略整份策略。本仓库所有脚本都用 `UTF8Encoding($false)` 写文件。
5. **首次构建失败先看 `mach doctor`**，别急着翻代码。

---

## 五、当前状态

| 项 | 状态 |
|---|---|
| branding 目录 + 全套图标 | ✅ 已就绪（`build\branding\lianyue\`） |
| 环境检查脚本 | ✅ `scripts\check-env.ps1` |
| 源码准备 + 补丁脚本 | ✅ `scripts\build-p2.ps1` |
| 叠加层注入脚本 | ✅ `scripts\inject-overlay.ps1` |
| **实际编译** | ⏸ 阻塞：本机缺 VS2022 / Rust / 90 GB 磁盘 |
| **Waterfox 二进制** | ⏸ 阻塞：`cdn.waterfox.net` 在本机 DNS 解析失败 |
