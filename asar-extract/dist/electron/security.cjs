"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main/shell/security.ts
var security_exports = {};
__export(security_exports, {
  SHELL_CSP: () => SHELL_CSP,
  isShellUrl: () => isShellUrl,
  isTrustedStatusSender: () => isTrustedStatusSender,
  resolveCloudAssetFallback: () => resolveCloudAssetFallback,
  resolveLegacyWorkbenchRedirect: () => resolveLegacyWorkbenchRedirect,
  resolveRendererAsset: () => resolveRendererAsset,
  shellWebPreferences: () => shellWebPreferences
});
module.exports = __toCommonJS(security_exports);
var import_node_path = __toESM(require("node:path"));

// src/shared/shell/contracts.ts
var SHELL_SCHEME = "raccoon-desktop";
var SHELL_HOST = "shell";
var SHELL_URL = `${SHELL_SCHEME}://${SHELL_HOST}/`;

// src/main/shell/security.ts
function isShellUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === `${SHELL_SCHEME}:` && url.host === SHELL_HOST && !url.username && !url.password;
  } catch {
    return false;
  }
}
function resolveRendererAsset(root, value, paths = import_node_path.default) {
  if (!isShellUrl(value)) return null;
  try {
    const pathname = decodeURIComponent(new URL(value).pathname);
    if (pathname.includes("\\") || pathname.includes("\0")) return null;
    const relativeName = pathname.endsWith("/") ? `${pathname}index.html` : import_node_path.default.posix.extname(pathname) ? pathname : `${pathname}/index.html`;
    const candidate = paths.resolve(root, `.${relativeName}`);
    const relative = paths.relative(root, candidate);
    if (!relative || paths.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${paths.sep}`))
      return null;
    return candidate;
  } catch {
    return null;
  }
}
function resolveLegacyWorkbenchRedirect(value) {
  if (!isShellUrl(value)) return null;
  try {
    const url = new URL(value);
    if (import_node_path.default.posix.extname(url.pathname)) return null;
    const mappings = [
      { pattern: /^\/chat\/([^/]+)\/?$/, route: "chat", keys: ["id"] },
      { pattern: /^\/assets\/([^/]+)\/?$/, route: "assets", keys: ["uuid"] },
      {
        pattern: /^\/workspace\/([^/]+)\/([^/]+)\/?$/,
        route: "workspace",
        keys: ["workspaceId", "documentId"]
      }
    ];
    for (const mapping of mappings) {
      const match = url.pathname.match(mapping.pattern);
      if (!match) continue;
      const params = new URLSearchParams(url.search);
      mapping.keys.forEach((key, index) => params.set(key, decodeURIComponent(match[index + 1])));
      return `${SHELL_URL}${mapping.route}/?${params.toString()}`;
    }
    return null;
  } catch {
    return null;
  }
}
function resolveCloudAssetFallback(root, value, paths = import_node_path.default) {
  if (!isShellUrl(value)) return null;
  try {
    const pathname = decodeURIComponent(new URL(value).pathname);
    if (pathname.includes("\\") || pathname.includes("\0") || pathname.split("/").includes("..") || pathname.startsWith("/_next/") || pathname.startsWith("/cloud-assets/") || pathname.startsWith("/api/") || !import_node_path.default.posix.extname(pathname))
      return null;
    const candidate = paths.resolve(root, `./cloud-assets${pathname}`);
    const relative = paths.relative(root, candidate);
    if (!relative || paths.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${paths.sep}`))
      return null;
    return candidate;
  } catch {
    return null;
  }
}
function isTrustedStatusSender({
  senderId,
  windowId,
  senderFrame,
  mainFrame,
  url
}) {
  return senderId === windowId && senderFrame != null && senderFrame === mainFrame && isShellUrl(url);
}
function shellWebPreferences(preload) {
  return {
    preload,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true
  };
}
var SHELL_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; frame-ancestors 'none'";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SHELL_CSP,
  isShellUrl,
  isTrustedStatusSender,
  resolveCloudAssetFallback,
  resolveLegacyWorkbenchRedirect,
  resolveRendererAsset,
  shellWebPreferences
});
