# 莲阅浏览器 —— omni.ja 全量品牌化（B 方案）
#
# 在「A 路线」（只改外壳 exe/ini/覆盖层）之上，直接重打包 Gecko 的 omni.ja，
# 把内核里残留的 Waterfox / Firefox 品牌字样与图片换成莲阅自己的。
#
# 处理范围（browser/omni.ja）：
#   1) localization/zh-CN/** 与 chrome/zh-CN/** 里的可见文案：Waterfox / 水狐 -> 莲阅
#   2) localization/en-US/** 与 chrome/en-US/** 里的可见文案：Waterfox / Firefox -> LianYue
#   3) localization/{zh-CN,en-US}/branding/brand.ftl（整份重写）
#   4) chrome/*/locale/branding/brand.properties（全部语言整份重写，含 zh-CN）
#   5) 图片：about 页 / 私密浏览页 / 图标 16~128 / 字标 / about 背景 -> 莲花素材
#   6) default-bookmarks.html：Waterfox 收藏夹 -> 莲阅收藏夹
#   7) onboarding.html 里 alt="Waterfox" -> alt="莲阅浏览器"
#   8) browser.tabs.autoGroupNewTabs 默认值改为 true（新标签页自动归组）
#   9) zh-CN i18n overrides from assets\i18n\zh-CN\{replace,append}
#
# 处理范围（根 omni.ja，toolkit 部分，只处理 zh-CN）：
#   同上第 1 条规则（aboutAddons / aboutTelemetry / brandings / global appstrings）
#
# 幂等：重复运行结果一致（已替换的条目不会再次改动）。
# 备份：加 -Backup 才留 omni.ja.orig（默认不留，省 150MB 磁盘）。
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\rebrand-omni.ps1 -AppDir "dist\LianYue-0.8.0"

[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$AppDir,
  [string]$Short   = "莲阅",
  [string]$Full    = "莲阅浏览器",
  [string]$Ascii   = "LianYue",
  [string]$Vendor  = "LianYue",
  [switch]$Backup,
  [switch]$SkipFeatures
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem | Out-Null
Add-Type -AssemblyName System.IO.Compression | Out-Null

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:Changed = 0
$script:Warned  = 0

function Show-Info($m) { Write-Host ("    " + $m) -ForegroundColor DarkGray }
function Show-Ok($m)   { Write-Host ("  + " + $m) -ForegroundColor Green }
function Show-Warn($m) { Write-Host ("!!  " + $m) -ForegroundColor Yellow; $script:Warned++ }
function Fail($m)  { Write-Host ("!!  " + $m) -ForegroundColor Red; exit 1 }

# ---------- zip 读写辅助 ----------

function Get-ZipBytes($zip, $name) {
  $e = $zip.GetEntry($name)
  if (-not $e) { return $null }
  $ms = New-Object System.IO.MemoryStream
  $s = $e.Open()
  $s.CopyTo($ms)
  $s.Close()
  return ,$ms.ToArray()
}

function ConvertFrom-Bytes([byte[]]$bytes) {
  if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
    return @{ Text = [System.Text.Encoding]::UTF8.GetString($bytes, 3, $bytes.Length - 3); Bom = $true }
  }
  return @{ Text = [System.Text.Encoding]::UTF8.GetString($bytes); Bom = $false }
}

function Set-ZipBytes($zip, $name, [byte[]]$bytes) {
  $old = $zip.GetEntry($name)
  if ($old) { $old.Delete() }
  $e = $zip.CreateEntry($name, [System.IO.Compression.CompressionLevel]::Optimal)
  $s = $e.Open()
  $s.Write($bytes, 0, $bytes.Length)
  $s.Flush()
  $s.Close()
}

function Set-ZipText($zip, $name, $text, [bool]$bom) {
  if ($bom) {
    $body = [System.Text.Encoding]::UTF8.GetBytes($text)
    $buf = New-Object byte[] ($body.Length + 3)
    $buf[0] = 0xEF; $buf[1] = 0xBB; $buf[2] = 0xBF
    [Array]::Copy($body, 0, $buf, 3, $body.Length)
    Set-ZipBytes $zip $name $buf
  } else {
    Set-ZipBytes $zip $name ([System.Text.Encoding]::UTF8.GetBytes($text))
  }
}

function Get-ZipText($zip, $name) {
  $e = $zip.GetEntry($name)
  if (-not $e) { return $null }
  if ($e.Length -eq 0) { return @{ Text = ""; Bom = $false } }
  $b = Get-ZipBytes $zip $name
  return (ConvertFrom-Bytes $b)
}

# 按规则表替换，返回 @{Text;Hits}
function Invoke-Rules($text, $rules) {
  $hits = 0
  foreach ($r in $rules) {
    $m = [regex]::Matches($text, [regex]::Escape($r.Pat)).Count
    if ($m -gt 0) {
      $text = $text.Replace($r.Pat, $r.Rep)
      $hits += $m
    }
  }
  return @{ Text = $text; Hits = $hits }
}

# 中文排版：原文里 Waterfox 是英文单词、两侧留空格；换成中文后那些空格成了排版噪音，
# 这里把紧贴中文（含全角标点）的「莲阅 」/「 莲阅」中的空格去掉。
function Tidy-ZhSpacing($text) {
  $t = $text -replace '莲阅 (?=[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef])', '莲阅'
  $t = $t -replace '(?<=[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]) 莲阅', '莲阅'
  $t = $t -replace '(\{\s*-brand-[a-z\-]+\s*\}) (?=[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef])', '$1'
  $t = $t -replace '(?<=[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]) (\{\s*-brand-[a-z\-]+\s*\})', '$1'
  return $t
}

# 对整份文案做批量品牌替换（跳过代码文件，只动可见文案）
function Invoke-BulkBrand($zip, $label, $rules, $prefixRegex, [switch]$TidyZh) {
  $names = @($zip.Entries | ForEach-Object { $_.FullName })
  $files = 0
  $hits = 0
  foreach ($n in $names) {
    if ($n -notmatch $prefixRegex) { continue }
    if ($n -notmatch '\.(ftl|properties|html|xhtml|dtd)$') { continue }
    if ($n -match 'branding/brand\.ftl$') { continue }   # 这两个文件下面会整份重写，不必先批量替换
    $src = Get-ZipText $zip $n
    if ($null -eq $src -or $src.Text.Length -eq 0) { continue }
    $res = Invoke-Rules $src.Text $rules
    if ($TidyZh) {
      $tidied = Tidy-ZhSpacing $res.Text
      if ($tidied -ne $res.Text) { $res.Text = $tidied }
    }
    if ($res.Hits -eq 0 -and $res.Text -eq $src.Text) { continue }
    Set-ZipText $zip $n $res.Text $src.Bom
    $files++
    $hits += $res.Hits
  }
  if ($files -gt 0) { Show-Ok ("$label 文案：" + $files + " 个文件 / " + $hits + " 处") }
  else { Show-Info ("$label 文案：无需改动") }
  $script:Changed += $files
}

# ---------- 入口检查 ----------

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$icoDir = Join-Path $root "assets\icon"
$pngDir = Join-Path $icoDir "png"

$browserJa = Join-Path $AppDir "browser\omni.ja"
$rootJa    = Join-Path $AppDir "omni.ja"
if (-not (Test-Path $browserJa)) { Fail "找不到 $browserJa" }

function Backup-Ja($path) {
  if (-not $Backup) { return }
  $bak = $path + ".orig"
  if (-not (Test-Path $bak)) { Copy-Item $path $bak -Force; Show-Info ("备份：" + $bak) }
}

$rulesZh = @(
  @{ Pat = "Waterfox"; Rep = $Short },
  @{ Pat = "BrowserWorks"; Rep = $Short },
  @{ Pat = "水狐";     Rep = $Short }
)
$rulesEn = @(
  @{ Pat = "Waterfox"; Rep = $Ascii },
  @{ Pat = "BrowserWorks"; Rep = $Ascii },
  @{ Pat = "Firefox";  Rep = $Ascii }
)

# ---------- 1. browser/omni.ja ----------

$brandFtl = @"
-brand-shorter-name = $Ascii
-brand-short-name = $Short
-brand-shortcut-name = $Ascii
-brand-full-name = $Full
-brand-product-name = $Full
-vendor-short-name = $Vendor
trademarkInfo = $Full 基于 Mozilla Gecko 与 Waterfox 源码构建；Waterfox 及相关标志为 BrowserWorks 的商标。
"@

$brandProps = @"
brandShorterName=$Short
brandShortName=$Short
brandFullName=$Full
"@

$bookmarksZh = @"
    <dt><h3>$Short</h3></dt>
        <dl><p>
            <dt><a href="https://www.bing.com/">必应搜索</a></dt>
            <dt><a href="https://www.zhihu.com/">知乎</a></dt>
            <dt><a href="https://www.bilibili.com/">哔哩哔哩</a></dt>
            <dt><a href="https://zh.wikipedia.org/">维基百科</a></dt>
            <dt><a href="https://github.com/">GitHub</a></dt>
        </dl><p>
"@


# ---------- zh-CN 文案补齐：assets\i18n\zh-CN\{replace,append} ----------
# replace/ 下的文件整份替换到 localization/zh-CN/ 同名路径；
# append/  下的文件只把目标里还没有的 message 块追加进去（不动已有译文）。
function Split-FtlBlocks($text) {
  $res = @()
  foreach ($chunk in [regex]::Split($text, "(?:\r?\n){2,}")) {
    $c = $chunk.Trim()
    if ($c.Length -eq 0) { continue }
    if ($c -match '^[A-Za-z][\w\-]*\s*=') { $res += $c }
  }
  return $res
}

function Invoke-ZhOverrides($zip, $dir) {
  $base = "localization/zh-CN/"
  $rep = Join-Path $dir "replace"
  if (Test-Path $rep) {
    foreach ($f in @(Get-ChildItem $rep -Recurse -File -Filter *.ftl)) {
      $rel  = $f.FullName.Substring($rep.Length).TrimStart('\', '/').Replace('\', '/')
      $name = $base + $rel
      if (-not $zip.GetEntry($name)) { Show-Warn ("omni.ja 里没有 " + $name + "，跳过") ; continue }
      $txt = [System.IO.File]::ReadAllText($f.FullName)
      $cur = Get-ZipText $zip $name
      if ($cur.Text -ne $txt) { Set-ZipText $zip $name $txt $false; Show-Ok ("整份替换 " + $rel); $script:Changed++ }
      else { Show-Info ("已是新版：" + $rel) }
    }
  }
  $app = Join-Path $dir "append"
  if (Test-Path $app) {
    foreach ($f in @(Get-ChildItem $app -Recurse -File -Filter *.ftl)) {
      $rel  = $f.FullName.Substring($app.Length).TrimStart('\', '/').Replace('\', '/')
      $name = $base + $rel
      if (-not $zip.GetEntry($name)) { Show-Warn ("omni.ja 里没有 " + $name + "，跳过") ; continue }
      $cur  = Get-ZipText $zip $name
      $add  = @()
      $skip = 0
      foreach ($b in (Split-FtlBlocks ([System.IO.File]::ReadAllText($f.FullName)))) {
        $id = ($b -split "=", 2)[0].Trim()
        if ($cur.Text -match ('(?m)^' + [regex]::Escape($id) + '\s*=')) { $skip++; continue }
        $add += $b.TrimEnd()
      }
      if ($add.Count -eq 0) { Show-Info ($rel + " 无需补齐"); continue }
      $txt = $cur.Text.TrimEnd() + "`n`n" + ($add -join "`n`n") + "`n"
      Set-ZipText $zip $name $txt $cur.Bom
      $msg = "补齐 " + $rel + "：" + $add.Count + " 条"
      if ($skip -gt 0) { $msg += "（已有 " + $skip + " 条，跳过）" }
      Show-Ok $msg
      $script:Changed++
    }
  }
}

# 覆盖度报告：en-US 有哪些键 zh-CN 还没有（= 界面上会回退英文的地方），只报数不刷屏
function Show-Coverage($zip) {
  $bad = @()
  foreach ($e in @($zip.Entries | Where-Object { $_.FullName -match '^localization/en-US/browser/waterfox/[^/]+\.ftl$' })) {
    $f    = [System.IO.Path]::GetFileName($e.FullName)
    $en   = Get-ZipText $zip $e.FullName
    $zhE  = $zip.GetEntry("localization/zh-CN/browser/waterfox/" + $f)
    if (-not $zhE) { $bad += ($f + " 缺 " + ([regex]::Matches($en.Text, '(?m)^[A-Za-z][\w\-]*\s*=')).Count + " 条（无 zh-CN 文件）"); continue }
    $zh   = Get-ZipText $zip ("localization/zh-CN/browser/waterfox/" + $f)
    $miss = 0
    foreach ($m in [regex]::Matches($en.Text, '(?m)^([A-Za-z][\w\-]*)\s*=')) {
      if ($zh.Text -notmatch ('(?m)^' + [regex]::Escape($m.Groups[1].Value) + '\s*=')) { $miss++ }
    }
    if ($miss -gt 0) { $bad += ($f + " 还缺 " + $miss + " 条") }
  }
  if ($bad.Count -eq 0) { Show-Ok "zh-CN 已覆盖 waterfox 面板的全部文案键" }
  else { Show-Info ("zh-CN 仍会回退英文：" + ($bad -join "；")) }
}

$imgMap = @{
  "chrome/browser/content/branding/about-logo.png"          = "png\256.png"
  "chrome/browser/content/branding/about-logo@2x.png"       = "png\256.png"
  "chrome/browser/content/branding/about-logo.svg"          = "lianyue.svg"
  "chrome/browser/content/branding/about-logo-private.png"  = "png\256.png"
  "chrome/browser/content/branding/about-logo-private@2x.png" = "png\256.png"
  "chrome/browser/content/branding/about.png"               = "png\256.png"
  "chrome/browser/content/branding/about-wordmark.svg"      = "lianyue.svg"
  "chrome/browser/content/branding/firefox-wordmark.svg"    = "lianyue-wordmark.svg"
  "chrome/browser/content/branding/background.svg"          = "lianyue-background.svg"
  "chrome/browser/content/branding/icon16.png"              = "png\16.png"
  "chrome/browser/content/branding/icon32.png"              = "png\32.png"
  "chrome/browser/content/branding/icon48.png"              = "png\48.png"
  "chrome/browser/content/branding/icon64.png"              = "png\64.png"
  "chrome/browser/content/branding/icon128.png"             = "png\128.png"
}

Write-Host ""
Write-Host ("== B 方案：browser\omni.ja  (" + [math]::Round((Get-Item $browserJa).Length/1MB,1) + " MB)") -ForegroundColor Cyan

Backup-Ja $browserJa
$before = (Get-Item $browserJa).Length
$zip = [System.IO.Compression.ZipFile]::Open($browserJa, "Update")
try {
  # (1)(2) 批量文案替换（先做，避免误伤后面整份重写的内容）
  Invoke-BulkBrand $zip "zh-CN" $rulesZh '^(localization/zh-CN/|chrome/zh-CN/)' -TidyZh
  Invoke-BulkBrand $zip "en-US" $rulesEn '^(localization/en-US/|chrome/en-US/)'

  # (3) brand.ftl 整份重写
  foreach ($n in @("localization/en-US/branding/brand.ftl", "localization/zh-CN/branding/brand.ftl")) {
    if ($zip.GetEntry($n)) {
      $cur = Get-ZipText $zip $n
      if ($cur.Text -ne $brandFtl) { Set-ZipText $zip $n $brandFtl $false; $script:Changed++ }
    } else { Show-Warn "缺少 $n" }
  }
  Show-Ok "brand.ftl 已重写（en-US / zh-CN）"

  # (4) brand.properties 全语言整份重写
  $bpCount = 0
  foreach ($e in @($zip.Entries | Where-Object { $_.FullName -match '^chrome/[^/]+/locale/branding/brand\.properties$' })) {
    $cur = Get-ZipText $zip $e.FullName
    if ($cur.Text -ne $brandProps) { Set-ZipText $zip $e.FullName $brandProps $false; $bpCount++ }
  }
  Show-Ok ("brand.properties 已重写：" + $bpCount + " 个语言")

  # (5) 图片
  $imgDone = 0
  foreach ($k in $imgMap.Keys) {
    $src = Join-Path $icoDir $imgMap[$k]
    if (-not (Test-Path $src)) { Show-Warn ("缺少素材 " + $src); continue }
    if (-not $zip.GetEntry($k)) { Show-Warn ("omni.ja 里没有 " + $k); continue }
    Set-ZipBytes $zip $k ([System.IO.File]::ReadAllBytes($src))
    $imgDone++
  }
  Show-Ok ("图片已替换：" + $imgDone + " 个")

  # (6) 默认收藏夹：Waterfox 块 -> 莲阅块
  $bmName = "chrome/browser/content/browser/default-bookmarks.html"
  $bm = Get-ZipText $zip $bmName
  if ($null -eq $bm) { Show-Warn "缺少 $bmName" }
  elseif ($bm.Text -match "莲阅") { Show-Info "默认收藏夹已是莲阅，跳过" }
  elseif ($bm.Text -match '(?s)<dt><h3>Waterfox</h3></dt>\s*<dl><p>.*?</dl><p>') {
    $new = [regex]::Replace($bm.Text, '(?s)[ \t]*<dt><h3>Waterfox</h3></dt>\s*<dl><p>.*?</dl><p>', $bookmarksZh.TrimEnd([char[]]"`r`n"))
    Set-ZipText $zip $bmName $new $bm.Bom
    Show-Ok "默认收藏夹已换成莲阅"
    $script:Changed++
  } else { Show-Warn "default-bookmarks.html 结构变了，没找到 Waterfox 收藏夹块" }

  # (7) onboarding.html 的 alt 文案
  $obName = "chrome/browser/content/browser/waterfox/onboarding/onboarding.html"
  $ob = Get-ZipText $zip $obName
  if ($null -eq $ob) { Show-Warn "缺少 $obName" }
  elseif ($ob.Text -match 'alt="Waterfox"') {
    Set-ZipText $zip $obName ($ob.Text.Replace('alt="Waterfox"', ('alt="' + $Full + '"'))) $ob.Bom
    Show-Ok "onboarding.html 图片替代文本已改"
    $script:Changed++
  } else { Show-Info "onboarding.html 无需改动" }

  if (-not $SkipFeatures) {
    # (8) 新标签页自动归组：默认打开
    $feat = "defaults/preferences/03-features.js"
    $fe = Get-ZipText $zip $feat
    if ($null -eq $fe) { Show-Warn "找不到 $feat，跳过自动归组" }
    elseif ($fe.Text -match 'pref\("browser\.tabs\.autoGroupNewTabs",\s*false\);') {
      $t = $fe.Text -replace 'pref\("browser\.tabs\.autoGroupNewTabs",\s*false\);', 'pref("browser.tabs.autoGroupNewTabs", true);'
      Set-ZipText $zip $feat $t $fe.Bom
      Show-Ok "已开启 autoGroupNewTabs（新标签自动归组）"
      $script:Changed++
    }
    elseif ($fe.Text -match 'pref\("browser\.tabs\.autoGroupNewTabs",\s*true\);') { Show-Info "autoGroupNewTabs 已是开启状态" }
    else { Show-Warn "03-features.js 里没找到 autoGroupNewTabs 默认值，上游可能改名" }
  }

  # (9) zh-CN 文案补齐（整份替换 + 追加缺失键），并复查覆盖度
  Invoke-ZhOverrides $zip (Join-Path $root "assets\i18n\zh-CN")
  Show-Coverage $zip
} finally {
  $zip.Dispose()
}
$after = (Get-Item $browserJa).Length
Show-Info ("browser\omni.ja " + [math]::Round($before/1MB,1) + " MB -> " + [math]::Round($after/1MB,1) + " MB")

# ---------- 2. 根 omni.ja（toolkit，只处理 zh-CN 可见文案） ----------

if (Test-Path $rootJa) {
  Write-Host ""
  Write-Host ("== B 方案：根 omni.ja  (" + [math]::Round((Get-Item $rootJa).Length/1MB,1) + " MB)") -ForegroundColor Cyan
  Backup-Ja $rootJa
  $rb = (Get-Item $rootJa).Length
  $zip2 = [System.IO.Compression.ZipFile]::Open($rootJa, "Update")
  try {
    Invoke-BulkBrand $zip2 "toolkit zh-CN" $rulesZh '^(localization/zh-CN/|chrome/zh-CN/)' -TidyZh
  } finally {
    $zip2.Dispose()
  }
  Show-Info ("根 omni.ja " + [math]::Round($rb/1MB,1) + " MB -> " + [math]::Round((Get-Item $rootJa).Length/1MB,1) + " MB")
}

# ---------- 3. 复查：还剩多少 Waterfox / 水狐 ----------

Write-Host ""
Write-Host "== 复查（zh-CN / en-US 可见文案里残留的品牌字样）" -ForegroundColor Cyan
$zip3 = [System.IO.Compression.ZipFile]::OpenRead($browserJa)
$left = 0
foreach ($e in $zip3.Entries) {
  $n = $e.FullName
  if ($n -notmatch '^(localization/(zh-CN|en-US)/|chrome/(zh-CN|en-US)/)') { continue }
  if ($n -notmatch '\.(ftl|properties|html|xhtml|dtd)$') { continue }
  if ($e.Length -eq 0) { continue }
  $sr = New-Object System.IO.StreamReader($e.Open())
  $t = $sr.ReadToEnd(); $sr.Close()
  $c = ([regex]::Matches($t, "Waterfox")).Count
  $h = ([regex]::Matches($t, "水狐")).Count
  if ($c + $h -gt 0) {
    Write-Host ("    " + $n + "  Waterfox=" + $c + " 水狐=" + $h) -ForegroundColor DarkYellow
    $left += $c + $h
  }
}
$zip3.Dispose()
if ($left -eq 0) { Show-Ok "已无残留（除品牌归属声明外）" }
else { Show-Info ("残留 " + $left + " 处（上面已列出，多为商标归属声明，属正常）") }

Write-Host ""
Write-Host ("完成：共改动 " + $script:Changed + " 个条目，警告 " + $script:Warned + " 条") -ForegroundColor Green
