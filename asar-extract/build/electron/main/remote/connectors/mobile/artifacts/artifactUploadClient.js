"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.uploadArtifactFile = uploadArtifactFile;
const node_fs_1 = require("node:fs");
const promises_1 = require("node:dns/promises");
const node_stream_1 = require("node:stream");
const attachmentSecurity_1 = require("../attachments/attachmentSecurity");
async function uploadArtifactFile(uploadUrl, artifact, options = {}) {
    const url = validateUploadUrl(uploadUrl);
    await (0, attachmentSecurity_1.validateDownloadUrl)(url, false, options.resolveHost ||
        (async (hostname) => (await (0, promises_1.lookup)(hostname, { all: true })).map(entry => entry.address)));
    const body = node_stream_1.Readable.toWeb((0, node_fs_1.createReadStream)(artifact.absolutePath));
    let response;
    try {
        response = await (options.fetchImpl || fetch)(url, {
            method: 'PUT',
            headers: {
                'Content-Type': artifact.mimeType,
                'Content-Length': String(artifact.sizeBytes),
            },
            body,
            duplex: 'half',
            redirect: 'error',
            signal: options.signal,
        });
    }
    catch {
        throw new Error('ARTIFACT_STORAGE_UPLOAD_FAILED');
    }
    if (!response.ok)
        throw new Error('ARTIFACT_STORAGE_UPLOAD_FAILED');
}
function validateUploadUrl(value) {
    let url;
    try {
        url = new URL(value);
    }
    catch {
        throw new Error('ARTIFACT_UPLOAD_URL_INVALID');
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('ARTIFACT_UPLOAD_URL_INVALID');
    }
    return url.toString();
}
//# sourceMappingURL=artifactUploadClient.js.map