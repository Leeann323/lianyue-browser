# 莲阅浏览器 —— branding/configure.sh
#
# 放在 Waterfox 源码树的 browser/branding/lianyue/ 下。
# 另外需要在 browser/confvars.sh 里加一行：
#   MOZ_BRANDING_DIRECTORY=browser/branding/lianyue
#
# 注意：MOZ_APP_NAME 决定 exe 名、安装目录名、profile 目录名，
#       改了它等于全新 profile，老用户数据不会自动迁移。

MOZ_APP_DISPLAYNAME="莲阅浏览器"
MOZ_APP_NAME=lianyue
MOZ_APP_VENDOR="LianYue"
MOZ_APP_VERSION=$MOZILLA_VERSION

# 应用 ID —— 必须是你自己的 GUID，不能沿用 Waterfox/Firefox 的
# 生成方式：PowerShell 里 [guid]::NewGuid()
MOZ_APP_ID={7d1f3c2a-8b45-4e9a-9c31-5f6a2d8e4b70}
MOZ_MACBUNDLE_ID=net.lianyue.browser

# 更新通道名：和 Mozilla/Waterfox 的通道完全隔离
MOZ_UPDATE_CHANNEL=lianyue
