"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.draftExpertProfile = draftExpertProfile;
exports.draftExpertProfileWithAI = draftExpertProfileWithAI;
exports.prepareExpertDraftMembers = prepareExpertDraftMembers;
const locales_1 = require("./locales");
const text_1 = require("./text");
const DEFAULT_SKILL_BY_INTENT = [
    {
        match: /ppt|演示|汇报|路演|幻灯|发布会|deck/i,
        skills: ['pptx', 'research-synthesis', 'html-templates', 'generate_image'],
    },
    {
        match: /表格|数据|excel|csv|指标|统计|分析|预测|胜负|球员|球队/i,
        skills: ['research-synthesis', 'xlsx', 'data-dashboard'],
    },
    {
        match: /文档|飞书|知识库|纪要|周报|公告/i,
        skills: ['lark-doc', 'docx', 'internal-comms'],
    },
    {
        match: /写作|文章|文案|脚本|润色|改写|小红书/i,
        skills: ['writing-workflow', 'research-synthesis', 'docx'],
    },
    {
        match: /网页|代码|开发|测试|应用|工具|前端|后端/i,
        skills: ['webapp-testing', 'research-synthesis'],
    },
];
const GENERIC_SKILLS = ['research-synthesis', 'pdf', 'docx'];
function getSkillNames(skills) {
    return (0, text_1.unique)(skills.map(skill => skill.name));
}
function coerceSkills(value, skills, fallback) {
    const skillNames = getSkillNames(skills);
    if (!skillNames.length) {
        const requested = (0, text_1.cleanStringList)(value, 6, 80);
        return requested.length ? requested : fallback;
    }
    const byLowerName = new Map(skillNames.map(name => [name.toLowerCase(), name]));
    const selected = (0, text_1.cleanStringList)(value, 8, 80)
        .map(name => byLowerName.get(name.toLowerCase()))
        .filter((name) => !!name);
    return selected.length ? (0, text_1.unique)(selected).slice(0, 6) : fallback;
}
function formatSkillCatalog(skills) {
    const skillCatalog = skills.slice(0, 48);
    if (!skillCatalog.length)
        return '[]';
    return JSON.stringify(skillCatalog.map(skill => ({
        name: skill.name,
        category: skill.category,
        description: (0, text_1.cleanLine)(skill.description, 120),
        enabled: skill.enabled !== false,
    })), null, 2);
}
function formatExpertCatalog(experts) {
    if (!experts.length)
        return '[]';
    return JSON.stringify(experts.slice(0, 30).map(expert => ({
        id: expert.id,
        name: expert.name,
        role: (0, text_1.cleanLine)(expert.role, 120),
        description: (0, text_1.cleanLine)(expert.description, 120),
        defaultSkills: expert.defaultSkills?.slice(0, 6) || [],
    })), null, 2);
}
function safeStageId(title, index) {
    const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
    return slug || `stage-${index + 1}`;
}
function pickSkills(prompt, skills) {
    const skillNames = new Set(skills.map(skill => skill.name));
    const candidates = DEFAULT_SKILL_BY_INTENT.find(item => item.match.test(prompt))?.skills || GENERIC_SKILLS;
    const selected = (0, text_1.unique)(candidates).filter(name => skillNames.size === 0 || skillNames.has(name));
    return selected.length ? selected : (0, text_1.unique)(candidates).slice(0, 3);
}
function extractSubject(prompt, kind, language) {
    const t = (0, locales_1.expertText)(language);
    const marker = kind === 'team' ? /专家团|团队|工作组/ : /专家|助手|顾问/;
    const normalized = prompt
        .replace(/^[\s，。,.]*(帮我|请|想)?\s*(创建|新建|生成|设计|做|配置)?\s*(一个|一位|一套|个)?/u, '')
        .trim();
    const beforeMarker = normalized.split(marker)[0]?.trim();
    const beforePunctuation = (beforeMarker || normalized).split(/[，。,.；;：:]/)[0]?.trim();
    const subject = beforePunctuation
        .replace(/^(关于|围绕|面向|用于|针对)/u, '')
        .replace(/[【】"'“”]/g, '')
        .trim();
    if (subject.length >= 2)
        return subject.slice(0, 18);
    return t(kind === 'team' ? 'teamSubject' : 'subject');
}
function scoreExpert(expert, prompt, pickedSkills) {
    const haystack = [
        expert.id,
        expert.name,
        expert.role,
        expert.description,
        ...(expert.defaultSkills || []),
        ...(expert.requiredSkills || []),
        ...(expert.optionalSkills || []),
    ]
        .join(' ')
        .toLowerCase();
    let score = 0;
    for (const skill of pickedSkills) {
        if (haystack.includes(skill.toLowerCase()))
            score += 4;
    }
    for (const keyword of prompt.toLowerCase().split(/[\s，。,.；;：:、]+/)) {
        if (keyword.length >= 2 && haystack.includes(keyword))
            score += 2;
    }
    if (/研究|分析|调研|预测|行业|策略/.test(prompt) &&
        /研究|分析|数据|策略/.test(expert.name + expert.role)) {
        score += 3;
    }
    if (/ppt|演示|汇报|路演/.test(prompt) && /ppt|演示|设计/.test(expert.name + expert.role)) {
        score += 5;
    }
    if (/写作|文案|文章|脚本|润色/.test(prompt) && /写作|主编|文案/.test(expert.name + expert.role)) {
        score += 5;
    }
    return score;
}
function expertToMember(expert) {
    return {
        id: expert.id,
        name: expert.name,
        role: expert.role || expert.description,
        sourceExpertId: expert.id,
        skillBindings: expert.skillBindings?.map(binding => ({ ...binding })),
        ...(expert.packageReference ? { packageReference: expert.packageReference } : {}),
        instructions: expert.visibleRules?.length ? expert.visibleRules : expert.instructions,
        defaultSkills: expert.defaultSkills,
    };
}
function pickTeamMembers(prompt, experts, skills) {
    const scored = experts
        .map(expert => ({ expert, score: scoreExpert(expert, prompt, skills) }))
        .sort((a, b) => b.score - a.score || a.expert.name.localeCompare(b.expert.name));
    const chosen = scored
        .filter(item => item.score > 0)
        .slice(0, 3)
        .map(item => item.expert);
    const fallback = scored.slice(0, 3).map(item => item.expert);
    return (chosen.length >= 2 ? chosen : fallback).map(expertToMember);
}
function makeStages(subject, members, language) {
    const t = (0, locales_1.expertText)(language);
    const leader = members[0];
    const specialist = members[1] || leader;
    const reviewer = members[2] || leader;
    return [
        {
            id: 'briefing',
            title: t('briefTitle'),
            owner: leader.id,
            goal: t('briefGoal', { subject: subject }),
            deliverable: t('briefResult'),
        },
        {
            id: 'evidence-check',
            title: t('evidenceTitle'),
            owner: specialist.id,
            goal: t('evidenceGoal'),
            deliverable: t('evidenceResult'),
        },
        {
            id: 'expert-analysis',
            title: t('analysisTitle'),
            owner: reviewer.id,
            goal: t('analysisGoal'),
            deliverable: t('analysisResult'),
        },
        {
            id: 'final-review',
            title: t('reviewTitle'),
            owner: leader.id,
            goal: t('reviewGoal'),
            deliverable: t('reviewResult'),
        },
    ];
}
function makeChecks(result, language) {
    const t = (0, locales_1.expertText)(language);
    const checks = [];
    if (result.usedModel) {
        checks.push({ tone: 'success', message: t('checkAI') });
    }
    else if (result.fallbackReason) {
        checks.push({
            tone: 'warning',
            message: t('checkFallback'),
        });
    }
    else {
        checks.push({ tone: 'success', message: t('checkTemplate') });
    }
    if (result.kind === 'expert' && result.expert) {
        checks.push({ tone: 'success', message: t('checkExpert') });
        if (!result.expert.defaultSkills?.length) {
            checks.push({ tone: 'warning', message: t('checkSkills') });
        }
    }
    if (result.kind === 'team' && result.team) {
        checks.push({ tone: 'success', message: t('checkTeam') });
        if ((result.team.members?.length || 0) < 1) {
            checks.push({ tone: 'warning', message: t('checkMembers') });
        }
    }
    checks.push({ tone: 'warning', message: t('checkSave') });
    return checks;
}
function draftExpertProfile(input) {
    const t = (0, locales_1.expertText)(input.language);
    const prompt = (0, text_1.cleanPrompt)(input.prompt);
    if (!prompt) {
        throw new Error(t('promptRequired'));
    }
    const subject = extractSubject(prompt, input.kind, input.language);
    const selectedSkills = pickSkills(prompt, input.skills);
    if (input.kind === 'expert') {
        const expert = {
            name: t('expertName', { subject: subject }),
            role: t('expertRole', { subject: subject }),
            description: t('expertDescription', { subject: subject }),
            starterPrompt: t('expertStarter', { subject: subject, prompt: prompt }),
            defaultSkills: selectedSkills,
            requiredSkills: selectedSkills,
            optionalSkills: selectedSkills,
            instructions: [t('clarify'), t('evidence'), t('missing')],
            visibleRules: [t('conclusion'), t('deliver'), t('distinguish')],
            outputFormat: t('expertOutput'),
        };
        const result = {
            kind: input.kind,
            prompt,
            usedModel: false,
            expert,
            checks: [],
        };
        return { ...result, checks: makeChecks(result, input.language) };
    }
    const members = pickTeamMembers(prompt, input.experts, selectedSkills);
    const leader = members[0] || {
        id: 'team-leader',
        name: t('leaderName'),
        role: t('leaderRole', { subject: subject }),
        defaultSkills: selectedSkills,
    };
    const memberList = members.length ? members.slice(1) : [];
    const stages = makeStages(subject, [leader, ...memberList], input.language);
    const visibleRules = [t('teamRule1'), t('teamRule2'), t('teamRule3')];
    const team = {
        name: t('teamName', { subject: subject }),
        description: t('teamDescription', { subject: subject }),
        teamPersona: t('teamPersona', { subject: subject }),
        starterPrompt: t('teamStarter', { subject: subject, prompt: prompt }),
        executionMode: 'orchestrated',
        leader,
        members: memberList,
        workflow: stages.map(stage => t('workflowLine', { title: stage.title, goal: stage.goal, deliverable: stage.deliverable })),
        visibleRules,
        reviewRules: visibleRules,
        qualityGates: [t('quality1'), t('quality2')],
        blockedConditions: [t('blocked')],
        outputFormat: t('teamOutput'),
        orchestration: {
            trigger: prompt,
            stages,
            workstreams: [leader, ...memberList].map(member => ({
                memberId: member.id,
                title: t('workstreamName', { name: member.name }),
                brief: member.role,
                deliverable: t('memberDeliverable'),
                required: true,
            })),
            reviewChecklist: visibleRules,
        },
    };
    const result = {
        kind: input.kind,
        prompt,
        usedModel: false,
        team,
        checks: [],
    };
    return { ...result, checks: makeChecks(result, input.language) };
}
function buildExpertDraftPrompt(input, fallback) {
    const schema = input.kind === 'expert'
        ? {
            expert: {
                name: '专家名称，短而明确',
                role: '一句话说明这个专家的专业人设和职责',
                description: '适用场景，写给用户看的卡片说明',
                starterPrompt: '用户选择该专家后默认填入的自然语言任务',
                defaultSkills: ['只能使用技能库里的 name'],
                instructions: ['执行时应该遵守的行为要求'],
                visibleRules: ['用户可见的回答规则'],
                outputFormat: '最终交付格式',
            },
        }
        : {
            team: {
                name: '专家团名称，短而明确',
                description: '适用场景，写给用户看的卡片说明',
                teamPersona: '团队整体人设和协作方式',
                starterPrompt: '用户选择该专家团后默认填入的自然语言任务',
                leaderExpertId: '必须来自专家库 id',
                memberExpertIds: ['必须来自专家库 id，排除团长'],
                stages: [
                    {
                        title: '步骤名称',
                        ownerExpertId: '必须来自团长或成员 id',
                        goal: '这一步要完成什么',
                        deliverable: '这一步产出什么',
                    },
                ],
                visibleRules: ['用户可见的团队回答规则'],
                reviewRules: ['团队复核规则'],
                qualityGates: ['保存为专家团后每次执行要达到的质量门槛'],
                blockedConditions: ['哪些情况下应该说明阻塞而不是硬编'],
                outputFormat: '最终交付格式',
            },
        };
    return [
        '你是 officev3 的专家/专家团配置助手。根据用户的一句话需求，生成可编辑的配置草稿。',
        '只返回一个 JSON 对象，不要 Markdown，不要解释。',
        `Generate all user-facing names, descriptions, rules and workflow text in ${input.language === 'en' ? 'English' : input.language === 'ja' ? 'Japanese' : 'Simplified Chinese'}. Keep existing IDs and skill names unchanged.`,
        '要求：',
        '1. 名称、人设、流程、规则要贴合用户需求，不要只套通用模板。',
        '2. defaultSkills 必须从“完整技能库”的 name 中选择，不要创造技能名；即使 enabled=false，专家/专家团仍可选择和使用。',
        '3. 创建专家团时，leaderExpertId 和 memberExpertIds 必须从“可用专家库”的 id 中选择，不要创造专家 id。',
        '4. 用户可见规则要简短、可执行；内部平台规则不需要输出。',
        '5. 输出字段缺失会被系统用基础模板补齐，但请尽量完整。',
        '',
        `创建类型：${input.kind === 'expert' ? '专家' : '专家团'}`,
        `用户需求：${input.prompt}`,
        '',
        `完整技能库（包含禁用技能，专家/专家团仍可使用）：${formatSkillCatalog(input.skills)}`,
        '',
        `可用专家库：${formatExpertCatalog(input.experts)}`,
        '',
        `基础模板参考：${JSON.stringify(fallback.expert || fallback.team, null, 2)}`,
        '',
        `必须符合这个 JSON 形状：${JSON.stringify(schema, null, 2)}`,
    ].join('\n');
}
function coerceExpertDraft(input, prompt, parsed, fallback) {
    const fallbackExpert = fallback.expert || {};
    const record = (0, text_1.asRecord)(parsed.expert) || parsed;
    const defaultSkills = coerceSkills(record.defaultSkills ?? record.skills, input.skills, fallbackExpert.defaultSkills || []);
    const instructions = (0, text_1.cleanStringList)(record.instructions, 5, 180).length > 0
        ? (0, text_1.cleanStringList)(record.instructions, 5, 180)
        : fallbackExpert.instructions || [];
    const visibleRules = (0, text_1.cleanStringList)(record.visibleRules ?? record.rules, 5, 160).length > 0
        ? (0, text_1.cleanStringList)(record.visibleRules ?? record.rules, 5, 160)
        : fallbackExpert.visibleRules || [];
    const expert = {
        ...fallbackExpert,
        name: (0, text_1.cleanLine)(record.name, 36) || fallbackExpert.name,
        role: (0, text_1.cleanLine)(record.role ?? record.persona, 220) || fallbackExpert.role,
        description: (0, text_1.cleanLine)(record.description, 220) || fallbackExpert.description,
        starterPrompt: (0, text_1.cleanLine)(record.starterPrompt, 360) || fallbackExpert.starterPrompt,
        defaultSkills,
        requiredSkills: coerceSkills(record.requiredSkills, input.skills, defaultSkills),
        optionalSkills: coerceSkills(record.optionalSkills, input.skills, defaultSkills),
        instructions,
        visibleRules,
        outputFormat: (0, text_1.cleanLine)(record.outputFormat, 220) || fallbackExpert.outputFormat,
    };
    const result = {
        kind: 'expert',
        prompt,
        usedModel: true,
        expert,
        checks: [],
    };
    return { ...result, checks: makeChecks(result, input.language) };
}
function expertById(experts, id) {
    const value = (0, text_1.cleanLine)(id, 120);
    if (!value)
        return null;
    const lowerValue = value.toLowerCase();
    return (experts.find(expert => expert.id === value) ||
        experts.find(expert => expert.id.toLowerCase() === lowerValue) ||
        null);
}
function memberIdsFromValue(value) {
    if (Array.isArray(value)) {
        return (0, text_1.unique)(value
            .map(item => {
            const record = (0, text_1.asRecord)(item);
            return (0, text_1.cleanLine)(record?.id ?? record?.sourceExpertId ?? item, 120);
        })
            .filter(Boolean));
    }
    return (0, text_1.cleanStringList)(value, 8, 120);
}
function pickModelLeader(input, record, fallbackTeam) {
    const t = (0, locales_1.expertText)(input.language);
    const fallbackLeader = fallbackTeam.leader || {
        id: 'team-leader',
        name: t('leaderName'),
        role: t('leaderDefault'),
        defaultSkills: [],
    };
    const leaderId = (0, text_1.cleanLine)(record.leaderExpertId ?? (0, text_1.asRecord)(record.leader)?.id, 120);
    const leaderExpert = expertById(input.experts, leaderId);
    return leaderExpert ? expertToMember(leaderExpert) : fallbackLeader;
}
function pickModelMembers(input, record, leader, fallbackTeam) {
    const hasExplicitMembers = Object.prototype.hasOwnProperty.call(record, 'memberExpertIds') ||
        Object.prototype.hasOwnProperty.call(record, 'members');
    const requestedIds = memberIdsFromValue(record.memberExpertIds ?? record.members);
    const members = requestedIds
        .map(id => expertById(input.experts, id))
        .filter((expert) => !!expert)
        .map(expertToMember)
        .filter(member => member.id !== leader.id);
    const deduped = [];
    const seen = new Set();
    for (const member of members) {
        if (seen.has(member.id))
            continue;
        deduped.push(member);
        seen.add(member.id);
    }
    // 空数组是模型明确选择“只有团长”，不能再补回模板成员。
    return deduped.length
        ? deduped.slice(0, 5)
        : hasExplicitMembers
            ? []
            : fallbackTeam.members || [];
}
function normalizeStageOwner(owner, availableMembers, fallbackOwner) {
    const value = (0, text_1.cleanLine)(owner, 120);
    if (!value)
        return fallbackOwner;
    return (availableMembers.find(member => member.id === value || member.sourceExpertId === value)?.id ||
        fallbackOwner);
}
function coerceModelStages(record, members, fallbackTeam, language) {
    const t = (0, locales_1.expertText)(language);
    const fallbackStages = fallbackTeam.orchestration?.stages || [];
    const values = Array.isArray(record.stages) ? record.stages : [];
    const fallbackOwner = members[0]?.id || fallbackTeam.leader?.id || 'team-leader';
    const stages = values
        .map((item, index) => {
        const stageRecord = (0, text_1.asRecord)(item);
        if (!stageRecord)
            return null;
        const fallbackStage = fallbackStages[index];
        const title = (0, text_1.cleanLine)(stageRecord.title, 36) ||
            fallbackStage?.title ||
            t('stageName', { index: index + 1 });
        const goal = (0, text_1.cleanLine)(stageRecord.goal, 220) || fallbackStage?.goal || '';
        const deliverable = (0, text_1.cleanLine)(stageRecord.deliverable, 180) || fallbackStage?.deliverable || '';
        if (!goal && !deliverable)
            return null;
        return {
            id: (0, text_1.cleanLine)(stageRecord.id, 48) || safeStageId(title, index),
            title,
            owner: normalizeStageOwner(stageRecord.ownerExpertId ?? stageRecord.owner, members, fallbackStage?.owner || fallbackOwner),
            goal,
            deliverable,
        };
    })
        .filter((stage) => !!stage)
        .slice(0, 6);
    return stages.length ? stages : fallbackStages;
}
function coerceTeamDraft(prompt, input, parsed, fallback) {
    const t = (0, locales_1.expertText)(input.language);
    const fallbackTeam = fallback.team || {};
    const record = (0, text_1.asRecord)(parsed.team) || parsed;
    const leader = pickModelLeader(input, record, fallbackTeam);
    const members = pickModelMembers(input, record, leader, fallbackTeam);
    const allMembers = [leader, ...members];
    const stages = coerceModelStages(record, allMembers, fallbackTeam, input.language);
    const visibleRules = (0, text_1.cleanStringList)(record.visibleRules ?? record.rules, 5, 160).length > 0
        ? (0, text_1.cleanStringList)(record.visibleRules ?? record.rules, 5, 160)
        : fallbackTeam.visibleRules || [];
    const reviewRules = (0, text_1.cleanStringList)(record.reviewRules, 6, 160).length > 0
        ? (0, text_1.cleanStringList)(record.reviewRules, 6, 160)
        : fallbackTeam.reviewRules || visibleRules;
    const qualityGates = (0, text_1.cleanStringList)(record.qualityGates, 5, 160).length > 0
        ? (0, text_1.cleanStringList)(record.qualityGates, 5, 160)
        : fallbackTeam.qualityGates || [];
    const blockedConditions = (0, text_1.cleanStringList)(record.blockedConditions, 5, 160).length > 0
        ? (0, text_1.cleanStringList)(record.blockedConditions, 5, 160)
        : fallbackTeam.blockedConditions || [];
    const team = {
        ...fallbackTeam,
        name: (0, text_1.cleanLine)(record.name, 40) || fallbackTeam.name,
        description: (0, text_1.cleanLine)(record.description, 240) || fallbackTeam.description,
        teamPersona: (0, text_1.cleanLine)(record.teamPersona ?? record.persona, 320) || fallbackTeam.teamPersona,
        starterPrompt: (0, text_1.cleanLine)(record.starterPrompt, 360) || fallbackTeam.starterPrompt,
        executionMode: 'orchestrated',
        leader,
        members,
        workflow: stages.map(stage => t('workflowLine', { title: stage.title, goal: stage.goal, deliverable: stage.deliverable })),
        visibleRules,
        reviewRules,
        qualityGates,
        blockedConditions,
        outputFormat: (0, text_1.cleanLine)(record.outputFormat, 240) || fallbackTeam.outputFormat,
        orchestration: {
            trigger: prompt,
            stages,
            workstreams: allMembers.map(member => ({
                memberId: member.id,
                title: t('workstreamName', { name: member.name }),
                brief: member.role,
                deliverable: t('memberDeliverable'),
                required: true,
            })),
            reviewChecklist: reviewRules,
        },
    };
    const result = {
        kind: 'team',
        prompt,
        usedModel: true,
        team,
        checks: [],
    };
    return { ...result, checks: makeChecks(result, input.language) };
}
function withFallbackChecks(fallback, fallbackReason, rawText, language) {
    const result = {
        ...fallback,
        usedModel: false,
        fallbackReason,
        ...(rawText ? { rawText } : {}),
        checks: [],
    };
    return { ...result, checks: makeChecks(result, language) };
}
async function draftExpertProfileWithAI(runner, input) {
    const fallback = draftExpertProfile(input);
    let rawText = '';
    try {
        const extraction = await runner.runLightweightPrompt({
            prompt: buildExpertDraftPrompt(input, fallback),
            workspaceLabel: 'expert-draft',
            timeoutMs: 45_000,
            _meta: {
                purpose: 'expert-draft',
                kind: input.kind,
            },
        });
        rawText = extraction.text.trim();
        if ((0, text_1.isModelErrorText)(rawText)) {
            throw new Error(rawText);
        }
        const parsed = (0, text_1.parseJsonObject)(rawText);
        const result = input.kind === 'expert'
            ? coerceExpertDraft(input, fallback.prompt, parsed, fallback)
            : coerceTeamDraft(fallback.prompt, input, parsed, fallback);
        return {
            ...result,
            rawText,
            checks: makeChecks({ ...result, rawText }, input.language),
        };
    }
    catch (error) {
        return withFallbackChecks(fallback, (0, text_1.shortReason)(error), rawText || undefined, input.language);
    }
}
/** AI 只用展示目录挑选成员；选定后再准备对应正文，避免整页预下载。 */
async function prepareExpertDraftMembers(result, getExpert) {
    if (!result.team?.leader)
        return result;
    const sources = new Map();
    const resolve = async (member) => {
        if (!member.sourceExpertId)
            return member;
        let source = sources.get(member.sourceExpertId);
        if (!source) {
            source = getExpert(member.sourceExpertId);
            sources.set(member.sourceExpertId, source);
        }
        return { ...expertToMember(await source), id: member.id };
    };
    const leader = await resolve(result.team.leader);
    const resolved = await Promise.all((result.team.members || []).map(resolve));
    // 防御模型输出及包准备后的重复 ID；同一角色不能同时作为团长和普通成员。
    const seen = new Set([leader.id]);
    const members = resolved.filter(member => {
        if (seen.has(member.id))
            return false;
        seen.add(member.id);
        return true;
    });
    return { ...result, team: { ...result.team, leader, members } };
}
//# sourceMappingURL=draft.js.map