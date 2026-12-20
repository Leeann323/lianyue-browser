param(
  [string]$App = "",
  [string]$Sizes = "16,24,32,48,64,128,256"
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root      = Split-Path -Parent $scriptDir
if (-not $App) { $App = Join-Path $root "dist\LianYue-0.1.0" }

# 内核 exe：0.1beta 起叫 lianyue-core.exe，老包是 firefox.exe
$coreExe = Join-Path $App "lianyue-core.exe"
if (-not (Test-Path $coreExe)) { $coreExe = Join-Path $App "firefox.exe" }
if (-not (Test-Path $coreExe)) {
  throw "找不到内核 exe（lianyue-core.exe / firefox.exe）：$App"
}

$iconDir = Join-Path $root "assets\icon"
$url     = "file:///" + (Join-Path $iconDir "render.html").Replace("\", "/")
$pngDir  = Join-Path $iconDir "png"
New-Item -ItemType Directory -Force -Path $pngDir | Out-Null

# ---------------------------------------------------------------- 1. 渲染各尺寸
$list = @()
foreach ($s in ($Sizes -split ",")) {
  $size = [int]$s.Trim()
  $out  = Join-Path $pngDir ("$size.png")
  $a = @(
    "-headless", "-profile", (Join-Path $App "profile"), "-no-remote",
    "--window-size=$size,$size", "--screenshot", $out, $url
  )
  Start-Process -FilePath $coreExe -ArgumentList $a -Wait -WindowStyle Hidden | Out-Null
  if (-not (Test-Path $out)) { throw "渲染失败：${size}px" }
  Write-Host ("  渲染 " + $size + "px")
  $list += , @($size, $out)
}

# ---------------------------------------------------------------- 2. 合成 ICO
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)

$bw.Write([uint16]0)          # reserved
$bw.Write([uint16]1)          # type: icon
$bw.Write([uint16]$list.Count)

$offset = 6 + 16 * $list.Count
$payloads = @()
foreach ($item in $list) {
  $payloads += , ([System.IO.File]::ReadAllBytes($item[1]))
}

for ($i = 0; $i -lt $list.Count; $i++) {
  $size = $list[$i][0]
  $data = $payloads[$i]
  $dim  = if ($size -ge 256) { 0 } else { $size }   # 256 用 0 表示
  $bw.Write([byte]$dim)
  $bw.Write([byte]$dim)
  $bw.Write([byte]0)            # colorCount
  $bw.Write([byte]0)            # reserved
  $bw.Write([uint16]1)          # planes
  $bw.Write([uint16]32)         # bpp
  $bw.Write([uint32]$data.Length)
  $bw.Write([uint32]$offset)
  $offset += $data.Length
}
foreach ($p in $payloads) { $bw.Write($p) }
$bw.Flush()

$icoPath = Join-Path $iconDir "lianyue.ico"
[System.IO.File]::WriteAllBytes($icoPath, $ms.ToArray())
$bw.Dispose()
$ms.Dispose()
Write-Host ("  ICO = " + [math]::Round((Get-Item $icoPath).Length / 1KB, 1) + " KB")

# ---------------------------------------------------------------- 3. 铺到产物里
Copy-Item $icoPath (Join-Path $App "lianyue.ico") -Force
Write-Host "  已复制 lianyue.ico 到产物目录"

# 侧栏 / 扩展图标同步
Copy-Item (Join-Path $iconDir "lianyue.svg") (Join-Path $root "extension\icon.svg") -Force
Write-Host "  已同步 extension\icon.svg"

# ---------------------------------------------------------------- 4. 带图标的快捷方式
$ws = New-Object -ComObject WScript.Shell
$lnkPath = Join-Path $App "莲阅浏览器.lnk"
$lnk = $ws.CreateShortcut($lnkPath)
$lnk.TargetPath       = Join-Path $App "lianyue.cmd"
$lnk.WorkingDirectory = $App
$lnk.IconLocation     = (Join-Path $App "lianyue.ico") + ",0"
$lnk.Description      = "莲阅浏览器 —— 净心阅览，精准检索"
$lnk.WindowStyle      = 1
$lnk.Save()
Write-Host "  已生成快捷方式：莲阅浏览器.lnk"

Write-Host ""
Write-Host "完成。" -ForegroundColor Green
Write-Host ("  ICO  : " + $icoPath)
Write-Host ("  PNG  : " + $pngDir)
Write-Host ("  快捷方式: " + $lnkPath)
