# P3-4 报告：竖标签树状嵌套（子标签缩进 + 折叠）

> 目标：从某个标签打开的新标签，自动缩进成它的**子标签**，父标签可以一键折叠整棵子树。
> 前提：P3-3 的竖标签已经稳定（`sidebar.visibility=always-show` + 启动兜底），标签 DOM 是
> `#sidebar-container > sidebar-main > #vertical-tabs > #tabbrowser-tabs > .tabbrowser-tab`。

## 1. 先确认内核到底给了什么（免得又照搬 Waterfox 的私有字段）

| 猜想 | 实测结果 | 结论 |
| --- | --- | --- |
| `tab.openerTabId` 能拿到「谁开的它」 | XUL `<tab>` 上**没有**这个属性；`gBrowser.addTab(..., {openerTabId})` 传了也是 null | `openerTabId` 是**扩展层**（`browser.tabs`）的概念，chrome 层拿不到 |
| `tab.linkedBrowser.openerBrowser` | 用 `addTab(..., {openerBrowser})` 建标签后仍为 null | 内核只拿它算插入位置，不落盘 |
| `aria-level` 能直接当缩进用 | 每个标签都带 `aria-level="1"`，但它只服务无障碍（标签分组/分屏时置 2），CSS 里没有任何按它缩进的规则 | 不能白拿，得自己算层级 |
| `margin-inline-start` 改竖标签缩进 | 生效：`x` 从 0 → 16 / 32，宽度同步缩到 244 / 228 | 用它做缩进 |
| `display:none` 折叠整行 | 生效：该行 rect 变 0×0，标签数不变 | 用它做折叠（不动 `tab.hidden`，不碰会话存储） |
| `<tab>` 里能不能塞自己的元素 | 能：`<tab>` 是 `position:relative` 的 flex 容器，append 一个绝对定位 `<image>` 就贴在行首，内核重绘不会清掉它 | 折叠三角这样做 |

所以内核**没有**可复用的树模型，只能自研数据层 + 自己挂属性，渲染仍然交给内核（我们只加 margin / display / 一个三角）。

## 2. 实现：三层，互不越界

### 2.1 数据层（`chrome://lianyue/content/tabs-tree.js`）

- **谁开的它**：记 `lastActive`（`TabSelect` 更新）。`TabOpen` 触发时**新标签还没被选中**（实测），所以此刻的 `lastActive` 就是开它的那个标签 → 设为父。这条规则天然覆盖「中键点链接 / Ctrl+点击 / 右键在新标签打开」，不需要内核配合。
- 父子关系放在脚本自己的 `Map<tab, tab>` 里，并在 `setParent()` 里防环（不能把祖先挂成自己的子）。
- 父标签关闭时，剩下的孩子挂到**爷爷**名下（不会整棵子树散架）；可选 `lianyue.tabs.tree.closeChildren=true` 时连孩子一起关（默认关，不擅自替用户关页面）。
- **重启复原**：把「每层几级」写成数组存进 `lianyue.tree.saved`（`{"version":1,"count":N,"levels":[1,2,2,1]}`）。启动时**只有 count 完全对得上**才按下标复原 —— 对不上就直接放弃（宁可退回扁平，也不把父子关系挂错）。

### 2.2 渲染层（`chrome/lianyue/tabs-tree.css`）

脚本只写三个属性，样式全在 CSS：

| 属性 | 含义 | 规则 |
| --- | --- | --- |
| `ly-level="2..6"` | 缩进层数 | `margin-inline-start: 14/28/42/56/70px`（整行含选中底色一起缩） |
| `ly-has-children="1"` | 有子标签 | `padding-inline-start: 16px` 给三角让位 |
| `ly-expanded="false"` | 已折叠 | 三角 `rotate(-90deg)` |
| `ly-tree-hidden="1"` | 祖先被折叠 | `display: none`（不占位、不影响标签计数） |

折叠三角是一个 `<image src="chrome://global/skin/icons/arrow-down-12.svg">`，`fill: currentColor` 跟着主题色，点击走 `#vertical-tabs` 上的**事件委托**（`capture` + `stopPropagation`），所以点三角不会顺手切标签。

### 2.3 交互层

- 右键菜单新增三项（`#tabContextMenu` 末尾）：**折叠 / 展开子标签**、**缩进为上一个标签的子标签**、**提升一级**；`popupshowing` 时按当前标签状态隐藏不适用项（没孩子就没「折叠」，没父就没「提升」）。
- 开关：`lianyue.tabs.tree`（默认开）、`lianyue.tabs.tree.closeChildren`（默认关），设置页「莲阅 → 布局与色彩」里两行复选框，改完立刻生效（`Services.prefs.addObserver` → `layout()`；关掉时把属性/三角全清）。

## 3. 实测数据

### 3.1 层级、缩进、三角位置（>`tab` 里的坐标，px）

```
标签      ly-level  行 x   行宽   三角 x   网站图标 x
父标签       1        0     260      2        33
子标签       2       14     246     16        47
孙标签       3       28     232     30        61
曾孙         4       42     218     —        59
```

三角（2..14）与网站图标（33）不重叠；缩进后三角自动跟着层级往右移。

### 3.2 折叠 / 展开

```
折叠前：4 个标签可见
点父标签三角 → ly-expanded=false，3 个后代全部 rect 0×0，可见标签 = 1
再点一次   → ly-expanded=true，可见标签 = 4
```

### 3.3 关掉中间层

```
1→2→3→4 四级链，关掉第 2 级：
  第 3 级挂到第 1 级下（level 2），第 4 级仍是它的子（level 3）——子树不断裂
```

### 3.4 重启复原（直接驱动 `restore()`，避免测试里 `-url` 参数覆盖会话恢复）

```
平级 4 个标签            → ["1","2","2","2"]
写入 levels [1,2,3,3]    → restore() = true → ["1","2","3","3"]，三角出现在前两个
写入 count=9（对不上）    → restore() = false → 界面维持 ["1","2","3","3"] 不乱动
开关设 false             → 属性全 null、三角全消失
开关设 true              → 层级按父子关系回来 ["1","2","3","3"]
右键菜单                  → ly-tree-sep / collapse / indent / outdent 四项都在
indent / outdent 手工调整 → ["1","2","3","4"] → ["1","2","3","3"]
```

### 3.5 设置页

```
about:preferences#lianyue
  命中两行：树状嵌套标签（checked=true）/ 关父标签时连子标签一起关（false）
  点一下  → lianyue.tabs.tree = False
  再点一下 → lianyue.tabs.tree = True
复选框总数 19（原有 17 + 新增 2）
```

## 4. 踩到的坑

1. **`openerTabId` 是个陷阱**：文档/示例里到处是它，但那属于扩展 API（`browser.tabs`），XUL 的 `<tab>` 上没有。照着写会得到一堆 `null`，然后误判「内核不记 opener」——其实 kernal 只在内部算插入位置。改用「TabOpen 时的 lastActive」，实测 `TabOpen` 早于选中切换，所以拿到的正是发起者。
2. **`<script>` 注入必须用 XHTML 命名空间**：`browser.xhtml` 是 XUL 文档，`document.createElement("script")` 造出来的是 XUL `script` 元素，不会执行；得 `createElementNS("http://www.w3.org/1999/xhtml", "script")`。
3. **不能改 `tab.hidden` 做折叠**：那会动到内核的标签计数、会话存储和「最近关闭」语义；用 `display:none` 的类只影响绘制。
4. **折叠三角不能塞进 `.tab-stack`**：那里是内核重绘的地盘（图标/标题/关闭按钮），塞进去容易被覆盖；append 到 `<tab>` 自己身上 + 绝对定位最安全。
5. **重启复原不能猜**：一开始想「按下标强行套」，但标签数量一变就全错位，父子关系乱挂比不平铺更糟。现在只有 `count` 完全一致才套，否则退回扁平。
6. **AutoConfig 只做注入，不写逻辑**：`lianyue.cfg` 语法错一次整个 cfg 静默失效（P3-2 踩过），所以树逻辑全部放在 `tabs-tree.js` 里，cfg 只留 15 行 observer。

> 截图留档：`.cache/shots/p3-tree.png`（整窗口 2560×1600，造了一棵 1→2→2、第二个子标签已折叠的树）。

## 5. 已知限制

- **拖拽不带走子树**：手动拖动父标签到别处，子标签留在原地（层级关系还在，但视觉顺序会断）。TST 会联动移动，我们这版不抢用户的手。
- **重启复原依赖标签数量一致**：用户中途关过标签、或新开过标签，保存的 levels 就对不上 → 这次退回扁平（下次再生成新的）。要更稳需要拿到「会话里的稳定标签 id」，这一版 ESR 没暴露。
- **水平标签栏模式**：属性照挂，但样式只写了竖向（`#vertical-tabs` / `[orient="vertical"]`）。
- **粘贴/批量开标签**（一次开几十个）：全部挂在「当前标签」下，可能形成很宽的树；折叠一下就好。

## 6. 复现

```bat
python lianyue\scripts\patch-omni.py --package lianyue\.cache\p3\build1      :: 把 tabs-tree.js 打进 root omni.ja
python lianyue\.cache\p3-tree-sync.py                                        :: 同步 cfg + profile 样式
python lianyue\.cache\p3-tree-test1.py     :: 层级 / 缩进 / 折叠 / 关中间层
python lianyue\.cache\p3-tree-test2b.py    :: 重启复原 / 开关 / 右键菜单 / 手工缩进
python lianyue\.cache\p3-tree-settings.py  :: 设置页两行 + 点击写 pref
python lianyue\scripts\check-upgrade.py --package lianyue\.cache\p3\build1 --mode esr
```

打包链路：`scripts/patch-omni.py` 的 root 覆盖表新增 `chrome/lianyue/content/tabs-tree.js`；
`step_profile` 整目录复制 `chrome/lianyue/`（含 `tabs-tree.css`）；
`check-upgrade.py` 新增 `check_tabs_tree()` —— AutoConfig 注入 / 脚本关键钩子 / CSS 关键规则 / jar 里有没有这个条目，任一处漏了直接 FAIL。

## 7. 下一步

- P3-5：外观开关扩到 60–80 项（含 shadow DOM 注入通道，用来做「隐藏侧栏图标条」这类开关）。
- P3-4b（可选）：拖拽联动、按域名自动归组（把同一站点的标签自动收进一棵树）、关闭父标签时记住折叠状态。
