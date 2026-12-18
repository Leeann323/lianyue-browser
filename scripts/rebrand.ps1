# 莲阅浏览器 —— A 路线：改名 + 资源重写（不编译）
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\rebrand.ps1 -Base ".cache\wf-extract\core"
#
# 做的事：
#   1. 复制官方包目录到 dist\LianYue-<版本>
#   2. waterfox.exe -> lianyue.exe，删掉失效的 .sig 与自更新组件
#   3. rcedit 改图标 / 产品名 / 文件描述 / 原始文件名 / 版本号
#   4. 改 application.ini（Vendor / Name / Profile，摘掉上游更新地址）
#   5. 铺叠加层：lianyue.cfg + defaults\pref + distribution\policies.json
#   6. 建便携 profile：userChrome.css + 内置扩展 + 本地启动页
#   7. 写 build-info.json 与 lianyue.cmd，可选打 zip
#
# 上游发版后的重跑成本 = 换 -Base 指向新解包目录，一条命令。

[CmdletBinding()]
param(
  [string]$Base = "",
  [string]$Version = "0.3.0",
  [switch]$NoZip,
  [switch]$KeepProfile,
  [switch]$NoBrandStrings
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Step($m) { Write-Host ("==> " + $m) -ForegroundColor Cyan }
function Info($m) { Write-Host ("    " + $m) -ForegroundColor DarkGray }
function Die($m)  { Write-Host ("!!  " + $m) -ForegroundColor Red; exit 1 }

if (-not $Base) { $Base = Join-Path $root ".cache\wf-extract\core" }
if (-not (Test-Path (Join-Path $Base "waterfox.exe"))) {
  Die "基座目录不对（没找到 waterfox.exe）：$Base"
}

# 上游版本
$upIni = Get-Content (Join-Path $Base "application.ini") -Raw
$upVer = "unknown"
if ($upIni -match "(?m)^Version=(\S+)") { $upVer = $Matches[1] }
Info ("基座：Waterfox " + $upVer)

$out = Join-Path $root ("dist\LianYue-" + $Version)

# -KeepProfile：升级时保留用户数据（书签/历史/密码/扩展状态）
$keepDir = Join-Path $root ".cache\_keep_profile"
# 版本号变了的话 $out 里还没有 profile，回落到 dist 下最新的旧版本目录
$keepSrc = Join-Path $out "profile"
if ($KeepProfile -and -not (Test-Path $keepSrc)) {
  $cands = Get-ChildItem (Join-Path $root "dist") -Directory -Filter "LianYue-*" |
    Where-Object { $_.FullName -ne $out -and (Test-Path (Join-Path $_.FullName "profile")) } |
    Sort-Object LastWriteTime -Descending
  if ($cands) {
    $keepSrc = Join-Path $cands[0].FullName "profile"
    Info ("inherit profile from: " + $cands[0].Name)
  }
}
if ($KeepProfile -and (Test-Path $keepSrc)) {
  Step "保留旧 profile"
  if (Test-Path $keepDir) { Remove-Item $keepDir -Recurse -Force }
  Copy-Item $keepSrc $keepDir -Recurse -Force
  Info ("已备份：" + $keepDir)
}

Step "清理旧产物"
if (Test-Path $out) {
  Get-Process -Name lianyue, waterfox -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($out) } |
    Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 400
  Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
}
New-Item -ItemType Directory -Force -Path $out | Out-Null

Step "复制基座"
Copy-Item (Join-Path $Base "*") $out -Recurse -Force

Step "改名内核 exe：waterfox.exe -> lianyue-core.exe（外壳由启动器 lianyue.exe 承担）"
Rename-Item (Join-Path $out "waterfox.exe") "lianyue-core.exe"
# 改名后原签名不再匹配，留着只会让更新器报错
Remove-Item (Join-Path $out "waterfox.exe.sig") -Force -ErrorAction SilentlyContinue

Step "移除自更新与卸载组件（便携版不需要，且它们会认回旧名字）"
$kill = @(
  "updater.exe", "updater.ini", "update-settings.ini",
  "private_browsing.exe", "default-browser-agent.exe",
  "installation_dir_layout", "uninstall"
)
foreach ($k in $kill) {
  $p = Join-Path $out $k
  if (Test-Path $p) { Remove-Item $p -Recurse -Force -ErrorAction SilentlyContinue }
  else { Info ("跳过（不存在）：" + $k) }
}

Step "重写 exe 资源（rcedit）+ 编译启动器"
$rcedit = Join-Path $root ".cache\rcedit.exe"
if (-not (Test-Path $rcedit)) { Die "缺 rcedit.exe，放到 .cache\rcedit.exe" }
$ico = Join-Path $root "assets\icon\lianyue.ico"
if (-not (Test-Path $ico)) { Die "缺图标：assets\icon\lianyue.ico" }

# ---- 启动器：lianyue.exe（外壳） + lianyue-core.exe（内核） ----
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { $csc = "C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe" }
$launcherSrc = Join-Path $root "scripts\launcher\LianYueLauncher.cs"
$launcherOut = Join-Path $root ".cache\launcher\lianyue.exe"
$hasLauncher = $false
if ((Test-Path $csc) -and (Test-Path $launcherSrc)) {
  New-Item -ItemType Directory -Force -Path (Split-Path $launcherOut -Parent) | Out-Null
  if (Test-Path $launcherOut) { Remove-Item $launcherOut -Force }
  & $csc /nologo /target:winexe /platform:anycpu /optimize+ ("/win32icon:" + $ico) ("/out:" + $launcherOut) $launcherSrc /r:System.Windows.Forms.dll | Out-Null
  if ($LASTEXITCODE -eq 0 -and (Test-Path $launcherOut)) {
    $hasLauncher = $true
    Info ("启动器编译成功：" + [math]::Round((Get-Item $launcherOut).Length / 1KB, 1) + " KB")
  } else {
    Info ("csc 编译失败（退出码 " + $LASTEXITCODE + "），退化为无启动器模式")
  }
} else {
  Info "找不到 csc.exe 或启动器源码，退化为无启动器模式"
}

$productExe = Join-Path $out "lianyue.exe"
$coreExe = Join-Path $out "lianyue-core.exe"
if ($hasLauncher) {
  Copy-Item $launcherOut $productExe -Force
} else {
  # 退化：内核自己叫 lianyue.exe，必须靠快捷方式/命令带 -profile
  Rename-Item $coreExe "lianyue.exe"
  $coreExe = $productExe
}

function Set-ExeInfo($path, $origName, $desc) {
  $rcArgs = @(
    $path,
    "--set-icon", $ico,
    "--set-file-version", ($Version + ".0"),
    "--set-product-version", ($Version + ".0"),
    "--set-version-string", "CompanyName",      "LianYue",
    "--set-version-string", "FileDescription",  $desc,
    "--set-version-string", "ProductName",      "莲阅浏览器",
    "--set-version-string", "InternalName",     "lianyue",
    "--set-version-string", "OriginalFilename", $origName,
    "--set-version-string", "LegalCopyright",   "Copyright (c) 2026 LianYue",
    "--set-version-string", "LegalTrademarks",  "莲阅浏览器"
  )
  & $rcedit @rcArgs
  if ($LASTEXITCODE -ne 0) { Die ("rcedit 失败（" + $origName + "），退出码 " + $LASTEXITCODE) }
}

Set-ExeInfo $productExe "lianyue.exe" "莲阅浏览器"
if ($coreExe -ne $productExe) { Set-ExeInfo $coreExe "lianyue-core.exe" "莲阅浏览器 内核" }

$vi = (Get-Item $productExe).VersionInfo
Info ("ProductName   : " + $vi.ProductName)
Info ("FileDescription: " + $vi.FileDescription)
Info ("OriginalName  : " + $vi.OriginalFilename)
Info ("Version       : " + $vi.FileVersion)

Step "改 application.ini"
$iniPath = Join-Path $out "application.ini"
$ini = Get-Content $iniPath -Raw
$ini = $ini -replace '(?m)^Vendor=.*$',   'Vendor=LianYue'
$ini = $ini -replace '(?m)^Name=.*$',     'Name=LianYue'
$ini = $ini -replace '(?m)^Profile=.*$',  'Profile=LianYue'
# 摘掉上游更新地址：更新器已删，留着只会让浏览器去找一个不属于它的更新源
$ini = $ini -replace '(?m)^URL=https://aus\.waterfox\.com.*$', 'URL='
[System.IO.File]::WriteAllText($iniPath, $ini, (New-Object System.Text.UTF8Encoding($false)))
Info ("Vendor/Name/Profile 已改；更新地址已摘除，RemotingName 保持原值（单实例依赖它）")

if (-not $NoBrandStrings) {
  Step "改写 omni.ja 里的品牌字符串（设置页标题 / about 产品名）"
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "scripts\rebrand-omni.ps1") -AppDir $out
  if ($LASTEXITCODE -ne 0) { Info "品牌字符串改写失败，已跳过（界面仍是 Waterfox）" }
  # 备份出来的 omni.ja.orig 有 150MB，留着会让 zip 白胖 37MB
  foreach ($ob in @((Join-Path $out "browser\omni.ja.orig"), (Join-Path $out "omni.ja.orig"))) {
    if (Test-Path $ob) { Remove-Item $ob -Force -ErrorAction SilentlyContinue; Info ("已清理备份 " + (Split-Path $ob -Leaf)) }
  }
}

Step "铺策略层"
Copy-Item (Join-Path $root "lianyue.cfg") $out -Force
$prefDir = Join-Path $out "defaults\pref"
New-Item -ItemType Directory -Force -Path $prefDir | Out-Null
Copy-Item (Join-Path $root "defaults\pref\lianyue-autoconfig.js") $prefDir -Force

$distDir = Join-Path $out "distribution"
New-Item -ItemType Directory -Force -Path $distDir | Out-Null
Copy-Item (Join-Path $root "distribution\policies.json") $distDir -Force
$polPath = Join-Path $distDir "policies.json"

Step "建便携 profile"
$profileDir = Join-Path $out "profile"
New-Item -ItemType Directory -Force -Path (Join-Path $profileDir "chrome") | Out-Null
Copy-Item (Join-Path $root "chrome\*") (Join-Path $profileDir "chrome") -Recurse -Force

$extDir = Join-Path $profileDir "extensions\lianyue@lianyue.local"
New-Item -ItemType Directory -Force -Path $extDir | Out-Null
Copy-Item (Join-Path $root "extension\*") $extDir -Recurse -Force

if ($KeepProfile -and (Test-Path $keepDir)) {
  Step "回填旧 profile（保留书签/历史/密码）"
  Copy-Item (Join-Path $keepDir "*") $profileDir -Recurse -Force
  # 程序侧的 CSS / 扩展用新版的，避免升级后界面回退
  Copy-Item (Join-Path $root "chrome\*") (Join-Path $profileDir "chrome") -Recurse -Force
  # On upgrade the locked homepage URL still points at the PREVIOUS version dir,
  # so a restored session would show an error tab. Drop the session store here:
  # the browser then opens the new home page. Bookmarks/history/logins are kept.
  foreach ($sf in @("sessionstore.jsonlz4", "recovery.jsonlz4", "sessionCheckpoints.json")) {
    $fp = Join-Path $profileDir $sf
    if (Test-Path $fp) { Remove-Item $fp -Force }
  }
  $sbDir = Join-Path $profileDir "sessionstore-backups"
  if (Test-Path $sbDir) { Remove-Item $sbDir -Recurse -Force }
  Copy-Item (Join-Path $root "extension\*") $extDir -Recurse -Force
  Info "profile 已继承；界面资源已更新为新版"
}

Step "写本地启动页并锁定 homepage"
$ntDir = Join-Path $out "newtab"
New-Item -ItemType Directory -Force -Path $ntDir | Out-Null
foreach ($f in @("newtab.html", "newtab.css", "newtab.js")) {
  Copy-Item (Join-Path $root ("extension\" + $f)) $ntDir -Force
}
# NOTE: never bake an absolute file:/// path in here. The build directory does
# not exist on the machine that unpacks the zip, and this policy is locked, so
# the window would open on an error page ("dead page").
#
# Also do NOT use "about:newtab": in this Waterfox build about:newtab is served
# by AboutNewTabRedirector.newChannel(), which always hands out the built-in
# Activity Stream page. The extension override only rewrites
# AboutNewTab.newTabURL, which is read by the Ctrl+T / openNewTab path - NOT by
# the startup tab. So the first window would show the built-in (blank) page.
# The moz-extension UUID below is pinned in profile\prefs.js
# (extensions.webextensions.uuids) and contains no absolute path, so it stays
# valid after unpacking elsewhere.
$homeUrl = "moz-extension://8a015735-e046-4e3a-90e8-519bc860c0a5/newtab.html"

$json = Get-Content $polPath -Raw | ConvertFrom-Json
$json.policies.Preferences | Add-Member -NotePropertyName "browser.startup.homepage" `
  -NotePropertyValue ([pscustomobject]@{ Value = $homeUrl; Status = "locked" }) -Force

# 竖直标签页：默认开启，且启动就是展开的标签列表（SidebarState.launcherExpanded
# 不跨会话持久化，默认 false，只靠 sidebar.* 五个 pref 会停在 95px 图标 rail）。
$sidePrefs = [ordered]@{
  "sidebar.revamp"        = @{ Value = $true;           Status = "default" }
  "sidebar.verticalTabs"  = @{ Value = $true;           Status = "default" }
  "sidebar.visibility"    = @{ Value = "always-show";   Status = "default" }
  "sidebar.autoHide"      = @{ Value = $false;          Status = "default" }
  "sidebar.width"         = @{ Value = 260;             Status = "default" }
  "browser.newtab.preload" = @{ Value = $false;         Status = "default" }
  "sidebar.backupState"   = @{ Value = '{"command":"","panelOpen":false,"bookmarksExpandedFolders":[],"launcherExpanded":true,"launcherVisible":true,"launcherWidth":260,"expandedLauncherWidth":260}'; Status = "default" }
}
foreach ($k in $sidePrefs.Keys) {
  $json.policies.Preferences | Add-Member -NotePropertyName $k `
    -NotePropertyValue ([pscustomobject]$sidePrefs[$k]) -Force
}
$txt = $json | ConvertTo-Json -Depth 12
# 绝不能带 BOM：Firefox 遇到 BOM 会整份忽略策略文件
[System.IO.File]::WriteAllText($polPath, $txt, (New-Object System.Text.UTF8Encoding($false)))

Step "校验叠加层文件已同步"
$chk = @(
  @("extension\newtab.css",  "newtab\newtab.css"),
  @("extension\newtab.html", "newtab\newtab.html"),
  @("extension\newtab.js",   "newtab\newtab.js"),
  @("extension\newtab.css",  "profile\extensions\lianyue@lianyue.local\newtab.css"),
  @("extension\newtab.html", "profile\extensions\lianyue@lianyue.local\newtab.html"),
  @("chrome\userChrome.css", "profile\chrome\userChrome.css")
)
$bad = 0
foreach ($c in $chk) {
  $src = Join-Path $root $c[0]
  $dst = Join-Path $out $c[1]
  if (-not (Test-Path $dst)) { $bad++; Write-Host ("!!  缺失：" + $c[1]) -ForegroundColor Yellow; continue }
  if ((Get-FileHash $src).Hash -ne (Get-FileHash $dst).Hash) { $bad++; Write-Host ("!!  不一致：" + $c[1]) -ForegroundColor Yellow }
}
if ($bad -eq 0) { Info "newtab.html/css/js 与 userChrome.css 全部同步" }

Step "写 build-info.json"
$info = [ordered]@{
  product          = "莲阅浏览器"
  brandShort       = "莲阅"
  appName          = "lianyue"
  version          = $Version
  buildRoute       = "A+B (rename + PE resources + omni.ja repack, no compile)"
  upstreamProduct  = "Waterfox"
  upstreamVersion  = $upVer
  upstreamGecko    = $upVer
  builtAt          = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
  upstreamSource   = "https://github.com/BrowserWorks/waterfox"
  upstreamGeckoSrc = "https://github.com/mozilla-firefox/firefox"
  license          = "MPL-2.0"
  homepage         = "about:newtab"
  homepageFile     = "newtab/newtab.html"
}
$info | ConvertTo-Json | Set-Content -Path (Join-Path $out "build-info.json") -Encoding UTF8

Step "写启动器"
# 有启动器时，lianyue.exe 自己会补 -profile；没有时（退化模式）才在这里带参数
if ($hasLauncher) { $runArgs = "" } else { $runArgs = ' -profile "%~dp0profile" -no-remote' }
$lines = @(
  '@echo off',
  'chcp 65001 >nul',
  'cd /d "%~dp0"',
  ('start "" "%~dp0lianyue.exe"' + $runArgs)
)
Set-Content -Path (Join-Path $out "lianyue.cmd") -Value (($lines -join "`r`n") + "`r`n") -Encoding ASCII

Step "生成桌面式快捷方式"
$exePath = Join-Path $out "lianyue.exe"
$lnkPath = Join-Path $out "莲阅浏览器.lnk"
$lnkArgs = if ($hasLauncher) { "" } else { '-profile "' + (Join-Path $out "profile") + '" -no-remote' }
try {
  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut($lnkPath)
  $lnk.TargetPath = $exePath
  $lnk.Arguments = $lnkArgs
  $lnk.WorkingDirectory = $out
  $lnk.IconLocation = $exePath + ",0"
  $lnk.Description = "莲阅浏览器"
  $lnk.Save()
  Info ("快捷方式：" + $lnkPath)
} catch {
  Info ("快捷方式生成失败：" + $_.Exception.Message)
}

if (-not $NoZip) {
  Step "打 zip"
  $sevenZip = Join-Path $root ".cache\7zbin\Files\7-Zip\7z.exe"
  $zip = Join-Path $root ("dist\LianYue-" + $Version + "-win64.zip")
  if (Test-Path $sevenZip) {
    if (Test-Path $zip) { Remove-Item $zip -Force }
    # Exclude volatile caches and personal profile data from the archive.
    # Keeps the zip clean (no history/cookies/cache of the build machine).
    $excl = @(
      'profile\cache2\*', 'profile\startupCache\*', 'profile\shader-cache\*',
      'profile\storage\*', 'profile\safebrowsing\*', 'profile\security_state\*',
      'profile\datareporting\*', 'profile\sessionstore-backups\*', 'profile\bookmarkbackups\*',
      'profile\thumbnails\*', 'profile\waterfox-blocker\*', 'profile\extension-store\*',
      'profile\extension-store-menus\*', 'profile\gmp-gmpopenh264\*',
      'profile\crashes\*', 'profile\minidumps\*', 'profile\saved-telemetry-pings\*',
      'profile\places.sqlite*', 'profile\favicons.sqlite*', 'profile\cookies.sqlite*',
      'profile\permissions.sqlite*', 'profile\content-prefs.sqlite*', 'profile\webappsstore.sqlite*',
      'profile\key4.db', 'profile\logins.db', 'profile\logins.json', 'profile\cert9.db',
      'profile\bounce-tracking-protection.sqlite*', 'profile\sessionstore.jsonlz4',
      'profile\recovery.jsonlz4', 'profile\lock', 'profile\.parentlock',
      'profile\*.sqlite-wal', 'profile\*.sqlite-shm'
    )
    $xArgs = foreach ($x in $excl) { '-xr!' + $x }
    # Archive from inside the app dir so the zip root is flat (no dist\<ver>\ nesting).
    Push-Location $out
    try { & $sevenZip a -tzip -mx=5 $zip "*" @xArgs | Out-Null } finally { Pop-Location }
    Info ("zip：" + $zip)
  } else {
    Info "没找到 7z.exe，跳过打 zip"
  }
}

Write-Host ""
Write-Host "完成。" -ForegroundColor Green
Write-Host ("  产物：" + $out)
Write-Host ("  启动：" + (Join-Path $out "lianyue.cmd"))
Write-Host ("  基座：Waterfox " + $upVer + " / Gecko " + $upVer)
Write-Host ""
