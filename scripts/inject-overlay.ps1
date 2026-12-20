# 莲阅浏览器 —— 把叠加层注入编译产物
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\inject-overlay.ps1 -Src "D:\lianyue-build\waterfox-6.7.9"
#
# 做的事：
#   1. 找到 obj-*/dist/bin
#   2. 复制成 dist\LianYue-P2
#   3. 铺 lianyue.cfg / defaults\pref / distribution\policies.json
#   4. 建便携 profile，放 userChrome.css 与内置扩展
#   5. 绑定本地启动页，写启动器

[CmdletBinding()]
param(
  [string]$Src = "",
  [string]$Version = "0.2.0"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Step($m) { Write-Host ("==> " + $m) -ForegroundColor Cyan }
function Die($m)  { Write-Host ("!!  " + $m) -ForegroundColor Red; exit 1 }

if (-not $Src) { Die "请用 -Src 指定 Waterfox 源码目录" }

$bin = Get-ChildItem $Src -Directory -Filter "obj-*" -ErrorAction SilentlyContinue |
       ForEach-Object { Join-Path $_.FullName "dist\bin" } |
       Where-Object { Test-Path (Join-Path $_ "lianyue.exe") } |
       Select-Object -First 1

if (-not $bin) {
  $bin = Get-ChildItem $Src -Directory -Filter "obj-*" -ErrorAction SilentlyContinue |
         ForEach-Object { Join-Path $_.FullName "dist\bin" } |
         Where-Object { Test-Path $_ } |
         Select-Object -First 1
}
if (-not $bin) { Die "没找到 obj-*\dist\bin，先跑 ./mach build 和 ./mach package" }
Step ("产物目录：" + $bin)

$out = Join-Path $root "dist\LianYue-P2-$Version"
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path $out | Out-Null

Step "复制编译产物"
Copy-Item (Join-Path $bin "*") $out -Recurse -Force

Step "铺策略层"
Copy-Item (Join-Path $root "lianyue.cfg") $out -Force
$prefDir = Join-Path $out "defaults\pref"
New-Item -ItemType Directory -Force -Path $prefDir | Out-Null
Copy-Item (Join-Path $root "defaults\pref\lianyue-autoconfig.js") $prefDir -Force

$distDir = Join-Path $out "distribution"
New-Item -ItemType Directory -Force -Path $distDir | Out-Null
Copy-Item (Join-Path $root "distribution\policies.json") $distDir -Force

$polPath = Join-Path $distDir "policies.json"
$json = Get-Content $polPath -Raw | ConvertFrom-Json

Step "建便携 profile"
$profileDir = Join-Path $out "profile"
New-Item -ItemType Directory -Force -Path (Join-Path $profileDir "chrome") | Out-Null
Copy-Item (Join-Path $root "chrome\*") (Join-Path $profileDir "chrome") -Recurse -Force

$extDir = Join-Path $profileDir "extensions\lianyue@lianyue.local"
New-Item -ItemType Directory -Force -Path $extDir | Out-Null
Copy-Item (Join-Path $root "extension\*") $extDir -Recurse -Force

Step "写本地启动页"
$ntDir = Join-Path $out "newtab"
New-Item -ItemType Directory -Force -Path $ntDir | Out-Null
Copy-Item (Join-Path $root "extension\newtab.html") $ntDir -Force
Copy-Item (Join-Path $root "extension\newtab.css")  $ntDir -Force
Copy-Item (Join-Path $root "extension\newtab.js")   $ntDir -Force

$homeUrl = "file:///" + ((Join-Path $ntDir "newtab.html") -replace "\\", "/")
$json.policies.Preferences | Add-Member -NotePropertyName "browser.startup.homepage" `
  -NotePropertyValue ([pscustomobject]@{ Value = $homeUrl; Status = "locked" }) -Force
$txt = $json | ConvertTo-Json -Depth 12
[System.IO.File]::WriteAllText($polPath, $txt, (New-Object System.Text.UTF8Encoding($false)))

Step "写启动器"
$exeName = "lianyue.exe"
if (-not (Test-Path (Join-Path $out $exeName))) { $exeName = "waterfox.exe" }

$lines = @(
  '@echo off',
  'chcp 65001 >nul',
  'cd /d "%~dp0"',
  ('start "" "%~dp0' + $exeName + '" -profile "%~dp0profile" -no-remote')
)
Set-Content -Path (Join-Path $out "lianyue.cmd") -Value (($lines -join "`r`n") + "`r`n") -Encoding ASCII

Write-Host ""
Write-Host "完成。" -ForegroundColor Green
Write-Host ("  目录：" + $out)
Write-Host ("  启动：" + $out + "\lianyue.cmd")
Write-Host ""
