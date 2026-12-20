# Apply the 莲阅 settings-page overrides to an existing browser\omni.ja (+ root omni.ja).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\apply-omni-overrides.ps1 `
#     -Jar "D:\...\browser\omni.ja" -RootJar "D:\...\omni.ja"
#
# Overrides live in overrides\omni\ and are keyed by jar entry path.
# Re-running is safe: entries are replaced, and the CSS rule is only appended once.

param(
  [Parameter(Mandatory = $true)][string]$Jar,
  [string]$RootJar = "",
  # 只处理这些源文件（逗号分隔，空=全部）。换内核时用来避开布局已变、不能整份覆盖的原生文件。
  [string]$Include = "",
  # 目标条目在上游 jar 里不存在时跳过而不是新建（换内核默认建议打开）。
  [switch]$SkipMissing,
  # 跳过对 preferences.css 的三段追加（换内核第一跑时用）。
  [switch]$SkipCssAppends
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$srcDir = Join-Path $root "overrides\omni"

$map = [ordered]@{
  # 只留「ESR 153 上确实存在」的条目。waterfox/settings/*.mjs 与
  # waterfox/appearance.ftl 已随内核算换删掉：ESR 无这些路径，设置页由
  # chrome://lianyue/content/preferences-patch.js 接管（patch-omni.py 负责写包）。
  "about-firefox.mjs"                 = "chrome/browser/content/browser/preferences/config/about-firefox.mjs"
  "preferences.js"                    = "chrome/browser/content/browser/preferences/preferences.js"
  "preferences.xhtml"                 = "chrome/browser/content/browser/preferences/preferences.xhtml"
  "zh-CN-preferences.ftl"             = "localization/zh-CN/browser/preferences/preferences.ftl"
  "en-US-preferences.ftl"             = "localization/en-US/browser/preferences/preferences.ftl"
  "preferences-config-appearance.mjs" = "chrome/browser/content/browser/preferences/config/appearance.mjs"
  "aboutPrivateBrowsing.css"          = "chrome/browser/skin/classic/browser/privatebrowsing/aboutPrivateBrowsing.css"
  "pbm-logo.svg"                      = "chrome/browser/skin/classic/browser/privatebrowsing/pbm-logo.svg"
  "priv-favicon.svg"                  = "chrome/browser/skin/classic/browser/privatebrowsing/favicon.svg"
  "fox-tail.svg"                      = "chrome/browser/skin/classic/browser/privatebrowsing/fox-tail.svg"
}

$rootMap = [ordered]@{
  # 语言表只留中文/英文，否则「网站语言」下拉仍会列出上百种语言
  "language.properties" = "res/language.properties"
  # 隐私浏览指示图标改为莲青色
  "indicator-private-browsing.svg" = "chrome/toolkit/skin/classic/global/icons/indicator-private-browsing.svg"
}

# 「打不开」的页面插画：换成莲阅的莲花，去掉内核自带的狐狸形象。
#
# 历史：Waterfox 时代这批图在 browser omni.ja 的 lepton/error-*.svg（含 welcome-back、
# blue-berror）。ESR 153 起 browser omni.ja 已没有 lepton/ 目录，错误页改走
# net-error-illustrations.mjs + root omni.ja 里的
#   chrome/toolkit/skin/classic/global/illustrations/{security-error,
#   no-connection,error-malformed-url,kit-happy,kit-concerned,kit-in-circle}.svg
# 其中前三张由下面的 $errorRootMap 覆盖，kit-* 由 scripts/patch-brand.py 换成莲花，
# 所以这张表留空（保留变量名：check-upgrade.py 靠它定位覆盖表，删表会退化成正则扫描）。
# 旧图 ly-err-*.svg / ly-welcome-back.svg 仍留在 overrides\omni\ 里，给 Waterfox 内核备用。
$errorMap = [ordered]@{
}

$errorRootMap = [ordered]@{
  "ly-security-error.svg"  = "chrome/toolkit/skin/classic/global/illustrations/security-error.svg"
  "ly-no-connection.svg"   = "chrome/toolkit/skin/classic/global/illustrations/no-connection.svg"
  "ly-toolkit-err-url.svg" = "chrome/toolkit/skin/classic/global/illustrations/error-malformed-url.svg"
}

function Test-Selected([string]$name) {
  if (-not $Include) { return $true }
  return ($Include -split ',' | ForEach-Object { $_.Trim() }) -contains $name
}

function Test-EntryExists([string]$jarPath, [string]$entryName) {
  $zip = [System.IO.Compression.ZipFile]::Open($jarPath, "Read")
  try { return ($null -ne $zip.GetEntry($entryName)) } finally { $zip.Dispose() }
}

function Write-Override([string]$jarPath, [string]$name, [string]$entryName) {
  if (-not (Test-Selected $name)) { return }
  if ($SkipMissing -and -not (Test-EntryExists $jarPath $entryName)) {
    Write-Output ("skip (no such entry) {0} <- {1}" -f $entryName, $name)
    return
  }
  $src = Join-Path $srcDir $name
  if (-not (Test-Path $src)) { throw "missing override file: $src" }
  $bytes = [System.IO.File]::ReadAllBytes($src)
  Set-ZipEntry $jarPath $entryName $bytes
  Write-Output ("patched {0} <- {1} ({2} bytes)" -f $entryName, $name, $bytes.Length)
}

function Set-ZipEntry($jarPath, $entryName, [byte[]]$bytes) {
  $zip = [System.IO.Compression.ZipFile]::Open($jarPath, "Update")
  try {
    $e = $zip.GetEntry($entryName)
    if ($e) { $e.Delete() }
    $ne = $zip.CreateEntry($entryName, [System.IO.Compression.CompressionLevel]::Optimal)
    $s = $ne.Open()
    $s.Write($bytes, 0, $bytes.Length)
    $s.Flush()
    $s.Close()
  } finally {
    if ($zip) { $null = $zip.Dispose() }
  }
}

function Get-ZipText($jarPath, $entryName) {
  $zip = [System.IO.Compression.ZipFile]::Open($jarPath, "Read")
  try {
    $e = $zip.GetEntry($entryName)
    if (-not $e) { return $null }
    $sr = New-Object System.IO.StreamReader($e.Open(), [System.Text.Encoding]::UTF8)
    $t = $sr.ReadToEnd()
    $sr.Close()
    return $t
  } finally { $zip.Dispose() }
}

foreach ($name in $map.Keys) { Write-Override $Jar $name $map[$name] }

if ($RootJar) {
  foreach ($name in $rootMap.Keys) { Write-Override $RootJar $name $rootMap[$name] }
}

# 错误页插画（莲花）：browser/omni.ja + root omni.ja
foreach ($name in $errorMap.Keys) { Write-Override $Jar $name $errorMap[$name] }
if ($RootJar) {
  foreach ($name in $errorRootMap.Keys) { Write-Override $RootJar $name $errorRootMap[$name] }
}

if (-not $SkipCssAppends) {
# Hide the whole "Updates" group on about:preferences#about without deregistering it
# (deregistering makes SettingGroupManager.get("updates") throw and blanks the page).
$cssEntry = "chrome/browser/skin/classic/browser/preferences/preferences.css"
$rule = "`n/* LianYue: hide the application update group on the About pane. */`nsetting-group[groupid=""updates""] { display: none !important; }`n"
$css = Get-ZipText $Jar $cssEntry
if ($css -eq $null) { throw "missing entry: $cssEntry" }
if ($css -notmatch 'setting-group\[groupid="updates"\]') {
  $newCss = $css + $rule
  Set-ZipEntry $Jar $cssEntry ([System.Text.Encoding]::UTF8.GetBytes($newCss))
  Write-Output ("appended updates-hiding rule to {0} ({1} -> {2} chars)" -f $cssEntry, $css.Length, $newCss.Length)
} else {
  Write-Output "updates-hiding rule already present"
}

# Accent palettes for the settings page. This sheet is authored CSS (a user sheet
# does not reach about:preferences), so the three palettes live here. -moz-bool-pref
# is evaluated at style time, so switching the accent needs no restart.
$accentRule = @"

/* LianYue: accent palettes picked in Appearance > color scheme.
   jade = default, lotus / ink are switched by boolean prefs. */
:root {
  --lianyue-accent: #2f8f86;
  --lianyue-accent-hover: #277c74;
  --lianyue-accent-active: #226a63;
  --lianyue-accent-soft: #e2f1ef;
}
@media (-moz-bool-pref: "lianyue.accent.lotus") {
  :root {
    --lianyue-accent: #b9668a;
    --lianyue-accent-hover: #a85676;
    --lianyue-accent-active: #964a68;
    --lianyue-accent-soft: #f7e7ee;
  }
}
@media (-moz-bool-pref: "lianyue.accent.ink") {
  :root {
    --lianyue-accent: #414f5c;
    --lianyue-accent-hover: #36424e;
    --lianyue-accent-active: #2c3640;
    --lianyue-accent-soft: #eceff1;
  }
}
:root {
  --color-accent-primary: var(--lianyue-accent) !important;
  --color-accent-primary-hover: var(--lianyue-accent-hover) !important;
  --color-accent-primary-active: var(--lianyue-accent-active) !important;
  --button-background-color-primary: var(--lianyue-accent) !important;
  --button-background-color-primary-hover: var(--lianyue-accent-hover) !important;
  --button-background-color-primary-active: var(--lianyue-accent-active) !important;
  --focus-outline-color: var(--lianyue-accent) !important;
  --link-color: var(--lianyue-accent) !important;
  --link-color-hover: var(--lianyue-accent-hover) !important;
  --tab-selected-outline-color: var(--lianyue-accent) !important;
}
"@
$css = Get-ZipText $Jar $cssEntry
if ($css -notmatch '--lianyue-accent') {
  Set-ZipEntry $Jar $cssEntry ([System.Text.Encoding]::UTF8.GetBytes($css + $accentRule))
  Write-Output "appended accent palette rules to preferences.css"
} else {
  Write-Output "accent palette rules already present"
}

# LianYue: cards on the Privacy / About panes, and hide the default search engine
# switcher from the Search pane (switcher now lives on the homepage and Privacy pane).
$lyCardsRule = @"

/* LianYue: default search engine switching moved to homepage + Privacy pane. */
setting-group[groupid="defaultEngine"] { display: none !important; }

/* LianYue: read-only cards (search engine switcher + privacy status). */
.lianyue-card {
  margin: 16px 0 8px;
  padding: 16px 18px;
  background: var(--background-color-box, #ffffff);
  border: 1px solid var(--border-color, #cfd4da);
  border-radius: 8px;
  color: var(--text-color, #15141a);
}
.lianyue-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.lianyue-card-title {
  margin: 0;
  font-size: 1.12em;
  font-weight: 600;
}
.lianyue-card-note {
  color: var(--text-color-deemphasized, #5b5b66);
  font-size: 0.9em;
}
.lianyue-rows {
  display: grid;
  gap: 2px;
}
.lianyue-row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 6px 0;
  border-top: 1px solid var(--border-color-subtle, rgba(0, 0, 0, 0.08));
}
.lianyue-row:first-child { border-top: 0; }
.lianyue-key { color: var(--text-color-deemphasized, #4b4b57); }
.lianyue-val { font-weight: 500; text-align: end; }
.lianyue-engines {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.lianyue-engine-btn {
  font: inherit;
  font-size: 0.95em;
  padding: 5px 14px;
  border-radius: 999px;
  border: 1px solid var(--border-color, #93a2b0);
  background: var(--background-color-box, #ffffff);
  color: var(--text-color, #1f2937);
  cursor: pointer;
}
.lianyue-engine-btn:hover {
  border-color: #2f8f86;
  color: #2f8f86;
}
.lianyue-engine-btn.active {
  background: #2f8f86;
  border-color: #2f8f86;
  color: #ffffff;
  font-weight: 600;
}
.lianyue-engine-btn:disabled { opacity: 0.6; cursor: default; }
"@
$css = Get-ZipText $Jar $cssEntry
if ($css -notmatch '\.lianyue-card') {
  Set-ZipEntry $Jar $cssEntry ([System.Text.Encoding]::UTF8.GetBytes($css + $lyCardsRule))
  Write-Output "appended LianYue card/search CSS to preferences.css"
} else {
  Write-Output "LianYue card/search CSS already present"
}

Write-Output "done. delete <profile>\startupCache afterwards so the new modules are picked up."
}
