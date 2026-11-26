"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.__test__ = exports.VolcAsrCompression = exports.VolcAsrSerialization = exports.VolcAsrMessageFlags = exports.VolcAsrMessageType = exports.VOLC_ASR_HEADER_SIZE_WORDS = exports.VOLC_ASR_PROTOCOL_VERSION = void 0;
exports.buildFullClientRequest = buildFullClientRequest;
exports.buildAudioOnlyRequest = buildAudioOnlyRequest;
exports.parseVolcAsrMessage = parseVolcAsrMessage;
const node_zlib_1 = require("node:zlib");
exports.VOLC_ASR_PROTOCOL_VERSION = 0b0001;
exports.VOLC_ASR_HEADER_SIZE_WORDS = 0b0001;
exports.VolcAsrMessageType = {
    FULL_CLIENT_REQUEST: 0b0001,
    AUDIO_ONLY_REQUEST: 0b0010,
    FULL_SERVER_RESPONSE: 0b1001,
    ERROR_RESPONSE: 0b1111,
};
exports.VolcAsrMessageFlags = {
    NO_SEQUENCE: 0b0000,
    POSITIVE_SEQUENCE: 0b0001,
    LAST_NO_SEQUENCE: 0b0010,
    LAST_WITH_SEQUENCE: 0b0011,
};
exports.VolcAsrSerialization = {
    NONE: 0b0000,
    JSON: 0b0001,
};
exports.VolcAsrCompression = {
    NONE: 0b0000,
    GZIP: 0b0001,
};
function createHeader(messageType, flags, serialization, compression) {
    return Buffer.from([
        (exports.VOLC_ASR_PROTOCOL_VERSION << 4) | exports.VOLC_ASR_HEADER_SIZE_WORDS,
        (messageType << 4) | flags,
        (serialization << 4) | compression,
        0x00,
    ]);
}
function buildPayloadPacket(header, payload) {
    const packet = Buffer.alloc(header.length + 4 + payload.length);
    header.copy(packet, 0);
    packet.writeUInt32BE(payload.length, header.length);
    payload.copy(packet, header.length + 4);
    return packet;
}
function buildFullClientRequest(request, options = {}) {
    const useGzip = options.gzip !== false;
    const rawPayload = Buffer.from(JSON.stringify(request), 'utf8');
    const payload = useGzip ? (0, node_zlib_1.gzipSync)(rawPayload) : rawPayload;
    const header = createHeader(exports.VolcAsrMessageType.FULL_CLIENT_REQUEST, exports.VolcAsrMessageFlags.NO_SEQUENCE, exports.VolcAsrSerialization.JSON, useGzip ? exports.VolcAsrCompression.GZIP : exports.VolcAsrCompression.NONE);
    return buildPayloadPacket(header, payload);
}
function buildAudioOnlyRequest(audio, options = {}) {
    const useGzip = options.gzip !== false;
    const rawPayload = Buffer.from(audio);
    if (options.last && rawPayload.length === 0) {
        const header = createHeader(exports.VolcAsrMessageType.AUDIO_ONLY_REQUEST, exports.VolcAsrMessageFlags.LAST_NO_SEQUENCE, exports.VolcAsrSerialization.NONE, exports.VolcAsrCompression.NONE);
        return buildPayloadPacket(header, Buffer.alloc(0));
    }
    const payload = useGzip ? (0, node_zlib_1.gzipSync)(rawPayload) : rawPayload;
    const header = createHeader(exports.VolcAsrMessageType.AUDIO_ONLY_REQUEST, options.last ? exports.VolcAsrMessageFlags.LAST_NO_SEQUENCE : exports.VolcAsrMessageFlags.NO_SEQUENCE, exports.VolcAsrSerialization.NONE, useGzip ? exports.VolcAsrCompression.GZIP : exports.VolcAsrCompression.NONE);
    return buildPayloadPacket(header, payload);
}
function decodePayload(payload, serialization, compression) {
    const inflated = compression === exports.VolcAsrCompression.GZIP ? (0, node_zlib_1.gunzipSync)(payload) : payload;
    if (serialization !== exports.VolcAsrSerialization.JSON) {
        return inflated;
    }
    const text = inflated.toString('utf8');
    return text ? JSON.parse(text) : null;
}
function bufferFromWebSocketData(data) {
    if (Buffer.isBuffer(data))
        return data;
    if (Array.isArray(data))
        return Buffer.concat(data);
    return Buffer.from(data);
}
function parseVolcAsrMessage(data) {
    const buffer = bufferFromWebSocketData(data);
    if (buffer.length < 8) {
        throw new Error('Volc ASR message is too short.');
    }
    const headerSize = (buffer[0] & 0x0f) * 4;
    const messageType = buffer[1] >> 4;
    const flags = buffer[1] & 0x0f;
    const serialization = buffer[2] >> 4;
    const compression = buffer[2] & 0x0f;
    if (headerSize < 4 || buffer.length < headerSize + 4) {
        throw new Error('Volc ASR message header is invalid.');
    }
    let offset = headerSize;
    if (messageType === exports.VolcAsrMessageType.ERROR_RESPONSE) {
        if (buffer.length < offset + 8) {
            throw new Error('Volc ASR error message is invalid.');
        }
        const code = buffer.readUInt32BE(offset);
        offset += 4;
        const size = buffer.readUInt32BE(offset);
        offset += 4;
        const payloadBuffer = buffer.subarray(offset, offset + size);
        let payload;
        let message = payloadBuffer.toString('utf8');
        try {
            payload = decodePayload(payloadBuffer, serialization, compression);
            if (payload && typeof payload === 'object') {
                message = String(payload.message || payload.Message || payload.error || message);
            }
        }
        catch {
            /* keep raw message */
        }
        return { type: 'error', code, message, payload };
    }
    if (messageType !== exports.VolcAsrMessageType.FULL_SERVER_RESPONSE) {
        throw new Error(`Unsupported Volc ASR message type: ${messageType}.`);
    }
    let sequence;
    if (flags === exports.VolcAsrMessageFlags.POSITIVE_SEQUENCE ||
        flags === exports.VolcAsrMessageFlags.LAST_WITH_SEQUENCE) {
        if (buffer.length < offset + 4) {
            throw new Error('Volc ASR response sequence is missing.');
        }
        sequence = buffer.readInt32BE(offset);
        offset += 4;
    }
    if (buffer.length < offset + 4) {
        throw new Error('Volc ASR response payload size is missing.');
    }
    const size = buffer.readUInt32BE(offset);
    offset += 4;
    const payloadBuffer = buffer.subarray(offset, offset + size);
    const payload = decodePayload(payloadBuffer, serialization, compression);
    return {
        type: 'response',
        sequence,
        final: flags === exports.VolcAsrMessageFlags.LAST_NO_SEQUENCE ||
            flags === exports.VolcAsrMessageFlags.LAST_WITH_SEQUENCE,
        payload,
    };
}
exports.__test__ = {
    createHeader,
    decodePayload,
};
//# sourceMappingURL=volcAsrProtocol.js.map