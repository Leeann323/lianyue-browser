# 莲阅浏览器 —— P2 编译环境检查
# 用法： powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-env.ps1

$ErrorActionPreference = "Continue"
$fail = 0

function Item($name, $ok, $detail) {
  if ($ok) { Write-Host ("  [OK]   " + $name + "  " + $detail) -ForegroundColor Green }
  else     { Write-Host ("  [缺]   " + $name + "  " + $detail) -ForegroundColor Red; $script:fail++ }
}

Write-Host ""
Write-Host "莲阅 P2 环境检查" -ForegroundColor Cyan
Write-Host "----------------------------------------"

# 1. Visual Studio
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vsPath = ""
if (Test-Path $vswhere) {
  $vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}
Item "Visual Studio (C++ 工具链)" ([bool]$vsPath) $(if ($vsPath) { $vsPath } else { "装 VS2022 Community + Desktop development with C++" })

# 2. Rust
$rust = Get-Command rustc -ErrorAction SilentlyContinue
Item "Rust" ([bool]$rust) $(if ($rust) { (& rustc --version) } else { "由 mach bootstrap 自动安装，不必手装" })

# 3. git
$git = Get-Command git -ErrorAction SilentlyContinue
Item "git" ([bool]$git) $(if ($git) { (& git --version) } else { "装 Git for Windows" })

# 4. 磁盘（编译所在盘）
$drive = (Get-Item $PSScriptRoot).PSDrive
$freeGB = [math]::Round($drive.Free / 1GB, 1)
Item "磁盘剩余 ($($drive.Name):)" ($freeGB -ge 90) ("$freeGB GB / 建议 >= 90 GB")

# 5. 内存
$ramGB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
Item "内存" ($ramGB -ge 12) ("$ramGB GB / 建议 >= 12 GB")

# 6. CPU
$cores = (Get-CimInstance Win32_Processor).NumberOfLogicalProcessors
Item "CPU 逻辑核" ($cores -ge 4) ("$cores 核 / 首次全量构建约 2-3 小时")

Write-Host "----------------------------------------"
if ($fail -eq 0) {
  Write-Host "全部通过，可以开始编译。" -ForegroundColor Green
  Write-Host "下一步： scripts\build-p2.ps1" -ForegroundColor Cyan
} else {
  Write-Host ("缺 " + $fail + " 项，先补齐再编。") -ForegroundColor Yellow
}
Write-Host ""

# 退出码 = 缺失项数，供 build-p2.ps1 等处判断
exit $fail
