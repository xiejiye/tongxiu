"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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

// src/main/entry.ts
var import_node_module = require("node:module");
var import_node_path2 = __toESM(require("node:path"));
var import_electron = require("electron");

// src/main/shell/electronEnvironment.ts
var import_node_fs = require("node:fs");
var import_node_path = __toESM(require("node:path"));
var import_node_util = require("node:util");
function loadFile(environment, filePath, override) {
  if (!(0, import_node_fs.existsSync)(filePath)) return;
  const values = (0, import_node_util.parseEnv)((0, import_node_fs.readFileSync)(filePath, "utf8"));
  for (const [key, value] of Object.entries(values)) {
    if (override || environment[key] === void 0) environment[key] = value;
  }
}
function loadClientElectronEnvironment({
  appPath,
  isPackaged,
  resourcesPath,
  environment = process.env
}) {
  if (isPackaged) {
    const packaged = import_node_path.default.join(appPath, ".env.electron");
    const legacy = resourcesPath && import_node_path.default.join(resourcesPath, "electron-env");
    const filePath = (0, import_node_fs.existsSync)(packaged) ? packaged : legacy && (0, import_node_fs.existsSync)(legacy) ? legacy : null;
    if (!filePath) throw new Error("Missing packaged Electron environment");
    const values = (0, import_node_util.parseEnv)((0, import_node_fs.readFileSync)(filePath, "utf8"));
    for (const key of ["NEXT_PUBLIC_LOGIN_URL", "NEXT_PUBLIC_API_URL"]) {
      try {
        const value = values[key];
        if (!value) throw new Error();
        const url = new URL(value);
        if (url.protocol !== "https:" || url.username || url.password) throw new Error();
      } catch {
        throw new Error(`Invalid packaged Electron environment: ${key}`);
      }
    }
    Object.assign(environment, values);
    environment.RACCOON_PACKAGING_PROFILE = values.RACCOON_PACKAGING_PROFILE || "production";
    return environment;
  }
  if (resourcesPath) loadFile(environment, import_node_path.default.join(resourcesPath, "electron-env"), false);
  loadFile(environment, import_node_path.default.join(appPath, ".env.electron"), false);
  loadFile(environment, import_node_path.default.join(appPath, ".env.electron.local"), true);
  const enterpriseId = environment.RACCOON_ENTERPRISE;
  if (enterpriseId && enterpriseId !== "raccoon" && /^[a-z][a-z0-9-]{0,47}$/.test(enterpriseId)) {
    const file = import_node_path.default.resolve(appPath, "../enterprise", enterpriseId, ".env.local");
    if ((0, import_node_fs.existsSync)(file)) {
      for (const [key, value] of Object.entries((0, import_node_util.parseEnv)((0, import_node_fs.readFileSync)(file, "utf8"))))
        if (key.startsWith("FEISHU_") || key === "ERROR_FEEDBACK_TARGET") environment[key] = value;
    }
  }
  return environment;
}

// src/main/entry.ts
var browserHost = process.argv.includes("--raccoon-browser-host");
var preview = process.argv.includes("--preview") || process.argv.includes("--live-profile");
var client = process.argv.includes("--client") || process.argv.includes("--client-profile");
if (preview && client) throw new Error("\u4E0D\u80FD\u540C\u65F6\u9009\u62E9\u5BA2\u6237\u7AEF\u4E0E\u9884\u89C8\u6A21\u5F0F");
var openClient = client || import_electron.app.isPackaged && !preview;
if (!browserHost && openClient)
  loadClientElectronEnvironment({
    appPath: import_electron.app.getAppPath(),
    isPackaged: import_electron.app.isPackaged,
    resourcesPath: process.resourcesPath
  });
(0, import_node_module.createRequire)(__filename)(
  browserHost ? import_node_path2.default.join(
    import_electron.app.isPackaged ? process.resourcesPath : import_node_path2.default.join(import_electron.app.getAppPath(), "build-resources"),
    "browser-tools/electron/host.cjs"
  ) : openClient ? "./client-main.cjs" : "./main.cjs"
);
