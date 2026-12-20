# P3-5 报告：外观开关 14 → 65 项 · shadow DOM 注入通道

> 目标：把「莲阅设置 → 外观」从 14 个开关扩到 60–80 项，并且每一项都能被**机器验证**
> （不是「看着差不多」，而是「关态一个值、开态另一个值」）；顺手把只能靠 Shadow DOM 才改得到的
> 部件（侧栏底部图标条、菜单内部容器与滚动条）接进来。
> 结果：**65 项 / 6 组**，`scripts/verify-ui-items.py` 逐项对拍 **65/65 通过**；
> 注入通道在 174 个 shadow root 里全部落地（97 个「值得管」的 root 全都有样式）。

## 1. 先确认内核到底给了什么（否证表）

这一节的每一条都是动手前/动手时实测的，列出来是因为**其中两条推翻了之前的结论**。

| 猜想 | 实测结果 | 结论 |
| --- | --- | --- |
| `:host-context(.ly-xxx)` 能在 shadow 里接 `<html>` 的 class | **不匹配**（连 `:host-context([class*='ly-sidebar'])` 也不匹配）；同一份样式里 `:host{…}` 和裸选择器都正常 | 这条老结论是错的。改成「把 class 镜像到 host 上，用 `:host(.ly-xxx)` 接」 |
| 往 shadow root 里 append `<style>` 能生效 | 生效（`div.buttons-wrapper` 的 `display` 由 `flex` 变 `none`） | 注入通道可行 |
| 菜单内部滚动容器在 `menupopup` 的 shadow 里 | 不在。`menupopup` shadow 里是 `arrowscrollbox.menupopup-arrowscrollbox`，`scrollbox` 在**它自己的** shadow 里 | 注入要递归进嵌套 shadow（深度 ≤4） |
| 菜单圆角靠 `--panel-border-radius` | `.menupopup-arrowscrollbox` 的 `border-radius` 关态就是 **0px**，圆角其实画在 `panel::part(content)` 上 | 「菜单直角」这个开关是假的，删掉换成「菜单大字」 |
| 工具栏图标框 16px | 32px（`#back-button > .toolbarbutton-icon`，圆角 8px） | 「大号图标」想当然写反了，改成「小号图标 32→24」 |
| `:root.ly-xxx` 优先级够用 | 不够。白壳规则里有 `#vertical-tabs .tabbrowser-tab[selected] .tab-background`、`#urlbar:is([focused],[open]) > .urlbar-background`，而 `@import` 在 userChrome.css 顶部 → **同优先级时我们输** | 统一写 `:root#main-window.ly-xxx`，并把 `#vertical-tabs` / `#urlbar` 写进选择器 |
| 关态值是「默认值」，可以直接按直觉填 | 会被上一条开关的 class 污染（`urlbar.square` 开着时 `urlbar.round` 的关态是 0px 而不是 10px） | 对拍脚本每一步先把**所有**开关关掉 |
| 设置页复选框数会等于 65 | 是 65 + 5 个布局开关 = **70** | 对拍时按 70 认 |
| `#identity-box` 一直存在 | `about:blank` 上 `display:none`（`pageproxystate=invalid`），载入真实页面后才是 `flex` | 对拍脚本先开 3 个标签 + 载 data: 页 |

## 2. 实现：一条链，四段，各自只管一件事

```
ui-registry.json（唯一来源：65 条，每条带 probe）
        │
        ├─[1] lianyue.cfg 的 AutoConfig：读登记表 → 登记 pref 默认值 → 把状态写成 <html class="ly-xxx">
        │        （观察 lianyue.ui.*，改完立刻重刷，不用重启）
        │
        ├─[2] appearance.css（文档树）：:root#main-window.ly-xxx …
        │        由 userChrome.css 的 @import 引入，走普通级联
        │
        ├─[3] ui-inject.js（shadow 通道）：把 ui-shadow.css 整段写进匹配 host 的 shadow root 的
        │        <style data-ly-ui="1">，并把 scope=shadow 的那几个 class 从 <html> 镜像到 host
        │
        └─[4] 设置页 preferences-patch.js：同一个 JSON → 6 组 + 筛选框
```

### 2.1 登记表的 `probe`：每个开关自带「怎么算生效」

给 65 个开关各写一条可测信号，是这个阶段真正的工程部分。字段：

| 字段 | 说明 |
| --- | --- |
| `sel` | 文档树里的选择器；`host` 存在时表示去那个 host 的 shadow root 里找 |
| `host` | 仅 shadow 开关：`sidebar-main` / `menupopup#tabContextMenu` … |
| `prop` | `getComputedStyle(el).getPropertyValue(prop)`，也支持自定义属性（`--panel-border-radius`） |
| `off` / `on` | 关态 / 开态期望值里的子串；以 `!` 开头表示「必须不含」（如 `!Consolas`） |

判定 = `off 匹配` ∧ `on 匹配` ∧ `关态值 ≠ 开态值` ∧ `class 真的加上了`。
最后两条是关键：前两条防「值写错了」，后两条防「规则空转」——比如「菜单直角」那种关态本来就是 0px 的假开关，会被立刻打回。

### 2.2 shadow 通道（`ui-inject.js` + `ui-shadow.css`）

- **注入哪些 host**：`sidebar-main, menupopup, panel, arrowscrollbox, popupnotification, menubar, toolbar, searchbox, moz-urlbar, .urlbarView`（部件级容器，几十个，不是几百个）。递归进嵌套 shadow（`menupopup → arrowscrollbox`），深度上限 4。
- **什么时候注入**：窗口 `browser-delayed-startup-finished` 后（`lianyue.cfg` 第三个 observer，注入方式与 `tabs-tree.js` 完全一致：XUL 文档里必须 `createElementNS(XHTML, "script")`）；之后靠 `MutationObserver` + `popupshowing/popupshown` + 4 次延时重扫（300/900/2500/6000ms）补齐懒建的部件。
- **开关怎么进来**：`SHADOW_CLASSES`（6 个：5 个 shadow 开关 + `ly-tabs-compact`）从 `<html>` 镜像到 host 元素，`ui-shadow.css` 用 `:host(.ly-xxx)` 接；`<html>` 的 class 一变就只做镜像，不重注入。
- **一个细节**：「菜单不显示滚动条」要改的是 `scrollbox`，而标签条的 arrowscrollbox 里也有 `scrollbox`。所以注入时给「祖先里有 menupopup」的 arrowscrollbox 打 `ly-in-menu="1"`，规则写成 `:host(.ly-menu-no-scrollbar[ly-in-menu="1"])`。
- **自检接口**：`window.lyUiInject.count() / hosts() / classes() / managed() / mirrored() / rescan() / error`。

## 3. 65 项清单（含每项的信号）

> 全部默认关闭，出厂观感不变。互相矛盾的（标签直角 vs 小圆角、面板直角 vs 侧栏加宽）以 `appearance.css` 里靠后的那条为准，已在文件头注明。

**工具栏**（14 项 · 顶部工具区、地址栏与图标）

| 开关 | 类名 | 量什么（信号） | 关 → 开 |
| --- | --- | --- | --- |
| 工具栏纯平 | `ly-toolbar-flat` | `#navigator-toolbox` `border-bottom-style` | `solid` → `none` |
| 地址栏加高 | `ly-urlbar-tall` | `#urlbar` `min-height` | `32px` → `34px` |
| 隐藏后退 / 前进 | `ly-hide-back` | `#back-button` `display` | `flex` → `none` |
| 图标弱化 | `ly-dim-icons` | `#back-button > .toolbarbutton-icon` `opacity` | `1` → `0.68` |
| 地址栏居中 | `ly-urlbar-center` | `#urlbar-container` `max-width` | `none` → `780px` |
| 隐藏前进键 | `ly-hide-forward` | `#forward-button` `display` | `flex` → `none` |
| 隐藏标签列表键 | `ly-hide-alltabs` | `#alltabs-button` `display` | `flex` → `none` |
| 隐藏扩展键 | `ly-hide-extensions` | `#unified-extensions-button` `display` | `flex` → `none` |
| 隐藏书签工具栏 | `ly-hide-bookmarks` | `#PersonalToolbar` `display` | `flex` → `none` |
| 隐藏主菜单键 | `ly-hide-menu` | `#PanelUI-menu-button` `display` | `flex` → `none` |
| 工具区加内距 | `ly-dense-padding` | `#nav-bar` `padding-inline-start` | `0px` → `4px` |
| 小号工具栏图标 | `ly-small-icons` | `#back-button > .toolbarbutton-icon` `height` | `32px` → `24px` |
| 工具栏图标改色 | `ly-icon-color` | `#back-button > .toolbarbutton-icon` `fill` | `rgb(58, 69, 80)` → `rgb(176, 65, 58)` |
| 图标更圆 | `ly-rounded-icons` | `#back-button > .toolbarbutton-icon` `border-radius` | `8px` → `14px` |

**地址栏**（13 项 · 地址栏里的标识、动作键与文字）

| 开关 | 类名 | 量什么（信号） | 关 → 开 |
| --- | --- | --- | --- |
| 隐藏安全标识 | `ly-hide-identity` | `#identity-box` `display` | `flex` → `none` |
| 隐藏页面动作图标 | `ly-hide-actions` | `#page-action-buttons` `display` | `flex` → `none` |
| 地址栏直角 | `ly-urlbar-square` | `.urlbar-background` `border-radius` | `10px` → `0px` |
| 地址栏浅灰填充 | `ly-urlbar-filled` | `.urlbar-background` `background-color` | `rgb(255, 255, 255)` → `rgb(238, 241, 244)` |
| 地址栏等宽字 | `ly-urlbar-mono` | `#urlbar-input` `font-family` | `!Consolas` → `Consolas` |
| 地址栏小字 | `ly-urlbar-small` | `#urlbar-input` `font-size` | `13.8px` → `12px` |
| 地址栏粗边 | `ly-urlbar-thick` | `.urlbar-background` `border-top-width` | `1px` → `2px` |
| 地址栏字距放宽 | `ly-urlbar-spacing` | `#urlbar-input` `letter-spacing` | `normal` → `0.3px` |
| 大号下拉结果 | `ly-urlbar-big-results` | `#urlbar-results` `font-size` | `13.8px` → `15px` |
| 地址栏更圆 | `ly-urlbar-round` | `.urlbar-background` `border-radius` | `10px` → `14px` |
| 地址栏无边框 | `ly-urlbar-borderless` | `.urlbar-background` `border-top-width` | `1px` → `0px` |
| 地址栏文字加粗 | `ly-urlbar-bold` | `#urlbar-input` `font-weight` | `400` → `500` |
| 地址栏压扁 | `ly-urlbar-compact` | `#urlbar` `min-height` | `32px` → `28px` |

**标签页**（15 项 · 横向标签栏与竖向标签条共用）

| 开关 | 类名 | 量什么（信号） | 关 → 开 |
| --- | --- | --- | --- |
| 标签页直角 | `ly-tabs-square` | `#vertical-tabs .tab-background` `border-radius` | `8px` → `0px` |
| 紧凑标签 | `ly-tabs-compact` | `#main-window` `--tab-min-height` | `max(` → `30px` |
| 隐藏关闭按钮 | `ly-tabs-no-close` | `.tab-close-button` `display` | `flex` → `none` |
| 选中标签用强调色 | `ly-tabs-accent` | `#vertical-tabs .tabbrowser-tab[selected] .tab-background` `background-color` | `rgb(255, 255, 255)` → `rgb(226, 241, 239)` |
| 隐藏「+」新建标签 | `ly-hide-newtab` | `#tabs-newtab-button` `display` | `flex` → `none` |
| 隐藏网站图标 | `ly-tabs-hide-favicon` | `.tab-icon-image` `display` | `block` → `none` |
| 标签标题居中 | `ly-tabs-center` | `.tab-label` `text-align` | `start` → `center` |
| 标签标题等宽字 | `ly-tabs-mono` | `.tab-label` `font-family` | `!Consolas` → `Consolas` |
| 选中标签加粗 | `ly-tabs-bold-selected` | `#vertical-tabs .tabbrowser-tab[selected] .tab-label` `font-weight` | `400` → `600` |
| 标签标题放大 | `ly-tabs-big-label` | `.tab-label` `font-size` | `12px` → `13px` |
| 标签贴顶 | `ly-tabs-flush` | `#vertical-tabs .tabbrowser-tab` `padding-top` | `3px` → `0px` |
| 标签行加高 | `ly-tabs-tall-rows` | `#vertical-tabs .tabbrowser-tab` `min-height` | `!46px` → `46px` |
| 子标签竖线 | `ly-tabs-indent-guide` | `#vertical-tabs .tabbrowser-tab[ly-level="2"]` `border-inline-start-width` | `0px` → `2px` |
| 标签小圆角 | `ly-tabs-soft-radius` | `#vertical-tabs .tab-background` `border-radius` | `8px` → `4px` |
| 未选中标签更淡 | `ly-tabs-dim-inactive` | `#vertical-tabs .tabbrowser-tab:not([selected]) .tab-label` `color` | `rgb(68, 80, 92)` → `rgb(122, 134, 146)` |

**侧栏**（8 项 · 竖向标签所在的左侧栏（含 shadow 内的部件））

| 开关 | 类名 | 量什么（信号） | 关 → 开 |
| --- | --- | --- | --- |
| 侧栏加宽 | `ly-sidebar-wide` | `#sidebar-container` `width` | `260px` → `300px` |
| 侧栏收窄 | `ly-sidebar-narrow` | `#sidebar-container` `width` | `260px` → `220px` |
| 隐藏侧栏底部图标条 | `ly-sidebar-hide-tools` | shadow: `sidebar-main` → `div.buttons-wrapper` `display` | `flex` → `none` |
| 标签行间距 | `ly-sidebar-row-gap` | `#vertical-tabs` `row-gap` | `normal` → `4px` |
| 侧栏顶部留白 | `ly-sidebar-top-pad` | `#vertical-tabs` `padding-top` | `0px` → `6px` |
| 标签右侧留白 | `ly-sidebar-tab-pad-end` | `#vertical-tabs .tabbrowser-tab` `padding-inline-end` | `0px` → `8px` |
| 侧栏纯白底 | `ly-sidebar-flat-bg` | `#vertical-tabs` `background-color` | `rgb(247, 248, 250)` → `rgb(255, 255, 255)` |
| 隐藏侧栏分隔线 | `ly-sidebar-hide-splitter` | shadow: `sidebar-main` → `#sidebar-tools-and-extensions-splitter` `display` | `block` → `none` |

**面板与菜单**（10 项 · 面板、菜单、滚动条等边角）

| 开关 | 类名 | 量什么（信号） | 关 → 开 |
| --- | --- | --- | --- |
| 面板直角 | `ly-square-panels` | `#main-window` `--panel-border-radius` | `8px` → `0px` |
| 细滚动条 | `ly-thin-scroll` | `#vertical-tabs` `scrollbar-width` | `auto` → `thin` |
| 去掉投影 | `ly-no-shadow` | `.urlbar-background` `box-shadow` | `rgba` → `none` |
| 新建标签键直角 | `ly-newtab-square` | `#tabs-newtab-button` `border-radius` | `8px` → `0px` |
| 菜单悬停改色 | `ly-menu-hover-teal` | `#appMenu-popup` `--menuitem-hover-background-color` | `#eef5f4` → `#e3eeec` |
| 关掉界面过渡 | `ly-no-anim` | `#nav-bar` `transition-duration` | `0.2s` → `0s` |
| 关闭按钮变圆 | `ly-round-close` | `.tab-close-button` `border-radius` | `5px` → `50%` |
| 菜单大字（shadow 内） | `ly-menu-big-font` | shadow: `menupopup#tabContextMenu` → `.menupopup-arrowscrollbox` `font-size` | `12px` → `13px` |
| 菜单不显示滚动条 | `ly-menu-no-scrollbar` | shadow: `menupopup#tabContextMenu` → `scrollbox` `scrollbar-width` | `auto` → `none` |
| 菜单上下贴边 | `ly-menu-tight` | shadow: `menupopup#tabContextMenu` → `.menupopup-arrowscrollbox` `padding-top` | `4px` → `0px` |

**界面细节**（5 项 · 字型、行高、标签的边边框框）

| 开关 | 类名 | 量什么（信号） | 关 → 开 |
| --- | --- | --- | --- |
| 界面用西文优先 | `ly-ui-font` | `#navigator-toolbox` `font-family` | `!Segoe UI` → `Segoe UI` |
| 标签行紧密 | `ly-tab-line` | `.tab-label` `line-height` | `20.4px` → `18px` |
| 标签不投影 | `ly-no-tab-shadow` | `#vertical-tabs .tab-background` `box-shadow` | `rgba` → `none` |
| 标签无边框 | `ly-flat-tab-border` | `#vertical-tabs .tab-background` `border-top-width` | `1px` → `0px` |
| 小号关闭按钮 | `ly-compact-close` | `.tab-close-button` `padding-top` | `6px` → `2px` |

## 4. 实测数据

### 4.1 逐项对拍（`scripts/verify-ui-items.py`）

```
== 注入通道 ==
  {"count": 174, "css": 2313, "err": null, "hosts": 10, "classes": 6}
  shadow root：{"withShadow": 97, "withStyle": 97}
  复位后 <html class>=''

== 逐项对拍：65/65 通过 ==
```
（`count` 是注入过的 shadow root 累计数，`withStyle/withShadow` 是「此刻还活着、且有我们样式」的比例 —— 97/97。）

### 4.2 设置页

`about:preferences#lianyue`：**70 个复选框**（65 个外观 + 竖向标签页 / 悬停展开 / 纳入标题栏 / 树状嵌套 / 关父连带子 5 个布局项）、
分组标题 `布局与色彩 / 工具栏 / 地址栏 / 标签页 / 侧栏 / 面板与菜单 / 界面细节`，筛选框一次过滤 65 行。

### 4.3 截图与像素判据

| 文件 | 内容 |
| --- | --- |
| `.cache/shots/p3-ui-default.png` | 出厂外观（3 个标签，含 1 个子标签） |
| `.cache/shots/p3-ui-toggled.png` | 打开 8 个开关后（工具栏纯平 / 地址栏浅灰填充 / 选中标签用强调色 / 隐藏网站图标 / 隐藏侧栏底部图标条 / 标签行间距 / 标签标题放大 / 新建键直角） |
| `.cache/shots/p3-ui-settings.png` | 设置页「莲阅」面板 |

不开眼力也能验：`.cache/p3-ui-diff.py` 把两张窗口截图逐像素比，按区域统计变化率 ——
工具栏 **39.0%**、地址栏 **56.6%**、侧栏标签行 **22.2%**、侧栏底部图标条 **4.2%**、**内容区 0.0%**。
「内容区 0%」这条很关键：说明改的都只是浏览器外壳，没有一丁点动到网页渲染。

### 4.4 打包一致性

`check-upgrade.py --package <包> --mode esr`：

```
【外观】
  [PASS] 65 个开关 / 6 组（文档树 60 + shadow 5），登记表 / CSS / AutoConfig / 注入器四处对齐
```
`check_appearance()` 现在按项核对：pref 前缀与重名、`default` 是否布尔、`probe` 是否齐（缺 `prop`/`on` 直接 FAIL）、
`scope=doc` 的必须在 `appearance.css` 里有 `:root#main-window.<class>`、`scope=shadow` 的必须在 `ui-shadow.css` 里有 `:host(.<class>)`
**且** 在 `ui-inject.js` 的 `SHADOW_CLASSES` 里，另外核对两个通道文件是否真的进了 root `omni.ja`。

## 5. 踩过的坑（都是「看着对、其实不对」）

1. **`:host-context()` 不匹配** —— 之前勘察得出的结论（「可以用 `:host-context(.ly-xxx)` 在 shadow 内响应 `<html>` class」）是错的。四种写法（`:host(...):host-context(...)` / 只用 `:host-context` / `[class*=…]` / 加 `:host{}` 一起）逐一试过，只有 `:host{}` 和裸选择器生效。改成 class 镜像后一次就通。
2. **`:root.ly-x` 压不住白壳规则** —— 首轮对拍 `urlbar.filled`（背景还是白的）、`misc.flat-tab-border`（边框还是 1px）就是这么丢的。根因是 `@import` 位置在 userChrome.css 顶部 + 对方选择器带 `#id`。统一叠 `:root#main-window` 并把 `#vertical-tabs` / `#urlbar` 写进去。
3. **关态被上一条污染** —— 对拍脚本第一版没有全量复位，于是 `urlbar.round` 看到的关态是 `0px`（`urlbar.square` 还开着）、`sidebar.narrow` 看到 `300px`（`sidebar.wide` 还开着）。改成「每条前先把 65 个 pref 全关」。
4. **基线靠猜会错** —— 图标框 32px 不是 16px；菜单容器圆角本来就是 0（圆角画在 `panel::part(content)` 上）；`#identity-box` 在 `about:blank` 上是 `display:none`。三条都被对拍当场打回。
5. **`#alltabs-button > .toolbarbutton-icon` 取不到** —— 那个按钮的图标不是直接子元素，`querySelector` 返回 MISSING。改用与「图标弱化」同一颗 `#back-button > .toolbarbutton-icon` 当探针。
6. **菜单里的 `scrollbox` 在两层 shadow 里** —— 只往 `menupopup` 的 shadow 注样式改不到它，必须递归到 `arrowscrollbox` 的 shadow；而且标签条也有 `scrollbox`，所以要 `ly-in-menu="1"` 区分。
7. **`#urlbar` 的 `outline-width` 改不动** —— 想做一个「去掉地址栏聚焦框」的开关，写 `outline-width: 0 !important` 后计算值仍是 `3px`（焦点环走的是另一套绘制）。这条删掉，换成「地址栏字距」（`letter-spacing` 可测）。
8. **AutoConfig 新增一段就可能静默全废** —— 加第三个 observer 后照例 `copy lianyue.cfg %TEMP%\lycheck.js & node --check`，语法错一次整个 cfg 会安静地不执行（前面阶段踩过）。
9. **脚本里顶层 `await`** —— Marionette 的 `WebDriver:ExecuteScript` 体不是 async 函数，必须包一层 `return (async () => {…})()`；这次两个脚本都踩了。

## 6. 限制与有意不做

- **`about:preferences` 里的开关仍是一列复选框**，没有做成卡片式开关（`moz-toggle`）——先用原生 `input[type=checkbox]` 保证在各类 ESR 皮肤下都能点，视觉统一留到后面皮肤阶段。
- **没有「一键主题」**（预置几套开关组合）——单开关已经 65 个，组合是产品问题不是技术问题，等皮肤层做完再定。
- **不动 `browser.uidensity` 这类内核 pref** —— 它们在「布局与色彩」组里单独存在，不进外观层，避免和 `appearance.css` 打架。
- **`ui-shadow.css` 不处理 `panel` 的 `::part(content)`** —— 那是文档树里就能打的（`panel::part(content)`），留在 `appearance.css`。
- **不做 shadow 里的 hover 态** —— `:host()` 里写 `:hover` 在 XUL 弹出面板上不稳定，宁可少几个特效。

## 7. 复现命令

```bat
:: 1) 登记表（65 项 + probe）重新生成
python -X utf8 .cache\gen-registry.py

:: 2) 同步进测试包（cfg + profile/chrome + root omni.ja 三处）
python -X utf8 .cache\p3-ui-sync.py

:: 3) 逐项对拍（65 项，会自己起浏览器、造 3 个标签、载 data: 页，最后全量复位）
python -X utf8 scripts\verify-ui-items.py --package .cache\p3\build1 --json .cache\p3-ui-verify-final.json

:: 4) 截图 + 像素判据
python -X utf8 .cache\p3-ui-shots.py
python -X utf8 .cache\p3-ui-diff.py

:: 5) 打包一致性
python -X utf8 scripts\check-upgrade.py --package .cache\p3\build1 --mode esr
```

前提：`profile/user.js` 里有 `user_pref("marionette.enabled", true); user_pref("marionette.port", 2829);`


> 2026-12-19 收尾：本报告里「11 处需要重定向」的 browser/omni.ja 条目已确认是 Waterfox/Lepton 时代的死路径，已从 `scripts/apply-omni-overrides.ps1` 剪掉；`check-upgrade.py` 的 omni 覆盖表也改读 `scripts/patch-omni.py`（流水线实际执行的表）。1.1beta 成品包现在是 PASS 28 / WARN 4 / FAIL 0，见 `docs/RELEASE-1.1beta.md`。

## 8. 下一步

- **P2 余项**：M3.1 通用 CSS 层、M4 正式 20 站 × 5 次对拍、`redirect=` 规则、清单季度更新 Runbook、随包 `LICENSE-ghostery-adblocker`。
- **P3-4b（可选）**：拖拽联动子树、按域名自动归组、记住折叠状态。
- **P3-7 文案清扫**：`localization/*/browser/*.ftl` 里还有大量 “Firefox” 字面量（Firefox View / Relay / Labs）。
- **P4/P5**：GitHub Actions 每月查 ESR 新 `.N` 只构草稿 + 8 项冒烟、发布 LianYue 1.1、回滚预案、用户文档。
