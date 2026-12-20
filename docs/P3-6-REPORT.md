# P3-6 报告：把内核里所有 Firefox 品牌图形换成莲阅

> 目标：装出来的东西，**界面上不该再看见一次狐狸**。
> 前置：P3-1~P3-3（设置页 / 外观层 / 竖标签）已完成，内核 = 官方 Firefox ESR 153.9.0。

## 1. 先盘点，再动手

换内核之后，「品牌资源」散在三个完全不同的地方，光改 `branding/` 是不够的：

| 落点 | 数量 | 典型条目 | 换法 |
| --- | --- | --- | --- |
| `browser/omni.ja` → `branding/` | 14 | `about-logo.png`、`about.png`、`icon16~128`、`document.ico`、两个 wordmark | 位图按尺寸重生成 / 直接替换 |
| `omni.ja` 里名字带 `firefox`/`fox` 的图形 + 手工点名 | 39 + 4 | 标签条上的 Firefox View 图标、侧栏图标、账户头像、newtab 首页 Logo、`fox-with-*` 引导插画、devtools 的 aboutdebugging 图标 | 保留原画布重绘 SVG / PNG |
| 磁盘（包目录） | 7 + 1 | `browser/VisualElements/*.png`、两个 `*.VisualElementsManifest.xml` 的背景色、`browser/confused_fox.pdf` | PIL 生成 / 改 XML |
| PE 资源 | 11 个 exe | `firefox.exe`、`private_browsing.exe`、`plugin-container.exe`、`updater.exe` … | `rcedit --set-icon` |

一个字一张截图是查不干净的，所以用脚本枚举：`--check` 现在是 **78 项全量对拍**（14 + 39 + 4 + 3 + 7 + 11）。

## 2. 三种替换手法

### 2.1 位图：按目标尺寸重生成，不拉伸

主图只有一张 `assets/icon/preview-512.png`（512×512 RGBA）。`about.png` 是 300×236 这种非正方形，直接 resize 会把莲花压扁，所以：

```
正方形 → 直接 LANCZOS resize
非正方形 → 等比缩到 min(w,h)，居中贴到透明画布
```

磁贴是 **300×300 / 142×142**（不是文件名里的 150/70 —— 那是逻辑尺寸，文件本身是 200% 图），第一次按 150/70 写会得到糊图。

### 2.2 矢量：保留原画布，只把莲花画进去

`fox-with-devices.svg` 这类插画都有固定 `viewBox`，被 CSS/HTML 按原尺寸摆着。如果直接换成我们 512×512 的 `lianyue.svg`，布局会被改掉。做法是：

```xml
<svg width="W" height="H" viewBox="x y W H">
  <g transform="translate(tx ty) scale(min(W,H)/512)"> 莲阅莲花 </g>
</svg>
```

三个细节：

- **小尺寸去底**：`min(W,H) ≤ 32` 时去掉莲花背后的深色圆角方块（`#101418`），否则 16px 的 UI 图标在深色侧栏上糊成一团黑块。
- **id 加前缀**：莲花 SVG 里有 `petal`/`petalOuter` 两个渐变 id，同一页面里多张图会撞 id，一律改成 `ly_<条目名>_petal`。
- **数字格式**：几何量按 6 位小数写（`%.6f` 去尾 0）。用 `%g` 会把 `71.982414` 截成 `71.9824`，`--check` 的尺寸对拍立刻报 FAIL —— 这是真踩到的坑。

### 2.3 exe：改 PE 资源

`rcedit.exe --set-icon <exe> <ico>`，11 个 exe 全部改（`lianyue.exe` 跳过，启动器自己带图标）。`--check` 用 `pefile` 列 `RT_GROUP_ICON` / `RT_ICON` 数量确认资源真的写进去了。注意这会作废 `firefox.exe.sig` 之类的签名文件，我们本来也不验签。

## 3. 清单怎么维护

扫描规则（`patch-brand.py`）：

```python
FOX_NAME  = (firefox|fox)           # 名字命中就算
FOX_SKIP  = (wordmark|wallpaper)    # 例外：字标另有莲阅字标，壁纸是风景底图
EXTRA_IMAGES = ("…/splash-logo.svg",)  # 手工点名：about:home 的启动 Logo（名字里没有 fox）
```

`EXTRA_IMAGES` 是因为踩过：`splash-logo.svg`（就是 about:home 那个橘子色圆标）名字里没有 fox，第一版规则漏了它，运行时对拍才发现「12 项里有一项是原图但 PASS」——对拍只比「运行时 == jar」，不比对错，所以必须让**清单本身**覆盖到，再用内容标记（`莲阅`）兜底。

## 4. 验证

### 4.1 静态：`patch-brand.py --check` → 78/78

```
== branding 目录 ==            14 PASS
== 狐狸图形（browser jar）==    39 PASS
== 狐狸图形（root jar）==        4 PASS
== 品牌文案 ==                  3 PASS
== 磁贴 / PDF / manifest ==     7 PASS
== exe 图标 ==                 11 PASS
```

### 4.2 运行时：`chrome://` 真的吐我们的字节

只写进 jar 不等于内核在用。用 Marionette 在 chrome 上下文 `fetch()` 每个资源，算「长度 + 滚动校验和」和 jar 条目对拍：

```
启动: sidebar=260px 标签数=3
[PASS] chrome://branding/content/icon16.png                       466 字节
[PASS] chrome://branding/content/about-logo.png                  8528 字节
[PASS] chrome://branding/content/firefox-wordmark.svg            1217 字节
[PASS] chrome://browser/skin/firefox-view.svg                    2183 字节
[PASS] chrome://browser/skin/sidebar/firefox.svg                 2205 字节
[PASS] chrome://activity-stream/content/.../splash-logo.svg      2409 字节   ← 原 10861
[PASS] chrome://browser/content/asrouter/assets/fox-with-devices.svg 2362 字节
……12/12，结论：0 项不一致
```

同时证明品牌文案在运行时生效（`Services.strings` 读 `chrome://branding/locale/brand.properties`）：

```json
{"brandShorterName": "莲阅", "brandShortName": "莲阅", "brandFullName": "莲阅浏览器",
 "windowTitle": "莲阅浏览器", "appName": "Firefox", "vendor": "Mozilla"}
```

### 4.3 PDF 插画：pdf.js 能正常打开

`browser/confused_fox.pdf`（PDF 阅读器的「出错了」插图，1280×832）用 PIL 重画成白底 + 居中莲花，再把 `MediaBox` 保持 1280×832。实测：

```json
{"ok": true, "pages": 1, "errorVisible": false}
```

### 4.4 截图里的「橙色像素」判据

我没法用眼睛看图，所以改用可量化的判据：Firefox 标志的主色（`#ff7139` / `#ffbd4f` / `#ff9500` / `#ff4f5e`，RGB 距离 22 以内）在页面里成片出现，就说明还有狐狸。抓完每个标签页的截图后逐像素统计：

```
moz-extension://…/new   tab01.png  橙色=0     ← 新标签页
about:preferences       tab02.png  橙色=0
about:addons            tab04.png  橙色=0
about:about             tab05.png  橙色=0
```

这个判据是这轮最有用的一步：第一版跑出来 `about:preferences` 有 **4369 个橙色采样点**，包围盒 160×127 —— 顺着坐标反查元素（`elementsFromPoint` + 影子 DOM），发现是设置页「把莲阅设为默认浏览器」卡片里的**狐狸吉祥物 Kit**（`kit-happy.svg` / `kit-concerned.svg` / `kit-in-circle.svg`，Mozilla 给这只狐狸起的名字就叫 Kit）。它的文件名里没有 `fox`、也没有 `firefox`，纯靠名字扫永远扫不到。加进 `EXTRA_IMAGES` 之后同一判据归零。

### 4.5 回归：换图没弄坏别的

同一个脚本里顺带量了侧栏宽度（260px）和标签数（3）—— 说明两个 omni.ja 被整包重写之后浏览器照常启动、竖标签还是展开的。`check-upgrade.py --mode esr`：`PASS 21 / WARN 6 / FAIL 1`，唯一 FAIL 是 `lianyue.exe` 缺失（这一版测试包没跑 launcher 步骤，与换图无关）。

## 5. 踩到的坑

1. **`chrome://browser/content/activity-stream/...` 不存在**。包名是独立的：`chrome.manifest` 里 `content activity-stream browser/content/activity-stream/` → URL 是 `chrome://activity-stream/content/...`。asrouter 反而在 browser 包根下：`chrome://browser/content/asrouter/...`。第一版三个 URL 全 404。
2. **同步 XHR 不能要 arraybuffer**。`xhr.open(..., false)` + `responseType="arraybuffer"` 在 chrome 文档里直接抛错，全 12 项都是 `-1 字节`。改成 `fetch()` + `return (async () => {...})()`（Marionette 认 Promise）。
3. **PIL 生成的 PDF 带 `CreationDate`**。`--check` 对 PDF 做逐字节比对，每次生成时间不同 → 永远 FAIL。把 `D:YYYYMMDDHHmmSSZ` **等长**替换成固定值（不改长度就不会破坏交叉引用偏移）。
4. **`apply_jar` 写的是「现在」的时间戳**。`zipfile.writestr(name, data)` 默认用当前时间，于是同样的输入两次产出两个不同的 jar，谈「幂等」和「可复现构建」都是假的。改成 `iter_infos()` 取原始 `date_time` 照搬，新条目用固定值 `(2024,1,1)`：
   ```
   run1  browser=feceb8ab6623fd5b  root=24a923cd50159f6f
   run2  browser=feceb8ab6623fd5b  root=24a923cd50159f6f
   ```
5. **脚本会把自己屏蔽掉**。第一版 `brand_plan()` 靠「内容里没有『莲阅』」判断是否已替换 —— 换完之后重跑，全部被跳过，于是改了生成逻辑也修不回来。改成以 `<jar>.orig`（上游原始件）为几何依据重新生成，跑几次结果都一样。
6. **`fox-tail.svg` 名字带 fox，但那是我们自己的图**（P2 就把隐私页底纹换成莲瓣水印了，文件名沿用上游）。内容标记 `莲阅` 让扫描跳过它，否则一张 1398×840 的底纹会被塞进一朵莲花。
7. **`%g` 截断**（见 2.2），`71.982414 → 71.9824`，尺寸对拍 FAIL。
8. **VisualElements 是 200% 图**：`VisualElements_150.png` 实际 300×300，`_70` 是 142×142。
9. **狐狸不一定叫 fox**：设置页里的吉祥物叫 `kit-*`（Kit 是 Mozilla 给狐狸起的名字），名字扫描完全扫不到，是「橙色像素 + `elementsFromPoint`」反查出来的。所以清单不能只靠命名规则，`EXTRA_IMAGES` 要留手工点名位。
## 6. 有意不动的

| 东西 | 为什么 |
| --- | --- |
| Mozilla 服务 logo（`fxa-logo`、`vpn`、`relay`、`monitor`、`send`、`passkey`、`mozilla-logo`） | 那是 Mozilla 的服务标志，不是 Firefox 浏览器图标；换成莲花等于冒充这些服务 |
| 营销插画（`mr-gratitude.svg`、`device-migration.svg`、`person-typing.svg`、`firefox-wallpaper-*`） | 画面主体是人/风景，不是狐狸；换图反而变怪 |
| `chrome/toolkit/skin/classic/mozapps/extensions/line.svg` | 16×16 径向渐变，看着像小号 logo，但没确认用在哪，先不动（等 about:addons 实测） |
| `defaultFavicon.svg`、`profiles/assets/*_default-favicon.svg` | 查过了，是地球图标（圆圈 + 经线），不是狐狸 |
| `Services.appinfo.name / vendor`（运行时仍是 `Firefox` / `Mozilla`） | 编进 `xul.dll` 的编译期常量，不重编译改不了；界面上的名字走 `brand.ftl` / `application.ini`，已经是莲阅 |

## 7. 复现

```bat
python lianyue\scripts\patch-brand.py --package lianyue\.cache\p3\build1
python lianyue\scripts\patch-brand.py --package lianyue\.cache\p3\build1 --check
python lianyue\.cache\p3-brand-runtime.py    :: 运行时 12 项对拍
python lianyue\.cache\p3-brand-pdf.py        :: PDF 插画冒烟
python lianyue\.cache\p3-brand-shots2.py     :: 每个标签页截图 + 橙色像素统计
python lianyue\.cache\p3-brand-idem.py       :: 连跑两次 apply，字节必须一致
python lianyue\scripts\check-upgrade.py --package lianyue\.cache\p3\build1 --mode esr
```
流水线已经接上：`rebuild-portable.py` 的 `STEPS` 新增 `icons`（在 `omni` 之后、`policy` 之前），`check-upgrade.py` 新增 `check_brand_assets()`（内部调 `patch-brand.py --check`，有 FAIL 就直接判打包失败）。

## 8. 下一步

- P3-4：树状嵌套标签（自研数据层，复用 `#vertical-tabs`）。
- P3-5：外观开关 60–80 项。
- 文案清扫（P3-7？）：`localization/*/browser/*.ftl` 里还有大量 "Firefox" 字面量（Firefox View、Firefox Relay、Firefox Labs 等），属于文案层，和这轮的图形层分开做。
