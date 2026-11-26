"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.KdocsConnector = void 0;
const path = __importStar(require("node:path"));
const electron_1 = require("electron");
const tmeetConnector_1 = require("./tmeetConnector");
const cliManager_1 = require("../data-sources/cliManager");
const COMMANDS = {
    check: () => (0, cliManager_1.checkCli)('kdocs'),
    install: () => (0, cliManager_1.installCli)('kdocs'),
    auth: signal => (0, cliManager_1.authCli)('kdocs', undefined, undefined, { signal }),
    logout: () => (0, cliManager_1.disconnectCli)('kdocs'),
};
class KdocsConnector extends tmeetConnector_1.CliAccountConnector {
    constructor(commands = COMMANDS, statePath = path.join(electron_1.app.getPath('userData'), 'connectors', 'kdocs', 'connection.json')) {
        super('kdocs', '金山文档', commands, statePath);
    }
}
exports.KdocsConnector = KdocsConnector;
//# sourceMappingURL=kdocsConnector.js.map