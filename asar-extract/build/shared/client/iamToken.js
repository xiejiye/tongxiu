"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isIamToken = isIamToken;
exports.iamTokenIsValid = iamTokenIsValid;
const jwt_decode_1 = require("jwt-decode");
/** Protocol recognition only. Signatures and account status are verified by the server. */
function isIamToken(token) {
    try {
        const { iss } = (0, jwt_decode_1.jwtDecode)(token);
        return typeof iss === 'string' && iss.endsWith('/iam');
    }
    catch {
        return false;
    }
}
function iamTokenIsValid(token, issuer) {
    try {
        const { iss, sub, exp } = (0, jwt_decode_1.jwtDecode)(token);
        return (iss === issuer &&
            typeof sub === 'string' &&
            !!sub.trim() &&
            typeof exp === 'number' &&
            Number.isFinite(exp) &&
            exp > Date.now() / 1000 &&
            !Number.isNaN(new Date(exp * 1000).getTime()));
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=iamToken.js.map