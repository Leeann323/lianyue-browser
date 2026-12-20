# P3-3 竖标签（侧栏）—— 实现报告

日期：2026-12-19 ｜ 内核：Firefox ESR 153.9.0 ｜ 产品版本：1.1beta

---

## 1. 问题

出厂的竖向标签页布局，第一次启动时侧栏只有 **50px 的一列图标**，标签标题看不到；
「侧栏自动隐藏」开关（旧的 `sidebar.autoHide`）也完全不起作用。

根因不是配置写错，而是 **AutoConfig 里那段展开逻辑用的是 Waterfox 时代的私有字段**：

```js
var c = win.SidebarController;
if (c && c._state) {
  if (c._state.launcherExpanded) { ... }      // ← ESR 153 已经没有这个字段的语义
  if (tries >= 3) { c._state.updateVisibility(true, true); }
}
```

`SidebarController._state` 在 ESR 153 里还存在，但 `launcherExpanded` 只是个可读可写的
props 值，不再是「侧栏开着没开着」的判据；而且这段代码跑在窗口 load 之后，太晚了。

---

## 2. 摸清这一版的真实模型（读了 omni 里的 `browser-sidebar.js` + `SidebarState.sys.mjs`）

| 概念 | 说明 |
| --- | --- |
| `sidebar.visibility` | **唯一意图开关**：`"always-show"`（常显）/ `"hide-sidebar"`（隐藏，悬停或按按钮唤出）/ `"expand-on-hover"`。工具栏按钮在 always-show 下切换的是 `launcherExpanded`，不是这个 pref。 |
| `launcherVisible` | 图标条本身显示不显示；`always-show` 时恒为 true。 |
| `launcherExpanded` | 图标条是「窄条」还是「260px 带标签面板」。**这就是我们要的展开**。 |
| `sidebar.main.tools` | 侧栏里钉住的工具（我们的是 `lianyue-ai@lianyue.local`）。 |
| `sidebar.backupState` | 没有会话可恢复时的初始状态 JSON。 |

关键的一段（`SidebarState.loadCurrentState`）：

```js
if (!this.command) { props.panelOpen = false; }
this.panelOpen = !!props.panelOpen;
if (this.command && this.panelOpen) { return this.#controller.showInitially(this.command); }
return this.#controller.hide();          // ← command 为空 → 最后一定走 hide()
```

我们的 backupState 里 `command` 是空串（竖向标签不是「面板型」侧栏），所以启动流程
最后必然调用 `hide()`，把 `launcherExpanded` 打回 false —— **这就是 50px 的直接原因**，
即使 `sidebar.visibility` 已经是 `always-show`。

另外两个实测出来的坑：

1. **窗口 load 之后写 `sidebar.visibility` 界面不会回刷**。此时 `SidebarController` 已经按旧值
   初始化完（实测：load 后写 pref，宽度仍是 50px）。只有 pref **变化事件**会让它重建界面。
2. **AutoConfig 跑的时候 policies 的默认值还没落进 pref 树**。在 AutoConfig 顶部读
   `sidebar.verticalTabs` 得到的是 `false`（policies 里明明是 true），拿它当门槛会让整段代码被跳过。

---

## 3. 修法（三段，都在 `lianyue.cfg` + 设置页）

### 3.1 AutoConfig 加载时纠正 pref（窗口还没开）

```js
if (!pref("lianyue.sidebar.ready")) {
  var vis = getStringPref("sidebar.visibility", "");
  if (vis !== "always-show") setStringPref("sidebar.visibility", "always-show");
  setBoolPref("lianyue.sidebar.ready", true);
  setStringPref("lianyue.debug.sidebar", (fixed ? "fixed:" : "keep:") + vis);
}
```

- 只在**第一次**纠正（`lianyue.sidebar.ready` 标记），之后完全尊重用户的开/合；
- 不以 `sidebar.verticalTabs` 作门槛（见 §2 坑 2）；
- `lianyue.debug.sidebar` 记录这次到底是 `fixed:hide-sidebar` 还是 `keep:always-show`，排障用。

### 3.2 窗口起来后「踢一下」（一次性）

`hide()` 把 `launcherExpanded` 打回 false 是内核行为，pref 层面改不掉，
所以窗口 load 后轮询最多 16 次（300ms 一次）：

```js
var ctrl = win.SidebarController;
if (ctrl && ctrl._state && typeof ctrl._state.updateVisibility === "function") {
  ctrl._state.updateVisibility(true, true);   // ← 实测唯一有效的展开口
}
```

- `ctrl.show("viewTabs")` 无效（竖向标签不是面板型侧栏）；
- `ctrl.updateUIState()` 无效（它只是重跑 loadCurrentState，还是走 hide()）；
- 正因为试了一圈只有这条能用，`updateVisibility` 虽然挂在 `_state` 上，也记在这里并写进
  `check-upgrade.py` 的静态检查（不算 FAIL，但会提示）。
- 依然只在第一次做（`lianyue.sidebar.kicked`），之后不再插手。

### 3.3 设置页跟着改对

| 旧 | 新 |
| --- | --- |
| 「侧栏自动隐藏」→ `sidebar.autoHide`（这一版根本不读它） | 「侧栏显示方式」下拉 → `sidebar.visibility`（始终显示 / 隐藏（悬停唤出）） |
| — | 「悬停展开侧栏」→ `sidebar.expandOnHover` |

---

## 4. 验证

### 4.1 全新用户第一次启动（删掉 prefs.js / sessionstore / xulstore 模拟）

```
首次启动: {"sidebarW":260,"expanded":true,"verticalTabs":true,"visibility":"always-show",
           "tabsPanelW":260,"horizontalTabsBarH":0,"tabLabelVisible":true,
           "tabLabelText":"新标签页","tabW":260,"tabH":41}
```

侧栏 260px 展开、竖向标签在左、横向标签栏高度 0（已隐藏）、标签标题「新标签页」可见。

### 4.2 从「被弄坏的状态」自愈（visibility=hide-sidebar，且没有标记）

```
第 1 次  {"sidebarW":260,"expanded":true,"visibility":"always-show","ready":true,
          "kicked":true,"debug":"fixed:hide-sidebar"}
第 2 次  {"sidebarW":260,"expanded":true,"visibility":"always-show","ready":true,"kicked":true}
```

第一次自动纠正并写好标记，第二次不重复插手。

### 4.3 设置页

```
rows      强调色 / 竖向标签页 / 悬停展开侧栏 / 纳入标题栏 / 侧栏显示方式 <select> / 界面密度 / 书签工具栏 / 14 个外观开关
options   always-show=始终显示 , hide-sidebar=隐藏（悬停唤出）
before    {sidebarW:260, visibility:"always-show"}
afterHide {sidebarW:0,   visibility:"hide-sidebar"}     ← 当场生效
afterShow {sidebarW:260, visibility:"always-show"}
hover     {before:true, after:false, checked:false}     ← 布尔开关正常写 pref
```

### 4.4 静态检查（`check-upgrade.py` 新增 check_sidebar）

```
[PASS] 竖标签  sidebar.visibility=always-show 默认 + AutoConfig 首次纠正 + 启动兜底都在
....PASS 20 / WARN 5 / FAIL 2      （2 个 FAIL 是没跑 launcher/omni 步骤的老账）
```

---

## 5. 这一阶段新增的坑

1. **`_state.launcherExpanded` 不等于「侧栏展开」**，且 `loadCurrentState` 在 `command` 为空时
   必然走 `hide()` —— 配置层面无解，只能启动后踢一下。
2. **窗口 load 后写 `sidebar.visibility` 不回刷**：要理解成「pref 变化事件 → 重建界面」，
   而不是「pref 值 → 界面」。所以「纠正 pref」必须发生在窗口创建之前。
3. **AutoConfig 里读 policies 默认值不可靠**（时机早于企业策略落地）。
4. 测试期删过 `prefs.js` 会把 `marionette.*`（只在测试时写进 user.js）一起带走，
   导致下一轮连不上 2829 —— 重跑测试前先确认 user.js 里有这两条（出厂 profile 不含）。
5. 浏览器退出时会把展开状态写进会话/backupState，所以「pref 说 hide-sidebar、界面却是展开」
   这种自相矛盾的状态只会出现在我们手工改盘的情况下；真实用户点收起 → 重启仍是收起。

---

## 6. 复现 / 验证命令

```bat
python lianyue\scripts\rebuild-portable.py --source lianyue\.cache\esr\src\core ^
  --out lianyue\.cache\p3\build1 --version 1.1beta --only policy --force
python lianyue\scripts\patch-omni.py --package lianyue\.cache\p3\build1
python lianyue\.cache\p3-sidebar10.py      :: 全新用户首启
python lianyue\.cache\p3-sidebar7.py       :: 坏状态自愈 + 第二次不插手
python lianyue\.cache\p3-settings7.py      :: 设置页两个新控件
python lianyue\scripts\check-upgrade.py --package lianyue\.cache\p3\build1
```

---

## 7. 下一步

**P3-4 树状嵌套标签**：数据层（父子关系持久化）＋ 渲染层复用 `#vertical-tabs`。
注意 `#tabbrowser-tabs` 是内核组件，直接在它里面插自定义节点会和原生拖拽/关闭逻辑打架，
计划是：自研缩进/折叠标记挂在 `.tabbrowser-tab` 上（属性 + CSS），父子关系存 prefs，
折叠用 `hidden` 属性 + 自己的展开按钮，尽量不接管内核的渲染流程。
