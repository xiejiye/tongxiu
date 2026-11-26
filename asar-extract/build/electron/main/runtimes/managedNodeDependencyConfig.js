"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REQUIRED_NODE_DEPENDENCY_NAMES = exports.REQUIRED_NODE_DEPENDENCIES = void 0;
/**
 * Node packages that officev3 provisions into app.getPath('userData')/node_modules.
 *
 * Keep this file pure: runtimeProvisioner imports it without loading Electron.
 */
exports.REQUIRED_NODE_DEPENDENCIES = {
    '@napi-rs/canvas': '1.0.9',
    docx: '9.5.1',
    'image-size': '2.0.4',
    jszip: '3.10.2',
    'pdfjs-dist': '5.7.284',
    pngjs: '7.0.0',
    pptxgenjs: '4.0.1',
};
exports.REQUIRED_NODE_DEPENDENCY_NAMES = Object.keys(exports.REQUIRED_NODE_DEPENDENCIES);
//# sourceMappingURL=managedNodeDependencyConfig.js.map