"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRasterImageDimensions = getRasterImageDimensions;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_START_OF_FRAME_MARKERS = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);
function validDimensions(width, height, animated = false) {
    return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0
        ? { width, height, animated }
        : null;
}
function parsePngDimensions(buffer) {
    if (buffer.length < 33 ||
        !buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE) ||
        buffer.readUInt32BE(8) !== 13 ||
        buffer.toString('ascii', 12, 16) !== 'IHDR') {
        return null;
    }
    const dimensions = validDimensions(buffer.readUInt32BE(16), buffer.readUInt32BE(20));
    if (!dimensions)
        return null;
    let offset = 8;
    while (offset + 12 <= buffer.length) {
        const chunkLength = buffer.readUInt32BE(offset);
        const chunkEnd = offset + 12 + chunkLength;
        if (!Number.isSafeInteger(chunkEnd) || chunkEnd > buffer.length)
            return null;
        const chunkType = buffer.toString('ascii', offset + 4, offset + 8);
        if (chunkType === 'acTL')
            return { ...dimensions, animated: true };
        if (chunkType === 'IDAT' || chunkType === 'IEND')
            return dimensions;
        offset = chunkEnd;
    }
    return dimensions;
}
function skipGifSubBlocks(buffer, startOffset) {
    let offset = startOffset;
    while (offset < buffer.length) {
        const blockLength = buffer[offset];
        offset += 1;
        if (blockLength === 0)
            return offset;
        if (offset + blockLength > buffer.length)
            return null;
        offset += blockLength;
    }
    return null;
}
function parseGifDimensions(buffer) {
    const signature = buffer.toString('ascii', 0, 6);
    if (buffer.length < 13 || (signature !== 'GIF87a' && signature !== 'GIF89a'))
        return null;
    const dimensions = validDimensions(buffer.readUInt16LE(6), buffer.readUInt16LE(8));
    if (!dimensions)
        return null;
    const packedFields = buffer[10];
    let offset = 13;
    if (packedFields & 0x80) {
        offset += 3 * 2 ** ((packedFields & 0x07) + 1);
    }
    let frameCount = 0;
    while (offset < buffer.length) {
        const introducer = buffer[offset];
        if (introducer === 0x3b)
            return { ...dimensions, animated: frameCount > 1 };
        if (introducer === 0x21) {
            if (offset + 2 > buffer.length)
                return null;
            const nextOffset = skipGifSubBlocks(buffer, offset + 2);
            if (nextOffset === null)
                return null;
            offset = nextOffset;
            continue;
        }
        if (introducer !== 0x2c || offset + 10 > buffer.length)
            return null;
        frameCount += 1;
        const imagePackedFields = buffer[offset + 9];
        offset += 10;
        if (imagePackedFields & 0x80) {
            offset += 3 * 2 ** ((imagePackedFields & 0x07) + 1);
        }
        if (offset >= buffer.length)
            return null;
        offset += 1;
        const nextOffset = skipGifSubBlocks(buffer, offset);
        if (nextOffset === null)
            return null;
        offset = nextOffset;
    }
    return null;
}
function parseJpegDimensions(buffer) {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8)
        return null;
    let offset = 2;
    while (offset + 1 < buffer.length) {
        while (offset < buffer.length && buffer[offset] === 0xff)
            offset += 1;
        if (offset >= buffer.length)
            return null;
        const marker = buffer[offset];
        offset += 1;
        if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9))
            continue;
        if (offset + 2 > buffer.length)
            return null;
        const segmentLength = buffer.readUInt16BE(offset);
        if (segmentLength < 2 || offset + segmentLength > buffer.length)
            return null;
        if (JPEG_START_OF_FRAME_MARKERS.has(marker)) {
            if (segmentLength < 7)
                return null;
            return validDimensions(buffer.readUInt16BE(offset + 5), buffer.readUInt16BE(offset + 3));
        }
        if (marker === 0xda)
            return null;
        offset += segmentLength;
    }
    return null;
}
function readUInt24LE(buffer, offset) {
    return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
}
function parseWebpDimensions(buffer) {
    if (buffer.length < 20 ||
        buffer.toString('ascii', 0, 4) !== 'RIFF' ||
        buffer.toString('ascii', 8, 12) !== 'WEBP') {
        return null;
    }
    let offset = 12;
    let dimensions = null;
    let animated = false;
    while (offset + 8 <= buffer.length) {
        const chunkType = buffer.toString('ascii', offset, offset + 4);
        const chunkSize = buffer.readUInt32LE(offset + 4);
        const dataOffset = offset + 8;
        const dataEnd = dataOffset + chunkSize;
        if (!Number.isSafeInteger(dataEnd) || dataEnd > buffer.length)
            return null;
        if (chunkType === 'ANIM' || chunkType === 'ANMF')
            animated = true;
        if (chunkType === 'VP8X' && chunkSize >= 10) {
            dimensions = validDimensions(readUInt24LE(buffer, dataOffset + 4) + 1, readUInt24LE(buffer, dataOffset + 7) + 1);
            animated ||= Boolean(buffer[dataOffset] & 0x02);
        }
        if (!dimensions &&
            chunkType === 'VP8 ' &&
            chunkSize >= 10 &&
            buffer[dataOffset + 3] === 0x9d &&
            buffer[dataOffset + 4] === 0x01 &&
            buffer[dataOffset + 5] === 0x2a) {
            dimensions = validDimensions(buffer.readUInt16LE(dataOffset + 6) & 0x3fff, buffer.readUInt16LE(dataOffset + 8) & 0x3fff);
        }
        if (!dimensions && chunkType === 'VP8L' && chunkSize >= 5 && buffer[dataOffset] === 0x2f) {
            const bits = buffer.readUInt32LE(dataOffset + 1);
            dimensions = validDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
        }
        offset = dataEnd + (chunkSize % 2);
    }
    return dimensions ? { ...dimensions, animated } : null;
}
function getRasterImageDimensions(buffer) {
    return (parsePngDimensions(buffer) ||
        parseGifDimensions(buffer) ||
        parseJpegDimensions(buffer) ||
        parseWebpDimensions(buffer));
}
//# sourceMappingURL=spreadsheetImageDimensions.js.map