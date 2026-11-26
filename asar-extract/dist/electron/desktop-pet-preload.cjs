"use strict";

// src/preload/desktop-pet.ts
var import_electron = require("electron");

// src/preload/api/desktop-pet-api.ts
function createDesktopPetAPI(ipc) {
  const invoke = (channel, payload) => ipc.invoke(channel, payload);
  const api = {
    getLanguage: async () => {
      const settings = await invoke("desktop-client:get-general-settings");
      return settings.language;
    },
    list: () => invoke("desktop-pet:list"),
    getState: () => invoke("desktop-pet:get-state"),
    getSettings: () => invoke("desktop-pet:get-settings"),
    saveSettings: (settings) => invoke("desktop-pet:save-settings", settings),
    readAsset: (assetId) => invoke("desktop-pet:read-asset", { assetId }),
    setPosition: (position) => invoke("desktop-pet:set-position", position),
    resetPosition: () => invoke("desktop-pet:reset-position"),
    setMouseEventsIgnored: (ignored) => invoke("desktop-pet:set-mouse-events-ignored", ignored),
    openQuickBar: () => invoke("desktop-pet:open-quick-bar"),
    openCustomDir: () => invoke("desktop-pet:open-custom-dir"),
    showContextMenu: () => invoke("desktop-pet:context-menu"),
    refresh: () => invoke("desktop-pet:refresh"),
    show: () => invoke("desktop-pet:show"),
    hide: () => invoke("desktop-pet:hide"),
    toggle: () => invoke("desktop-pet:toggle"),
    onSettingsUpdated: (callback) => {
      const listener = (_event, value) => callback(value);
      ipc.on("desktop-pet:settings-updated", listener);
      return () => ipc.removeListener("desktop-pet:settings-updated", listener);
    },
    onLanguageUpdated: (callback) => {
      const listener = (_event, language) => callback(language);
      ipc.on("desktop-client:language-updated", listener);
      return () => ipc.removeListener("desktop-client:language-updated", listener);
    }
  };
  return Object.freeze(api);
}

// runtime/shared/client/raccoon.ts
var raccoon = {
  enterpriseId: "raccoon",
  brand: {
    name: { zh: "\u5546\u6C64\u5C0F\u6D63\u718A", en: "Raccoon Work", ja: "Raccoon Work" },
    primaryColor: "#8E6BF2"
  },
  // 首页形象复用 Office 素材，由资源准备脚本复制到 cloud-assets。
  assets: {
    web: {},
    desktop: {
      logo: "/local-agent/tray-icon.png",
      loginHero: "/login/login-raccoon.webp",
      hero: "/cloud-assets/images/illustrations/hero-raccoon.png",
      welcome: "/local-agent/home/raccoon-heart.png",
      teamHero: "/team-pilot/raccoon-team-collaboration.webp"
    }
  }
};

// runtime/shared/client/enterprise.ts
var serializedEnterprise = '{"enterpriseId":"zhihu","brand":{"name":{"zh":"\u770B\u5C71\u5DE5\u4F5C\u53F0","en":"\u770B\u5C71\u5DE5\u4F5C\u53F0","ja":"\u770B\u5C71\u5DE5\u4F5C\u53F0"},"primaryColor":"#1772F6","messages":{"description":{"zh":"\u770B\u5C71\u5DE5\u4F5C\u53F0\uFF0C\u7ED3\u5408\u77E5\u4E4E\u5E73\u53F0\u80FD\u529B\u4E0E\u672C\u5730 Agent\uFF0C\u5E2E\u52A9\u4F60\u68C0\u7D22\u77E5\u8BC6\u3001\u5904\u7406\u6587\u4EF6\u5E76\u5B8C\u6210\u5DE5\u4F5C\u4EFB\u52A1\u3002","en":"\u770B\u5C71\u5DE5\u4F5C\u53F0\uFF0C\u7ED3\u5408\u77E5\u4E4E\u5E73\u53F0\u80FD\u529B\u4E0E\u672C\u5730 Agent\uFF0C\u5E2E\u52A9\u4F60\u68C0\u7D22\u77E5\u8BC6\u3001\u5904\u7406\u6587\u4EF6\u5E76\u5B8C\u6210\u5DE5\u4F5C\u4EFB\u52A1\u3002","ja":"\u770B\u5C71\u5DE5\u4F5C\u53F0\uFF0C\u7ED3\u5408\u77E5\u4E4E\u5E73\u53F0\u80FD\u529B\u4E0E\u672C\u5730 Agent\uFF0C\u5E2E\u52A9\u4F60\u68C0\u7D22\u77E5\u8BC6\u3001\u5904\u7406\u6587\u4EF6\u5E76\u5B8C\u6210\u5DE5\u4F5C\u4EFB\u52A1\u3002"},"aiGenerated":{"zh":"\u5185\u5BB9\u7531AI\u751F\u6210\uFF0C\u8BF7\u6838\u5B9E\u91CD\u8981\u4FE1\u606F","en":"\u5185\u5BB9\u7531AI\u751F\u6210\uFF0C\u8BF7\u6838\u5B9E\u91CD\u8981\u4FE1\u606F","ja":"\u5185\u5BB9\u7531AI\u751F\u6210\uFF0C\u8BF7\u6838\u5B9E\u91CD\u8981\u4FE1\u606F"},"aboutTagline":{"zh":"\u5728\u771F\u5B9E\u7684\u5DE5\u4F5C\u573A\u666F\u4E2D\uFF0C\u8BA9 AI \u6210\u4E3A\u4F60\u7684\u5F97\u529B\u52A9\u624B","en":"\u5728\u771F\u5B9E\u7684\u5DE5\u4F5C\u573A\u666F\u4E2D\uFF0C\u8BA9 AI \u6210\u4E3A\u4F60\u7684\u5F97\u529B\u52A9\u624B","ja":"\u5728\u771F\u5B9E\u7684\u5DE5\u4F5C\u573A\u666F\u4E2D\uFF0C\u8BA9 AI \u6210\u4E3A\u4F60\u7684\u5F97\u529B\u52A9\u624B"},"aboutDescription":{"zh":"\u770B\u5C71\u5DE5\u4F5C\u53F0\u662F\u4E00\u6B3E AI \u684C\u9762\u5DE5\u4F5C\u5E73\u53F0\u3002\u5B83\u8BA9 AI \u4ECE\u5BF9\u8BDD\u7A97\u53E3\u8FDB\u5165\u771F\u5B9E\u5DE5\u4F5C\u73AF\u5883\uFF0C\u80FD\u591F\u5728\u7528\u6237\u6388\u6743\u8303\u56F4\u5185\u5904\u7406\u672C\u5730\u6587\u4EF6\u3001\u8F85\u52A9\u64CD\u4F5C\u6D4F\u89C8\u5668\u3001\u8FDE\u63A5\u4F01\u4E1A\u534F\u4F5C\u5DE5\u5177\uFF0C\u5E76\u6267\u884C\u5468\u671F\u6027\u4EFB\u52A1\uFF1B\u4E5F\u53EF\u4EE5\u5728\u7528\u6237\u6307\u5B9A\u7684\u9879\u76EE\u76EE\u5F55\u4E2D\uFF0C\u534F\u52A9\u5B8C\u6210\u4EE3\u7801\u9605\u8BFB\u3001\u4FEE\u6539\u548C\u6D4B\u8BD5\u7B49\u65E5\u5E38\u5F00\u53D1\u4EFB\u52A1\u3002","en":"\u770B\u5C71\u5DE5\u4F5C\u53F0\u662F\u4E00\u6B3E AI \u684C\u9762\u5DE5\u4F5C\u5E73\u53F0\u3002\u5B83\u8BA9 AI \u4ECE\u5BF9\u8BDD\u7A97\u53E3\u8FDB\u5165\u771F\u5B9E\u5DE5\u4F5C\u73AF\u5883\uFF0C\u80FD\u591F\u5728\u7528\u6237\u6388\u6743\u8303\u56F4\u5185\u5904\u7406\u672C\u5730\u6587\u4EF6\u3001\u8F85\u52A9\u64CD\u4F5C\u6D4F\u89C8\u5668\u3001\u8FDE\u63A5\u4F01\u4E1A\u534F\u4F5C\u5DE5\u5177\uFF0C\u5E76\u6267\u884C\u5468\u671F\u6027\u4EFB\u52A1\uFF1B\u4E5F\u53EF\u4EE5\u5728\u7528\u6237\u6307\u5B9A\u7684\u9879\u76EE\u76EE\u5F55\u4E2D\uFF0C\u534F\u52A9\u5B8C\u6210\u4EE3\u7801\u9605\u8BFB\u3001\u4FEE\u6539\u548C\u6D4B\u8BD5\u7B49\u65E5\u5E38\u5F00\u53D1\u4EFB\u52A1\u3002","ja":"\u770B\u5C71\u5DE5\u4F5C\u53F0\u662F\u4E00\u6B3E AI \u684C\u9762\u5DE5\u4F5C\u5E73\u53F0\u3002\u5B83\u8BA9 AI \u4ECE\u5BF9\u8BDD\u7A97\u53E3\u8FDB\u5165\u771F\u5B9E\u5DE5\u4F5C\u73AF\u5883\uFF0C\u80FD\u591F\u5728\u7528\u6237\u6388\u6743\u8303\u56F4\u5185\u5904\u7406\u672C\u5730\u6587\u4EF6\u3001\u8F85\u52A9\u64CD\u4F5C\u6D4F\u89C8\u5668\u3001\u8FDE\u63A5\u4F01\u4E1A\u534F\u4F5C\u5DE5\u5177\uFF0C\u5E76\u6267\u884C\u5468\u671F\u6027\u4EFB\u52A1\uFF1B\u4E5F\u53EF\u4EE5\u5728\u7528\u6237\u6307\u5B9A\u7684\u9879\u76EE\u76EE\u5F55\u4E2D\uFF0C\u534F\u52A9\u5B8C\u6210\u4EE3\u7801\u9605\u8BFB\u3001\u4FEE\u6539\u548C\u6D4B\u8BD5\u7B49\u65E5\u5E38\u5F00\u53D1\u4EFB\u52A1\u3002"},"aboutFooter":{"zh":"\u5546\u6C64\u6280\u672F\u652F\u6301","en":"\u5546\u6C64\u6280\u672F\u652F\u6301","ja":"\u5546\u6C64\u6280\u672F\u652F\u6301"}},"enableEditionSwitcher":false},"assets":{"web":{"emptyState":"/_enterprise/zhihu/brand-ip/empty-state.png"},"desktop":{"logo":"/_enterprise/zhihu/desktop/app-icon.png","defaultModel":"/_enterprise/zhihu/desktop/platform/default-model.svg","loginHero":"/_enterprise/zhihu/desktop/kanshan.png","hero":"/_enterprise/zhihu/desktop/home_kanshan.png","welcome":"/_enterprise/zhihu/desktop/kanshan.png","teamHero":"/_enterprise/zhihu/desktop/kanshan.png","integrationSearch":"/_enterprise/zhihu/desktop/platform/search.svg","integrationHotList":"/_enterprise/zhihu/desktop/platform/hot-list.svg","integrationAnswer":"/_enterprise/zhihu/desktop/platform/zhida.svg","integrationProfile":"/_enterprise/zhihu/desktop/platform/profile.svg","integrationLogo":"/_enterprise/zhihu/desktop/platform/logo.svg"}},"desktop":{"externalDataSources":["zhihu","lark","wecom","dingtalk","obsidian","local","database"],"login":{"oauthPath":"/api/web/auth/v1/sso_login/oauth2/zhihu"},"navigation":{"items":["home","skills","experts","teams","connectors","documents","externalData","schedules"],"default":"home"},"defaultMode":"local","capabilities":{"cloudAgent":false,"cloudKnowledge":false,"accountSettings":false,"upgrade":false,"resourceUsage":false,"pointsBalance":true,"community":false,"changeLog":false,"notifications":false},"links":{"guide":"https://www.zhihu.com/parker/campaign/2078900697026905490?zh_hide_nav_bar=true","terms":"https://www.zhihu.com/parker/campaign/2078530315686102110?zh_hide_nav_bar=true","privacy":"https://www.zhihu.com/parker/campaign/2078534813397660759?zh_hide_nav_bar=true"},"defaultSkills":["23fb9bc0-fcae-451b-8314-d51a6b3e4bf0"],"modelCatalogPath":"/api/web/llm/v2/zhihu_model_catalog","runtime":{"devPort":44220,"browserConnectorPort":47617},"storage":{"agentHomeDirName":".box-agent-kanshan","userDataDirName":"kanshan-workbench"}},"themeVariables":{"--brand-hue":"215.5157","--brand-saturation":"92.5311%","--brand-lightness":"52.7451%","--brand-rgb":"23, 114, 246"}}';
var enterprise = serializedEnterprise ? JSON.parse(serializedEnterprise) : raccoon;

// runtime/shared/client/theme.ts
var DEFAULT_THEME_ID = "default";
var DEFAULT_BRAND_COLOR = "#8E6BF2";
var THEME_HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/;
var THEME_MAX_BYTES = 16 * 1024;
var defaultPrimaryColor = (enterprise.brand.primaryColor || DEFAULT_BRAND_COLOR).toUpperCase();
var DEFAULT_THEME_DEFINITION = {
  version: 1,
  id: DEFAULT_THEME_ID,
  name: { zh: "\u9ED8\u8BA4\u4E3B\u9898", en: "Default theme", ja: "\u30C7\u30D5\u30A9\u30EB\u30C8\u30C6\u30FC\u30DE" },
  light: {
    background: {
      app: "#FFFFFF",
      surface: "#FFFFFF",
      subtle: "#F7F7F7",
      muted: "#F2F2F2",
      soft: "#E6E6E6"
    },
    text: {
      primary: "#080807",
      secondary: "#35352C",
      tertiary: "#575547",
      muted: "#8B8B84",
      subtle: "#9E9E9E"
    },
    border: { default: "#E6E6E6", medium: "#D9D9D9", strong: "#CCCCCC" },
    sidebar: {
      background: "#F8F8F8",
      foreground: "#4A4A4A",
      selectedBackground: "#F4F4F5",
      selectedForeground: "#18181B",
      border: "#E5E7EB"
    },
    primary: { base: defaultPrimaryColor, foreground: chooseBrandForeground(defaultPrimaryColor) },
    link: { base: "#6A8CFB", foreground: "#063CEF" },
    status: { success: "#57DBB4", warning: "#F2984A", error: "#EB4C4F" }
  },
  dark: {
    background: {
      app: "#121212",
      surface: "#121212",
      subtle: "#121212",
      muted: "#222225",
      soft: "#2C2C30"
    },
    text: {
      primary: "#F5F5F5",
      secondary: "#DBDBDB",
      tertiary: "#B8B8B8",
      muted: "#949494",
      subtle: "#737373"
    },
    border: { default: "#3A3A40", medium: "#44444B", strong: "#4E4E56" },
    sidebar: {
      background: "#202020",
      foreground: "#F4F4F5",
      selectedBackground: "#3B3B3A",
      selectedForeground: "#F0F0F0",
      border: "#27272A"
    },
    primary: { base: defaultPrimaryColor, foreground: chooseBrandForeground(defaultPrimaryColor) },
    link: { base: "#7E9BFC", foreground: "#A5BAFD" },
    status: { success: "#47D7AC", warning: "#F8B059", error: "#F26969" }
  }
};
for (const palette of [DEFAULT_THEME_DEFINITION.light, DEFAULT_THEME_DEFINITION.dark]) {
  for (const group of Object.values(palette)) Object.freeze(group);
  Object.freeze(palette);
}
Object.freeze(DEFAULT_THEME_DEFINITION.name);
Object.freeze(DEFAULT_THEME_DEFINITION);
var PALETTE_KEYS = {
  background: ["app", "surface", "subtle", "muted", "soft"],
  text: ["primary", "secondary", "tertiary", "muted", "subtle"],
  border: ["default", "medium", "strong"],
  sidebar: ["background", "foreground", "selectedBackground", "selectedForeground", "border"],
  primary: ["base", "foreground"],
  link: ["base", "foreground"],
  status: ["success", "warning", "error"]
};
function colorLuminance(hex) {
  const channels = [1, 3, 5].map((index) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function themeContrastRatio(first, second) {
  if (!THEME_HEX_PATTERN.test(first) || !THEME_HEX_PATTERN.test(second))
    throw new Error("contrast: expected #RRGGBB");
  const a = colorLuminance(first);
  const b = colorLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function chooseBrandForeground(color) {
  if (!THEME_HEX_PATTERN.test(color)) throw new Error("brandColor: expected #RRGGBB");
  const preferred = color.toUpperCase() === DEFAULT_BRAND_COLOR || colorLuminance(color) < 0.4 ? "#FFFFFF" : "#191919";
  if (themeContrastRatio(color, preferred) >= 2.5) return preferred;
  return preferred === "#FFFFFF" ? "#191919" : "#FFFFFF";
}
function hslFromHex(hex) {
  const values = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
  const [red, green, blue] = values.map((channel) => channel / 255);
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const difference = maximum - minimum;
  const lightness = (maximum + minimum) / 2;
  const saturation = difference === 0 ? 0 : difference / (1 - Math.abs(2 * lightness - 1));
  const hue = difference === 0 ? 0 : ((maximum === red ? (green - blue) / difference : maximum === green ? (blue - red) / difference + 2 : (red - green) / difference + 4) * 60 + 360) % 360;
  return { h: hue, s: saturation * 100, l: lightness * 100, rgb: values.join(",") };
}
function hslTriplet(color) {
  const { h, s, l } = hslFromHex(color);
  const precise = (value) => Math.round(value * 1e3) / 1e3;
  return `${precise(h)} ${precise(s)}% ${precise(l)}%`;
}
function primaryVariation(color, delta) {
  const { h, s, l } = hslFromHex(color);
  const precise = (value) => Math.round(value * 1e3) / 1e3;
  return `${precise(h)} ${precise(s)}% ${precise(Math.max(0, Math.min(100, l + delta)))}%`;
}
function themePaletteToCssVars(palette) {
  for (const [group, keys] of Object.entries(PALETTE_KEYS)) {
    for (const key of keys) {
      const color = palette[group]?.[key];
      if (typeof color !== "string" || !THEME_HEX_PATTERN.test(color))
        throw new Error(`theme.${group}.${key}: expected #RRGGBB`);
    }
  }
  const { background, text, border, sidebar, primary, link, status } = palette;
  const accent = hslTriplet(primary.base);
  return {
    "--theme-background": hslTriplet(background.app),
    "--background": hslTriplet(background.app),
    "--foreground": hslTriplet(text.primary),
    "--paper-background": hslTriplet(background.surface),
    "--paper-foreground": hslTriplet(text.primary),
    "--paper-border": hslTriplet(border.default),
    "--bg-app-card": hslTriplet(background.muted),
    "--border-app-card": hslTriplet(border.medium),
    "--bg-subtle": hslTriplet(background.subtle),
    "--bg-muted": hslTriplet(background.muted),
    "--bg-soft": hslTriplet(background.soft),
    "--bg-gray": `${hslTriplet(text.primary)} / 0.04`,
    "--text-primary": hslTriplet(text.primary),
    "--text-secondary": hslTriplet(text.secondary),
    "--text-tertiary": hslTriplet(text.tertiary),
    "--text-muted": hslTriplet(text.muted),
    "--text-subtle": hslTriplet(text.subtle),
    "--text-dark": hslTriplet(text.primary),
    "--text-gray": hslTriplet(text.muted),
    "--text-black": hslTriplet(text.primary),
    "--border-default": hslTriplet(border.default),
    "--border-medium": hslTriplet(border.medium),
    "--border-strong": hslTriplet(border.strong),
    "--input": hslTriplet(border.default),
    "--sidebar-background": hslTriplet(sidebar.background),
    "--sidebar-foreground": hslTriplet(sidebar.foreground),
    "--sidebar-accent": hslTriplet(sidebar.selectedBackground),
    "--sidebar-accent-foreground": hslTriplet(sidebar.selectedForeground),
    "--sidebar-border": hslTriplet(sidebar.border),
    "--sidebar-primary": accent,
    "--sidebar-primary-foreground": hslTriplet(primary.foreground),
    "--sidebar-ring": accent,
    "--purple": accent,
    "--purple-light": primaryVariation(primary.base, 10),
    "--purple-dark": primaryVariation(primary.base, -10),
    "--purple-foreground": hslTriplet(primary.foreground),
    "--purple-30": `${accent} / 0.3`,
    "--purple-bg": `${accent} / 0.04`,
    "--purple-active": `${accent} / 0.1`,
    "--ring": accent,
    "--brand-hsl": accent,
    "--brand-color": primary.base,
    "--brand-rgb": hslFromHex(primary.base).rgb,
    "--brand-foreground": primary.foreground,
    "--brand-hover": "hsl(var(--purple-dark))",
    "--brand-border": `hsl(${accent} / 0.3)`,
    "--brand-tint": `color-mix(in srgb, ${primary.base} 10%, transparent)`,
    "--brand-secondary": `hsl(${accent} / 0.1)`,
    "--brand-secondary-hover": `hsl(${accent} / 0.2)`,
    "--brand-tab-bg": `hsl(${accent} / 0.1)`,
    "--brand-tab-bg-dark": `hsl(${accent} / 0.1)`,
    "--gradient-primary": `linear-gradient(304deg, #ffd1a8 3.56%, ${primary.base} 86.25%)`,
    "--link": hslTriplet(link.base),
    "--link-foreground": hslTriplet(link.foreground),
    "--destructive": hslTriplet(status.error),
    "--destructive-bg": `${hslTriplet(status.error)} / 0.1`,
    "--warning": hslTriplet(status.warning),
    "--success": hslTriplet(status.success)
  };
}
function brandColorTokens(color, foreground) {
  if (!/^#[\da-f]{6}$/i.test(color)) throw new Error("\u8BF7\u8F93\u5165\u516D\u4F4D\u5341\u516D\u8FDB\u5236\u989C\u8272\uFF0C\u4F8B\u5982 #8E6BF2");
  const selectedForeground = foreground ?? chooseBrandForeground(color);
  if (!THEME_HEX_PATTERN.test(selectedForeground) || themeContrastRatio(color, selectedForeground) < 2.5)
    throw new Error("brandColor.foreground: contrast below 2.5:1");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const l = (max + min) / 2;
  const s = delta ? delta / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !delta ? 0 : ((max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4) * 60 + 360) % 360;
  const value = (sat, light) => `${Math.round(h)} ${Math.round(sat)}% ${Math.round(light)}%`;
  const primary = value(s * 100, l * 100);
  const linear = [r, g, b].map(
    (channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  const isDefault = color.toUpperCase() === DEFAULT_BRAND_COLOR;
  return {
    "--purple": primary,
    "--purple-foreground": hslTriplet(selectedForeground),
    "--brand-hsl": primary,
    "--brand-color": color,
    "--brand-membership-label": isDefault ? "var(--brand-membership-default-label)" : color,
    "--brand-membership-border-start": isDefault ? "var(--brand-membership-default-border-start)" : color,
    "--brand-membership-bg-start": isDefault ? "var(--brand-membership-default-bg-start)" : `hsl(${primary} / 0.1)`,
    "--brand-membership-bg-end": isDefault ? "var(--brand-membership-default-bg-end)" : `hsl(${primary} / 0.1)`,
    "--brand-tab-bg": `hsl(${primary} / 0.1)`,
    "--brand-tab-bg-dark": `hsl(${primary} / 0.1)`,
    "--brand-tab-label": `hsl(${luminance > 0.4 ? value(s * 100, 30) : primary})`,
    "--brand-tab-label-dark": `hsl(${value(s * 100, Math.max(l * 100, 72))})`,
    "--brand-hover": "hsl(var(--purple-dark))",
    "--brand-border-light": value(s * 100, 92),
    "--brand-border-dark": value(s * 100, 30),
    "--brand-border": `hsl(${primary} / 0.3)`,
    "--brand-rgb": [r, g, b].map((channel) => Math.round(channel * 255)).join(","),
    "--brand-foreground": selectedForeground,
    "--brand-ink-dark": value(s * 100, Math.max(l * 100, 72)),
    "--brand-ink": luminance > 0.4 ? value(s * 100, 30) : primary,
    "--brand-tint": `color-mix(in srgb, ${color} 10%, transparent)`,
    "--brand-secondary": `hsl(${primary} / 0.1)`,
    "--brand-secondary-hover": `hsl(${primary} / 0.2)`,
    "--purple-bg": `${primary} / 0.04`,
    "--purple-active": `${primary} / 0.1`,
    "--ring": primary,
    "--sidebar-primary": primary,
    "--sidebar-primary-foreground": hslTriplet(selectedForeground),
    "--sidebar-ring": primary,
    "--gradient-primary": `linear-gradient(304deg, #ffd1a8 3.56%, ${color} 86.25%)`,
    "--purple-light": value(s * 100, Math.min(l * 100 + 10, 98)),
    "--purple-dark": color.toUpperCase() === DEFAULT_BRAND_COLOR ? "255 68% 62%" : value(Math.max(s * 100 - 16, 0), Math.max(l * 100 - 6, 0)),
    "--purple-30": `${primary} / 0.3`
  };
}

// src/preload/api/theme-api.ts
var THEME_STORAGE_KEY = "raccoon-lab-desktop-theme";
var BRAND_STORAGE_KEY = "raccoon-lab-desktop-brand-color";
function legacyPreference() {
  try {
    const mode = window.localStorage.getItem(THEME_STORAGE_KEY);
    const brandColor = window.localStorage.getItem(BRAND_STORAGE_KEY);
    const validMode = mode === "system" || mode === "light" || mode === "dark" ? mode : void 0;
    const validBrand = brandColor && /^#[\da-f]{6}$/i.test(brandColor) ? brandColor : void 0;
    return validMode || validBrand ? {
      ...validMode ? { mode: validMode } : {},
      ...validBrand ? { brandColor: validBrand } : {}
    } : void 0;
  } catch {
    return void 0;
  }
}
function applyPrepaintTheme(snapshot) {
  const apply = () => {
    const root = document.documentElement;
    if (!root) return;
    const dark = snapshot.selection.mode === "dark" || snapshot.selection.mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
    const palette = snapshot.theme[dark ? "dark" : "light"];
    const semanticTokens = themePaletteToCssVars(palette);
    for (const name of Object.keys(semanticTokens)) root.style.removeProperty(name);
    const tokens = snapshot.theme.id === DEFAULT_THEME_DEFINITION.id ? brandColorTokens(palette.primary.base, palette.primary.foreground) : {
      ...brandColorTokens(palette.primary.base, palette.primary.foreground),
      ...semanticTokens
    };
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  };
  if (document.documentElement) apply();
  else {
    const observer = new window.MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      apply();
    });
    observer.observe(document, { childList: true });
  }
}
function createDesktopThemeAPI(ipc, options = {}) {
  const initialSnapshot = ipc.sendSync(
    "desktop-theme:bootstrap",
    options.migrateLegacy ? legacyPreference() : void 0
  );
  if (initialSnapshot) applyPrepaintTheme(initialSnapshot);
  return Object.freeze({
    initialSnapshot,
    getSnapshot: () => ipc.invoke("desktop-theme:get-snapshot"),
    onChanged: (callback) => {
      const listener = (_event, snapshot) => {
        applyPrepaintTheme(snapshot);
        callback(snapshot);
      };
      ipc.on("desktop-theme:changed", listener);
      return () => ipc.removeListener("desktop-theme:changed", listener);
    }
  });
}

// src/preload/desktop-pet.ts
import_electron.contextBridge.exposeInMainWorld("desktopPet", createDesktopPetAPI(import_electron.ipcRenderer));
import_electron.contextBridge.exposeInMainWorld("desktopTheme", createDesktopThemeAPI(import_electron.ipcRenderer));
