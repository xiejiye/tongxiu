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
exports.runtime = void 0;
exports.POST = POST;
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
exports.runtime = 'nodejs';
const FEISHU_API_BASE = 'https://open.feishu.cn/open-apis';
const TARGET = process.env.ERROR_FEEDBACK_TARGET || 'feishu_bitable';
const APP_ID = process.env.FEISHU_APP_ID || '';
const APP_SECRET = process.env.FEISHU_APP_SECRET || '';
const BITABLE_APP_TOKEN = process.env.FEISHU_BITABLE_APP_TOKEN || '';
const BITABLE_TABLE_ID = process.env.FEISHU_BITABLE_TABLE_ID || '';
const BITABLE_UPLOAD_PARENT_NODE = process.env.FEISHU_BITABLE_UPLOAD_PARENT_NODE || BITABLE_APP_TOKEN;
const UPLOAD_SCREENSHOT = process.env.FEISHU_ERROR_FEEDBACK_UPLOAD_SCREENSHOT === 'true';
const FIELD_NAMES = {
    productCategory: process.env.FEISHU_BITABLE_FIELD_PRODUCT_CATEGORY || '产品分类',
    version: process.env.FEISHU_BITABLE_FIELD_VERSION || '版本',
    type: process.env.FEISHU_BITABLE_FIELD_TYPE || '类型',
    description: process.env.FEISHU_BITABLE_FIELD_DESCRIPTION || '问题描述',
    screenshots: process.env.FEISHU_BITABLE_FIELD_SCREENSHOTS || '截图',
    pageUrl: process.env.FEISHU_BITABLE_FIELD_PAGE_URL || '页面地址',
    userInfo: process.env.FEISHU_BITABLE_FIELD_USER_INFO || '用户信息',
    status: process.env.FEISHU_BITABLE_FIELD_STATUS || '处理状态',
};
const FIELD_ALIASES = {
    [FIELD_NAMES.description]: ['问题描述', 'Bug描述'],
    [FIELD_NAMES.pageUrl]: ['页面地址', '页面 URL', '页面URL', 'URL'],
};
const TYPE_VALUE_ALIASES = {
    UI问题: 'ui问题',
    'UI 问题': 'ui问题',
};
let cachedTenantToken = null;
let cachedUploadParentNode = null;
function summarizeFeedbackError(error) {
    const message = error instanceof Error ? error.message : String(error ?? 'unknown');
    const code = message.match(/\b\d{6,}\b/)?.[0] || null;
    return {
        code,
        message: message.slice(0, 500),
    };
}
function writeFeedbackLog(level, event, details = {}) {
    const entry = {
        timestamp: new Date().toISOString(),
        level,
        event,
        ...details,
    };
    const logFile = String(process.env.ERROR_FEEDBACK_LOG_FILE || '').trim();
    if (logFile) {
        try {
            fs.mkdirSync(path.dirname(logFile), { recursive: true });
            fs.appendFileSync(logFile, `${JSON.stringify(entry)}\n`, 'utf8');
        }
        catch (error) {
            console.warn('[error-feedback] failed to write diagnostic log', summarizeFeedbackError(error));
        }
    }
    const logMethod = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
    logMethod('[error-feedback]', event, details);
}
function safeText(value, fallback = '未填写') {
    const text = typeof value === 'string' ? value.trim() : '';
    return text || fallback;
}
function ensureBitableConfig() {
    const missing = [
        ['ERROR_FEEDBACK_TARGET', TARGET],
        ['FEISHU_APP_ID', APP_ID],
        ['FEISHU_APP_SECRET', APP_SECRET],
        ['FEISHU_BITABLE_APP_TOKEN', BITABLE_APP_TOKEN],
        ['FEISHU_BITABLE_TABLE_ID', BITABLE_TABLE_ID],
    ]
        .filter(([, value]) => !value)
        .map(([key]) => key);
    if (TARGET !== 'feishu_bitable') {
        throw new Error('ERROR_FEEDBACK_TARGET must be feishu_bitable');
    }
    if (missing.length) {
        throw new Error(`Missing feedback config: ${missing.join(', ')}`);
    }
}
async function readJsonResponse(response) {
    const text = await response.text();
    try {
        return JSON.parse(text);
    }
    catch {
        throw new Error(`Feishu API returned non-JSON response: ${response.status} ${text}`);
    }
}
function assertFeishuOk(payload, action) {
    if (payload.code !== 0) {
        throw new Error(`${action} failed: ${payload.code} ${payload.msg || ''}`.trim());
    }
    return payload.data;
}
async function getTenantAccessToken() {
    const now = Date.now();
    if (cachedTenantToken && cachedTenantToken.expiresAt - 60_000 > now) {
        return cachedTenantToken.token;
    }
    const response = await fetch(`${FEISHU_API_BASE}/auth/v3/tenant_access_token/internal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
            app_id: APP_ID,
            app_secret: APP_SECRET,
        }),
    });
    const payload = await readJsonResponse(response);
    if (!response.ok || payload.code !== 0 || !payload.tenant_access_token) {
        throw new Error(`Get tenant_access_token failed: ${payload.code ?? response.status} ${payload.msg || ''}`.trim());
    }
    cachedTenantToken = {
        token: payload.tenant_access_token,
        expiresAt: now + Math.max(60, payload.expire || 7200) * 1000,
    };
    return cachedTenantToken.token;
}
function parseDataUrl(dataUrl) {
    const match = dataUrl.match(/^data:([^;,]+)?;base64,(.+)$/);
    if (!match) {
        throw new Error('Invalid screenshot dataUrl');
    }
    return {
        mimeType: match[1] || 'application/octet-stream',
        buffer: Buffer.from(match[2], 'base64'),
    };
}
async function uploadScreenshot(token, screenshot) {
    if (!screenshot.dataUrl) {
        return null;
    }
    const { mimeType, buffer } = parseDataUrl(screenshot.dataUrl);
    const parentNode = await resolveUploadParentNode(token);
    const fileName = safeText(screenshot.name, `screenshot-${Date.now()}.png`);
    const formData = new FormData();
    formData.set('file_name', fileName);
    formData.set('parent_type', mimeType.startsWith('image/') ? 'bitable_image' : 'bitable_file');
    formData.set('parent_node', parentNode);
    formData.set('size', String(buffer.length));
    formData.set('file', new Blob([buffer], { type: mimeType }), fileName);
    const response = await fetch(`${FEISHU_API_BASE}/drive/v1/medias/upload_all`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
        },
        body: formData,
    });
    const payload = await readJsonResponse(response);
    const data = assertFeishuOk(payload, 'Upload screenshot');
    const fileToken = data?.file_token || data?.media_token;
    if (!fileToken) {
        throw new Error('Upload screenshot failed: missing file_token');
    }
    return {
        file_token: fileToken,
    };
}
async function resolveUploadParentNode(token) {
    if (cachedUploadParentNode) {
        return cachedUploadParentNode;
    }
    if (process.env.FEISHU_BITABLE_UPLOAD_PARENT_NODE) {
        cachedUploadParentNode = BITABLE_UPLOAD_PARENT_NODE;
        return cachedUploadParentNode;
    }
    const response = await fetch(`${FEISHU_API_BASE}/wiki/v2/spaces/get_node?token=${BITABLE_APP_TOKEN}`, {
        headers: {
            Authorization: `Bearer ${token}`,
        },
    });
    const payload = await readJsonResponse(response);
    if (payload.code === 0 &&
        payload.data?.node?.obj_type === 'bitable' &&
        payload.data.node.obj_token) {
        cachedUploadParentNode = payload.data.node.obj_token;
        return cachedUploadParentNode;
    }
    cachedUploadParentNode = BITABLE_UPLOAD_PARENT_NODE;
    return cachedUploadParentNode;
}
function formatJsonBlock(value) {
    if (!value)
        return '无';
    return JSON.stringify(value, null, 2);
}
function buildUserInfoPayload(report) {
    return {
        userInfo: report.userInfo || null,
        orgCode: safeText(report.orgCode, ''),
        userAgent: safeText(report.userAgent, ''),
        language: safeText(report.language, ''),
        timezone: safeText(report.timezone, ''),
    };
}
function buildRecordFields(report, screenshotAttachments) {
    const type = safeText(report.typeLabel || report.type);
    const fields = {
        [FIELD_NAMES.productCategory]: process.env.FEISHU_BITABLE_DEFAULT_PRODUCT_CATEGORY || '网页',
        [FIELD_NAMES.version]: safeText(report.version),
        [FIELD_NAMES.type]: TYPE_VALUE_ALIASES[type] || type,
        [FIELD_NAMES.description]: safeText(report.description),
        [FIELD_NAMES.pageUrl]: safeText(report.pageUrl),
        [FIELD_NAMES.userInfo]: formatJsonBlock(buildUserInfoPayload(report)),
        [FIELD_NAMES.status]: process.env.FEISHU_BITABLE_DEFAULT_STATUS || '待处理',
    };
    if (screenshotAttachments.length) {
        fields[FIELD_NAMES.screenshots] = screenshotAttachments;
    }
    return fields;
}
function resolveBitableFieldName(availableFieldNames, preferredFieldName) {
    if (availableFieldNames.has(preferredFieldName))
        return preferredFieldName;
    const alias = FIELD_ALIASES[preferredFieldName]?.find(fieldName => availableFieldNames.has(fieldName));
    return alias || null;
}
function mapFieldsToExistingBitableSchema(fields, availableFieldNames) {
    return Object.fromEntries(Object.entries(fields).flatMap(([fieldName, value]) => {
        const resolvedFieldName = resolveBitableFieldName(availableFieldNames, fieldName);
        return resolvedFieldName ? [[resolvedFieldName, value]] : [];
    }));
}
async function listBitableFieldNames(token) {
    const response = await fetch(`${FEISHU_API_BASE}/bitable/v1/apps/${BITABLE_APP_TOKEN}/tables/${BITABLE_TABLE_ID}/fields?page_size=100`, {
        headers: {
            Authorization: `Bearer ${token}`,
        },
    });
    const payload = await readJsonResponse(response);
    const data = assertFeishuOk(payload, 'List bitable fields');
    return new Set((data?.items || []).map(item => item.field_name).filter(Boolean));
}
async function createBitableRecord(token, fields) {
    const response = await fetch(`${FEISHU_API_BASE}/bitable/v1/apps/${BITABLE_APP_TOKEN}/tables/${BITABLE_TABLE_ID}/records`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify({ fields }),
    });
    const payload = await readJsonResponse(response);
    return assertFeishuOk(payload, 'Create bitable record');
}
async function POST(request) {
    const requestId = (0, crypto_1.randomUUID)();
    let phase = 'validate-config';
    try {
        ensureBitableConfig();
        phase = 'parse-payload';
        const report = await request.json().catch(() => null);
        if (!report || typeof report !== 'object') {
            writeFeedbackLog('warn', 'invalid-payload', { requestId, phase });
            return Response.json({ error: 'Invalid feedback payload' }, { status: 400 });
        }
        const screenshots = Array.isArray(report.screenshots)
            ? report.screenshots
            : [];
        writeFeedbackLog('info', 'submission-started', {
            requestId,
            target: TARGET,
            screenshotCount: screenshots.length,
            screenshotUploadEnabled: UPLOAD_SCREENSHOT,
        });
        phase = 'get-tenant-token';
        const token = await getTenantAccessToken();
        phase = 'upload-screenshots';
        const screenshotAttachments = UPLOAD_SCREENSHOT
            ? (await Promise.all(screenshots.map(screenshot => uploadScreenshot(token, screenshot).catch(() => null)))).filter((item) => Boolean(item?.file_token))
            : [];
        const configuredFields = buildRecordFields(report, screenshotAttachments);
        let fields = configuredFields;
        let usedSchemaFallback = false;
        phase = 'list-bitable-fields';
        try {
            const availableFieldNames = await listBitableFieldNames(token);
            fields = mapFieldsToExistingBitableSchema(configuredFields, availableFieldNames);
            writeFeedbackLog('info', 'bitable-schema-loaded', {
                requestId,
                availableFieldCount: availableFieldNames.size,
                submittedFieldCount: Object.keys(fields).length,
            });
        }
        catch (error) {
            // Schema discovery only provides alias matching and filters fields that do not exist.
            // Record creation can still succeed when the app has write permission but lacks the
            // broader schema-read scope, so fall back to the explicitly configured field names.
            usedSchemaFallback = true;
            writeFeedbackLog('warn', 'bitable-schema-fallback', {
                requestId,
                ...summarizeFeedbackError(error),
                submittedFieldCount: Object.keys(fields).length,
            });
        }
        phase = 'create-bitable-record';
        const data = await createBitableRecord(token, fields);
        writeFeedbackLog('info', 'submission-completed', {
            requestId,
            usedSchemaFallback,
            uploadedScreenshotCount: screenshotAttachments.length,
            hasRecordId: Boolean(data?.record?.record_id),
        });
        return Response.json({
            ok: true,
            recordId: data?.record?.record_id || null,
            uploadedScreenshots: screenshotAttachments.length,
        });
    }
    catch (error) {
        writeFeedbackLog('error', 'submission-failed', {
            requestId,
            phase,
            ...summarizeFeedbackError(error),
        });
        return Response.json({ error: error?.message || 'Failed to submit feedback' }, { status: 500 });
    }
}
//# sourceMappingURL=route.js.map