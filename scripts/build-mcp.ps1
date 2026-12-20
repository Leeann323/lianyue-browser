# 编译 + rcedit + 部署 lianyue-mcp.exe（外部 Agent 本地桥 / MCP 服务器）
#   powershell -File scripts\build-mcp.ps1
#   powershell -File scripts\build-mcp.ps1 -App D:\English_Road\LianYue-1.0beta-win64
param(
  [string]$App = '',
  [string]$Version = ''
)
$ErrorActionPreference = 'Stop'
$root = 'D:\English_Road\projects\goose-workspace\lianyue'
$src  = Join-Path $root 'scripts\mcp\LianYueMcp.cs'
$ico  = Join-Path $root 'publish\lianyue-browser\assets\icon\lianyue.ico'
$out  = Join-Path $root '.cache\build\lianyue-mcp.exe'
$csc  = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe' }
$rcedit = Join-Path $root '.cache\rcedit.exe'

if ($App -eq '') {
  $App = (Get-ChildItem 'D:\English_Road' -Directory -Filter 'LianYue-*-win64' |
          Sort-Object Name -Descending | Select-Object -First 1).FullName
}
if (-not (Test-Path $App)) { Write-Output ('安装目录不存在: ' + $App); exit 1 }
if ($Version -eq '') {
  $Version = (Get-Content (Join-Path $App 'build-info.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
}

# PE 版本资源要 4 段纯数字：1.0beta -> 1.0.0.0（非数字后缀只用于展示）
$peVer = $Version
if ($peVer -notmatch '^\d+(\.\d+){0,3}$') {
  $parts = @()
  foreach ($seg in ($peVer -split '\.')) {
    $m = [regex]::Match($seg, '^\d+')
    if ($m.Success) { $parts += $m.Value } else { $parts += '0' }
  }
  $peVer = ($parts -join '.')
}
$n = ($peVer -split '\.').Count
if ($n -eq 1) { $peVer = $peVer + '.0.0.0' } elseif ($n -eq 2) { $peVer = $peVer + '.0.0' } elseif ($n -eq 3) { $peVer = $peVer + '.0' }
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $out) | Out-Null

& $csc /nologo /target:exe /platform:anycpu /optimize+ "/win32icon:$ico" "/out:$out" $src `
  /r:System.Web.Extensions.dll
if ($LASTEXITCODE -ne 0) { Write-Output 'COMPILE FAILED'; exit 1 }

& $rcedit $out `
  '--set-icon' $ico `
  '--set-file-version' $peVer `
  '--set-product-version' $peVer `
  '--set-version-string' 'CompanyName' 'LianYue' `
  '--set-version-string' 'FileDescription' '莲阅浏览器 外部 Agent 本地桥 (MCP)' `
  '--set-version-string' 'ProductName' '莲阅浏览器' `
  '--set-version-string' 'InternalName' 'lianyue-mcp' `
  '--set-version-string' 'OriginalFilename' 'lianyue-mcp.exe' `
  '--set-version-string' 'LegalCopyright' 'Copyright (c) 2026 LianYue' `
  '--set-version-string' 'LegalTrademarks' '莲阅浏览器'
if ($LASTEXITCODE -ne 0) { Write-Output 'RCEDIT FAILED'; exit 1 }

Copy-Item $out (Join-Path $App 'lianyue-mcp.exe') -Force
$dst = Join-Path $App 'lianyue-mcp.exe'
Write-Output ('built + deployed: ' + $dst + ' | lianyue-mcp.exe ' + (Get-Item $dst).Length + ' bytes, version ' + (Get-Item $dst).VersionInfo.FileVersion)
