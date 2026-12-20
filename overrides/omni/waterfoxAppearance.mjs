/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Preferences } from "chrome://global/content/preferences/Preferences.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WaterfoxBrowserStyle: "resource:///modules/WaterfoxBrowserStyle.sys.mjs",
  WaterfoxThemeColors: "resource:///modules/WaterfoxThemeColors.sys.mjs",
});

const NOVA_PREF = "browser.nova.enabled";
const BROWSER_STYLE_PREF = "browser.theme.waterfox.browserStyle";
const CHROME_SHEET_PREF = "browser.theme.waterfox.chromeSheet";
const DENSITY_PREF = "browser.uidensity";
const WATERFOX_THEME_MODE_PREF = "browser.theme.waterfox.mode";
const WATERFOX_THEME_COLOR_PREF = "browser.theme.waterfox.color";
const STATUS_BAR_PREF = "browser.statusbar.enabled";
const STATUS_BAR_TEXT_PREF = "browser.statusbar.appendStatusText";

const CHROME_SHEET_ON = 0;
const CHROME_SHEET_OFF = 2;
const DENSITY_VALUES = { compact: 1, normal: 0, touch: 2 };

const DENSITY_OPTIONS = [
  {
    value: "compact",
    l10nId: "waterfox-density-compact",
    imageSrc: "chrome://browser/skin/customizableui/density-compact.svg",
  },
  {
    value: "normal",
    l10nId: "waterfox-density-normal",
    imageSrc: "chrome://browser/skin/customizableui/density-normal.svg",
  },
  {
    value: "touch",
    l10nId: "waterfox-density-touch",
    imageSrc: "chrome://browser/skin/customizableui/density-touch.svg",
  },
];

const THEME_MODES = [
  {
    value: "system",
    l10nId: "waterfox-appearance-theme-mode-option-system",
    imageSrc: "chrome://browser/skin/device-desktop.svg",
  },
  {
    value: "light",
    l10nId: "waterfox-appearance-theme-mode-option-light",
    imageSrc: "chrome://browser/skin/weather/sunny.svg",
  },
  {
    value: "dark",
    l10nId: "waterfox-appearance-theme-mode-option-dark",
    imageSrc: "chrome://browser/skin/weather/night-hazy-moonlight.svg",
  },
];

/** Theme mode segmented control for about:preferences. */
class WaterfoxModeSegmented extends HTMLElement {
  static get observedAttributes() {
    return ["disabled", "data-l10n-id"];
  }

  #l10nRequest = 0;
  #options = [];
  #value = "";

  connectedCallback() {
    this.#render();
  }

  attributeChangedCallback(attrName) {
    if (attrName == "disabled") {
      this.#syncSelection();
      return;
    }
    this.#render();
  }

  get options() {
    return this.#options;
  }

  set options(options) {
    this.#options = options ?? [];
    this.#render();
  }

  get value() {
    return this.#value;
  }

  set value(value) {
    this.#value = value;
    this.#syncSelection();
  }

  get disabled() {
    return this.hasAttribute("disabled");
  }

  set disabled(disabled) {
    this.toggleAttribute("disabled", Boolean(disabled));
  }

  focus() {
    this.#selectedButton?.focus();
  }

  #render() {
    if (!this.isConnected || !this.#options.length) {
      return;
    }

    const labelId = `${this.id || "waterfox-mode-segmented"}-label`;
    const label = this.ownerDocument.createElement("span");
    label.className = "waterfox-mode-segmented-label";
    label.id = labelId;
    if (this.dataset.l10nId) {
      label.dataset.labelL10nId = this.dataset.l10nId;
    }

    const group = this.ownerDocument.createElement("div");
    group.className = "waterfox-mode-segmented-options";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-labelledby", labelId);
    group.addEventListener("click", this);
    group.addEventListener("keydown", this);

    for (let option of this.#options) {
      const button = this.ownerDocument.createElement("button");
      button.type = "button";
      button.className = "waterfox-mode-segmented-option";
      button.dataset.value = option.value;
      button.value = option.value;
      button.setAttribute("role", "radio");

      const icon = this.ownerDocument.createElement("img");
      icon.className = "waterfox-mode-segmented-icon";
      icon.src = option.imageSrc;
      icon.alt = "";

      const text = this.ownerDocument.createElement("span");
      text.className = "waterfox-mode-segmented-text";
      text.dataset.labelL10nId = option.l10nId;

      button.append(icon, text);
      group.append(button);
    }

    this.replaceChildren(label, group);
    this.#syncSelection();
    this.#localizeLabels();
  }

  async #localizeLabels() {
    const l10n = this.ownerDocument.l10n;
    if (!l10n) {
      return;
    }

    const request = ++this.#l10nRequest;
    const elements = Array.from(this.querySelectorAll("[data-label-l10n-id]"));
    const messages = await l10n.formatMessages(
      elements.map(element => ({ id: element.dataset.labelL10nId }))
    );
    if (request != this.#l10nRequest || !this.isConnected) {
      return;
    }

    for (let i = 0; i < elements.length; i++) {
      elements[i].textContent = this.#messageLabel(messages[i]);
    }
  }

  #messageLabel(message) {
    return (
      message?.attributes?.find(attribute => attribute.name == "label")
        ?.value ??
      message?.value ??
      ""
    );
  }

  #syncSelection() {
    const buttons = this.#buttons;
    const selectedButton = this.#selectedButton ?? buttons[0];

    for (let button of buttons) {
      const checked = button.dataset.value == this.#value;
      button.disabled = this.disabled;
      button.setAttribute("aria-checked", checked);
      button.tabIndex = button == selectedButton && !button.disabled ? 0 : -1;
    }
  }

  get #buttons() {
    return Array.from(this.querySelectorAll(".waterfox-mode-segmented-option"));
  }

  get #selectedButton() {
    return this.#buttons.find(button => button.dataset.value == this.#value);
  }

  handleEvent(event) {
    if (event.type == "click") {
      this.#handleClick(event);
    } else if (event.type == "keydown") {
      this.#handleKeyDown(event);
    }
  }

  #handleClick(event) {
    if (!Element.isInstance(event.target)) {
      return;
    }

    const button = event.target.closest(".waterfox-mode-segmented-option");
    if (!button || button.disabled) {
      return;
    }
    this.#selectValue(button.dataset.value);
  }

  #handleKeyDown(event) {
    if (this.disabled) {
      return;
    }

    const buttons = this.#buttons.filter(button => !button.disabled);
    if (!buttons.length) {
      return;
    }

    const currentButton = Element.isInstance(event.target)
      ? event.target.closest(".waterfox-mode-segmented-option")
      : null;
    let currentIndex = buttons.indexOf(currentButton);
    if (currentIndex < 0) {
      currentIndex = Math.max(buttons.indexOf(this.#selectedButton), 0);
    }

    let nextIndex;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (currentIndex + buttons.length - 1) % buttons.length;
        break;
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (currentIndex + 1) % buttons.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = buttons.length - 1;
        break;
      case " ":
      case "Enter":
        nextIndex = currentIndex;
        break;
      default:
        return;
    }

    event.preventDefault();
    buttons[nextIndex].focus();
    this.#selectValue(buttons[nextIndex].dataset.value);
  }

  #selectValue(value) {
    if (value == this.#value) {
      return;
    }
    this.value = value;
    this.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

if (!customElements.get("waterfox-mode-segmented")) {
  customElements.define("waterfox-mode-segmented", WaterfoxModeSegmented);
}

function svgDataUri(svg) {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const BROWSER_STYLE_PREVIEW =
  "chrome://browser/content/waterfox/style/waterfox-style-";

// A full-bleed diagonal gradient; the blob corner shape is applied in CSS so
// the swatch matches the onboarding theme color tiles. The stops mirror the
// light variant of the WaterfoxThemeColors palettes.
function gradientSwatch(from, to) {
  return svgDataUri(`
<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" fill="url(#g)"/>
</svg>`);
}

const BROWSER_STYLE_OPTIONS = [
  {
    value: "nova",
    l10nId: "waterfox-appearance-browser-style-option-nova",
    imageSrc: `${BROWSER_STYLE_PREVIEW}nova.svg`,
  },
  {
    value: "proton",
    l10nId: "waterfox-appearance-browser-style-option-proton",
    imageSrc: `${BROWSER_STYLE_PREVIEW}proton.svg`,
  },
  {
    value: "photon",
    l10nId: "waterfox-appearance-browser-style-option-photon",
    imageSrc: `${BROWSER_STYLE_PREVIEW}photon.svg`,
  },
];

// 莲阅自带配色：三套本地调色板，离线可用，不依赖 AMO 动态主题。
const LIANYUE_ACCENT_PREFS = {
  jade: "lianyue.accent.jade",
  lotus: "lianyue.accent.lotus",
  ink: "lianyue.accent.ink",
};

const LIANYUE_ACCENTS = [
  {
    value: "jade",
    l10nId: "lianyue-accent-jade",
    imageSrc: gradientSwatch("#eaf6f3", "#2f8f83"),
  },
  {
    value: "lotus",
    l10nId: "lianyue-accent-lotus",
    imageSrc: gradientSwatch("#fbeef3", "#b9668a"),
  },
  {
    value: "ink",
    l10nId: "lianyue-accent-ink",
    imageSrc: gradientSwatch("#eef1f4", "#414f5c"),
  },
];

Preferences.addAll([
  { id: CHROME_SHEET_PREF, type: "int" },
  { id: DENSITY_PREF, type: "int" },
  { id: STATUS_BAR_PREF, type: "bool" },
  { id: STATUS_BAR_TEXT_PREF, type: "bool" },
]);

function observeBranches(branches, emitChange) {
  for (let branch of branches) {
    Services.prefs.addObserver(branch, emitChange);
  }
  return () => {
    for (let branch of branches) {
      Services.prefs.removeObserver(branch, emitChange);
    }
  };
}

function statusBarOff(deps) {
  return !deps["waterfox-statusbar-enabled"].value;
}

Preferences.addSetting({
  id: "waterfox-browser-style",
  get: () => lazy.WaterfoxBrowserStyle.getStyle(),
  set: val => lazy.WaterfoxBrowserStyle.setStyle(val),
  setup: emitChange =>
    observeBranches([BROWSER_STYLE_PREF, NOVA_PREF], emitChange),
});

Preferences.addSetting({
  id: "waterfox-chrome-sheet",
  pref: CHROME_SHEET_PREF,
  get: val => val != CHROME_SHEET_OFF,
  set: enabled => (enabled ? CHROME_SHEET_ON : CHROME_SHEET_OFF),
});

Preferences.addSetting({
  id: "waterfox-theme-mode",
  get: () => lazy.WaterfoxThemeColors.getMode(),
  set: val => lazy.WaterfoxThemeColors.setMode(val),
  setup: emitChange => observeBranches([WATERFOX_THEME_MODE_PREF], emitChange),
});

const LIANYUE_ACCENT_COLORS = {
  jade: ["#2f8f86", "#277c74", "#226a63", "#e2f1ef"],
  lotus: ["#b9668a", "#a85676", "#964a68", "#f7e7ee"],
  ink: ["#414f5c", "#36424e", "#2c3640", "#eceff1"],
};

function currentAccentName() {
  for (let [name, pref] of Object.entries(LIANYUE_ACCENT_PREFS)) {
    if (Services.prefs.getBoolPref(pref, false)) {
      return name;
    }
  }
  return "jade";
}

// 设置页是 chrome 文档，userChrome.css 管不到，-moz-bool-pref 在这个版本也不评估，
// 所以直接把强调色写成文档根上的 CSS 变量。
function applyLianyueAccent() {
  let colors =
    LIANYUE_ACCENT_COLORS[currentAccentName()] ?? LIANYUE_ACCENT_COLORS.jade;
  let style = document.documentElement.style;
  style.setProperty("--lianyue-accent", colors[0]);
  style.setProperty("--lianyue-accent-hover", colors[1]);
  style.setProperty("--lianyue-accent-active", colors[2]);
  style.setProperty("--lianyue-accent-soft", colors[3]);
}

applyLianyueAccent();
Services.prefs.addObserver("lianyue.accent.", applyLianyueAccent);

Preferences.addSetting({
  id: "lianyue-accent",
  get: () => currentAccentName(),
  set: value => {
    for (let [name, pref] of Object.entries(LIANYUE_ACCENT_PREFS)) {
      Services.prefs.setBoolPref(pref, name == value);
    }
  },
  setup: emitChange =>
    observeBranches(Object.values(LIANYUE_ACCENT_PREFS), emitChange),
});

Preferences.addSetting({
  id: "waterfox-statusbar-enabled",
  pref: STATUS_BAR_PREF,
});

Preferences.addSetting({
  id: "waterfox-statusbar-show-links",
  pref: STATUS_BAR_TEXT_PREF,
  deps: ["waterfox-statusbar-enabled"],
  disabled: statusBarOff,
});

SettingGroupManager.registerGroups({
  waterfoxBrowserStyle: {
    l10nId: "waterfox-appearance-browser-style-group",
    headingLevel: 2,
    controlAttrs: { badge: "waterfox-exclusive" },
    items: [
      {
        id: "waterfox-browser-style",
        control: "moz-visual-picker",
        controlAttrs: { class: "waterfox-browser-style-picker" },
        options: BROWSER_STYLE_OPTIONS.map(option => ({
          value: option.value,
          l10nId: option.l10nId,
          controlAttrs: {
            class: "setting-chooser-item",
            imagesrc: option.imageSrc,
          },
        })),
      },
    ],
  },
  lianyueAccent: {
    l10nId: "lianyue-accent-group",
    headingLevel: 2,
    items: [
      {
        id: "lianyue-accent",
        l10nId: "lianyue-accent-picker",
        control: "moz-visual-picker",
        controlAttrs: {
          class: "waterfox-color-grid",
          searchkeywords: "accent color palette theme 配色 色彩方案",
        },
        options: LIANYUE_ACCENTS.map(option => ({
          value: option.value,
          l10nId: option.l10nId,
          controlAttrs: {
            class: "waterfox-color-option",
            imagesrc: option.imageSrc,
          },
        })),
      },
    ],
  },
  waterfoxStatusBar: {
    l10nId: "waterfox-appearance-statusbar-heading",
    headingLevel: 2,
    controlAttrs: { badge: "waterfox-exclusive" },
    items: [
      {
        id: "waterfox-statusbar-enabled",
        l10nId: "waterfox-appearance-statusbar-enabled-toggle",
        control: "moz-toggle",
        controlAttrs: {
          searchkeywords: "status bar links bottom toolbar",
        },
      },
      {
        id: "waterfox-statusbar-show-links",
        l10nId: "waterfox-appearance-statusbar-links-toggle",
        control: "moz-toggle",
      },
    ],
  },
  waterfoxInterfaceCustomizations: {
    l10nId: "waterfox-appearance-interface-customizations-group",
    headingLevel: 2,
    controlAttrs: { badge: "waterfox-exclusive" },
    items: [
      {
        id: "waterfox-chrome-sheet",
        l10nId: "waterfox-appearance-chrome-sheet",
        control: "moz-toggle",
        controlAttrs: {
          searchkeywords: "customise interface stylesheet on off",
        },
      },
    ],
  },
});

// The appearance styling uses shadow ::part() selectors for visual pickers,
// which only match from an author sheet in the preferences document. This
// module runs in the preferences global, so attach the sheet here.
(function injectAppearanceSheet() {
  const doc = globalThis.document;
  const href =
    "chrome://browser/content/waterfox/settings/waterfoxAppearance.css";
  if (!doc || doc.querySelector(`link[href="${href}"]`)) {
    return;
  }
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  (doc.head || doc.documentElement).appendChild(link);
})();
