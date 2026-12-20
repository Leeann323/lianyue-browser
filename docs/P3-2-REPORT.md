# P3-2 外观基础层 —— 实现报告

日期：2026-12-19 ｜ 内核：Firefox ESR 153.9.0 ｜ 产品版本：1.1beta

---

## 1. 先解决的前提问题：`@media (-moz-bool-pref)` 在这个 ESR 上不可用

原本最省事的方案是「一个开关一个布尔 pref，CSS 里用 `@media (-moz-bool-pref: "…")` 直接读」，
零 JS、动态生效。实测**不成立**（`.cache/p3-boolpref*.py`）：

| 测试 | 结果 |
| --- | --- |
| `#nav-bar { --p3-plain: on }`（普通规则，写在同一个文件末尾） | 生效 → 用户样式表确实加载了 |
| `@media (-moz-bool-pref: "lianyue.ui.probe") { … }`（pref 设为 true） | **不生效** |
| `win.matchMedia('(-moz-bool-pref: "toolkit.legacyUserProfileCustomizations.stylesheets")').matches` | `false`（但 `getBoolPref` 是 `true`） |
| 改成不存在的 pref / 换成 default 分支刚写入的 pref | 一律 `false` |
| 查询本身 | 语法合法（`media` 字符串原样返回），只是永不匹配 |

结论：这一版的 `-moz-bool-pref` 在浏览器窗口（chrome 文档）里被禁用/失效，
所以 lianyue.cfg 里原有的那句注释「这个版本不支持 @media (-moz-bool-pref)」是对的。
**外观开关因此改成 "pref → 根元素 class → CSS" 三段式**，顺带得到「改完立刻生效、不用重启」。

---

## 2. 架构：一份登记表，三处消费

```
chrome/lianyue/ui-registry.json          ← 唯一来源（14 条 / 4 组，字段：id/pref/default/class/label/hint）
        │
        ├─ 打包时复制到 profile/chrome/lianyue/
        │
        ├─ lianyue.cfg（AutoConfig）
        │     启动读 JSON → pref(pref名, default) 登记默认值
        │     把状态写成 <html class="ly-xxx">
        │     观察 lianyue.ui.* → 立即重刷所有窗口
        │
        ├─ chrome/lianyue/appearance.css（由 userChrome.css 顶部 @import 引入）
        │     每条规则的选择器都是 :root.<class> …
        │
        └─ 设置页（omni 里的 preferences-patch.js）
              读同一份 JSON → 按组渲染复选框 + 筛选框
```

新增一个开关 = **改两处**（JSON 加一条、appearance.css 加一条规则），
AutoConfig 与设置页都不用动。

### 2.1 AutoConfig 侧（lianyue.cfg 末尾新增块）

- `lyUiLoadRegistry()`：**用 XPCOM 流读文件**（不用 `IOUtils.sys.mjs`，那个模块在
  about:preferences 里 `importESModule` 会 "Failed to load resource://gre/modules/IOUtils.sys.mjs"），
  逐条 `pref(name, default)` 登记默认值（只写 default 分支，用户值不被覆盖）。
- `lyUiPaintWindow()`：按 pref 值 `classList.add/remove`，只处理 `navigator:browser` 窗口。
- `lyUiPrefs.addObserver("lianyue.ui.", …)` → `lyUiPaintAll()`；`domwindowopened` + `sessionstore-windows-restored` 也补刷。
- 自检：`lianyue.debug.ui.items` 记录读到几条，排障时一眼看出 JSON 有没有加载。

### 2.2 样式侧

- `chrome/userChrome.css` 顶部（必须放在所有规则之前）：`@import url("lianyue/appearance.css");`
- `chrome/lianyue/appearance.css`：14 条 `:root.ly-xxx` 规则。
- 打包：`step_profile` 现在会整目录复制 `chrome/lianyue/`（原来只复制两个 css 文件）。

### 2.3 设置页侧

`omni-esr/chrome/lianyue/content/preferences-patch.js` 重写：

- 面板分成「布局与色彩」（强调色 / 竖向标签页 / 侧栏自动隐藏 / 纳入标题栏 / 界面密度 / 书签工具栏）
  和 4 个外观分组（工具栏 / 标签页 / 侧栏 / 皮肤细节）。
- 顶部一个筛选框，按标题+说明过滤（为 P3-5 的 60–80 项准备）。
- 每条开关就是一个复选框，直接写布尔 pref；写完后 AutoConfig 观察者立刻刷 class，
  当前窗口当场变样。

---

## 3. 这一批实现了什么（14 项）

| 组 | 开关 | pref | class |
| --- | --- | --- | --- |
| 工具栏 | 工具栏纯平 | `lianyue.ui.toolbar.flat` | `ly-toolbar-flat` |
| | 地址栏加高 | `lianyue.ui.urlbar.tall` | `ly-urlbar-tall` |
| | 隐藏后退 / 前进 | `lianyue.ui.toolbar.hideBack` | `ly-hide-back` |
| | 图标弱化 | `lianyue.ui.toolbar.dimIcons` | `ly-dim-icons` |
| | 地址栏居中 | `lianyue.ui.urlbar.center` | `ly-urlbar-center` |
| 标签页 | 标签页直角 | `lianyue.ui.tabs.square` | `ly-tabs-square` |
| | 紧凑标签 | `lianyue.ui.tabs.compact` | `ly-tabs-compact` |
| | 隐藏关闭按钮 | `lianyue.ui.tabs.noClose` | `ly-tabs-no-close` |
| | 选中标签用强调色 | `lianyue.ui.tabs.accent` | `ly-tabs-accent` |
| | 隐藏「+」新建标签 | `lianyue.ui.tabs.hideNew` | `ly-hide-newtab` |
| 侧栏 | 侧栏加宽 | `lianyue.ui.sidebar.wide` | `ly-sidebar-wide` |
| 皮肤细节 | 面板直角 | `lianyue.ui.skin.squarePanels` | `ly-square-panels` |
| | 细滚动条 | `lianyue.ui.skin.thinScroll` | `ly-thin-scroll` |
| | 去掉投影 | `lianyue.ui.skin.noShadow` | `ly-no-shadow` |

全部默认关闭 —— 出厂观感不变，用户自己挑。

---

## 4. 验证证据（Marionette chrome 上下文）

### 4.1 逐项对拍：14 / 14 通过（`.cache/p3-appearance2.py`）

每项都是「关 → 开 → 关」，量一个可量化信号：

```
OK toolbar.flat        #navigator-toolbox border-bottom  1px solid → 0px none → 1px solid
OK urlbar.tall         #urlbar 高                        32px → 34px → 32px
OK toolbar.hideBack    #back-button display               flex → none → flex
OK toolbar.dimIcons    图标 opacity                       1 → 0.68 → 1
OK urlbar.center       #urlbar-container 宽               848px → 538px → 848px
OK tabs.square         选中标签圆角                       8px → 0px → 8px
OK tabs.compact        标签高                             41px → 34px → 41px
OK tabs.noClose        .tab-close-button display          block → none → block
OK tabs.accent         选中标签底色                       #ffffff → rgb(236,239,241) → #ffffff
OK tabs.hideNew        #tabs-newtab-button display        flex → none → flex
OK sidebar.wide        #sidebar-container 宽              50px → 300px → 50px
OK skin.squarePanels   --panel-border-radius              8px → 0px → 8px
OK skin.thinScroll     :root scrollbar-width              auto → thin → auto
OK skin.noShadow       .urlbar-background box-shadow      rgba(16,24,40,.04) 0 1px 2px → none
通过 14 / 14
```

### 4.2 设置页集成（`.cache/p3-settings6.py`）

```
visible      true        paneHeight 1750
groupHeads   布局与色彩 / 工具栏 / 标签页 / 侧栏 / 皮肤细节
checkboxes   17（3 个布局开关 + 14 个外观开关，全是复选框）
筛选「直角」 → 标签页直角 / 面板直角（只剩这两行）
点「标签页直角」→ pref=true，窗口根元素出现 .ly-tabs-square，选中标签圆角 0px
再点一次      → pref=false，class 消失
```

### 4.3 静态一致性检查（`scripts/check-upgrade.py` 新增 check_appearance）

```
[PASS] 外观  14 个开关 / 4 组，登记表 / CSS / AutoConfig 三处对齐
```

检查内容：每条 class 在 appearance.css 里有 `:root.<class>` 规则、pref 都以 `lianyue.ui.` 开头
且不重复、`default` 都是布尔、userChrome.css 有 @import、lianyue.cfg 有开关层。
以后扩到 60–80 项时，漏写 CSS 会在打包检查里报 FAIL，而不是让用户点了没反应。

---

## 5. 踩到的坑（这一阶段新增）

1. **`@media (-moz-bool-pref)` 永不匹配**（见 §1）—— 决定性的，直接改了架构。
2. **lianyue.cfg 语法错误会让整个 AutoConfig 静默失效**。我一开始把
   `addObserver({…}, "topic", false)` 的右括号写错，结果是：`pref()` 全不生效、
   强调色不注入、开关层不加载，但**浏览器照常启动**，只有翻 Error Console 才看到
   `SyntaxError: missing : after property id`。现在习惯先用 `node --check` 过一遍
   （复制成 .js）：`copy lianyue.cfg %TEMP%\lycheck.js & node --check %TEMP%\lycheck.js`。
3. **这一版的模块前缀变了**：about:preferences 里 `importESModule("resource://gre/modules/IOUtils.sys.mjs")`
   直接失败（lianyue.cfg 里 `Services.sys.mjs` 同样），Privileged 文档里 `Services` 是全局，文件读写走 XPCOM 流最稳。
4. **侧栏结构不是 `/sidebar-main`**：ESR 153 是
   `#sidebar-container`（box.chrome-block）> `<sidebar-main>`（自定义元素，**没有 id**）
   > `#vertical-tabs` > `#tabbrowser-tabs`。图标条按钮在 `sidebar-main` 的 **shadow root** 里
   （`div.buttons-wrapper` / `button-group.tools-and-extensions`，没有 part），
   所以「隐藏侧栏图标条」这个开关没法用纯 CSS 做，本阶段撤掉，留到 P3-5 用注入 shadow 样式实现。
5. **面板圆角/投影在 shadow 里**：`panel > shadowRoot > slot[part="content"]`。
   圆角吃根元素令牌 `--panel-border-radius`（8px），投影得写 `panel::part(content)`。
   另外地址栏底色这一版是 **class** `.urlbar-background`，`#urlbar-background` 这个 id 已经不存在了
   （userChrome.css 里旧选择器属于死代码，两套都有所以没坏）。
6. **竖向标签的选中底色原来是「一直强调色」**，导致「选中标签用强调色」开关看起来没反应。
   已把默认改成白底细边（`userChrome.css`），开关打开才换成 `--ly-accent-soft` + 强调色描边。
7. **「关闭按钮悬停才出现」在竖向模式是原生行为**，做出来测不出差异，改成
   「隐藏关闭按钮」（`display:none`），两种模式下都有可见效果。

---

## 6. 复现 / 验证命令

```bat
:: 1. 重新打包（只跑受影响的步骤）
python lianyue\scripts\rebuild-portable.py --source lianyue\.cache\esr\src\core ^
  --out lianyue\.cache\p3\build1 --version 1.1beta --only profile,policy --force

:: 2. 把改过的 preferences-patch.js 重新塞进 omni.ja
python lianyue\scripts\patch-omni.py --package lianyue\.cache\p3\build1

:: 3. 逐项对拍 14 个开关（起浏览器 + Marionette chrome 上下文）
python lianyue\.cache\p3-appearance2.py

:: 4. 设置页集成
python lianyue\.cache\p3-settings6.py

:: 5. 静态一致性
python lianyue\scripts\check-upgrade.py --package lianyue\.cache\p3\build1
```

---

## 7. 下一步

- **P3-3 竖标签**：把 AutoConfig 里的 `lyExpandSidebar` 从「Waterfox 时代的 SidebarController._state」
  改成 `sidebar-main` 组件的真实 API（当前实测首次启动回落成 50px 图标条，`sidebar.backupState` 没被采纳）。
- **P3-4 树状嵌套标签**：自研数据层（标签父子关系存 prefs/session），渲染层复用 `#vertical-tabs`。
- **P3-5 扩到 60–80 项**：按现在的节奏，每项 = JSON 一条 + CSS 一条；顺便实现 shadow-DOM 类开关
  （侧栏图标条、工具栏内部分件）的注入通道。
