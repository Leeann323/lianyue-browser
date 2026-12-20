# 莲阅浏览器 —— branding.nsi
# Windows 安装包里的显示名与描述（NSIS）
# Waterfox/Firefox 的 installer 会读这些变量

BrandFullName=莲阅浏览器
BrandShortName=莲阅
BrandName=莲阅浏览器
VendorShortName=LianYue

# 安装目录默认名（会拼在 Program Files 下）
; InstallDir 由 MOZ_APP_NAME 推导，这里只覆盖显示串

!define MOZ_APP_DISPLAYNAME "莲阅浏览器"
!define MOZ_APP_VERSION "${MOZILLA_VERSION}"

LicenseText "莲阅浏览器基于 Mozilla 公开源码构建，遵循 MPL 2.0。"
