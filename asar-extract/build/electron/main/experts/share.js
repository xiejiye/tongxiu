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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EXPERT_SHARE_MAX_SKILL_FILES = exports.EXPERT_SHARE_MAX_UNCOMPRESSED_SIZE = exports.EXPERT_SHARE_MAX_ZIP_SIZE = exports.EXPERT_SHARE_SCHEMA_VERSION = void 0;
exports.buildExpertShareManifest = buildExpertShareManifest;
exports.writeExpertSharePackage = writeExpertSharePackage;
exports.readExpertSharePackage = readExpertSharePackage;
exports.extractBundledSkillsFromExpertSharePackage = extractBundledSkillsFromExpertSharePackage;
exports.prepareExpertShareImportPlan = prepareExpertShareImportPlan;
exports.remapTeamMembersToImportedExperts = remapTeamMembersToImportedExperts;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs/promises"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const jszip_1 = __importDefault(require("jszip"));
const bindings_1 = require("./dependencies/bindings");
const locales_1 = require("./locales");
const workbuddy_1 = require("./packages/workbuddy");
exports.EXPERT_SHARE_SCHEMA_VERSION = 1;
exports.EXPERT_SHARE_MAX_ZIP_SIZE = 400 * 1024 * 1024;
exports.EXPERT_SHARE_MAX_UNCOMPRESSED_SIZE = 1024 * 1024 * 1024;
exports.EXPERT_SHARE_MAX_SKILL_FILES = 10_000;
function clone(value) {
    return JSON.parse(JSON.stringify(value));
}
function cleanName(value, fallback) {
    const text = String(value || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 120);
    return text || fallback;
}
function addSkillNames(target, values) {
    if (!Array.isArray(values))
        return;
    for (const value of values) {
        const name = String(value || '').trim();
        if (name)
            target.add(name);
    }
}
function collectExpertSkillNames(expert, target) {
    addSkillNames(target, expert.defaultSkills);
    addSkillNames(target, expert.requiredSkills);
    addSkillNames(target, expert.optionalSkills);
}
function collectMemberSkillNames(member, target) {
    addSkillNames(target, member.defaultSkills);
}
function collectTeamSkillNames(team, expertSnapshots) {
    const names = new Set();
    collectMemberSkillNames(team.leader, names);
    for (const member of team.members || []) {
        collectMemberSkillNames(member, names);
    }
    for (const expert of expertSnapshots) {
        collectExpertSkillNames(expert, names);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
}
function collectReferencedExpertSnapshots(team, experts) {
    const byId = new Map(experts.map(expert => [expert.id, expert]));
    const ids = new Set();
    for (const member of [team.leader, ...(team.members || [])]) {
        const id = member.sourceExpertId || member.id;
        if (id)
            ids.add(id);
    }
    return Array.from(ids)
        .map(id => byId.get(id))
        .filter((expert) => Boolean(expert))
        .map(clone);
}
function buildSkillSnapshots(skillNames, skills) {
    const byName = new Map(skills
        .map(skill => [String(skill.name || '').trim(), skill])
        .filter(([name]) => Boolean(name)));
    return skillNames.map(name => {
        const skill = byName.get(name);
        return {
            name,
            ...(skill?.source ? { source: skill.source } : {}),
            ...(typeof skill?.enabled === 'boolean' ? { enabled: skill.enabled } : {}),
            ...(skill?.description ? { description: String(skill.description).slice(0, 500) } : {}),
        };
    });
}
function skillBundleZipPrefix(name) {
    return `skills/${name}/`;
}
function isSafeSkillName(name) {
    return /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name);
}
function isSafeRelativePath(value) {
    return (Boolean(value) &&
        !path.posix.isAbsolute(value) &&
        path.posix.normalize(value) === value &&
        !value.split('/').includes('..'));
}
async function collectSkillFiles(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isSymbolicLink())
            continue;
        if (entry.isDirectory()) {
            files.push(...(await collectSkillFiles(entryPath)));
        }
        else if (entry.isFile()) {
            files.push(entryPath);
        }
    }
    return files;
}
async function addSkillBundleToZip(zip, bundle) {
    if (!isSafeSkillName(bundle.name))
        return false;
    const skillMdPath = path.resolve(bundle.skillMdPath);
    if (path.basename(skillMdPath) !== 'SKILL.md')
        return false;
    const skillDir = path.dirname(skillMdPath);
    let files;
    try {
        await fs.access(skillMdPath);
        files = await collectSkillFiles(skillDir);
    }
    catch {
        return false;
    }
    for (const filePath of files) {
        const relativePath = path.relative(skillDir, filePath).split(path.sep).join('/');
        if (!isSafeRelativePath(relativePath))
            continue;
        zip.file(`${skillBundleZipPrefix(bundle.name)}${relativePath}`, await fs.readFile(filePath));
    }
    return files.some(filePath => path.basename(filePath) === 'SKILL.md');
}
function buildExpertShareManifest(params) {
    const profile = params.packageType === 'expert' ? params.expert : params.team;
    // 旧分享格式不携带包私有资源，不能导出只有本机缓存引用的不可用副本。
    if (profile?.packageReference ||
        (profile &&
            'leader' in profile &&
            [profile.leader, ...profile.members].some(member => member.packageReference)))
        throw new Error('EXPERT_PACKAGE_EXPORT_UNSUPPORTED');
    if (params.packageType === 'expert') {
        if (!params.expert)
            throw new Error('缺少专家配置');
        const expert = clone(params.expert);
        const skillNames = new Set();
        collectExpertSkillNames(expert, skillNames);
        return {
            schemaVersion: exports.EXPERT_SHARE_SCHEMA_VERSION,
            packageType: 'expert',
            exportedAt: params.exportedAt || new Date().toISOString(),
            exportedBy: 'officev3',
            name: expert.name,
            payload: { expert },
            dependencies: {
                skills: buildSkillSnapshots(Array.from(skillNames).sort((a, b) => a.localeCompare(b)), params.skills || []),
            },
        };
    }
    if (!params.team)
        throw new Error('缺少专家团配置');
    const team = clone(params.team);
    const expertSnapshots = collectReferencedExpertSnapshots(team, params.experts || []);
    const skillNames = collectTeamSkillNames(team, expertSnapshots);
    return {
        schemaVersion: exports.EXPERT_SHARE_SCHEMA_VERSION,
        packageType: 'expert_team',
        exportedAt: params.exportedAt || new Date().toISOString(),
        exportedBy: 'officev3',
        name: team.name,
        payload: {
            team,
            experts: expertSnapshots,
        },
        dependencies: {
            skills: buildSkillSnapshots(skillNames, params.skills || []),
        },
    };
}
function validateManifest(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('分享包 manifest.json 格式不正确');
    }
    const manifest = value;
    if (manifest.schemaVersion !== exports.EXPERT_SHARE_SCHEMA_VERSION) {
        throw new Error('暂不支持该版本的专家分享包');
    }
    if (manifest.packageType !== 'expert' && manifest.packageType !== 'expert_team') {
        throw new Error('分享包类型不是专家或专家团');
    }
    if (manifest.packageType === 'expert' && !manifest.payload?.expert) {
        throw new Error('专家分享包缺少专家配置');
    }
    if (manifest.packageType === 'expert_team' && !manifest.payload?.team) {
        throw new Error('专家团分享包缺少专家团配置');
    }
    return manifest;
}
function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function compactList(values, maxItems = 12) {
    if (!Array.isArray(values))
        return [];
    return values
        .map(value => String(value || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .trim())
        .filter(Boolean)
        .slice(0, maxItems);
}
function paragraph(value, t) {
    const text = String(value || '').trim();
    if (!text)
        return `<p class="muted">${t('notSet')}</p>`;
    return `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
}
function renderList(items, empty) {
    if (!items.length)
        return `<p class="muted">${escapeHtml(empty)}</p>`;
    return `<ul>${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
}
function renderSkills(skills, t) {
    if (!skills.length)
        return `<p class="muted">${t('noSkills')}</p>`;
    return `<div class="chips">${skills
        .map(skill => {
        const status = skill.bundled
            ? t('bundled')
            : skill.enabled === false
                ? t('disabled')
                : skill.source || 'unknown';
        return `<span class="chip"><strong>${escapeHtml(skill.name)}</strong><em>${escapeHtml(status)}</em></span>`;
    })
        .join('')}</div>`;
}
function renderHiddenRulesCount(count, t) {
    if (count <= 0)
        return `<span class="pill muted-pill">${t('noHidden')}</span>`;
    return `<span class="pill">${t('hiddenCount', { count })}</span>`;
}
function renderMembers(team, t) {
    const members = [team.leader, ...(team.members || [])];
    return `<div class="member-grid">${members
        .map((member, index) => `<article class="member">
        <div class="member-kicker">${index === 0 ? t('leader') : t('member', { index })}</div>
        <h3>${escapeHtml(member.name)}</h3>
        <p>${escapeHtml(member.role || t('memberRole'))}</p>
        ${member.defaultSkills?.length ? `<div class="mini">${member.defaultSkills.map(escapeHtml).join(' · ')}</div>` : ''}
      </article>`)
        .join('')}</div>`;
}
function renderWorkflow(team, t) {
    const stages = team.orchestration?.stages || [];
    if (!stages.length) {
        return renderList(compactList(team.workflow, 16), t('noWorkflow'));
    }
    return `<div class="timeline">${stages
        .map((stage, index) => `<article class="step">
        <div class="step-index">${index + 1}</div>
        <div>
          <div class="step-title">${escapeHtml(stage.title)}</div>
          <p>${escapeHtml(stage.goal)}</p>
          <div class="deliverable">${escapeHtml(stage.deliverable)}</div>
        </div>
      </article>`)
        .join('')}</div>`;
}
function buildPreviewHtml(manifest, language) {
    const t = (0, locales_1.expertText)(language);
    const expert = manifest.payload.expert;
    const team = manifest.payload.team;
    const isTeam = manifest.packageType === 'expert_team' && !!team;
    const name = isTeam ? team.name : expert?.name || manifest.name;
    const description = isTeam ? team.description : expert?.description;
    const hiddenRules = isTeam ? team.internalRules?.length || 0 : expert?.internalRules?.length || 0;
    const visibleRules = isTeam
        ? compactList(team.visibleRules?.length ? team.visibleRules : team.reviewRules, 18)
        : compactList(expert?.visibleRules?.length ? expert.visibleRules : expert?.instructions, 18);
    const outputFormat = isTeam ? team.outputFormat : expert?.outputFormat;
    const starterPrompt = isTeam ? team.starterPrompt : expert?.starterPrompt;
    const detailHtml = isTeam
        ? `<section class="section">
        <div class="section-head"><span>01</span><h2>${t('teamMembers')}</h2></div>
        ${renderMembers(team, t)}
      </section>
      <section class="section">
        <div class="section-head"><span>02</span><h2>${t('workflow')}</h2></div>
        ${renderWorkflow(team, t)}
      </section>
      <section class="section">
        <div class="section-head"><span>03</span><h2>${t('collaboration')}</h2></div>
        ${paragraph(team.teamPersona || team.description, t)}
      </section>`
        : `<section class="section">
        <div class="section-head"><span>01</span><h2>${t('persona')}</h2></div>
        ${paragraph(expert?.role || expert?.description, t)}
      </section>
      <section class="section">
        <div class="section-head"><span>02</span><h2>${t('defaultSkills')}</h2></div>
        ${renderList(compactList(expert?.defaultSkills, 18), t('noDefaultSkills'))}
      </section>`;
    return `<!doctype html>
<html lang="${(0, locales_1.expertLanguage)(language) === 'zh' ? 'zh-CN' : (0, locales_1.expertLanguage)(language)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(name)} · ${t('packageTitle')}</title>
  <style>
    :root {
      --bg: #fdfae7;
      --primary: #1e2bfa;
      --text: #111111;
      --muted: #6b6b6b;
      --line: rgba(30, 43, 250, 0.18);
      --soft: rgba(30, 43, 250, 0.06);
      --card: rgba(255, 255, 255, 0.68);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    main { max-width: 1080px; margin: 0 auto; padding: 40px 22px 64px; }
    header {
      display: grid;
      gap: 24px;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
      border-bottom: 1px solid var(--line);
      padding-bottom: 28px;
    }
    .eyebrow {
      color: var(--primary);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: .08em;
      text-transform: uppercase;
    }
    h1, h2, h3 { margin: 0; letter-spacing: 0; }
    h1 { margin-top: 10px; max-width: 760px; font-size: clamp(32px, 5vw, 56px); line-height: 1.04; }
    h2 { font-size: 20px; }
    h3 { font-size: 15px; }
    p { margin: 0; color: var(--muted); line-height: 1.7; font-size: 14px; }
    ul { margin: 0; padding-left: 18px; color: var(--muted); line-height: 1.7; font-size: 14px; }
    li + li { margin-top: 6px; }
    .summary { margin-top: 18px; max-width: 720px; font-size: 15px; }
    .meta-card { min-width: 220px; border: 1px solid var(--line); background: var(--soft); padding: 16px; }
    .meta-card strong { display: block; margin-bottom: 5px; font-size: 13px; }
    .pill {
      display: inline-flex;
      align-items: center;
      min-height: 28px;
      border: 1px solid var(--line);
      background: var(--soft);
      color: var(--primary);
      padding: 0 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .muted-pill { color: var(--muted); }
    .section { margin-top: 28px; border-top: 1px solid var(--line); padding-top: 22px; }
    .section-head { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
    .section-head span { color: var(--primary); font-size: 12px; font-weight: 700; }
    .member-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
    .member { border: 1px solid var(--line); background: var(--card); padding: 16px; min-height: 150px; }
    .member-kicker, .mini, .deliverable { color: var(--primary); font-size: 12px; font-weight: 700; }
    .member h3 { margin: 8px 0 8px; }
    .mini { margin-top: 12px; color: var(--muted); font-weight: 600; }
    .timeline { position: relative; display: grid; gap: 14px; padding-left: 18px; }
    .timeline::before { content: ""; position: absolute; left: 7px; top: 12px; bottom: 12px; width: 1px; background: var(--line); }
    .step { position: relative; display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 12px; }
    .step-index {
      z-index: 1;
      width: 26px;
      height: 26px;
      border-radius: 999px;
      background: var(--primary);
      color: white;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 700;
    }
    .step-title { font-weight: 700; margin-bottom: 4px; }
    .deliverable { margin-top: 7px; color: var(--muted); }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border: 1px solid var(--line);
      background: white;
      padding: 7px 10px;
      border-radius: 999px;
      font-size: 12px;
    }
    .chip em { color: var(--muted); font-style: normal; }
    .muted { color: var(--muted); }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 22px; }
    code { background: var(--soft); color: var(--primary); padding: 2px 5px; border-radius: 5px; }
    @media (max-width: 720px) {
      header { grid-template-columns: 1fr; }
      .meta-card { min-width: 0; }
      main { padding: 28px 16px 48px; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <div class="eyebrow">${isTeam ? 'Expert Team Package' : 'Expert Package'}</div>
        <h1>${escapeHtml(name)}</h1>
        <p class="summary">${escapeHtml(description || t('noDescription'))}</p>
      </div>
      <aside class="meta-card">
        <strong>${t('packageType')}</strong>
        <p>${isTeam ? t('team') : t('expert')}</p>
        <br>
        <strong>${t('exportTime')}</strong>
        <p>${escapeHtml(manifest.exportedAt)}</p>
        <br>
        ${renderHiddenRulesCount(hiddenRules, t)}
      </aside>
    </header>

    ${detailHtml}

    <section class="section grid-2">
      <div>
        <div class="section-head"><span>${isTeam ? '04' : '03'}</span><h2>${t('visibleRules')}</h2></div>
        ${renderList(visibleRules, t('notSet'))}
      </div>
      <div>
        <div class="section-head"><span>${isTeam ? '05' : '04'}</span><h2>${t('output')}</h2></div>
        ${paragraph(outputFormat, t)}
      </div>
    </section>

    <section class="section grid-2">
      <div>
        <div class="section-head"><span>${isTeam ? '06' : '05'}</span><h2>${t('starter')}</h2></div>
        ${paragraph(starterPrompt, t)}
      </div>
      <div>
        <div class="section-head"><span>${isTeam ? '07' : '06'}</span><h2>${t('dependencies')}</h2></div>
        ${renderSkills(manifest.dependencies.skills, t)}
      </div>
    </section>

    <section class="section">
      <div class="section-head"><span>Import</span><h2>${t('howTo')}</h2></div>
      <p>${escapeHtml(t('importInstructions', { brand: t('brand') }))}</p>
    </section>
  </main>
</body>
</html>`;
}
function buildReadme(manifest, language) {
    const t = (0, locales_1.expertText)(language);
    const isTeam = manifest.packageType === 'expert_team';
    const hiddenRules = isTeam
        ? manifest.payload.team?.internalRules?.length || 0
        : manifest.payload.expert?.internalRules?.length || 0;
    const skillNames = manifest.dependencies.skills.map(skill => `- ${skill.name}`).join('\n');
    return `# ${manifest.name}

${t('packageIntro', { brand: t('brand'), kind: t(isTeam ? 'team' : 'expert') })}

## ${t('files')}

- \`preview.html\`: ${t('previewFile')}
- \`manifest.json\`: ${t('manifestFile')}
- \`README.md\`: ${t('readmeFile')}

## ${t('import')}

${t('importInstructions', { brand: t('brand') })}

${t('importCopy')}

## ${t('dependencies')}

${skillNames || '- ' + t('noSkills')}

## ${t('hiddenRules')}

${t('hiddenExplanation', { count: hiddenRules })}
`;
}
async function writeExpertSharePackage(manifest, outputPath, skillBundles = [], language) {
    const zip = new jszip_1.default();
    const bundledSkillNames = new Set();
    for (const bundle of skillBundles) {
        if (await addSkillBundleToZip(zip, bundle))
            bundledSkillNames.add(bundle.name);
    }
    const packagedManifest = {
        ...manifest,
        dependencies: {
            ...manifest.dependencies,
            skills: manifest.dependencies.skills.map(skill => ({
                ...skill,
                ...(bundledSkillNames.has(skill.name) ? { bundled: true } : {}),
            })),
        },
    };
    zip.file('manifest.json', JSON.stringify(packagedManifest, null, 2));
    zip.file('preview.html', buildPreviewHtml(packagedManifest, language));
    zip.file('README.md', buildReadme(packagedManifest, language));
    const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
    });
    if (buffer.length > exports.EXPERT_SHARE_MAX_ZIP_SIZE) {
        throw new Error('专家分享包超过大小上限');
    }
    await fs.writeFile(outputPath, buffer);
    return {
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
        size: buffer.length,
        fileCount: Object.values(zip.files).filter(file => !file.dir).length,
    };
}
async function readExpertSharePackage(packagePath, language = 'zh', check = () => { }) {
    const buffer = await fs.readFile(packagePath);
    if (buffer.length > exports.EXPERT_SHARE_MAX_ZIP_SIZE) {
        throw new Error('EXPERT_SHARE_TOO_LARGE');
    }
    let zip;
    try {
        zip = await jszip_1.default.loadAsync(buffer);
    }
    catch {
        throw new Error('EXPERT_SHARE_INVALID_ARCHIVE');
    }
    const manifestFile = zip.file('manifest.json');
    if (!manifestFile) {
        const profile = await (0, workbuddy_1.readWorkBuddyPackage)(buffer, zip, language, check);
        // 执行包私有技能沿用原有快照加载，不安装或覆盖全局同名技能。
        return {
            schemaVersion: exports.EXPERT_SHARE_SCHEMA_VERSION,
            packageType: 'leader' in profile ? 'expert_team' : 'expert',
            exportedAt: new Date().toISOString(),
            exportedBy: 'officev3',
            name: profile.name,
            payload: 'leader' in profile ? { team: profile } : { expert: profile },
            dependencies: { skills: [] },
        };
    }
    try {
        const manifestText = await manifestFile.async('string');
        return validateManifest(JSON.parse(manifestText));
    }
    catch {
        throw new Error('EXPERT_SHARE_INVALID_MANIFEST');
    }
}
async function extractBundledSkillsFromExpertSharePackage(packagePath, manifest) {
    const bundledSkills = manifest.dependencies.skills.filter(skill => skill.bundled);
    if (!bundledSkills.length)
        return { tempDir: '', bundles: [] };
    const buffer = await fs.readFile(packagePath);
    if (buffer.length > exports.EXPERT_SHARE_MAX_ZIP_SIZE) {
        throw new Error('专家分享包超过大小上限');
    }
    const zip = await jszip_1.default.loadAsync(buffer);
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'office-expert-share-skills-'));
    let totalSize = 0;
    let fileCount = 0;
    try {
        const bundles = [];
        for (const skill of bundledSkills) {
            if (!isSafeSkillName(skill.name)) {
                throw new Error(`分享包包含非法技能名称: ${skill.name}`);
            }
            const prefix = skillBundleZipPrefix(skill.name);
            const targetDir = path.join(tempDir, skill.name);
            const entries = Object.values(zip.files).filter(entry => !entry.dir && entry.name.startsWith(prefix));
            if (!entries.length) {
                throw new Error(`分享包缺少技能 "${skill.name}" 的文件`);
            }
            for (const entry of entries) {
                const relativePath = entry.name.slice(prefix.length);
                if (!isSafeRelativePath(relativePath)) {
                    throw new Error(`技能 "${skill.name}" 包含非法文件路径`);
                }
                const content = await entry.async('nodebuffer');
                totalSize += content.length;
                fileCount += 1;
                if (totalSize > exports.EXPERT_SHARE_MAX_UNCOMPRESSED_SIZE ||
                    fileCount > exports.EXPERT_SHARE_MAX_SKILL_FILES) {
                    throw new Error('专家分享包中的技能文件超过安全限制');
                }
                const outputPath = path.resolve(targetDir, relativePath);
                if (!outputPath.startsWith(`${path.resolve(targetDir)}${path.sep}`)) {
                    throw new Error(`技能 "${skill.name}" 包含非法文件路径`);
                }
                await fs.mkdir(path.dirname(outputPath), { recursive: true });
                await fs.writeFile(outputPath, content);
            }
            try {
                await fs.access(path.join(targetDir, 'SKILL.md'));
            }
            catch {
                throw new Error(`分享包中的技能 "${skill.name}" 缺少 SKILL.md`);
            }
            bundles.push({ name: skill.name, directory: targetDir });
        }
        return { tempDir, bundles };
    }
    catch (error) {
        await fs.rm(tempDir, { recursive: true, force: true });
        throw error;
    }
}
function makeUniqueName(name, existingNames, language) {
    const t = (0, locales_1.expertText)(language);
    const base = cleanName(name, t('unnamedExpert'));
    if (!existingNames.has(base)) {
        existingNames.add(base);
        return base;
    }
    for (let index = 1; index < 100; index += 1) {
        const next = t('importName', { name: base, index: index === 1 ? '' : index });
        if (!existingNames.has(next)) {
            existingNames.add(next);
            return next;
        }
    }
    const fallback = t('importName', { name: base, index: `-${Date.now()}` });
    existingNames.add(fallback);
    return fallback;
}
function prepareExpertForImport(expert, existingNames, language) {
    const copy = clone(expert);
    delete copy.id;
    delete copy.source;
    delete copy.revision;
    delete copy.createdAt;
    delete copy.updatedAt;
    copy.name = makeUniqueName(copy.name || (0, locales_1.expertText)(language)('unnamedExpert'), existingNames, language);
    return copy;
}
function prepareTeamForImport(team, existingNames, language) {
    const copy = clone(team);
    delete copy.id;
    delete copy.source;
    delete copy.revision;
    delete copy.createdAt;
    delete copy.updatedAt;
    copy.name = makeUniqueName(copy.name || (0, locales_1.expertText)(language)('unnamedTeam'), existingNames, language);
    return copy;
}
async function prepareExpertShareImportPlan(manifest, existingExperts, existingTeams, language) {
    const existingExpertNames = new Set(existingExperts.map(expert => expert.name).filter(Boolean));
    const existingTeamNames = new Set(existingTeams.map(team => team.name).filter(Boolean));
    if (manifest.packageType === 'expert') {
        const expert = manifest.payload.expert;
        if (!expert)
            throw new Error('专家分享包缺少专家配置');
        return {
            packageType: 'expert',
            name: manifest.name,
            experts: [prepareExpertForImport(expert, existingExpertNames, language)],
        };
    }
    const team = manifest.payload.team;
    if (!team)
        throw new Error('专家团分享包缺少专家团配置');
    const snapshots = new Map((manifest.payload.experts || []).map(expert => [expert.id, expert]));
    const resolvedTeam = await (0, bindings_1.resolveUserTeamSkillBindings)(team, async (id) => snapshots.get(id));
    const userExpertSnapshots = (manifest.payload.experts || []).filter(expert => expert.source !== 'builtin');
    return {
        packageType: 'expert_team',
        name: manifest.name,
        experts: userExpertSnapshots.map(expert => prepareExpertForImport(expert, existingExpertNames, language)),
        team: prepareTeamForImport(resolvedTeam, existingTeamNames, language),
    };
}
function remapTeamMembersToImportedExperts(team, idMap) {
    const memberIds = new Map();
    const importedFor = (member) => idMap.get(member.sourceExpertId || member.id) || idMap.get(member.id);
    // 成员是团队角色，多个角色可引用同一个专家；还需避开未重映射成员的 ID。
    const usedIds = new Set([team.leader, ...(team.members || [])]
        .filter((member) => !!member && !importedFor(member))
        .map(member => member.id));
    const remapMember = (member) => {
        const imported = importedFor(member);
        if (!imported) {
            memberIds.set(member.id, member.id);
            return member;
        }
        let id = imported.id;
        while (usedIds.has(id))
            id = crypto.randomUUID();
        usedIds.add(id);
        memberIds.set(member.id, id);
        return {
            ...member,
            id,
            name: imported.name,
            sourceExpertId: imported.id,
            role: member.role || imported.role,
            // 空数组表示成员主动清空；仅旧配置未提供字段时继承来源专家。
            instructions: member.instructions ?? imported.instructions,
            defaultSkills: member.defaultSkills ?? imported.defaultSkills,
        };
    };
    // 工作流引用的是团队成员 ID，它可能与来源专家 ID 不同。
    const leader = team.leader ? remapMember(team.leader) : team.leader;
    const members = Array.isArray(team.members) ? team.members.map(remapMember) : [];
    const remapReference = (id) => memberIds.get(id) ?? idMap.get(id)?.id ?? id;
    return {
        ...team,
        leader,
        members,
        orchestration: team.orchestration
            ? {
                ...team.orchestration,
                stages: team.orchestration.stages.map(stage => {
                    return { ...stage, owner: remapReference(stage.owner) };
                }),
                workstreams: team.orchestration.workstreams.map(workstream => {
                    return { ...workstream, memberId: remapReference(workstream.memberId) };
                }),
            }
            : team.orchestration,
    };
}
//# sourceMappingURL=share.js.map