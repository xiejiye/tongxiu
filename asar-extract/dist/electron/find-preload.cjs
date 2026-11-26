"use strict";

// src/preload/find.ts
var import_electron = require("electron");

// src/preload/api/find-api.ts
function createFindAPI(ipc) {
  return Object.freeze({
    query: (text, options) => ipc.send("find:query", text, options || {}),
    stop: () => ipc.send("find:stop"),
    close: () => ipc.send("find:close"),
    onOpen(callback) {
      const listener = () => callback();
      ipc.on("find:open", listener);
      return () => ipc.removeListener("find:open", listener);
    },
    onLanguageUpdated(callback) {
      const listener = (_event, language) => {
        if (language === "zh" || language === "en" || language === "ja") callback(language);
      };
      ipc.on("desktop-client:language-updated", listener);
      return () => ipc.removeListener("desktop-client:language-updated", listener);
    },
    onResult(callback) {
      const listener = (_event, value) => {
        if (!value || ![value.requestId, value.activeMatchOrdinal, value.matches].every(
          (item) => typeof item === "number" && Number.isSafeInteger(item) && item >= 0
        ))
          return;
        callback({
          requestId: value.requestId,
          activeMatchOrdinal: value.activeMatchOrdinal,
          matches: value.matches
        });
      };
      ipc.on("find:result", listener);
      return () => ipc.removeListener("find:result", listener);
    }
  });
}

// src/preload/find.ts
import_electron.contextBridge.exposeInMainWorld("electronAPI", Object.freeze({ find: createFindAPI(import_electron.ipcRenderer) }));
