# -*- coding: utf-8 -*-
"""10 人格圆桌大辩论纯领域引擎（Zero-Coupling Domain Module）。

产品机制（由用户共创提出）：
  - 10 位看山形象 × 差异化心理学/文化人格围坐同一张知乎思辨圆桌；
  - 每个人格头顶实时冒出「想法气泡（💭）」；
  - 用户像「圆桌主持人」一样，想听谁说就点谁头顶的想法气泡；
  - 被点中的人格立刻站起完整发言（回应上一位发言者或话题），发言结束后，
    其余 9 位人格立刻针对刚刚的发言产生**全新想法气泡**，形成无限推进的群像思想交锋！
  - 未来扩展路线（写入计划书）：开放圆桌空席给真实知友加入，实现「真人知友 × 多人格 AI 混战圆桌」。
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

from domain.persona_catalog import PERSONA_CATALOG, get_persona, normalize_custom_personas


def _active_catalog(custom_personas: Any = None) -> List[Dict[str, Any]]:
    return list(PERSONA_CATALOG) + normalize_custom_personas(custom_personas)


def _extract_json(raw: str) -> Optional[Dict[str, Any]]:
    if not raw or not isinstance(raw, str):
        return None
    s = raw.strip()
    m = re.search(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", s)
    if m:
        s = m.group(1)
    else:
        i, j = s.find("{"), s.rfind("}")
        if i >= 0 and j > i:
            s = s[i : j + 1]
    try:
        obj = json.loads(s)
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def _short_topic(topic: str) -> str:
    t = re.sub(r"[《》「」\s]+", " ", str(topic or "")).strip()
    return t[:26] if t else "这个知乎热议话题"


def build_instant_thoughts(
    topic: str,
    last_speaker_id: str = "",
    last_speech: str = "",
    round_num: int = 0,
    custom_personas: Any = None,
) -> Dict[str, Dict[str, Any]]:
    """零模型延迟（<2ms）为全部 10 位看山人格 + 特邀自定义人格生成初始想法气泡。"""
    st = _short_topic(topic)
    short_ref = (last_speech or "").strip()[:14]
    templates: Dict[str, List[str]] = {
        "先生": [
            f"且慢，论「{st[:9]}」似已执果为因矣",
            "诸君所争，皆未辨其前提也！",
            "若易地而处，此说尚能自圆乎？",
        ],
        "同伴": [
            f"等等，我之前也在「{st[:8]}」这栽过坑！",
            "听着挺唬人，拿身边反例一试就露馅",
            "咱别光聊理论，普通人真落地咋办？",
        ],
        "恋人": [
            "其实大家争这么凶，背后都在担心同一件事…",
            "先别急着站队，换个温和视角看看呢？",
            "如果放在你自己的处境里，哪种才舒服？",
        ],
        "反驳型": [
            "话不能这么说！这个前提本身就站不住！",
            "等等，你把幸存者偏差当普遍规律了吧？",
            "换个边界条件，这结论当场就得崩！",
        ],
        "依恋型": [
            "等等…是我太笨了吗？怎么听着前后矛盾呀",
            "你实话告诉我，按你这么说普通人岂不是惨了？",
            "别跳过我呀，我想追问刚才那个小漏洞…",
        ],
        "讨好型": [
            "天呐讲得好有道理！但冒昧插一句反例…",
            "好厉害的角度！不过弱弱问下成本怎么算呀",
            "不好意思打断啦，我想到一个神反转！",
        ],
        "高敏感": [
            "你有没有察觉，大家都在刻意回避最痛的那点？",
            "字里行间其实藏着一种集体焦虑…",
            "我是不是想太多了？这句话的潜台词不太对",
        ],
        "毒舌极简": [
            "删掉情绪修辞，核心就一个利益博弈。",
            "这个命题不可证伪，等于没说。",
            "别看他说什么，看激励结构逼他做什么。",
        ],
        "串子": [
            "太对了哥！建议直接一刀切，赢麻了属于是～",
            "听君一席话，如听一席话，我先鼓个掌！",
            "照您这逻辑，干脆以后啥也别干最稳妥～",
        ],
        "贴吧": [
            f"乐，讨论「{st[:7]}」也能写三千字绕圈子？",
            "一眼丁真，纯属拿大词忽悠老实人呢！",
            "典！有一说一，这话翻译成人话就五个字",
        ],
    }
    mood_map = {
        "先生": "思辨",
        "同伴": "找茬",
        "恋人": "共情",
        "反驳型": "开杠",
        "依恋型": "追问",
        "讨好型": "捧杀",
        "高敏感": "洞察",
        "毒舌极简": "拆骨",
        "串子": "反串",
        "贴吧": "拆台",
    }
    out: Dict[str, Dict[str, Any]] = {}
    for idx, p in enumerate(_active_catalog(custom_personas)):
        pid = p["id"]
        if p.get("is_custom"):
            pool = [
                f"按{p['name']}的逻辑，这局的破绽在暗处…",
                f"关于「{st[:9]}」，你们都漏了关键底牌",
                f"换我来拆这题，结论完全不一样！",
            ]
        else:
            pool = templates.get(pid) or [f"关于「{st[:10]}」，我有个新角度！"]
        thought = pool[(round_num + idx) % len(pool)]
        if last_speaker_id and pid != last_speaker_id and short_ref and round_num > 0:
            if pid == "反驳型":
                thought = f"等等，刚说「{short_ref[:8]}」这前提就漏了！"
            elif pid == "贴吧":
                thought = f"乐，刚那句「{short_ref[:8]}」属实有点典！"
            elif pid == "串子":
                thought = f"太对了哥！照「{short_ref[:7]}」这思路赢麻了～"
            elif pid == "先生":
                thought = f"方才所言「{short_ref[:7]}」，敢问其据安在？"
            elif p.get("is_custom"):
                thought = f"有意思，「{short_ref[:7]}」背后还有一层！"
        out[pid] = {
            "persona_id": pid,
            "name": p["name"],
            "thought": thought,
            "mood": mood_map.get(pid, p.get("short_tag", "特邀")[:4]),
            "fresh": pid != last_speaker_id,
        }
    return out


def build_roundtable_speak_prompt(
    persona_id: str,
    thought: str,
    topic: str,
    context: str,
    history: List[Dict[str, str]],
    custom_personas: Any = None,
) -> str:
    """一次轻量 LLM 调用同时生成：① 被点中人格的精彩发言；② 其余人格针对本轮发言冒出的全新想法气泡！"""
    catalog = _active_catalog(custom_personas)
    speaker = get_persona(persona_id, custom_personas=custom_personas)
    hist_lines = []
    for h in (history or [])[-6:]:
        who = h.get("name") or h.get("speaker") or "参与方"
        txt = str(h.get("text") or "").strip()[:120]
        if txt:
            hist_lines.append(f"- {who}：{txt}")
    hist_str = "\n".join(hist_lines) if hist_lines else "（开场第一轮发言）"

    others_spec = "\n".join(
        f'- "{p["id"]}"（{p["name"]} · {p["badge"]}）：风格={p["short_tag"]}'
        for p in catalog
        if p["id"] != speaker["id"]
    )
    total_cnt = len(catalog)
    return (
        f"你正在主持一场极其精彩、充满知乎思辨火花与喜剧张力的「{total_cnt} 人格圆桌大辩论」。\n"
        f"【辩论话题】{topic}\n"
        f"【背景摘要】{(context or '围绕该知乎热议话题展开多视角交锋')[:260]}\n"
        f"【此前圆桌发言记录】\n{hist_str}\n\n"
        f"【本轮用户点名发言的人格】\n"
        f"角色：{speaker['name']}（id={speaker['id']}，{speaker['badge']}）\n"
        f"他刚才头顶冒出的想法气泡：「{thought}」\n"
        f"声线铁律：{speaker['debate_voice']}\n"
        f"（严禁任何脏话或低俗人身攻击；先生必须用普通人一眼看懂的浅近文言；贴吧老哥用乐/典/一眼丁真/有一说一等贴吧梗接地气拆台；串子用顺坡下驴归谬反讽；若为用户特邀自定义角色，务必高度还原该角色的语言气质与思维习惯！）\n\n"
        f"请完成两件事，并只输出一个合法 JSON：\n"
        f"1. 生成 {speaker['name']} 的本轮圆桌发言 `speech`（75-120 字，极度抓人眼球、有理有据又有网感，直接承接/点名反驳上一位发言者，并抛出一个能引爆全场的钩子）和 1 句金句标签 `punchline`（10-16 字）；\n"
        f"2. 紧接着，为围坐在圆桌上的**其余 {total_cnt - 1} 位人格**各生成 1 条**全新即时反应想法气泡**（每条严格 10-18 字）：\n"
        f"   ★ 硬性要求：每条气泡必须**直接点名或针对 {speaker['name']} 刚才 `speech` 里的具体观点**做出反应（绝不能写泛泛的自我介绍或模板套话！例如点名「{speaker['name']}这话漏了…」「乐，{speaker['name']}又开始…」）：\n"
        f"{others_spec}\n\n"
        "严格输出如下 JSON（不要输出 markdown 之外任何多余文字）：\n"
        "{\n"
        '  "speech": "被点中人格的精彩完整发言（75-120字）",\n'
        '  "punchline": "一句高光金句（10-16字）",\n'
        '  "target_hit": "本轮最针对哪位或哪个观点（≤10字）",\n'
        '  "next_thoughts": {\n'
        '    "人格id": "10-18字直接回应刚才发言的鲜活想法气泡"\n'
        "  }\n"
        "}"
    )


def parse_roundtable_speak(
    raw: str,
    persona_id: str,
    thought: str,
    topic: str,
    round_num: int = 1,
    custom_personas: Any = None,
) -> Dict[str, Any]:
    catalog = _active_catalog(custom_personas)
    speaker = get_persona(persona_id, custom_personas=custom_personas)
    obj = _extract_json(raw) or {}
    speech = str(obj.get("speech") or "").strip()
    if len(speech) < 16:
        fallbacks = {
            "先生": f"诸君且静听！{thought}。观今人论《{_short_topic(topic)}》，多见表象而忘其本，若不先问其隐含前提，争至日暮亦徒劳耳。试问座中诸公，倘易境而处，此论尚存几分？",
            "贴吧": f"乐，憋了半天终于轮到我说了！{thought}。有一说一，你们刚才绕了一大圈大词，翻译成人话不就是既要又要吗？纯路人看一眼都知道这事得看实际成本，别在这虚空打靶了行不行？",
            "串子": f"太对了哥！{thought}。照大家刚才这个高屋建瓴的逻辑，我建议干脆把所有复杂问题都简化成一句话，谁声音大谁有理，既省了脑子又赢麻了，我先替各位鼓个掌～",
            "反驳型": f"话不能这么说！{thought}。你们刚才一直默认了一个最危险的前提，却把最关键的反例和沉默样本全跳过去了。换个现实边界条件再算一遍，前面的结论当场就立不住！",
        }
        speech = fallbacks.get(
            speaker["id"],
            f"{thought}——围绕《{_short_topic(topic)}》，按我（{speaker['name']}）的判断，刚才所有人都只盯住了桌面上的筹码，却没人检验规则本身是谁定出来的。",
        )

    punchline = str(obj.get("punchline") or thought or f"{speaker['name']}抛出了全场焦点").strip()[:22]
    target_hit = str(obj.get("target_hit") or "直击核心前提").strip()[:14]

    base_thoughts = build_instant_thoughts(
        topic, speaker["id"], speech, round_num=round_num, custom_personas=custom_personas
    )
    raw_nt = obj.get("next_thoughts") if isinstance(obj.get("next_thoughts"), dict) else {}
    for p in catalog:
        pid = p["id"]
        if pid == speaker["id"]:
            base_thoughts[pid]["thought"] = "刚说完，看你们怎么接招～"
            base_thoughts[pid]["fresh"] = False
            continue
        cand = str(raw_nt.get(pid) or raw_nt.get(p["name"]) or "").strip()
        if len(cand) >= 6:
            base_thoughts[pid]["thought"] = cand[:24]
            base_thoughts[pid]["fresh"] = True

    return {
        "speaker_id": speaker["id"],
        "speaker_name": speaker["name"],
        "speaker_badge": speaker["badge"],
        "speaker_color": speaker["color"],
        "speaker_avatar": speaker.get("avatar", ""),
        "thought_clicked": thought,
        "speech": speech,
        "punchline": punchline,
        "target_hit": target_hit,
        "thoughts": base_thoughts,
        "from_llm": bool(obj.get("speech")),
    }


def build_user_interject_prompt(
    topic: str,
    user_text: str,
    history: List[Dict[str, str]],
    custom_personas: Any = None,
) -> str:
    """用户亲自下场插话（🙋 我来插一句）→ 全场人格同时冒出针对用户观点的全新想法气泡！"""
    catalog = _active_catalog(custom_personas)
    others_spec = "\n".join(
        f'- "{p["id"]}"（{p["name"]} · {p["badge"]}）：{p["short_tag"]}'
        for p in catalog
    )
    return (
        f"在一场知乎「{len(catalog)} 人格圆桌大辩论」中，话题是《{topic}》。\n"
        f"此时，真人用户（圆桌主持人）亲自插话说了一句：「{user_text}」\n\n"
        f"请为围坐圆桌的 {len(catalog)} 位人格各生成 1 条**直接回应用户刚才这句话**的头顶想法气泡（每条严格 10-20 字，个性鲜明、反差感拉满，让人立刻想点谁起来发言！）：\n"
        f"{others_spec}\n\n"
        '只输出严格 JSON：{"next_thoughts": {"人格id": "10-20字回应用户的想法气泡"}}'
    )


def parse_user_interject(
    raw: str,
    topic: str,
    user_text: str,
    round_num: int = 1,
    custom_personas: Any = None,
) -> Dict[str, Any]:
    catalog = _active_catalog(custom_personas)
    obj = _extract_json(raw) or {}
    raw_nt = obj.get("next_thoughts") if isinstance(obj.get("next_thoughts"), dict) else {}
    thoughts = build_instant_thoughts(
        topic, "__user__", user_text, round_num=round_num, custom_personas=custom_personas
    )
    for p in catalog:
        pid = p["id"]
        cand = str(raw_nt.get(pid) or raw_nt.get(p["name"]) or "").strip()
        if len(cand) >= 6:
            thoughts[pid]["thought"] = cand[:24]
        thoughts[pid]["fresh"] = True
    return {"thoughts": thoughts, "from_llm": bool(raw_nt)}
