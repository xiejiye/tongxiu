"use strict";
/**
 * Browser Connector — release-time configuration.
 *
 * SINGLE place to fill in when the extension is published. Until then production
 * fails closed (no extension may connect) and the settings card shows no install
 * button. Dev is unaffected (it accepts any unpacked extension; see main.ts).
 *
 * At gray-release:
 *   1. Submit `browser-extension/dist` to the Chrome Web Store (unlisted).
 *   2. Put the published extension id into PUBLISHED_EXTENSION_IDS.
 *   3. Put the unlisted install/listing URL into INSTALL_GUIDE_URL.
 *   4. Repeat per store (Edge Add-ons) as those land.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.INSTALL_GUIDE_URL = exports.PUBLISHED_EXTENSION_IDS = void 0;
/** Fixed extension ids of the published connector (Chrome / Edge). Empty until
 *  the Web Store submission is approved. Merged into the daemon allowlist. */
exports.PUBLISHED_EXTENSION_IDS = [
    'oeopoepmmopgefhamiofdmbkjkeadblh',
    // 'abcdefghijklmnopabcdefghijklmnop', // Chrome Web Store (fill after submission)
];
/** Public install/help URL shown by the settings card ("查看安装说明"). Empty →
 *  the card renders no button (no dead link). Point at the unlisted listing or a
 *  public help page once available. */
exports.INSTALL_GUIDE_URL = 'https://chromewebstore.google.com/detail/office-raccoon-browser-co/oeopoepmmopgefhamiofdmbkjkeadblh?hl=zh-CN';
//# sourceMappingURL=browserConnectorRelease.js.map