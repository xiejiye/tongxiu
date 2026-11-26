"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientAccountProfile = clientAccountProfile;
// Account fields deliberately reject C0 controls and DEL.
// eslint-disable-next-line no-control-regex
const ACCOUNT_CONTROL_CHARACTERS = /[\x00-\x1f\x7f]/;
function clientAccountProfile(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('账户资料无效');
    const source = value;
    if (typeof source.id !== 'string' ||
        !source.id.trim() ||
        source.id.length > 256 ||
        ACCOUNT_CONTROL_CHARACTERS.test(source.id))
        throw new Error('账户资料无效');
    const name = source.name === undefined ? '' : source.name;
    if (typeof name !== 'string' || name.length > 512 || ACCOUNT_CONTROL_CHARACTERS.test(name))
        throw new Error('账户资料无效');
    // Missing display names stay empty. The view may use Office's neutral Raccoon
    // fallback, but must not derive a display name from private phone/email fields.
    // 2C 新账号可能没有选中身份；与 getWebAuth 保持一致，缺省为个人身份。
    const identity = source.officeIdentity ?? source.office_identity ?? 'personal';
    const organizations = source.organizations ?? source.orgs;
    const allowedOrganizations = Array.isArray(organizations)
        ? organizations.slice(0, 100).flatMap(value => {
            if (!value || typeof value !== 'object' || Array.isArray(value))
                return [];
            const item = value;
            const code = item.code, name = item.name;
            if (typeof code !== 'string' ||
                !code.trim() ||
                code.length > 255 ||
                typeof name !== 'string' ||
                !name.trim() ||
                name.length > 512 ||
                ACCOUNT_CONTROL_CHARACTERS.test(code) ||
                ACCOUNT_CONTROL_CHARACTERS.test(name) ||
                !['admin', 'user'].includes(String(item.user_role)) ||
                !['office', 'code'].includes(String(item.product_line)) ||
                typeof item.user_status !== 'string')
                return [];
            return [
                {
                    code: code.trim(),
                    name: name.trim(),
                    user_role: item.user_role,
                    user_status: item.user_status,
                    product_line: item.product_line,
                },
            ];
        })
        : undefined;
    const device = source.trustedDevice ?? source.trusted_device;
    let trustedDevice;
    if (device && typeof device === 'object' && !Array.isArray(device)) {
        const data = device;
        const sessionId = data.sessionId ?? data.session_id;
        const needsBind = data.needsBind ?? data.needs_bind;
        if (typeof sessionId === 'string' &&
            sessionId.trim() &&
            sessionId.length <= 512 &&
            !ACCOUNT_CONTROL_CHARACTERS.test(sessionId) &&
            typeof needsBind === 'boolean' &&
            typeof data.trusted === 'boolean') {
            trustedDevice = { sessionId: sessionId.trim(), needsBind, trusted: data.trusted };
        }
    }
    return {
        ...(allowedOrganizations?.length ? { organizations: allowedOrganizations } : {}),
        ...(trustedDevice ? { trustedDevice } : {}),
        ...(typeof source.accessAllowed === 'boolean'
            ? { accessAllowed: source.accessAllowed } : {}),
        id: source.id.trim(),
        name: name.trim(),
        ...(typeof identity === 'string' &&
            identity.length <= 1024 &&
            !ACCOUNT_CONTROL_CHARACTERS.test(identity)
            ? { officeIdentity: identity.trim() || 'personal' }
            : {}),
    };
}
//# sourceMappingURL=accountProfile.js.map