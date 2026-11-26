"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureLaiyeAdpInstalled = ensureLaiyeAdpInstalled;
const connectorPackageInstaller_1 = require("./connectorPackageInstaller");
const laiyeAdpConnector_1 = require("./laiyeAdpConnector");
const runtimeResourceIndex_1 = require("../runtimes/runtimeResourceIndex");
async function ensureLaiyeAdpInstalled() {
    try {
        await (0, connectorPackageInstaller_1.ensureConnectorPackage)({
            root: (0, laiyeAdpConnector_1.laiyeAdpRuntimeRoot)(),
            resource: (0, laiyeAdpConnector_1.laiyeAdpResource)(),
            client: (0, runtimeResourceIndex_1.getRuntimeResourceClient)(),
            healthCheck: laiyeAdpConnector_1.checkLaiyeAdpInstallation,
        });
    }
    catch {
        throw new Error('CONNECTOR_RUNTIME_INSTALL_FAILED');
    }
}
//# sourceMappingURL=laiyeAdpInstaller.js.map