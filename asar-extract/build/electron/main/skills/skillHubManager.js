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
exports.listSkillHubSkills = listSkillHubSkills;
exports.listSkillHubCategories = listSkillHubCategories;
exports.reportSkillHubSkillUsage = reportSkillHubSkillUsage;
exports.listSkillHubCatalog = listSkillHubCatalog;
exports.getSkillHubSkillDetail = getSkillHubSkillDetail;
exports.extractSkillHubZip = extractSkillHubZip;
exports.installSkillHubSkill = installSkillHubSkill;
exports.ensureSkillHubSkillInstalled = ensureSkillHubSkillInstalled;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs/promises"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const skillClientAuth_1 = require("./skillClientAuth");
const skillManager_1 = require("./skillManager");
const skillZip_1 = require("./skillZip");
const teamServiceBaseUrl_1 = require("../../../src/lib/teamServiceBaseUrl");
const boxAgentProfilePath_1 = require("../agent/boxAgentProfilePath");
const archiveDownload_1 = require("../downloads/archiveDownload");
const MARKET_PREFIX = '/api/market';
const SHARED_CATEGORY_PATH = '/api/client/v1/skill-categories';
const SKILL_USAGE_PATH = '/api/client/v1/metrics';
const REQUEST_TIMEOUT_MS = 30_000;
const SKILL_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function requireBaseUrl() {
    const baseUrl = (0, teamServiceBaseUrl_1.resolveTeamServiceBaseUrl)();
    if (!baseUrl) {
        throw new Error('SkillHub 服务未配置');
    }
    return baseUrl;
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function requireString(value, field, allowEmpty = false) {
    if (typeof value !== 'string' || (!allowEmpty && !value.trim())) {
        throw new Error(`SkillHub 响应字段 ${field} 无效`);
    }
    return value;
}
function requireNonNegativeInteger(value, field) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new Error(`SkillHub 响应字段 ${field} 无效`);
    }
    return value;
}
function requirePositiveInteger(value, field) {
    const number = requireNonNegativeInteger(value, field);
    if (number < 1)
        throw new Error(`SkillHub 响应字段 ${field} 无效`);
    return number;
}
function requireStringArray(value, field) {
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
        throw new Error(`SkillHub 响应字段 ${field} 无效`);
    }
    return value;
}
function requireNullableString(value, field) {
    if (value === null)
        return null;
    return requireString(value, field, true);
}
function requireNullableNonNegativeInteger(value, field) {
    if (value === null)
        return null;
    return requireNonNegativeInteger(value, field);
}
function parseMarketSkill(value) {
    if (!isRecord(value))
        throw new Error('SkillHub 技能响应无效');
    const slug = requireString(value.slug, 'skill.slug');
    if (!SKILL_SLUG_RE.test(slug))
        throw new Error('SkillHub 响应字段 skill.slug 无效');
    const iconKey = value.iconKey;
    if (iconKey !== null && iconKey !== undefined && typeof iconKey !== 'string') {
        throw new Error('SkillHub 响应字段 skill.iconKey 无效');
    }
    const id = requireString(value.id, 'skill.id');
    if (!UUID_RE.test(id))
        throw new Error('SkillHub 响应字段 skill.id 无效');
    return {
        id,
        slug,
        name: requireString(value.name, 'skill.name'),
        description: requireString(value.description, 'skill.description', true),
        iconKey: typeof iconKey === 'string' ? iconKey : null,
        categoryId: value.categoryId === null || value.categoryId === undefined
            ? null
            : requireString(value.categoryId, 'skill.categoryId'),
        category: typeof value.category === 'string' ? value.category : undefined,
        publisherHandle: requireString(value.publisherHandle, 'skill.publisherHandle'),
        publisherDisplayName: requireString(value.publisherDisplayName, 'skill.publisherDisplayName'),
        downloadCount: requireNonNegativeInteger(value.downloadCount, 'skill.downloadCount'),
        currentVersion: requireString(value.currentVersion, 'skill.currentVersion'),
        publishedAt: requireNonNegativeInteger(value.publishedAt, 'skill.publishedAt'),
        platforms: requireStringArray(value.platforms, 'skill.platforms'),
        riskLabels: requireStringArray(value.riskLabels, 'skill.riskLabels'),
    };
}
function parseSharedSkillCategory(value) {
    if (!isRecord(value))
        throw new Error('SkillHub 分类响应无效');
    return {
        id: requireString(value.id, 'category.id'),
        name: requireString(value.name, 'category.name'),
        sortOrder: requireNonNegativeInteger(value.sortOrder, 'category.sortOrder'),
    };
}
function parseMarketSkillDetail(value) {
    if (!isRecord(value))
        throw new Error('SkillHub 详情响应无效');
    return {
        ...parseMarketSkill(value),
        skillMdContent: requireString(value.skillMdContent, 'detail.skillMdContent', true),
        changelog: requireNullableString(value.changelog, 'detail.changelog'),
        sizeBytes: requireNonNegativeInteger(value.sizeBytes, 'detail.sizeBytes'),
        fileCount: requireNonNegativeInteger(value.fileCount, 'detail.fileCount'),
        minAppVersion: requireNullableString(value.minAppVersion, 'detail.minAppVersion'),
        minRuntimeVersion: requireNullableString(value.minRuntimeVersion, 'detail.minRuntimeVersion'),
        reviewedAt: requireNullableNonNegativeInteger(value.reviewedAt, 'detail.reviewedAt'),
    };
}
async function marketFetchJson(pathname, init = {}, fetchImpl = fetch) {
    const baseUrl = requireBaseUrl();
    const target = (0, teamServiceBaseUrl_1.buildTeamServiceUrl)(baseUrl, pathname);
    let response;
    try {
        response = await (0, skillClientAuth_1.fetchWithMainSiteSkillAuth)(target, {
            ...init,
            headers: {
                Accept: 'application/json',
                ...init.headers,
            },
            cache: 'no-store',
            redirect: 'manual',
            signal: init.signal || AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }, fetchImpl);
    }
    catch (error) {
        if ((0, skillClientAuth_1.isSkillClientRequestError)(error))
            throw error;
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            throw new Error('SkillHub 请求超时');
        }
        throw new Error('SkillHub 服务暂时不可用');
    }
    if (!response.ok) {
        let detail = '';
        try {
            const body = (await response.json());
            if (isRecord(body) && isRecord(body.error) && typeof body.error.message === 'string') {
                detail = `：${body.error.message}`;
            }
        }
        catch {
            // Ignore a non-JSON error body.
        }
        throw Object.assign(new Error(`SkillHub 请求失败（HTTP ${response.status}）${detail}`), {
            status: response.status,
        });
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
        throw new Error('SkillHub 返回了不支持的数据格式');
    }
    try {
        return await response.json();
    }
    catch {
        throw new Error('SkillHub 返回了无效 JSON');
    }
}
async function listSkillHubSkills(params = {}, fetchImpl = fetch) {
    const page = Math.max(1, Math.trunc(params.page || 1));
    const pageSize = Math.min(50, Math.max(1, Math.trunc(params.pageSize || 20)));
    const url = new URL(`${MARKET_PREFIX}/skills`, 'https://skillhub.invalid');
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', String(pageSize));
    if (params.search?.trim())
        url.searchParams.set('search', params.search.trim().slice(0, 100));
    const body = await marketFetchJson(`${url.pathname}${url.search}`, {}, fetchImpl);
    if (!isRecord(body) || !Array.isArray(body.items)) {
        throw new Error('SkillHub 列表响应无效');
    }
    const items = body.items.map(parseMarketSkill);
    await (0, skillManager_1.syncSkillHubPresentation)(items.map(item => ({
        skillId: item.id,
        displayName: item.name,
        publisherDisplayName: item.publisherDisplayName,
    }))).catch(() => undefined);
    return {
        items,
        total: requireNonNegativeInteger(body.total, 'total'),
        page: requirePositiveInteger(body.page, 'page'),
        pageSize: requirePositiveInteger(body.pageSize, 'pageSize'),
    };
}
async function listSkillHubCategories(fetchImpl = fetch) {
    const body = await marketFetchJson(SHARED_CATEGORY_PATH, {}, fetchImpl);
    if (!isRecord(body) || !Array.isArray(body.categories)) {
        throw new Error('SkillHub 分类响应无效');
    }
    return body.categories
        .map(parseSharedSkillCategory)
        .sort((left, right) => left.sortOrder - right.sortOrder);
}
async function reportSkillHubSkillUsage(skillName, options = {}) {
    const identity = await (0, skillManager_1.resolveInstalledSkillHubUsageIdentity)(skillName);
    if (!identity)
        return false;
    let machineId = String(options.machineId || '').trim();
    if (!machineId) {
        const { getDesktopDeviceIdentity } = await Promise.resolve().then(() => __importStar(require('../remote/connectors/mobile/device')));
        machineId = String((await getDesktopDeviceIdentity()).clientDeviceId || '').trim();
    }
    if (!machineId)
        throw new Error('SkillHub 使用量上报缺少设备标识');
    const clientAgent = String(options.clientAgent || '').trim() ||
        `Raccoon Desktop Electron/${process.versions.electron || 'unknown'} (${process.platform}; ${process.arch})`;
    await marketFetchJson(SKILL_USAGE_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            common_header: {
                client_agent: clientAgent.slice(0, 1024),
                machine_id: machineId.slice(0, 256),
            },
            metrics: [
                {
                    metric_type: 'event',
                    event: {
                        event_name: 'skill_use',
                        event_params: {
                            skill_id: identity.skillId,
                            skill_name: identity.skillName,
                            source: 'skill_hub',
                        },
                    },
                },
            ],
        }),
    }, options.fetchImpl);
    return true;
}
async function listSkillHubCatalog(params = {}, fetchImpl = fetch) {
    const page = Math.max(1, Math.trunc(params.page || 1));
    const pageSize = Math.min(50, Math.max(1, Math.trunc(params.pageSize || 20)));
    const url = new URL(`${MARKET_PREFIX}/catalog`, 'https://skillhub.invalid');
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', String(pageSize));
    if (params.category?.trim())
        url.searchParams.set('category', params.category.trim());
    const body = await marketFetchJson(`${url.pathname}${url.search}`, {}, fetchImpl);
    if (!isRecord(body) || !Array.isArray(body.categories) || !Array.isArray(body.items)) {
        throw new Error('SkillHub 目录响应无效');
    }
    const selectedCategoryId = body.selectedCategoryId;
    if (selectedCategoryId !== null && typeof selectedCategoryId !== 'string') {
        throw new Error('SkillHub 目录选中分类无效');
    }
    const items = body.items.map(parseMarketSkill);
    await (0, skillManager_1.syncSkillHubPresentation)(items.map(item => ({
        skillId: item.id,
        displayName: item.name,
        publisherDisplayName: item.publisherDisplayName,
    }))).catch(() => undefined);
    return {
        categories: body.categories.map(parseSharedSkillCategory),
        selectedCategoryId,
        items,
        total: requireNonNegativeInteger(body.total, 'total'),
        page: requirePositiveInteger(body.page, 'page'),
        pageSize: requirePositiveInteger(body.pageSize, 'pageSize'),
    };
}
async function getSkillHubSkillDetail(skillId, fetchImpl = fetch) {
    const normalizedSkillId = String(skillId || '').trim();
    if (!UUID_RE.test(normalizedSkillId))
        throw new Error('SkillHub 技能 ID 无效');
    const body = await marketFetchJson(`${MARKET_PREFIX}/skills/${encodeURIComponent(normalizedSkillId)}`, {}, fetchImpl);
    const detail = parseMarketSkillDetail(body);
    if (detail.id !== normalizedSkillId)
        throw new Error('SkillHub 详情与请求技能不一致');
    return detail;
}
const MARKET_ZIP_OPTIONS = {
    packageLabel: 'SkillHub 技能包',
    requireRootSkillMd: true,
    // 市场包已校验签名票据、精确长度和 SHA-256；继续保留路径、结构和 CRC 校验。
    maxCompressedBytes: null,
    maxUncompressedBytes: null,
    maxFileBytes: null,
    maxEntryCount: null,
};
async function extractSkillHubZip(buffer, destination) {
    await (0, skillZip_1.extractSkillZip)(buffer, destination, MARKET_ZIP_OPTIONS);
}
/** 通过共用下载器保存并续传，整包校验后才交给安装流程。 */
async function downloadSkillHubPackage(skillId, destination, fetchImpl = fetch, onProgress, pin) {
    const serviceKey = crypto.createHash('sha256').update(requireBaseUrl()).digest('hex');
    return (0, archiveDownload_1.downloadArchiveFile)({
        resourceId: skillId,
        resourceKind: 'skillhub',
        destination,
        cacheDirectory: path.join((0, boxAgentProfilePath_1.resolveBoxAgentHome)(), 'cache', 'skillhub-downloads', serviceKey, skillId, ...(pin ? [pin.versionId] : [])),
        requestArchive: async (versionId) => {
            const requestedVersion = pin?.versionId || versionId;
            const body = await marketFetchJson(`/client/skills/${skillId}/archive${requestedVersion ? `?versionId=${encodeURIComponent(requestedVersion)}` : ''}`, {}, fetchImpl);
            if (isRecord(body) && typeof body.code === 'number' && body.code !== 0) {
                // HTTP 200 + 业务码非 0 视为版本不可分发，交给下载器清理残留（同 404/409）。
                // 错误码与专家包路径的 409 语义保持一致：版本已变化，重试将重新解析当前版本。
                throw Object.assign(new Error('ARCHIVE_CHANGED'), { status: 409 });
            }
            if (!isRecord(body) ||
                !isRecord(body.data) ||
                body.data.skillId !== skillId ||
                typeof body.data.versionId !== 'string' ||
                !UUID_RE.test(body.data.versionId) ||
                typeof body.data.version !== 'string' ||
                !body.data.version) {
                throw new Error('ARCHIVE_INVALID_RESPONSE');
            }
            if (pin &&
                (body.data.versionId !== pin.versionId ||
                    (pin.packageSha256 && body.data.sha256 !== pin.packageSha256)))
                throw new Error('TEAM_AUTOMATION_SKILL_UNAVAILABLE');
            return { ...body.data, resourceId: skillId };
        },
        fetchImpl,
        onProgress: progress => onProgress?.({ phase: 'downloading', ...progress }),
    });
}
async function installSkillHubSkill(params, fetchImpl = fetch, onProgress, check) {
    const skillId = String(params.skillId || '').trim();
    const slug = String(params.slug || '').trim();
    const publisherDisplayName = String(params.publisherDisplayName || '').trim();
    const displayName = String(params.displayName || '').trim();
    if (!UUID_RE.test(skillId))
        throw new Error('SkillHub 技能 ID 无效');
    if ((params.versionId && !UUID_RE.test(params.versionId)) ||
        (params.packageSha256 && (!params.versionId || !/^[a-f0-9]{64}$/.test(params.packageSha256))))
        throw new Error('TEAM_AUTOMATION_SKILL_UNAVAILABLE');
    if (!SKILL_SLUG_RE.test(slug))
        throw new Error('SkillHub 技能 slug 无效');
    if (!publisherDisplayName || publisherDisplayName.length > 200) {
        throw new Error('SkillHub 发布者姓名无效');
    }
    if (!displayName || displayName.length > 200) {
        throw new Error('SkillHub 展示名称无效');
    }
    check?.();
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skillhub-install-'));
    const report = (progress) => {
        try {
            onProgress?.(progress);
        }
        catch {
            // UI progress must not affect installation or rollback.
        }
    };
    try {
        const archive = path.join(tempDir, 'package.zip');
        const source = path.join(tempDir, 'content');
        const download = await downloadSkillHubPackage(skillId, archive, fetchImpl, report, params.versionId
            ? { versionId: params.versionId, packageSha256: params.packageSha256 }
            : undefined);
        report({ phase: 'extracting' });
        await (0, skillZip_1.extractSkillZipFile)(archive, source, MARKET_ZIP_OPTIONS);
        report({ phase: 'installing' });
        check?.();
        const skill = await (0, skillManager_1.installSkillFromDirectory)(source, {
            overwrite: false,
            expectedName: slug,
            moveSource: true,
        });
        const installationId = crypto.randomUUID();
        try {
            check?.();
            await (0, skillManager_1.recordSkillHubInstallMetadata)(skill.name, {
                skillId,
                publisherDisplayName,
                displayName,
                versionId: download.versionId,
                sha256: download.sha256,
                installationId,
            });
            check?.();
        }
        catch (error) {
            await (0, skillManager_1.uninstallSkill)(skill.name).catch(() => undefined);
            throw error;
        }
        return {
            ...skill,
            author: publisherDisplayName,
            displayName,
            ref: `hub:${skillId}`,
            installationId,
            versionId: download.versionId,
            packageSha256: download.sha256,
        };
    }
    finally {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
}
async function ensureSkillHubSkillInstalled(params, onProgress) {
    const existing = await (0, skillManager_1.activateInstalledSkillHubSkill)(params.skillId);
    if (existing) {
        return { status: 'already_installed', skill: existing };
    }
    return {
        status: 'installed',
        skill: await installSkillHubSkill(params, fetch, onProgress),
    };
}
//# sourceMappingURL=skillHubManager.js.map