"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildPairingQrText = buildPairingQrText;
exports.isPairingExpired = isPairingExpired;
function buildPairingQrText(pairing) {
    if (!pairing.pairingId.trim() || !pairing.qrNonce.trim() || !Date.parse(pairing.expiresAt)) {
        throw new Error('二维码数据不完整');
    }
    return JSON.stringify({
        type: 'desktop_relay_pairing',
        pairing_id: pairing.pairingId,
        qr_nonce: pairing.qrNonce,
        purpose: 'desktop_relay',
        expires_at: pairing.expiresAt,
    });
}
function isPairingExpired(expiresAt, now = new Date()) {
    return Date.parse(expiresAt) <= now.getTime();
}
//# sourceMappingURL=pairingPayload.js.map