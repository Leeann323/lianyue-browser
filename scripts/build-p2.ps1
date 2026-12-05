# 莲阅浏览器 —— P2 构建流水线
#
# 用法（在 MozillaBuild 的 start-shell.bat 里，或普通 PowerShell 里跑前 4 步）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-p2.ps1 -WaterfoxTag 6.7.9
#
# 说明：mach bootstrap / build / package 必须在 MozillaBuild 的 shell 环境中执行。
#      本脚本负责"准备源码 + 打品牌补丁 + 注入叠加层"，mach 步骤会提示你手动执行。

[CmdletBinding()]
param(
  [string]$WaterfoxTag = "6.7.9",
  [string]$Repo        = "https://github.com/BrowserWorks/Waterfox.git",
  [string]$WorkDir     = "",
  [switch]$SkipClone,
  [switch]$SkipEnvCheck
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
if (-not $WorkDir) { $WorkDir = Join-Path (Split-Path -Parent $root) "lianyue-build" }
$src = Join-Path $WorkDir "waterfox-$WaterfoxTag"

function Step($m) { Write-Host ("==> " + $m) -ForegroundColor Cyan }
function Die($m)  { Write-Host ("!!  " + $m) -ForegroundColor Red; exit 1 }

# ---------------------------------------------------------------- 0. 环境
Step "环境检查"
if (-not $SkipEnvCheck) {
  $envScript = Join-Path $root "scripts\check-env.ps1"
  & powershell -NoProfile -ExecutionPolicy Bypass -File $envScript
  $missing = $LASTEXITCODE
  if ($missing -gt 0) {
    Write-Host ""
    Write-Host ("!!  环境缺 " + $missing + " 项，继续也只能停在 mach 那一步。") -ForegroundColor Red
    Write-Host "    确认要继续准备源码，加 -SkipEnvCheck 再跑一次。" -ForegroundColor Yellow
    exit 1
  }
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Die "需要 git" }

# ---------------------------------------------------------------- 1. 取源码
if (-not $SkipClone) {
  if (Test-Path $src) {
    Step "源码目录已存在，跳过克隆：$src"
  } else {
    Step "克隆 Waterfox $WaterfoxTag（约 2-4 GB，视网络而定）"
    New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
    & git clone --depth 1 --branch $WaterfoxTag $Repo $src
    if ($LASTEXITCODE -ne 0) { Die "克隆失败。若该 tag 不存在，改用 -WaterfoxTag <有效 tag>" }
  }
} else {
  Step "跳过克隆"
}

if (-not (Test-Path (Join-Path $src "browser"))) { Die "源码目录结构不对：$src" }

# ---------------------------------------------------------------- 2. 品牌目录
Step "安装 branding/lianyue"
$dstBranding = Join-Path $src "browser\branding\lianyue"
if (Test-Path $dstBranding) { Remove-Item $dstBranding -Recurse -Force }
Copy-Item (Join-Path $root "build\branding\lianyue") $dstBranding -Recurse -Force

# ---------------------------------------------------------------- 3. 指向品牌
Step "修改 browser/confvars.sh"
$confvars = Join-Path $src "browser\confvars.sh"
$text = Get-Content $confvars -Raw
if ($text -notmatch "MOZ_BRANDING_DIRECTORY=browser/branding/lianyue") {
  $text = $text.TrimEnd() + "`n`n# 莲阅`nMOZ_BRANDING_DIRECTORY=browser/branding/lianyue`n"
  [System.IO.File]::WriteAllText($confvars, $text, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "    已写入 MOZ_BRANDING_DIRECTORY"
} else {
  Write-Host "    已存在，跳过"
}

# ---------------------------------------------------------------- 4. 默认 pref
Step "合并默认 pref 到 browser/app/profile/firefox.js"
$ffjs = Join-Path $src "browser\app\profile\firefox.js"
$cfg = Get-Content (Join-Path $root "lianyue.cfg") -Raw

# 把 autoconfig 的 lockPref("k", v) 转成 pref("k", v)
$converted = [regex]::Replace($cfg, 'lockPref\(\s*("(?:[^"\\]|\\.)*")\s*,\s*([^)]+?)\s*\)', 'pref($1, $2)')

$marker = "// === 莲阅默认值开始 ==="
$existing = Get-Content $ffjs -Raw
if ($existing -notmatch [regex]::Escape($marker)) {
  $block = "`n`n$marker`n$converted`n// === 莲阅默认值结束 ===`n"
  [System.IO.File]::AppendAllText($ffjs, $block, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host ("    已追加 " + ($converted -split "`n").Count + " 行 pref")
} else {
  Write-Host "    已存在，跳过（如需更新，先手工删除标记段落）"
}

# ---------------------------------------------------------------- 5. 提示 mach
Write-Host ""
Write-Host "源码已准备好：" -ForegroundColor Green
Write-Host ("  " + $src)
Write-Host ""
Write-Host "接下来必须在 MozillaBuild 的 shell 里执行（开始菜单 → MozillaBuild → start-shell）：" -ForegroundColor Yellow
Write-Host ""
Write-Host ("  cd /d/" + ($src -replace ":", "" -replace "\\", "/"))
Write-Host "  ./mach bootstrap          # 选 Firefox for Desktop，自动装 Rust 与依赖"
Write-Host "  ./mach build              # 首次 2-3 小时"
Write-Host "  ./mach package            # 生成 dist/ 包"
Write-Host ""
Write-Host "构建完成后，再运行本脚本注入叠加层：" -ForegroundColor Yellow
Write-Host ("  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\inject-overlay.ps1 -Src `"" + $src + "`"")
Write-Host ""
