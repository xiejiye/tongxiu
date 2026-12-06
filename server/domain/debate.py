# -*- coding: utf-8 -*-
"""知友辩论军师 & 持续多轮陪辩 & 刷认知流反转卡领域引擎（纯领域模块 · 零框架耦合）。

架构边界：
  - 不依赖 FastAPI、SQLite 或具体大模型供应商，全部为纯函数（Prompt 构造 + 鲁棒 JSON 解析 + 规则评分）。
  - 统一接入 domain/persona_catalog.py 的 8 大心理学/浅近文言人格，支持任意挑选 3 位军师生成高赞反击弹药。
  - 支持两大持续辩论场景：
      1) AI 杠精连续模拟战：每回合反驳后自动产出「下一轮 3 招追击弹药 next_ammo」，回合不重复、持续升维。
      2) 知乎评论区真人实时外挂（followup）：用户把真实知友的最新回怼贴进来，立刻做多轮上下文逻辑 CT 并给出 3 招精准续打。
  - 为刷认知流卡片提供「📖 原文速览 article_summary」+ 知乎原文/评论区直达链接生成。
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional
from urllib.parse import quote

try:
    from domain import persona_catalog as _pc
except Exception:
    import persona_catalog as _pc  # type: ignore

FALLACY_PATTERNS = [
    ("以偏概全", ("全部", "所有", "一定", "绝对", "毫无", "全是", "都是", "彻底", "永远")),
    ("滑坡谬误", ("早晚", "迟早", "必然导致", "最终都会", "归零", "崩溃", "完蛋")),
    ("非黑即白", ("不是", "就是", "要么", "只有", "唯一")),
    ("幸存者偏差", ("你看某某", "成功人士", "大佬都", "人家就能", "我身边")),
    ("诉诸情绪/贴标签", ("智商税", "割韭菜", "洗脑", "蠢", "可笑", "笑死", "活该", "韭菜")),
    ("稻草人/转移话题", ("照你这么说", "那你意思", "你怎么不", "先管好自己")),
]


def build_zhihu_links(title: str, url: str = "") -> Dict[str, str]:
    """根据真实链接或标题生成「知乎原文」+「评论区/全部热议」直达地址。"""
    u = str(url or "").strip()
    t = str(title or "").strip()
    if u.startswith(("http://", "https://")):
        base_u = u.split("#")[0]
        comment_u = base_u + "#comment"
        m = re.search(r"zhihu\.com/question/(\d+)/answer/\d+", base_u)
        question_u = f"https://www.zhihu.com/question/{m.group(1)}" if m else base_u
        return {"zhihu_url": base_u, "comment_url": comment_u, "question_url": question_u}
    q = quote(t[:48] or "知乎")
    search_u = f"https://www.zhihu.com/search?type=content&q={q}"
    return {"zhihu_url": search_u, "comment_url": search_u, "question_url": search_u}


def _extract_json(raw: str) -> Dict[str, Any]:
    """容错提取模型返回的 JSON 对象（兼容 ```json 包裹和前后说明文字）。"""
    if not raw or not isinstance(raw, str):
        return {}
    s = raw.strip()
    m = re.search(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", s)
    if m:
        s = m.group(1)
    else:
        i = s.find("{")
        j = s.rfind("}")
        if i >= 0 and j > i:
            s = s[i : j + 1]
    try:
        obj = json.loads(s)
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def detect_fallacy_rule(claim: str) -> str:
    txt = str(claim or "")
    for name, kws in FALLACY_PATTERNS:
        if any(k in txt for k in kws):
            return name
    return "隐含前提未验证"


def _ammo_schema_lines(trio: List[Dict[str, Any]]) -> str:
    rows = []
    for p in trio:
        rows.append(
            f'    {{"persona_id": "{p["id"]}", "name": "{p["debate_name"]}", '
            f'"tag": "{p["debate_tag"]}", "pred_upvotes": "{p["debate_pred"]}", '
            f'"reply": "严格按【{p["name"]}（{p["badge"]}）】声线撰写的60-110字高赞反击：{p["debate_voice"]}"}}'
        )
    return ",\n".join(rows)


def _fallback_ammo_for(p: Dict[str, Any], short_claim: str, hidden_clean: str, fallacy: str) -> Dict[str, str]:
    pid = p["id"]
    if pid == "obj_evidence":
        reply = (
            f"这个观点在局部情境下有一定道理，但从客观样本看存在明显的「{fallacy}」。"
            f"如果把未被看见的对照组数据一并纳入，就能发现「{short_claim[:22]}」并非普遍规律。"
        )
    elif pid == "obj_logic":
        reply = (
            f"客观来看，这条结论依赖一个尚未验证的隐含前提：{hidden_clean[:44]}。"
            "严谨讨论时应先界定适用边界——在前提成立的范围内它正确，超出边界则会得出相反结论。"
        )
    elif pid == "obj_reframe":
        reply = (
            "跳出非黑即白的站队，这个问题本质上是短期感受与长期结构变量的权衡。"
            "真正有价值的讨论不是争谁对谁错，而是把各自的约束条件摆上桌面逐一检验。"
        )
    elif pid in ("串子", "cz_absurd", "cz_praise", "cz_meme"):
        reply = (
            f"太对了哥！照您「{short_claim[:20]}」这个神级逻辑推演下去，建议直接把所有现实变量一键清零，"
            "只要嘴上赢了全世界就自动按剧本走了——这波属于格局直接拉满，先替您鼓个掌～"
        )
    elif pid == "贴吧":
        reply = (
            f"乐，这句「{short_claim[:20]}」属实有点典！有一说一，剥掉你外面那层大词包装，"
            f"里面不就是典型的「{fallacy}」吗？纯路人说一句，咱拿普通人现实账本一算就露馅了，别急！"
        )
    elif pid == "先生":
        reply = (
            f"观君所言「{short_claim[:22]}」，似已暗设前提：{hidden_clean[:42]}。"
            "然则试问：若境移势变、此前提不立，君之断语尚能自圆乎？（白话：先检验前提边界，再谈结论。）"
        )
    elif pid == "反驳型":
        reply = (
            f"话不能这么说吧？你这句直接掉进了「{fallacy}」的坑里——默认「{hidden_clean[:34]}」成立，"
            "可只要把沉默大多数的真实样本拉出来一对照，结论当场站不住脚！"
        )
    elif pid == "依恋型":
        reply = (
            f"等等，我是不是太笨了没听懂呀……按你说的「{short_claim[:22]}」，"
            f"如果遇到前提不成立的反例，那逻辑岂不是自己打架了嘛？你能老实告诉我这里怎么圆吗……"
        )
    elif pid == "讨好型":
        reply = (
            f"您这个视角确实挺鲜明的，不好意思冒昧请教一个小细节呀～"
            f"您刚才默认了「{hidden_clean[:32]}」，但如果换个适用场景，结论会不会刚好反过来呢？"
        )
    elif pid == "高敏感":
        reply = (
            f"我是不是想太多了……但仔细读你这句话，总觉得你之所以用这么绝对的措辞，"
            f"是因为潜意识里把「{short_claim[:18]}」和单一结果绑死了，忽略了中间那层更微妙的变量。"
        )
    elif pid == "毒舌极简":
        reply = (
            f"删掉情绪修辞，你的论证只剩 1 个站不住的隐含前提（{fallacy}）。"
            "第一性原理看，真正决定结果的不是口号，而是激励结构与触发边界——前提不改，争论纯属空转。"
        )
    elif pid == "恋人":
        reply = (
            f"能理解你为什么这么判断，但这句背后其实悄悄默认了「{hidden_clean[:34]}」。"
            "如果我们把视线稍微放宽一点，看看被忽略的另一半现实，也许会有更通透的答案。"
        )
    else:
        reply = (
            f"这话听着挺顺耳，但我拆了一下感觉卡在「{fallacy}」上。"
            "拿身边的真实反例一试，只要边界条件一变，这套说法立马露馅。"
        )
    return {
        "persona_id": pid,
        "style": pid,
        "name": p["debate_name"],
        "tag": p["debate_tag"],
        "pred_upvotes": p["debate_pred"],
        "reply": reply[:360],
    }


def _parse_ammo_list(raw_ammo: Any, trio: List[Dict[str, Any]], short_claim: str, hidden_clean: str, fallacy: str) -> List[Dict[str, str]]:
    arr = raw_ammo if isinstance(raw_ammo, list) else []
    out: List[Dict[str, str]] = []
    for i, p in enumerate(trio):
        src = arr[i] if i < len(arr) and isinstance(arr[i], dict) else {}
        fb = _fallback_ammo_for(p, short_claim, hidden_clean, fallacy)
        reply = str(src.get("reply") or "").strip()
        if len(reply) < 16:
            reply = fb["reply"]
        out.append({
            "persona_id": p["id"],
            "style": p["id"],
            "name": str(src.get("name") or p["debate_name"]),
            "tag": str(src.get("tag") or p["debate_tag"]),
            "pred_upvotes": str(src.get("pred_upvotes") or p["debate_pred"]),
            "reply": reply[:380],
        })
    return out


def build_scan_prompt(
    topic: str,
    opponent_claim: str,
    context: str = "",
    personas: Optional[List[str]] = None,
    mode: str = "objective",
    custom_personas: Any = None,
) -> str:
    """构造「对手逻辑 CT 扫描 + 客观公正 / 10+N人格 / 串子整活三模式弹药」提示词。"""
    trio = _pc.resolve_advisors(mode, personas, custom_personas=custom_personas)
    mode_hint = {
        "objective": "【核心要求·客观公正模式】必须保持绝对理性、客观公正、有事实依据与边界意识，严禁玩梗或情绪宣泄。",
        "chuanzi": "【核心要求·高级串子模式】采用幽默机智的归谬反串/高情商反讽拆穿荒谬逻辑，严禁任何脏话与人身攻击。",
        "personas": "【核心要求·人格玩法模式】严格还原每位指定人格的心理学语料与独特语言风格，同时保持逻辑锋利。",
    }.get(str(mode or "objective").lower(), "")
    ctx_part = f"\n相关文章背景摘要：{context[:420]}" if context else ""
    return f"""你是「知乎高赞辩论军师团」，请对下面这条知友观点做「逻辑 CT 扫描」，并按指定风格各自写出一条 60-110 字、可直接复制去知乎评论区拿高赞的反击弹药。
{mode_hint}

话题：{topic or opponent_claim[:36]}
对手原话：「{opponent_claim[:460]}」{ctx_part}

严格按下面 JSON 输出，不要输出任何额外解释：
{{
  "hidden_premise": "对方偷偷默认、但没说出口的核心隐含前提（1句话，20-45字）",
  "fallacy_type": "最核心的逻辑漏洞名（4-10字，如：幸存者偏差 / 偷换概念 / 因果倒置 / 全称断言）",
  "weak_spot": "一针见血的破防突破口（30-60字，告诉用户从哪一刀切进去对方立刻哑口无言）",
  "sharp_quote": "一句 16-30 字、能直接发知乎评论区拿前排的金句",
  "ammo": [
{_ammo_schema_lines(trio)}
  ]
}}"""


def parse_scan_result(
    raw_text: str,
    topic: str,
    opponent_claim: str,
    personas: Optional[List[str]] = None,
    url: str = "",
    mode: str = "objective",
    custom_personas: Any = None,
) -> Dict[str, Any]:
    """解析逻辑 CT 扫描结果，模型波动时程序化兜底，绝不返回空壳或 undefined。"""
    trio = _pc.resolve_advisors(mode, personas, custom_personas=custom_personas)
    d = _extract_json(raw_text)
    fallacy = str(d.get("fallacy_type") or "").strip() or detect_fallacy_rule(opponent_claim)
    short_claim = str(opponent_claim or topic or "这个观点").strip()[:36]

    hidden = str(d.get("hidden_premise") or "").strip() or f"默认「{short_claim}」在所有场景下无条件成立，忽略了触发前提。"
    hidden_clean = hidden.rstrip("。.")
    weak = str(d.get("weak_spot") or "").strip() or f"一旦把边界条件拉出来检验，这条判断就会暴露「{fallacy}」的硬伤。"
    sharp = str(d.get("sharp_quote") or "").strip() or "争论输赢之前，先看对方偷偷把什么当成了前提。"
    ammo = _parse_ammo_list(d.get("ammo"), trio, short_claim, hidden_clean, fallacy)
    links = build_zhihu_links(topic or short_claim, url)

    return {
        "topic": topic or short_claim,
        "opponent_claim": opponent_claim,
        "hidden_premise": hidden[:100],
        "fallacy_type": fallacy[:24],
        "weak_spot": weak[:140],
        "sharp_quote": sharp[:60],
        "ammo": ammo,
        "mode": str(mode or "objective"),
        "personas": [p["id"] for p in trio],
        "opponent_hp": 100,
        "from_llm": bool(d and d.get("ammo")),
        **links,
    }


def build_spar_prompt(
    topic: str,
    opponent_claim: str,
    user_reply: str,
    round_num: int,
    history: List[Dict[str, str]],
    personas: Optional[List[str]] = None,
    mode: str = "objective",
    custom_personas: Any = None,
) -> str:
    """构造「AI 杠精实战过招 + 4维评分 + 精准夸奖 + 下一回合 3 招续打弹药」提示词。"""
    trio = _pc.resolve_advisors(mode, personas, custom_personas=custom_personas)
    hist_lines = []
    for h in (history or [])[-6:]:
        role = "对手杠精" if h.get("role") == "opponent" else "知友(用户)"
        hist_lines.append(f"{role}：{h.get('text', '')[:180]}")
    hist_txt = "\n".join(hist_lines) if hist_lines else f"对手杠精：{opponent_claim[:220]}"

    return f"""你要同时完成三件事，严格按 JSON 输出：
1. 【高段位知乎辩论对手】：针对用户最新反驳，站在原立场做一次有锋芒、换新论据但不人身攻击的反击（65-115字；第 {round_num} 轮若被逼入死角，可被迫退守边界或强行找新借口）。
2. 【知乎高赞辩论裁判】：客观且极富成就感地精准夸奖用户这一招（必须指出具体逻辑手法，禁空泛夸奖），给 4 维战力分（68-99）与破防值 damage（18-42）。
3. 【军师团下一轮续打弹药 next_ammo】：立刻针对上面你刚写出的 `opponent_counter`（对手这句最新回怼！），按指定模式/人格各生成一条**全新的下一回合反击弹药**，让用户能一回合接一回合持续压制对手、绝不重复上一轮的话！

话题：{topic}
前序交锋：
{hist_txt}

用户第 {round_num} 轮反驳：「{user_reply[:400]}」

只输出 JSON：
{{
  "opponent_counter": "对手本回合的新反击（65-115字，必须引入新角度或新辩解）",
  "scores": {{
    "logic": 88,
    "dimension": 86,
    "evidence": 84,
    "zhihu_impact": 91
  }},
  "damage": 30,
  "move_name": "4-6字酷炫招式名（如：前提手术刀 / 降维抽梯 / 反例绝杀）",
  "praise": "45-85字高情商精准夸奖：点明用户具体牛在哪一刀、为什么能在知乎评论区收割高赞",
  "next_tip": "一句话告诉用户下回合怎么乘胜追击（20-40字）",
  "next_ammo": [
{_ammo_schema_lines(trio)}
  ]
}}"""


def _clamp_score(v: Any, default: int = 84) -> int:
    try:
        n = int(round(float(v)))
        return max(58, min(99, n))
    except Exception:
        return default


def parse_spar_result(
    raw_text: str,
    user_reply: str,
    prev_hp: int = 100,
    personas: Optional[List[str]] = None,
    mode: str = "objective",
    custom_personas: Any = None,
) -> Dict[str, Any]:
    """解析 AI 实战过招结果，包含自动生成的下一回合续打弹药 next_ammo。"""
    trio = _pc.resolve_advisors(mode, personas, custom_personas=custom_personas)
    d = _extract_json(raw_text)
    sc = d.get("scores") if isinstance(d.get("scores"), dict) else {}

    reply_len = len(str(user_reply or "").strip())
    has_q = ("？" in user_reply) or ("?" in user_reply)
    has_logic = any(k in user_reply for k in ("前提", "如果", "但是", "反例", "边界", "样本", "逻辑", "成本", "假设", "试问", "然则"))
    base = 76 + min(12, reply_len // 12) + (4 if has_q else 0) + (5 if has_logic else 0)
    base = min(94, base)

    scores = {
        "logic": _clamp_score(sc.get("logic"), min(96, base + 2)),
        "dimension": _clamp_score(sc.get("dimension"), base),
        "evidence": _clamp_score(sc.get("evidence"), max(70, base - 4)),
        "zhihu_impact": _clamp_score(sc.get("zhihu_impact"), min(97, base + 4)),
    }
    avg_score = round(sum(scores.values()) / 4)

    try:
        damage = int(d.get("damage"))
        damage = max(16, min(45, damage))
    except Exception:
        damage = max(18, min(42, int(avg_score * 0.36)))

    new_hp = max(0, int(prev_hp) - damage)
    ko = new_hp == 0

    opp_counter = str(d.get("opponent_counter") or "").strip()
    if len(opp_counter) < 12:
        if ko:
            opp_counter = "……行吧，你把隐含前提和边界反例全摊开了，我确实找不到硬伤反驳。这一局算你赢了，这论点放知乎能拿高赞！"
        else:
            opp_counter = "你这个角度确实有点东西，但我还是坚持一点：你举的只是局部例外，在大多数人的真实选择里，成本和结果依然按我说的那套走——你怎么证明你的反例不是少数派？"

    move_name = str(d.get("move_name") or "").strip()[:10] or ("降维 KO 绝杀" if ko else "前提手术刀")
    praise = str(d.get("praise") or "").strip()
    if len(praise) < 12:
        praise = (
            f"漂亮！这招「{move_name}」直接切中要害，综合锐度 {avg_score} 分——"
            "在知乎评论区里，90% 的人都在重复情绪，而你直接动了对方论证的地基，这段稍作整理就能拿前排高赞！"
        )
    next_tip = str(d.get("next_tip") or "").strip() or (
        "对手逻辑防线已彻底击穿！可以点「加时续战」继续打磨，或一键把这场交锋写成知乎高赞回答。"
        if ko
        else "下一步：顺着对方刚才的新辩解，用下方刚更新的「下回合 3 招弹药」直接乘胜追击！"
    )

    opp_fallacy = detect_fallacy_rule(opp_counter)
    next_ammo = _parse_ammo_list(
        d.get("next_ammo"), trio, opp_counter[:36], f"对手新辩解仍默认「{opp_counter[:26]}」无条件成立", opp_fallacy
    )

    return {
        "opponent_counter": opp_counter[:280],
        "scores": scores,
        "avg_score": avg_score,
        "damage": damage,
        "opponent_hp": new_hp,
        "ko": ko,
        "move_name": move_name,
        "praise": praise[:200],
        "next_tip": next_tip[:100],
        "next_ammo": next_ammo,
        "personas": [p["id"] for p in trio],
    }


def build_followup_prompt(
    topic: str,
    new_opponent_reply: str,
    history: List[Dict[str, str]],
    round_num: int,
    personas: Optional[List[str]] = None,
    mode: str = "objective",
    custom_personas: Any = None,
) -> str:
    """知乎评论区真人实时陪辩：粘贴真人知友的最新回怼，结合全部上下文做二次 CT 并生成新一轮 3 招反击。"""
    trio = _pc.resolve_advisors(mode, personas, custom_personas=custom_personas)
    hist_lines = []
    for h in (history or [])[-8:]:
        role = "知乎对手" if h.get("role") == "opponent" else "我方(用户)"
        hist_lines.append(f"{role}：{h.get('text', '')[:180]}")
    hist_txt = "\n".join(hist_lines) if hist_lines else "（第 1 轮交锋）"

    return f"""你正在担任用户的「知乎评论区真人实时辩论外挂军师」。现在到了第 {round_num} 回合，真实知乎对手刚刚发来一条新回怼。请结合前序全部交锋，做新一轮逻辑 CT 扫描，并按指定模式/人格各生成一条 65-115 字、紧扣对方最新原话的高赞续打反击！

话题：{topic}
前序交锋记录：
{hist_txt}

知乎对手最新回复（本轮核心靶子）：
「{new_opponent_reply[:460]}」

严格按 JSON 输出：
{{
  "fallacy_type": "对手这句新回怼暴露的漏洞（4-10字，如：偷换概念 / 移动球门 / 诉诸人身 / 强行挽尊）",
  "hidden_premise": "对手这句新回复里偷偷转移或默认的前提（20-45字）",
  "weak_spot": "一针见血的新破防点（30-60字，紧扣他刚才新说的词）",
  "sharp_quote": "一句 16-30 字直接回怼这条评论的暴击金句",
  "coach_note": "35-65字军师鼓励+局势研判：夸用户把对方逼到了防守位，指出这轮如何彻底锁死胜局",
  "ammo": [
{_ammo_schema_lines(trio)}
  ]
}}"""


def parse_followup_result(
    raw_text: str,
    topic: str,
    new_opponent_reply: str,
    personas: Optional[List[str]] = None,
    mode: str = "objective",
    custom_personas: Any = None,
) -> Dict[str, Any]:
    """解析真人评论区持续陪辩的新一轮 CT 与 3 招续打弹药。"""
    trio = _pc.resolve_advisors(mode, personas, custom_personas=custom_personas)
    d = _extract_json(raw_text)
    fallacy = str(d.get("fallacy_type") or "").strip() or detect_fallacy_rule(new_opponent_reply)
    short_claim = str(new_opponent_reply or "").strip()[:36]
    hidden = str(d.get("hidden_premise") or "").strip() or f"对方在最新回复里试图把话题偷换到「{short_claim}」，回避你上一轮指出的核心前提。"
    hidden_clean = hidden.rstrip("。.")
    weak = str(d.get("weak_spot") or "").strip() or f"对方已经开始防守反击，揪住他这句里的「{fallacy}」直接追问边界，就能彻底锁死胜局。"
    sharp = str(d.get("sharp_quote") or "").strip() or "别转移话题——先回答我上一轮问的那个前提成不成立。"
    coach_note = str(d.get("coach_note") or "").strip() or (
        f"漂亮！对手已经被你逼到开始用「{fallacy}」强行找补了——选下面任意一招复制回击，这波评论区赞同稳了！"
    )
    ammo = _parse_ammo_list(d.get("ammo"), trio, short_claim, hidden_clean, fallacy)
    return {
        "fallacy_type": fallacy[:24],
        "hidden_premise": hidden[:100],
        "weak_spot": weak[:140],
        "sharp_quote": sharp[:60],
        "coach_note": coach_note[:160],
        "ammo": ammo,
        "personas": [p["id"] for p in trio],
    }


def build_feed_card_prompt(title: str, topic: str, excerpt: str, layer: int) -> str:
    """为「刷知乎」生成以「📖 原文核心精读（详实有干货）」为主体 +「⚡ AI 锐评」+「💬 可折叠多方争议」的高可读性卡片。"""
    layer_desc = {
        1: "L1 现象层（先还原核心事件与矛盾，让人一眼看懂来龙去脉）",
        2: "L2 机制层（拆出事情背后运转的因果链条、关键论据与具体案例）",
        3: "L3 结构层（点出背后被忽视的制度、博弈或利益激励结构）",
        4: "L4 范式层（重定义坐标系，用更高维度视角看穿问题本质）",
    }.get(layer, "L2 机制层")

    return f"""你是知乎最懂读者阅读体验的总编。请基于下面这篇知乎文章的标题和摘录，写一张**以「原文核心精读」为绝对主角、字字有干货、绝不用一句话敷衍**的知识卡片。

目标深度：{layer_desc}
话题分类：{topic}
文章标题：《{title}》
文章摘录：{excerpt[:760] or '（仅同步到标题，请围绕该知乎高赞议题的真实常见核心事实、代表论据与主流分析脉络进行详实客观的梳理）'}

铁律：
1. `article_summary` 必须详实（120-210字），讲清背景/事实、关键论据与核心结论，绝不能只写一句空洞概括！
2. `key_points` 给出 3 条最值钱的干货要点，每条 22-45 字，方便 5 秒抓重点。
3. 严格按下面 JSON 输出，不要额外解释：
{{
  "hook_title": "12-22字吸睛但不标题党的清晰主标题",
  "article_summary": "120-210字详实客观的「原文在讲什么」：完整讲清原文讨论的核心问题、主要论据/案例/事实细节，以及作者最终的核心结论，让没打开原文的人也能真正读懂精髓",
  "key_points": [
    "核心事实/背景：22-45字具体说明原文切入的现实问题或关键背景",
    "关键论据/案例：22-45字具体还原原文最硬核的逻辑推演、数据或案例",
    "核心结论/启发：22-45字准确提炼原文给出的核心判断或行动启发"
  ],
  "old_myth": "22-45字「多数人的直觉误区」",
  "aha_flip": "45-85字「AI 锐评 · 看穿底层逻辑」：紧扣{layer_desc}点破底层机制",
  "debate_spark": "24-48字评论区最容易吵翻的核心争议点",
  "one_liner": "16-32字可直接记住的金句",
  "comments": [
    {{"stance": "🔥 支持方焦点", "author": "主流赞同视角", "text": "30-60字支持原文一方最核心的论据"}},
    {{"stance": "🤔 质疑方焦点", "author": "前提反驳视角", "text": "30-60字对立面最犀利的反驳或边界质疑"}},
    {{"stance": "💡 现实约束", "author": "成本与落地视角", "text": "30-60字从现实利益、执行代价或样本偏差切入的视角"}}
  ]
}}"""


def _extract_key_points_from_excerpt(title: str, topic: str, ex: str) -> List[str]:
    sents = [s.strip() for s in re.split(r"[。！？；!?\n]", ex) if len(s.strip()) >= 12]
    pts: List[str] = []
    if len(sents) >= 3:
        pts = [sents[0][:56], sents[1][:56], sents[2][:56]]
    elif len(sents) == 2:
        pts = [
            sents[0][:58],
            sents[1][:58],
            f"核心边界：判断《{title[:16]}》时需结合「{topic}」的具体前提与成本约束。",
        ]
    elif len(sents) == 1:
        pts = [
            f"原文核心：{sents[0][:58]}",
            f"关键脉络：聚焦《{title[:18]}》背后的真实诱因与常见误判。",
            "延伸阅读：点击右上角「知乎原文」可展开完整答主论述与案例细节。",
        ]
    else:
        pts = [
            f"核心议题：围绕《{title[:22]}》拆解大众最容易忽略的底层事实。",
            f"关键视角：跳出表层情绪，从「{topic}」的长期机制与现实约束切入分析。",
            "直达原文：点击右上角「知乎原文」可查看完整高赞回答与全部评论。",
        ]
    return pts


def parse_feed_card(raw_text: str, item: Dict[str, Any]) -> Dict[str, Any]:
    """解析认知刷卡卡片，以详实可溯源原文精读为主，绝不伪造真实评论或点赞数。"""
    d = _extract_json(raw_text)
    title = str(item.get("title") or "").strip()
    ex = str(item.get("excerpt") or "").strip()
    topic = str(item.get("topic") or "综合").strip()
    author = str(item.get("author") or "").strip()
    sents = [s.strip() for s in re.split(r"[。！？；!?\n]", ex) if len(s.strip()) >= 8]

    hook = str(d.get("hook_title") or "").strip()[:32] or (title[:24] + ("…" if len(title) > 24 else ""))
    summary = str(d.get("article_summary") or "").strip()[:320]
    if len(summary) < 30:
        if len(ex) >= 30:
            summary = ex[:280] + ("…" if len(ex) > 280 else "")
        else:
            summary = (
                f"这篇文章围绕《{title}》展开讨论，重点梳理了大家在「{topic}」领域里最容易忽略的现实背景与因果逻辑。"
                "文章先指出表层结论为何常常误导判断，再结合具体场景剖析背后的关键变量与成立前提；点击右上角可直达知乎原文精读完整高赞论述。"
            )

    raw_kp = d.get("key_points") if isinstance(d.get("key_points"), list) else []
    key_points = [str(x).strip()[:72] for x in raw_kp if isinstance(x, str) and len(str(x).strip()) >= 10][:3]
    if len(key_points) < 2:
        key_points = _extract_key_points_from_excerpt(title, topic, ex)

    myth = str(d.get("old_myth") or "").strip()[:95]
    if len(myth) < 12:
        myth = f"多数人刷到《{title[:18]}》时，容易直接接受表层结论，忽略了支撑它成立的隐藏前提。"

    flip = str(d.get("aha_flip") or "").strip()[:180]
    if len(flip) < 16:
        flip = sents[0][:130] if sents else f"真正拉开差距的不是结论本身，而是支撑《{title[:18]}》成立的底层激励机制与失效边界。"

    spark = str(d.get("debate_spark") or "").strip()[:100] or f"关于「{title[:22]}」，很多人把局部特例当成普适规律，你敢直接反驳这个前提吗？"
    one = str(d.get("one_liner") or "").strip()[:56] or "看见结论背后的前提边界，才算真正读懂。"
    links = build_zhihu_links(title, item.get("url") or "")

    raw_cmts = d.get("comments") if isinstance(d.get("comments"), list) else []
    fb_cmts = [
        {"stance": "🔥 支持方焦点", "author": "主流赞同视角", "text": spark},
        {"stance": "🤔 质疑方焦点", "author": "前提反驳视角", "text": f"别光看《{title[:16]}》说得头头是道，普通人照搬这套结论大概率会踩坑——前提条件根本不同。"},
        {"stance": "💡 现实约束", "author": "成本与边界视角", "text": "这个问题最容易吵歪：表面争对错，其实各方站的资源位与试错成本底线完全不同。"},
    ]
    comments: List[Dict[str, Any]] = []
    for i, fc in enumerate(fb_cmts):
        rc = raw_cmts[i] if i < len(raw_cmts) and isinstance(raw_cmts[i], dict) else {}
        txt = str(rc.get("text") or "").strip()
        comments.append({
            "stance": str(rc.get("stance") or fc["stance"])[:12],
            "author": str(rc.get("author") or fc["author"]).replace("知乎热评代表", "主流赞同视角")[:16],
            "is_ai_perspective": True,
            "text": (txt if len(txt) >= 12 else fc["text"])[:140],
        })

    return {
        "title": title,
        "topic": topic,
        "author": author,
        "days_ago": item.get("days_ago"),
        "url": links["zhihu_url"],
        "zhihu_url": links["zhihu_url"],
        "comment_url": links["comment_url"],
        "question_url": links["question_url"],
        "excerpt": ex[:460],
        "has_real_excerpt": len(ex) >= 18,
        "source_kind": item.get("source_kind") or "favorite",
        "target_layer": item.get("target_layer") or 2,
        "target_layer_name": item.get("target_layer_name") or "L2 机制层",
        "algo_trace": item.get("algo_trace") or {},
        "hook_title": hook,
        "article_summary": summary,
        "key_points": key_points,
        "old_myth": myth,
        "aha_flip": flip,
        "debate_spark": spark,
        "one_liner": one,
        "comments": comments,
        "from_llm": bool(d and d.get("aha_flip") and len(str(d.get("aha_flip"))) >= 16),
    }


def build_instant_feed_card(item: Dict[str, Any]) -> Dict[str, Any]:
    """零 LLM 延迟（<3ms）生成以原文精读为主、结构清晰的知乎瞬时刷卡卡片；绝不伪造真实评论或点赞数。"""
    title = str(item.get("title") or "").strip()
    ex = str(item.get("excerpt") or "").strip()
    author = str(item.get("author") or "").strip()
    topic = str(item.get("topic") or "知乎热议").strip()
    sents = [s.strip() for s in re.split(r"[。！？；!?\n]", ex) if len(s.strip()) >= 10]
    links = build_zhihu_links(title, item.get("url") or "")

    clean_t = re.sub(r"^(如何看待|怎么评价|如何评价|为什么|怎样看待)", "", title).strip("？?：: ")
    if len(clean_t) >= 6:
        hook = f"{clean_t[:26]}" + ("…" if len(clean_t) > 26 else "")
    else:
        hook = title[:26] + ("…" if len(title) > 26 else "")

    summary = (
        (ex[:300] + ("…" if len(ex) > 300 else ""))
        if len(ex) >= 24
        else f"这篇文章聚焦知乎高热议题《{title[:38]}》，重点剖析表象背后的核心因果、关键约束与常见误判。点击右上角可直达知乎原文阅读答主完整案例与数据。"
    )
    key_points = _extract_key_points_from_excerpt(title, topic, ex)
    myth = f"多数人看到《{title[:18]}》，第一反应往往只盯着情绪与表层结论。"
    flip = (
        sents[0][:130]
        if sents
        else f"真正决定走向的不是表层立场，而是「{topic}」背后看不见的利益激励与边界条件。"
    )
    one = (sents[1][:34] if len(sents) > 1 else f"看穿《{clean_t[:14] or title[:14]}》的前提边界，才算没白刷。")
    spark = f"关于「{title[:22]}」，很多人把特例当成铁律，换个普通人视角根本站不住脚！"

    comments = [
        {
            "stance": "🔥 支持方焦点",
            "author": "主流赞同视角",
            "is_ai_perspective": True,
            "text": f"《{title[:18]}》点出了核心痛点，但执行前提往往依赖特定资源条件，并非人人适用。",
        },
        {
            "stance": "🤔 质疑方焦点",
            "author": "前提反驳视角",
            "is_ai_perspective": True,
            "text": f"先把前提讲清楚吧——在「{topic}」里拿极端个案推导出普遍结论，本身就是幸存者偏差。",
        },
        {
            "stance": "💡 现实约束",
            "author": "成本与边界视角",
            "is_ai_perspective": True,
            "text": "其实正反两方都没错，只是站在不同的资源位上算账，真正值钱的是把隐藏成本摊开看。",
        },
    ]

    return {
        "title": title,
        "topic": topic,
        "author": author,
        "days_ago": item.get("days_ago"),
        "url": links["zhihu_url"],
        "zhihu_url": links["zhihu_url"],
        "comment_url": links["comment_url"],
        "question_url": links["question_url"],
        "excerpt": ex[:460],
        "has_real_excerpt": len(ex) >= 18,
        "source_kind": item.get("source_kind") or "favorite",
        "target_layer": item.get("target_layer") or 2,
        "target_layer_name": item.get("target_layer_name") or "L2 机制层",
        "algo_trace": item.get("algo_trace") or {},
        "hook_title": hook,
        "article_summary": summary,
        "key_points": key_points,
        "old_myth": myth,
        "aha_flip": flip,
        "debate_spark": spark,
        "one_liner": one,
        "comments": comments,
        "from_llm": False,
        "instant": True,
    }
