# 打发行 zip：完整便携包（含 profile 出厂态），排除运行期数据
param(
  [string]$App = '',
  [string]$Zip = ''
)
$ErrorActionPreference = 'Stop'
# 不传参数就自动取 D:\English_Road 下最新的 LianYue-*-win64 目录
if ($App -eq '') {
  $App = (Get-ChildItem 'D:\English_Road' -Directory -Filter 'LianYue-*-win64' |
          Sort-Object Name -Descending | Select-Object -First 1).FullName
}
if ($Zip -eq '') {
  $Zip = Join-Path (Split-Path -Parent $App) ((Split-Path -Leaf $App) + '.zip')
}
$sevenZip = 'D:\English_Road\projects\goose-workspace\lianyue\.cache\7zbin\Files\7-Zip\7z.exe'
$log = 'D:\English_Road\projects\goose-workspace\lianyue\.cache\rezip.log'
if (-not (Test-Path $App)) { Write-Output ('NO APP: ' + $App); exit 1 }
$excl = @(
  'profile\cache2\*','profile\startupCache\*','profile\shader-cache\*',
  'profile\storage\*','profile\safebrowsing\*','profile\security_state\*',
  'profile\datareporting\*','profile\sessionstore-backups\*','profile\bookmarkbackups\*',
  'profile\thumbnails\*','profile\waterfox-blocker\*','profile\extension-store\*',
  'profile\extension-store-menus\*','profile\gmp-gmpopenh264\*',
  'profile\crashes\*','profile\minidumps\*','profile\saved-telemetry-pings\*',
  'profile\places.sqlite*','profile\favicons.sqlite*','profile\cookies.sqlite*',
  'profile\permissions.sqlite*','profile\content-prefs.sqlite*','profile\webappsstore.sqlite*',
  'profile\key4.db','profile\logins.db','profile\logins.json','profile\cert9.db',
  'profile\bounce-tracking-protection.sqlite*','profile\sessionstore.jsonlz4',
  'profile\recovery.jsonlz4','profile\recovery.baklz4','profile\lock','profile\.parentlock','profile\parent.lock',
  'profile\sessionCheckpoints.json','profile\taskbartabs\*','profile\70b9c007.sqlite*',
  'profile\compatibility.ini','profile\formhistory.sqlite*','profile\protections.sqlite*',
  'profile\storage.sqlite*','profile\storage-sync-v2.sqlite*',
  'profile\*.sqlite-wal','profile\*.sqlite-shm',
  'profile\activity-stream.*','profile\addons.json','profile\addonStartup.json.lz4',
  'profile\AlternateServices.bin','profile\broadcast-listeners.json',
  'profile\extension-settings.json','profile\extension-preferences.json',
  'profile\SiteSecurityServiceState.bin','profile\times.json','profile\jumpListCache\*',
  'profile\settings\*','profile\.startup-incomplete',
  'update.log','update-skipped.txt','_updates\*','_update_tmp\*','_update_backup\*','*.old'
)
$xArgs = foreach ($x in $excl) { '-xr!' + $x }
if (Test-Path $Zip) { Remove-Item $Zip -Force }
Push-Location $App
try { & $sevenZip a -tzip -mx=5 $Zip '*' @xArgs > $log 2>&1 } finally { Pop-Location }
$code = $LASTEXITCODE
Add-Content -Path $log -Value ('7z exit ' + $code)
if (-not (Test-Path $Zip)) { Write-Output 'NO ZIP'; exit 1 }
$len = (Get-Item $Zip).Length
$sha = (Get-FileHash -Path $Zip -Algorithm SHA256).Hash
Write-Output ('zip = ' + $Zip)
Write-Output ('bytes = ' + $len + ' (' + [math]::Round($len / 1MB, 2) + ' MB)')
Write-Output ('sha256 = ' + $sha)
$t = & $sevenZip t $Zip 2>&1
Add-Content -Path $log -Value ($t -join "`n")
Write-Output ($t | Select-String -Pattern 'Everything is Ok|Files:|Folders:' | ForEach-Object { $_.Line })
