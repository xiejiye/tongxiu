# -*- coding: utf-8 -*-
"""
修炼系统 · 能力端口层（ports）—— 架构 Sprint-1 地基
====================================================

依据 work/zhihu_native_plan.md §4「大事③ 可吸收架构」：
本文件只定义 5 个能力 Port（Protocol 方式，方法签名 + 说明注释），
**不做任何实现**。实现仍在现有模块里，本轮通过 PortRegistry
「只登记、不改被登记方」——main.py 等现有模块零改动。

核心卖点（docs/ARCHITECTURE.md 同源）：
    如果知乎官方要吸收这套系统，只需把 adapters/zhihu_* 换成官方
    API v1 服务，ports/ 与领域逻辑一行不改；模型换成知乎接入的
    模型服务，models_adapter 一处替换。

技术保证：
    · 每条 Port 只依赖语言内置类型 / typing，不 import 任何具体
      adapter 或业务模块 —— 这是「换适配器不动领域」的硬约束。
    · PortRegistry 的登记项是「模块名:函数名」字符串，resolve()
      时才懒 import —— 因此 `import ports` 不会连带加载 main.py
      （6000+ 行装配层）或触发任何网络/子进程调用。
    · 签名是「能力口径」的目标契约（plan §4.2 示意）；现有函数
      签名与之尚有出入（如 list_favorites 的 limit 语义、chat 的
      流式返回），统一化归架构 Sprint-2，本轮不动被登记方。

诚实声明（现状）：
    路由尚未走 Port（main.py 仍直接 import zhihu_cli/zhihu_auth），
    本文件是「先立契约、后搬家」的第一步；哪些还是单体渐进中，
    见 docs/ARCHITECTURE.md §2。
"""
from __future__ import annotations

import importlib
from typing import Any, Callable, Dict, List, Optional, Protocol, runtime_checkable


# ─────────────────────────────────────────────────────────────
# ① 收藏读取 FavoritesReadPort
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class FavoritesReadPort(Protocol):
    """收藏读取能力：鉴权状态 / 收藏清单 / 单条内容。

    现适配器：adapters/data_source_adapter.py（薄封装闭合三态：
    zhihu_cli 本人账号 / zhihu_auth OAuth 访客 / mock 演示）。
    知乎接入后切换点：官方 developer.zhihu.com/api/v1/user/collections
    （Bearer token）——只换 adapters，本签名不变。
    """

    def auth_status(self) -> Dict[str, Any]:
        """鉴权状态。只报「配了没有」，绝不回传密钥值。

        返回口径（沿用 zhihu_cli.auth_status）：
        {ok, cli_installed, auth_configured, source, next_action}
        """
        ...

    def list_favorites(self, limit: int = 20) -> Dict[str, Any]:
        """近期收藏清单，统一条目结构：
        {title, url, type, excerpt, days_ago, read_pct}。

        诚实约束：read_pct 未知必须为 None（知乎不提供阅读进度，
        填 0 是编造用户行为）；失败返回 {ok:False, error}，
        绝不把「没登录」说成「收藏 0 篇」。
        """
        ...

    def get_item(self, url: str) -> Dict[str, Any]:
        """按 URL 取单条内容正文/摘要（供内容理解与溯源）。

        现状：知乎正文对未登录请求 403，现实现走摘要/网页抓取
        降级（models.fetch_page_text）；官方接入后换正文端点。
        """
        ...


# ─────────────────────────────────────────────────────────────
# ② 内容理解 ContentUnderstandPort
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class ContentUnderstandPort(Protocol):
    """内容理解能力：速览 / 拆解 / 观点场 / 洞察链。

    现实现：main.py 薄端点 + engine.py 模型调用 + zhihu_cli
    search/question_answers 只读数据源。
    知乎接入后切换点：native search/answers 官方接口 + 接入模型；
    prompt/判据/甘草线（降级链）全部不动。
    """

    async def brief(self, title: str, url: str = "") -> Dict[str, Any]:
        """「先讲这是什么」速览：这条在争什么 / 为什么值得看 /
        有哪几个角度。2~4 秒出，不逼用户等长调用。"""
        ...

    async def breakdown(self, title: str, query: str = "") -> Dict[str, Any]:
        """话题拆解：真实搜索 + 模型提炼对立观点（可溯源）。"""
        ...

    async def discuss_panel(self, title: str, url: str = "") -> Dict[str, Any]:
        """观点场盘点：三档诚实降级 question_answers → search → empty。

        红线：搜索摘要绝不冒充「该文章评论区」；第三方收藏的
        评论区拿不到就是拿不到，不装。
        """
        ...

    async def insight_chain(self, learned: List[Dict],
                            favorites: Optional[List[Dict]] = None) -> Dict[str, Any]:
        """洞察链：把用户学过/收藏的内容串成认知缺口问题链。"""
        ...


# ─────────────────────────────────────────────────────────────
# ③ 人格对话 PersonaChatPort
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class PersonaChatPort(Protocol):
    """人格对话能力：先生 / 同伴 / 恋人（阿修/月见声线同源）。

    现实现：main.chat（流式端点）+ engine.ask_light/mid/heavy +
    reffav.inject（把用户真实收藏注入系统提示）。
    知乎接入后切换点：只换「系统提示里喂入的内容 API」，
    对话域不含知乎逻辑 —— 人格机制/声线/护栏一字不动。
    """

    async def chat(self, persona: str, history: List[Dict],
                   sources: Optional[List[Dict]] = None) -> Any:
        """一轮人格对话。history 为消息列表；sources 为可溯源
        引用（收藏/原文段落）。现实现为 SSE 流式返回，统一返回
        口径归 Sprint-2；本轮只立契约。"""
        ...


# ─────────────────────────────────────────────────────────────
# ④ 复习调度 ReviewSchedulePort
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class ReviewSchedulePort(Protocol):
    """复习调度能力：到期队列 / 温故开场 / 提交复习结果。

    现实现：spaced.py（本地 FSRS，纯函数）+ main.py 温故端点。
    知乎接入后：本地 FSRS 不变；可增官方「学习记录」写回。
    红线：FSRS 公式（retrievability/next_stability/…）字节级不动。
    """

    def due(self) -> Dict[str, Any]:
        """今天该复习的卡（按遗忘风险排序，最危险的在前）。"""
        ...

    async def narrate(self, skill: str) -> Dict[str, Any]:
        """温故开场：到期卡 → 原文节选 + 用户当初的 claim。

        零模型、不占预算；无原文诚实返回 need_text，
        绝不回写收藏元数据。
        """
        ...

    async def submit(self, skill: str, rating: int = 3,
                     rephrase: str = "") -> Dict[str, Any]:
        """提交复习结果。rating 1-4（忘了/勉强/想起/轻松）；
        带 rephrase 走「回原文重述」判据：命中才推进 FSRS，
        不中零惩罚（卡不动、lapses 不增）。"""
        ...


# ─────────────────────────────────────────────────────────────
# ⑤ 回写发布 WriteBackPort
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class WriteBackPort(Protocol):
    """回写能力：回答草稿 / 磨评论 / 磨问题。

    现实现：前端「复制 + 打开发布页」，服务端只产草稿、不代发
    （CLI 没有任何发布命令 —— 诚实红线）。
    判据 _publish_gate 单一事实来源：没写下自己的理解/依据，
    就不生成草稿；所有回写入口只复用、绝不绕开。
    知乎接入后：若官方开放写 API，替换为真实 post，判据 gate 不动。
    """

    async def publish_draft(self, my_understanding: str, blind_spot: str = "",
                            mode: str = "favorite", **ctx: Any) -> Dict[str, Any]:
        """生产可发布草稿（favorite/stance/answer 三语境同一判据）。

        返回 {title, draft, char_count, degraded}；degraded=True
        表示模型不可用走了降级草稿，必须如实标注。
        """
        ...

    async def polish_comment(self, idea: str, title: str = "",
                             persona: str = "先生") -> Dict[str, Any]:
        """磨评论：想法 → 一条像样的知乎评论（按人格声线，
        复制去贴，不代发）。"""
        ...

    async def polish_question(self, idea: str, title: str = "",
                              persona: str = "先生") -> Dict[str, Any]:
        """磨问题：想法 → 一个能发出去的知乎提问（声线差异
        与前端 persona-text.js 同源）。"""
        ...


# ─────────────────────────────────────────────────────────────
# ⑥ 认知沉迷推荐流 CognitiveFeedPort（Bandit + ZPD + 反同温层）
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class CognitiveFeedPort(Protocol):
    """抖音级认知沉迷推荐能力（Contextual Bandit + ZPD 深度调度 + 30% 反同温层探索）。

    知乎接入后：只需将候选文章池 adapter 替换为知乎推荐流 / 收藏夹流 / 热榜流，
    domain.feed_algo 纯数学排序与在线权重更新逻辑一行不改。
    """

    async def batch_cards(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """0ms 瞬滑预载：批量返回排序后的瞬时/已缓存认知卡与实时 Bandit 快照。"""
        ...

    async def enrich_card(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """后台静默 AI 精炼单张卡片并写入服务端缓存。"""
        ...

    async def next_card(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """基于实时 Bandit 状态抽取下一张认知反转卡与可解释推荐轨迹。"""
        ...

    async def feedback(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """接收即时互动反馈（爽到了/去辩论/深挖/划走），在线更新权重与心流深度。"""
        ...


# ─────────────────────────────────────────────────────────────
# ⑦ 知友辩论军师 DebateCoachPort（逻辑 CT 扫描 + 三模式弹药 + 无限轮续打）
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class DebateCoachPort(Protocol):
    """知友辩论军师能力（默认客观公正 / 10 大认知透镜 / 串子整活 + 无限轮连续实战与真人陪辩）。

    知乎接入后：模型侧经 budget.call / 知乎官方直答一处替换，
    domain.debate 纯领域提示词与评分逻辑一行不改。
    """

    async def scan(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """扫描对手观点中的隐含前提与逻辑漏洞，生成 3 路高赞反击方案。"""
        ...

    async def spar(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """实战过招：返回对手回击、4 维战力雷达分、破防值与下一轮追击弹药。"""
        ...


# ─────────────────────────────────────────────────────────────
# ⑧ 10 人格看山圆桌大辩论 RoundtablePort（用户导演式多视角思想碰撞）
# ─────────────────────────────────────────────────────────────
@runtime_checkable
class RoundtablePort(Protocol):
    """10 大看山认知透镜圆桌大辩论能力（头顶实时想法气泡 + 点名起立发言 + 真人插话引爆全场）。

    知乎接入后：只需替换房间状态与多人长连接 adapter，即可从「单人导演 10 位 AI 透镜」
    无缝演进为「真人知友落座空席 × AI 认知透镜同桌激辩」社区圆桌，domain.roundtable 一行不改。
    """

    async def init_table(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """0ms 初始化 10 位看山人格的初始想法气泡。"""
        ...

    async def speak(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """被点中人格起立完整发言，并一次性刷新其余 9 位人格的即时反应想法气泡。"""
        ...

    async def user_interject(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:
        """真人主持人插话，触发全场 10 位看山人格同步刷新回应气泡。"""
        ...


# ─────────────────────────────────────────────────────────────
# PortRegistry：把现有模块的既有函数按能力口径登记进来
# （只登记、不改被登记方；字符串引用 + 懒解析）
# ─────────────────────────────────────────────────────────────
class PortRegistry:
    """能力 → 既有函数 的登记表。

    登记项格式 "模块名:函数名"（如 "zhihu_cli:recent_favorites"）。
    每个方法可登记多个候选实现（第一个为当前默认路径），
    resolve() 时才 importlib 懒加载 —— import ports 本身零副作用。
    """

    def __init__(self) -> None:
        self._entries: Dict[str, Dict[str, Any]] = {}

    def register(self, capability: str, port: type, label: str,
                 methods: Dict[str, List[str]],
                 adapter: str = "", note: str = "") -> None:
        """登记一个能力。methods: 方法名 → ["模块:函数", ...]。"""
        self._entries[capability] = {
            "port": port, "label": label, "methods": methods,
            "adapter": adapter, "note": note,
        }

    def capabilities(self) -> List[str]:
        """五个能力键（登记顺序）。"""
        return list(self._entries)

    def describe(self) -> Dict[str, Any]:
        """人类可读清单：能力 → Port 名 / 适配器 / 各方法登记函数名。"""
        out: Dict[str, Any] = {}
        for cap, e in self._entries.items():
            out[cap] = {
                "port": e["port"].__name__,
                "label": e["label"],
                "adapter": e["adapter"],
                "methods": {m: list(refs) for m, refs in e["methods"].items()},
                "note": e["note"],
            }
        return out

    def resolve(self, capability: str, method: str, index: int = 0) -> Callable:
        """懒解析一个登记函数（index 选候选实现，0=当前默认）。

        注意：resolve("...", ...) 到 main 模块的登记项会加载整个
        装配层 —— 只在验证/装配时显式调用，import ports 不会触发。
        """
        ref = self._entries[capability]["methods"][method][index]
        mod, func = ref.split(":", 1)
        return getattr(importlib.import_module(mod), func)


registry = PortRegistry()

# ① 收藏读取：三态（cli 本人 / oauth 访客 / mock 演示）+ 手动导入，
#    统一入口已闭合在 adapters.data_source_adapter（薄封装，只转发）。
registry.register(
    "favorites_read", FavoritesReadPort, "收藏读取",
    methods={
        "auth_status": ["zhihu_cli:auth_status"],
        "list_favorites": [
            "adapters.data_source_adapter:list_favorites",  # 统一入口（薄封装）
            "zhihu_cli:recent_favorites",                   # 本人账号（Access Secret）
            "zhihu_auth:get_favorites",                     # OAuth 访客
            "zhihu_auth:create_mock_session",               # 演示兜底
            "main:zhihu_import_favorites",                  # 手动导入（解析在 main，Sprint-2 归位）
        ],
        "get_item": ["models:fetch_page_text"],
    },
    adapter="adapters/data_source_adapter.py",
    note="auto_sync 三态语义仍归 main._auto_sync_once，本轮一字未动；"
         "适配器是无状态只读转发，不写 SESSION。",
)

# ② 内容理解：端点仍在 main.py（单体渐进中），模型调用在 engine/budget。
registry.register(
    "content_understand", ContentUnderstandPort, "内容理解",
    methods={
        "brief": ["main:zhihu_brief"],
        "breakdown": ["main:breakdown"],
        "discuss_panel": ["main:discuss_panel",
                          "zhihu_cli:question_answers",
                          "zhihu_cli:search_zhihu"],
        "insight_chain": ["engine:insight_chain",
                          "engine:favorites_chain",
                          "insight:build_chain_prompt"],
    },
    adapter="（Sprint-2 抽域；模型侧 budget.call 即未来 models_adapter 切换点）",
    note="三档诚实降级与溯源判据在 main 端点内，搬家时字节级不动。",
)

# ③ 人格对话：对话域不含知乎逻辑；收藏注入是唯一的「内容 API」接缝。
registry.register(
    "persona_chat", PersonaChatPort, "多人格共读对话",
    methods={
        "chat": ["main:chat",
                 "domain.persona_catalog:list_personas",
                 "domain.persona_catalog:get_persona",
                 "engine:ask_light", "engine:ask_mid", "engine:ask_heavy",
                 "reffav:inject",          # 系统提示喂入真实收藏（切换点）
                 "main:persona_context"],  # 收藏夹紧凑上下文（零模型）
    },
    adapter="domain/persona_catalog.py（10 大看山形象认知透镜纯领域库；模型侧 budget.call 一处替换）",
    note="人格机制/心理学语料/浅近文言声线/护栏红线：只换喂入内容，不动对话域。",
)

# ④ 复习调度：FSRS 纯函数已在 spaced.py（天然可吸收），端点在 main。
registry.register(
    "review_schedule", ReviewSchedulePort, "复习调度",
    methods={
        "due": ["spaced:due_cards", "main:review_due"],
        "narrate": ["main:review_narrate"],
        "submit": ["main:review_submit", "spaced:review_card"],
    },
    adapter="spaced.py（本地 FSRS，知乎接入后不变）",
    note="FSRS 公式字节级不动；可增官方「学习记录」写回（未开放则不做）。",
)

# ⑤ 回写发布：服务端只产草稿不代发；判据 _publish_gate 单一事实来源。
registry.register(
    "write_back", WriteBackPort, "回写发布",
    methods={
        "publish_draft": ["main:publish_draft",
                          "domain.writeback:_publish_gate",  # 判据（ARCH-2 搬入 domain，只复用不绕开）
                          "main:_publish_draft_build"],
        "polish_comment": ["main:comment_polish"],
        "polish_question": ["main:ask_polish"],
    },
    adapter="前端「复制 + 打开发布页」（无服务端写）",
    note="官方开放写 API 后替换为真实 post；判据 gate 与 UI 草稿卡不动。",
)

# ⑥ 认知沉迷推荐流：纯函数 Bandit + ZPD 算法独立在 domain/feed_algo.py，零外部耦合。
registry.register(
    "cognitive_feed", CognitiveFeedPort, "极速认知推荐流",
    methods={
        "batch_cards": ["domain.feed_algo:rank_candidates",
                        "domain.debate:build_instant_feed_card",
                        "routers.arena_router:create_arena_router"],
        "enrich_card": ["domain.debate:build_feed_card_prompt",
                        "domain.debate:parse_feed_card"],
        "next_card": ["domain.feed_algo:rank_candidates",
                      "domain.debate:build_feed_card_prompt"],
        "feedback": ["domain.feed_algo:record_feedback",
                     "domain.feed_algo:build_algo_snapshot"],
    },
    adapter="routers/arena_router.py + adapters/data_source_adapter.py + budget.call",
    note="UCB1 在线 Bandit + 0ms 预载队列 + 30% 反同温层探索，纯领域数学函数一行不改。",
)

# ⑦ 知友辩论军师：纯领域 CT 扫描 / 三模式弹药 / 过招评分独立在 domain/debate.py。
registry.register(
    "debate_coach", DebateCoachPort, "知友辩论军师",
    methods={
        "scan": ["domain.debate:build_scan_prompt",
                 "domain.debate:parse_scan_result"],
        "spar": ["domain.debate:build_spar_prompt",
                 "domain.debate:parse_spar_result"],
        "followup": ["domain.debate:build_followup_prompt",
                     "domain.debate:parse_followup_result"],
    },
    adapter="routers/arena_router.py + domain/persona_catalog.py + budget.call",
    note="默认客观公正 + 可选 10 大认知透镜 / 串子整活，支持 AI 连续实战与知乎评论区真人外挂陪辩。",
)

# ⑧ 10 人格看山圆桌大辩论：纯领域思维碰撞引擎独立在 domain/roundtable.py。
registry.register(
    "roundtable", RoundtablePort, "10 人格看山圆桌大辩论",
    methods={
        "init_table": ["domain.roundtable:build_instant_thoughts"],
        "speak": ["domain.roundtable:build_roundtable_speak_prompt",
                  "domain.roundtable:parse_roundtable_speak"],
        "user_interject": ["domain.roundtable:build_user_interject_prompt",
                           "domain.roundtable:parse_user_interject"],
    },
    adapter="routers/arena_router.py + domain/persona_catalog.py + budget.call",
    note="二期仅需替换房间同步 adapter，即可支持真实知友落座空席与 10 位看山透镜同桌辩论。",
)


def describe() -> Dict[str, Any]:
    """模块级便捷入口：列出全部能力接口与登记函数名（验证脚本用）。"""
    return registry.describe()