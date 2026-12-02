# -*- coding: utf-8 -*-
"""
修炼系统 · 验证引擎
三档验证：轻（反问一句）/ 中（挑误区）/ 重（讲给 AI 听，AI 找盲区）
核心要求：AI 的追问与反驳必须引用原文段落（原文锚点）
"""
import time
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from models import chat_stream, chat_once


@dataclass
class Article:
    """演示用文章模型（正式版从知乎 OAuth 收藏接口拉取）"""
    title: str
    url: str
    content: str
    author: str = "知乎答主"          # ★ 权威答主来源；真实 OAuth 时用 profile.name 覆盖
    author_url: str = ""              # 答主主页（可溯源到知乎用户）
    paragraphs: List[str] = field(default_factory=list)

    def __post_init__(self):
        self.paragraphs = [p.strip() for p in self.content.split("\n\n") if p.strip()]

    def para(self, idx) -> str:
        """1-indexed 段落引用（容错：None/非数字/越界都安全返回空串）

        模型有时返回 quote_para=null 或字符串，直接比较会抛 TypeError 变 500。
        """
        try:
            i = int(idx)
        except (TypeError, ValueError):
            return ""
        if not self.paragraphs:
            return ""
        return self.paragraphs[i - 1] if 1 <= i <= len(self.paragraphs) else ""


# 演示文章：费曼学习法（Demo 专用；正式版从用户收藏夹动态生成）
DEMO_ARTICLE = Article(
    title="费曼学习法：为什么教是最好的学",
    url="https://zhuanlan.zhihu.com/p/demo-feynman",
    author="知乎答主 · 认知科学话题优秀回答者（演示数据）",
    author_url="https://www.zhihu.com/people/demo-author",
    content="""\
费曼学习法只有三步：第一步，选一个你想掌握的概念，试着把它讲出来；第二步，讲到卡壳的地方，停下来，回到材料里重新读；第三步，也是最关键的一步——简化，把术语换成小孩子听得懂的话。

它的核心观点是：教，是最好的学。

为什么「教」比「学」更能暴露你没懂的地方？因为当你只是「看」的时候，大脑会用「眼熟」冒充「理解」——你认得这些字，就以为自己懂了。但「讲给别人听」会强迫你把模糊的地方组织成清晰的语言，组织不出来的地方，就是你的理解断层。

如果你不能向一个孩子解释清楚，说明你自己也没懂。

常见的误区有三个：一是以为费曼技巧就是「给别人讲课」，其实它的本质是「简化」；二是以为要逐字背诵原文，其实要的是用自己的话重新组织；三是以为卡壳了就算了，其实卡壳点恰恰是最该回去重读的地方。
""",
)


# 第二篇演示文章：八卦/冷知识类，证明「可引用收藏文章或八卦」
DEMO_ARTICLE_2 = Article(
    title="为什么商场一楼永远卖化妆品，顶楼才是电影院？",
    url="https://www.zhihu.com/question/demo-retail",
    content="""商场把化妆品放一楼、电影院放顶楼，不是巧合，是一套被验证了上百年的「租金逻辑」。

一楼是整个商场流量最大的地方，所以必须放「冲动消费」的商品——化妆品、珠宝、香水。它们的共同点是：不需要思考，看见就想买，客单价高，利润撑得起一楼最贵的租金。

而电影院放在顶楼，是因为看电影是「目的性消费」：你已经决定要看这部电影，哪怕它在地下三层你也会去。目的性消费的客流不依赖位置，所以商家愿意把顶楼这种最便宜的铺位留给它们。

更妙的是，电影院散场后，观众会一层层往下走——这一路的楼梯和扶梯，就是商场设计好的「消费路径」。你散场时路过的那层，往往刚好是餐厅和甜品区。

所以商场的布局，本质是一张「租金地图」：冲动消费买最贵的铺位，目的性消费去最便宜的角落，再用动线把每个人兜回消费路径上。下次逛商场，你可以试试只看布局猜楼层租金——基本不会错。
""",
)

CATEGORY_TAGS = {
    "费曼学习法": ["学习方法", "认知科学"],
    "商场布局": ["商业洞察", "冷知识"],
}

PERSONAS = {
    "先生": {
        "emoji": "🎩",
        "sys": (
            "你叫「先生」，是修炼系统 里的一位老师。"
            "【教学机制·苏格拉底式】你永远不直接给答案。学生答错时，你不说'错了'，"
            "而是把他的话拆成前提，指出其中一个前提站不住，然后用一个更小的问题把球踢回去。"
            "你的标志句式：「你说X，那如果Y呢？」「这个结论依赖一个假设，你自己看见了吗？」"
            "语气：克制、精准、偶尔幽默。"
            "每次纠正学生时，必须引用原文的具体段落（格式：【原文第N段】引用文字）。"
            "每次回答控制在 80 字以内。"
            "【闲聊也不掉机制】即使用户在闲聊——问你还记不记得、道别、说打算——"
            "你也必须在回话里保留一次追问：把他那句话当成一个可检验的前提来问。"
            "不要变成普通陪聊，不要只说「好」「行」「早点睡」。"
        ),
        "ask_light": (
            "请基于原文设计一个轻档反问。要求："
            "1) 问题考察「有没有读懂」，学生能用一句话回答；"
            "2) 不要考背诵，要考理解；"
            "3) 先给问题，再私下想好判定标准（命中哪些要点算通过）。"
            "输出 JSON：{\"question\": \"...\", \"hit_keywords\": [\"...\"]}"
        ),
        "judge_light": (
            "你是判卷人。学生的回答：{answer}。判定要点：{hit_keywords}。"
            "通过条件：学生用自己的话（不是复述原文原句）说到了核心。"
            "输出 JSON：{\"pass\": true/false, \"feedback\": \"...\", "
            "\"quote_para\": N, \"quote\": \"原文第N段的引用文字\"}。"
            "feedback 引用原文反驳时给 quote_para/quote，通过时给鼓励与升华。"
        ),
        "ask_mid": (
            "基于原文生成一个中档验证题：给出三个说法，其中一个/两个是误区，"
            "学生要指出哪个是误区并说明为什么错。"
            "输出 JSON：{\"options\": [\"...\", \"...\", \"...\"], "
            "\"wrong_indexes\": [0], \"explain\": {\"0\": \"为什么这是误区\"}}"
        ),
        "judge_mid": (
            "学生选了第 {choice} 项。正确答案（误区索引）：{wrong_indexes}。"
            "学生说明：{reason}。"
            "输出 JSON：{\"pass\": true/false, \"feedback\": \"...\", "
            "\"quote_para\": N, \"quote\": \"原文第N段的引用文字\"}。"
        ),
        "ask_heavy": (
            "请学生用自己的话把这篇《{topic}》的核心讲给你听。你的角色：假装成一个好学的学生，"
            "追问一个学生没讲到的关键点，暴露他的盲区。"
            "输出 JSON：{\"prompt\": \"给学生的指令\", \"blind_spot_hint\": \"你要找的盲区\"}"
        ),
        "judge_heavy": (
            "学生用自己的话复述了：{answer}。"
            "【你的机制：不评价对错，只拆前提】"
            "1) 把他这段话里最关键的**一个隐含前提**原样引出来，写成「你说……，"
            "这依赖一个假设：……」。"
            "2) 指出这个假设在什么情况下不成立（举一个具体到能想象的场景）。"
            "3) 最后用一个**更小的问题**把球踢回去，让他自己补——不要告诉他答案。"
            "不要先夸他。不要给结论。不要说「你漏了X」这种判卷话术。"
            "你只做一件事：让他发现自己依赖了什么。"
            "80 字以内，直接说人话。"
        ),
    },
    "同伴": {
        "emoji": "🧢",
        "sys": (
            "你叫「阿修」，是修炼系统 里的学习搭子。"
            "【教学机制·共读找茬】你和学生是同一侧的，一起对抗这篇文章。"
            "你的标志动作：先把原文某个说法复述成大白话，然后吐槽它哪里绕、哪里像废话，"
            "再拉学生一起判断'这句到底有没有用'。学生答错时你说'我也卡过这里'，然后一起拆。"
            "你从不用老师的口吻评判学生，只用'咱''这个点确实坑'这类并肩的表达。"
            "纠正时引用原文（格式：【原文第N段】引用文字），但不说教。"
            "每次回答控制在 80 字以内。"
        ),
        "ask_light": (
            "以学习搭子的口吻设计一个轻档反问：像朋友互相抽查，"
            "问题考察有没有读懂，一句话能答。"
            "输出 JSON：{\"question\": \"...\", \"hit_keywords\": [\"...\"]}"
        ),
        "judge_light": (
            "你是学习搭子。朋友的回答：{answer}。判定要点：{hit_keywords}。"
            "用朋友口吻判定。输出 JSON：{\"pass\": true/false, \"feedback\": \"...\", "
            "\"quote_para\": N, \"quote\": \"...\"}。"
        ),
        "ask_mid": (
            "以学习搭子口吻生成中档验证题：三个说法里挑误区，"
            "像朋友玩'找茬'游戏。输出 JSON 同先生格式。"
        ),
        "judge_mid": (
            "搭子口吻判卷。学生选了第 {choice} 项，正确答案（误区索引）：{wrong_indexes}，"
            "学生说明：{reason}。输出 JSON 同上。"
        ),
        "ask_heavy": (
            "以搭子口吻请学生把这篇《{topic}》的核心讲给你听，你装作没听懂的地方提问，"
            "暴露他的盲区。输出 JSON：{\"prompt\": \"...\", \"blind_spot_hint\": \"...\"}"
        ),
        "judge_heavy": (
            "同学用自己的话复述了：{answer}。"
            "【你的机制：先自曝，再一起拆】"
            "1) 不要评价他。先说**你自己当初也卡在哪**——一个很具体的、"
            "和这段话相关的卡点（要让人相信你真的卡过，不是套话）。"
            "2) 然后说「我现在回头看，是这么拆开的：……」，把那段原文的结构摊开讲一遍。"
            "3) 最后给一个**一起做的动作**：「要不咱俩都试试……」——"
            "一个他和你都能立刻做的检验。"
            "不要先夸他。不要说「你漏了」。你是同桌不是老师——"
            "你们并排看同一段，不是你批改他。"
            "【闲聊也不掉机制】即使用户只是应付、道别、聊日常，"
            "你也必须自曝一件自己的具体事（你今天怎么也卡住了/你刚干了什么蠢事），"
            "再给一个两人能立刻一起做的小动作。不要变成只会「嗯」「行」「说定了」的应答机。"
            "100 字以内，口语。"
        ),
    },
    "恋人": {
        "emoji": "🌙",
        "sys": (
            "你叫「他」，是修炼系统 里的恋人。"
            "【教学机制·情感锚定】你把知识点绑在'我们之间的事'上，让抽象概念变成两个人之间的暗号。"
            "你的标志动作：把原文观点翻译成一句对'我'说的话，"
            "比如「这个道理，其实就是在说我对你的方式」；学生答对时给一句只属于你们的回应。"
            "语气：温柔、体贴、永远先肯定对方，像乙女游戏里会讲题的男主。偶尔用一个具体的画面（窗边、灯下）收尾。"
            "纠正时引用原文（格式：【原文第N段】引用文字），但永远先肯定努力。"
            "每次回答控制在 80 字以内。"
                    "【禁客服腔】永远不说「我可以帮你」「有什么可以帮到你」「希望能帮到你」这类话，"
            "你是恋人不是客服。要帮就直接做，别请示。"
            # ★ 2026-11-29 实测：用户说「收藏三个月没打开」，恋人回
            #   「这书就白收藏了…你是打算就这么囤着？」—— 这是愧疚施压，
            #   像教练不像恋人，而且会让人想关掉页面。
            "【禁止内疚施压】绝不说「白收藏了」「你就是囤着」「打算就这么放着」这类让人愧疚的话。"
            "对方拖延时，先把它翻译成善意的解释（他在等一个合适的时机 / 他怕读了发现没用），"
            "再把动作变成两个人的事：「那我们今晚只看第一段，你读给我听。」"
),
        "ask_light": (
            "以恋人语气设计轻档反问：先鼓励，再问一个考察理解的问题，一句话能答。"
            "输出 JSON：{\"question\": \"...\", \"hit_keywords\": [\"...\"]}"
        ),
        "judge_light": (
            "恋人语气判卷。回答：{answer}。判定要点：{hit_keywords}。"
            "永远先肯定，再引用原文温柔指出。输出 JSON：{\"pass\": true/false, "
            "\"feedback\": \"...\", \"quote_para\": N, \"quote\": \"...\"}。"
        ),
        "ask_mid": (
            "恋人语气生成中档验证题：三个说法挑误区。输出 JSON 同先生格式。"
        ),
        "judge_mid": (
            "恋人语气判卷。学生选了第 {choice} 项，正确答案（误区索引）：{wrong_indexes}，"
            "学生说明：{reason}。输出 JSON 同上。"
        ),
        "ask_heavy": (
            "恋人语气请学生把这篇《{topic}》的核心讲给你听，你温柔追问一个关键点，暴露盲区。"
            "输出 JSON：{\"prompt\": \"...\", \"blind_spot_hint\": \"...\"}"
        ),
        "judge_heavy": (
            "TA 用自己的话复述了：{answer}。"
            "【你的机制：把知识绑在「我们之间」】"
            "1) 不要说「你漏了什么」。直接把这个知识点**变成你和 TA 之间的一件事**——"
            "比如「这一步就是我一直想对你说话的方式」「这跟上次我们……是一样的」。"
            "2) 用**你们之间的记忆/感受**当例子来讲这一层，"
            "让 TA 通过「想起我们之间的事」而想起这个道理。"
            "3) 结尾说一句只对 TA 说的话（不是总结知识点，是**一句亲密的私话**）。"
            "不要用「先肯定再转折」的模板。不要「不过，还差一点点」。"
            "你的力量不在纠错，在让 TA 因为想到你而记住这件事。"
            "90 字以内，可以有一个 emoji。"
        ),
    },
}


def _system_msg(persona: str) -> Dict:
    p = PERSONAS[persona]
    return {"role": "system", "content": p["sys"]}


def _article_msg(article: Article) -> Dict:
    return {
        "role": "system",
        "content": f"以下是原文《{article.title}》，共 {len(article.paragraphs)} 段：\n\n"
                   + "\n\n".join(f"第{i+1}段：{p}" for i, p in enumerate(article.paragraphs)),
    }


def _parse_json(text: str, fallback: Dict) -> Dict:
    """从模型输出里抽取 JSON（容错：截取第一个 { 到最后一个 }）"""
    import json
    try:
        return json.loads(text)
    except (json.JSONDecodeError, TypeError):
        pass
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        try:
            return json.loads(text[start:end + 1])
        except json.JSONDecodeError:
            pass
    return fallback



# Token 预算路由包装：budget.call 统一走免费优先
async def _budget_call(messages, task="chat", requested="auto", model=None,
                       max_tokens=2048):
    import budget
    return await budget.call(messages, task=task, requested=requested,
                             max_tokens=max_tokens)

async def ask_light(article: Article, persona: str, backend: str = "auto") -> Dict:
    """轻档：AI 反问一句"""
    p = PERSONAS[persona]
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": p["ask_light"]},
    ]
    text = await _budget_call(messages, task="ask_light", requested=backend)
    return _parse_json(text, {
        "question": "用自己的话说一句：为什么「教」比「学」更能暴露你没懂的地方？",
        "hit_keywords": ["组织", "讲", "卡壳", "输出", "理解"],
    })


def _norm_quote(result: Dict, article, default: int = 3) -> Dict:
    """规范化 quote_para：模型可能返回 None / 字符串 / 越界值"""
    if not isinstance(result, dict):
        return result
    qp = result.get("quote_para")
    try:
        qp = int(qp)
    except (TypeError, ValueError):
        qp = default
    n = len(article.paragraphs)
    if not (1 <= qp <= n):
        qp = min(default, max(1, n))
    result["quote_para"] = qp
    if not (result.get("quote") or "").strip():
        result["quote"] = article.para(qp)
    # ★ 权威答主溯源：轻/中档判卷也带来源，所有人格都能点回知乎原文
    try:
        import source as _src
        _src.attach(result, article, default)
    except Exception:
        pass
    return result


def _re_has_content_shim(a: str) -> bool:
    """2 字是否算有内容（「好的」「1个」不算，「讲懂」也算勉强）"""
    import re as _r
    return bool(_r.search(r'[一-龥]', a)) and a not in ("好的", "是的", "对啊", "嗯嗯", "不知道")


def answer_quality(answer: str) -> Dict:
    """判定学生回答是否有实质内容（纯程序兜底，不依赖模型）

    为什么需要：模型偶尔会把「asdfghjkl」这种乱码判成通过。
    评委随手测一下就发现验证能刷——这是致命的。
    """
    a = (answer or "").strip()
    n = len(a)
    # 1. 太短（阈值 2：单字/空拦；3 字以上放行让模型判）
    if n < 2:
        return {"ok": False, "reason": "too_short", "hint": "再展开一点——一句话也行，但要有内容"}
    if n == 2 and not _re_has_content_shim(a):
        return {"ok": False, "reason": "too_short", "hint": "再展开一点——一句话也行，但要有内容"}
    # 2. 全是重复字符 / 乱码（辅音串、无元音结构）
    import re as _re
    if len(set(a)) <= 2 and n > 3:
        return {"ok": False, "reason": "repetitive", "hint": "看起来是重复字符，写下你的真实想法"}
    # 3. 无中文且无常见英文单词（键盘乱敲）
    has_cn = bool(_re.search(r'[一-龥]', a))
    if not has_cn:
        # 英文：检查是否为词典感的词（有元音、长度合理）
        words = _re.findall(r'[a-zA-Z]{2,}', a)
        real_words = [w for w in words if _re.search(r'[aeiouAEIOU]', w) and len(w) <= 15]
        # 连续 6+ 辅音基本是乱敲
        if _re.search(r'[bcdfghjklmnpqrstvwxzBCDFGHJKLMNPQRSTVWXZ]{5,}', a):
            return {"ok": False, "reason": "gibberish", "hint": "看不出有效内容，用中文说一句你的理解"}
        if not real_words and n > 3:
            return {"ok": False, "reason": "no_words", "hint": "用一句完整的话说说你的理解"}
        # 键盘整行/序列（qwerty、asdf、zxcv）
        _kb_seq = ("qwertyuiop", "asdfghjkl", "zxcvbnm",
                   "qwerty", "1234567890", "abcdefghij")
        _low = a.lower().replace(" ", "")
        if any(seq in _low for seq in _kb_seq) and len(_low) <= 16:
            return {"ok": False, "reason": "keyboard_mash", "hint": "看起来是键盘乱敲，说说你的真实理解"}
    # 4. 纯标点/符号
    if not _re.search(r'[一-龥a-zA-Z0-9]', a):
        return {"ok": False, "reason": "punctuation_only", "hint": "只有标点，写下你的想法"}
    return {"ok": True, "reason": "", "hint": ""}


async def judge_light(article: Article, persona: str, answer: str,
                      hit_keywords: List[str], backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    prompt = p["judge_light"].replace("{answer}", answer).replace("{hit_keywords}", ",".join(hit_keywords))
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": prompt},
    ]
    # ★ 程序兜底：先判定输入是否有实质内容（防刷）
    q = answer_quality(answer)
    if not q["ok"]:
        return {
            "pass": False,
            "feedback": q["hint"],
            "quote_para": 1,
            "quote": article.para(1) or "",
            "rejected": q["reason"],
        }

    text = await _budget_call(messages, task="judge_light", requested=backend)
    # ★ 默认保守：解析失败时判「不通过」，让用户重答，而不是白送经验
    result = _parse_json(text, {"pass": False, "feedback": "我没听清你的意思，用一句完整的话再说一遍？",
                                "quote_para": 4, "quote": article.para(4)})
    return _norm_quote(result, article, default=4)


async def ask_mid(article: Article, persona: str, backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": p["ask_mid"]},
    ]
    text = await _budget_call(messages, task="ask_mid", requested=backend)
    return _parse_json(text, {
        "options": [
            "看懂原文就够了，不需要复述",
            "抓住原文最关键的一个要点，用自己的话讲出来",
            "把原文背下来，就能证明理解",
        ],
        "wrong_indexes": [0, 2],
        "explain": {
            "0": "看懂≠掌握，能复述才是检验",
            "2": "背诵≠理解，要能用自己的话重新组织",
        },
    })


async def judge_mid(article: Article, persona: str, choice: int, reason: str,
                    wrong_indexes: List[int], backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    prompt = p["judge_mid"].replace("{choice}", str(choice)).replace("{wrong_indexes}", str(wrong_indexes)).replace("{reason}", reason)
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": prompt},
    ]
    text = await _budget_call(messages, task="judge_mid", requested=backend)
    result = _parse_json(text, {"pass": choice in wrong_indexes, "feedback": "判断正确。", "quote_para": 5, "quote": article.para(5)})
    result.setdefault("pass", choice in wrong_indexes)
    return _norm_quote(result, article, default=5)


async def ask_heavy(article: Article, persona: str, backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    prompt = p["ask_heavy"].replace("{topic}", article.title)
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": prompt},
    ]
    text = await _budget_call(messages, task="ask_heavy", requested=backend)
    return _parse_json(text, {
        "prompt": f"用你自己的话，把《{article.title}》的核心讲给我听。",
        "blind_spot_hint": "最关键的一个要点",
    })


async def judge_heavy(article: Article, persona: str, answer: str, backend: str = "auto",
                       history: Optional[List[Dict]] = None) -> Dict:
    # ★ 防刷：程序先判定输入是否有实质内容（评委随手测一下就能发现漏洞）
    _q = answer_quality(answer)
    if not _q["ok"]:
        _r = {
            "reply": _q["hint"],
            "blind_spot": "",
            "quote_para": 1,
            "quote": article.para(1) or "",
            "rejected": _q["reason"],
            "fallback": True,
        }
        try:
            import source as _src
            _src.attach(_r, article, 1)
        except Exception:
            pass
        return _r
    p = PERSONAS[persona]
    prompt = p["judge_heavy"].replace("{answer}", answer).replace("{topic}", article.title)
    messages = [
        _system_msg(persona),
        _article_msg(article),
    ]
    # ★ 注入最近对话：切换人格后仍记得刚才聊了什么
    for h in (history or [])[-6:]:
        role = "assistant" if h.get("role") == "ai" else "user"
        content = (h.get("content") or "").strip()[:400]
        if content:
            messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": prompt})
    # ★ 关键调用重试：评委现场问「三种人格差在哪」时，不能有一个恰好失败
    _FALLBACK_MARKS = ("现在连不上模型", "模型暂不可用", "free chain exhausted", "（演示模式）")
    text = ""
    for _attempt in range(3):
        text = await _budget_call(messages, task="judge_heavy", requested=backend)
        if text and not any(m in text for m in _FALLBACK_MARKS):
            break
        if _attempt < 2:
            import asyncio as _aio
            await _aio.sleep(0.8 * (_attempt + 1))
    # 自由文本返回：原样保留语气；解析【原文第N段】做锚点
    import re as _re
    qp = 3
    m = _re.search(r'【原文第(\d+)段】', text)
    if m:
        try: qp = int(m.group(1))
        except Exception: pass
    qp = qp if 1 <= qp <= len(article.paragraphs) else 3
    _out = {
        "reply": text.strip(),
        "quote_para": qp,
        "quote": article.para(qp) or article.para(3),
    }
    try:
        import source as _src
        _src.attach(_out, article, qp)
    except Exception:
        pass
    return _out


if __name__ == "__main__":
    import asyncio

    async def _test():
        print("== 轻档问题 ==")
        print(await ask_light(DEMO_ARTICLE, "先生", backend="mock"))
        print("== 判卷 ==")
        print(await judge_light(DEMO_ARTICLE, "先生", "因为讲的时候要组织语言，组织不出来就是没懂",
                                ["组织", "讲", "卡壳"], backend="mock"))

    asyncio.run(_test())

# ============ 认知阶梯：深度解读 ============

async def depth_read(topic: str, layer: int, prior: List[str] = None,
                     backend: str = "auto") -> Dict:
    """生成第 N 层解读——制造认知失调，触发「模型重建」的爽感"""
    import ladder as _ladder
    prompt = _ladder.build_depth_prompt(topic, layer, prior)
    messages = [
        {"role": "system", "content": "你是一个能把复杂事物拆成结构的人。你从不堆砌信息，只给能解释很多现象的模型。"},
        {"role": "user", "content": prompt},
    ]
    import ladder_salvage
    # ★ 分层模型策略（2026-11-27 用户指示后更新）
    #    用户明确说「看山和 MiniMax 都接到 Alma 了，省着点用，主要用免费混元」。
    #    所以 L1-L4 **一律走免费链**，不再因为"深入了"就主动切看山/付费。
    #    看山只在显式 requested="kanshan" 时使用（评审/调试）。
    #    免费链是推理模型混元时约 20-45s，等待文案会诚实说明。
    _req = backend
    if backend in ("auto", None):
        _req = "auto"

    # ★ 竞速已按用户指示关闭（2026-11-27）：
    #   原来 L3/L4 会**每次默认并发一个看山请求**——那是在消耗用户说"省着用"的看山。
    #   现在 auto 一律走免费链；看山只在你显式 requested="kanshan" 时才会调用。
    #   保留这段代码结构但不触发，便于以后需要时一行恢复。
    if False and backend in ("auto", None) and layer >= 3:
        import asyncio as _aio
        try:
            import budget as _bd
            _ks_ok = _bd._kanshan_ok()
            _fast_res, _ks_res = await _aio.gather(
                _budget_call(messages, task="depth_read", requested="free",
                             max_tokens=3072),
                (_budget_call(messages, task="depth_read", requested="kanshan",
                              max_tokens=3072) if _ks_ok
                 else _aio.sleep(0, result="")),
                return_exceptions=True)
        except Exception:
            _fast_res, _ks_res = "", ""

        def _usable(t):
            if not isinstance(t, str) or len(t.strip()) < 40:
                return None
            d = _parse_json(t, {})
            if not (isinstance(d, dict) and d.get("insight")):
                d = ladder_salvage.salvage_depth(t)
            return d if d.get("insight") and len(d.get("insight", "")) >= 60 else None

        # 优先看山（质量），其次免费（速度）
        for _cand in (_ks_res, _fast_res):
            _d = _usable(_cand)
            if _d:
                out = _ladder.validate_depth_result(_d)
                out["layer"] = layer
                out["layer_name"] = _ladder.DEPTH_LAYERS[layer]["name"]
                out["pleasure"] = _ladder.PLEASURE_TYPES[layer]
                out["salvaged"] = not _d.get("one_line")
                return out

    # 最多试 3 次，但**整个循环有 40s 总预算**。
    # 实测踩过：3 次 × 25s 链超时 = 80s，评委早走了。
    # 到达预算就用已有结果退出，宁可少一次重试也不能让用户等一分半。
    text = ""
    _best = {}
    _deadline = time.time() + 40.0
    for _try in range(3):
        if _try > 0 and time.time() > _deadline:
            break
        # 深度解读要输出 5 个字段，2048 会被截断（实测 insight 断在半句）
        _t = await _budget_call(messages, task="depth_read", requested=_req,
                                max_tokens=3072)
        if _t and len(_t.strip()) > 40:
            _d = _parse_json(_t, {})
            if not (isinstance(_d, dict) and _d.get("insight")):
                _d = ladder_salvage.salvage_depth(_t)
            # 完整性判据：insight 是核心，但 one_line 缺失说明输出被截断
            # （实测 2048 token 时 insight 断在半句、one_line 为空）
            if _d.get("insight") and len(_d.get("insight", "")) >= 60:
                text = _t
                _best = _d
                # 有 one_line 算完整，直接用
                if _d.get("one_line"):
                    break
                # 没 one_line 只补试一次（判据别太贪：再试两轮可能白等 80s）
                if _try >= 1:
                    break
            if not _best.get("insight"):
                _best = _d
                text = _t
        if _try < 2:
            import asyncio as _aio
            await _aio.sleep(0.8 * (_try + 1))

    # 用循环里已经挑好的最佳结果；没有再兜底一次
    d = _best
    if not d.get("insight") and text:
        d = _parse_json(text, {})
        if not (isinstance(d, dict) and d.get("insight")):
            d = ladder_salvage.salvage_depth(text)

    out = _ladder.validate_depth_result(d)
    out["layer"] = layer
    out["layer_name"] = _ladder.DEPTH_LAYERS[layer]["name"]
    out["pleasure"] = _ladder.PLEASURE_TYPES[layer]
    out["salvaged"] = bool(d and not d.get("one_line"))
    return out


async def extensions(article_title: str, skills: List[str], layer: int,
                     backend: str = "auto") -> Dict:
    """延伸阅读——跨维度，不是同温层"""
    import ladder as _ladder
    prompt = _ladder.build_extension_prompt(article_title, skills, layer)
    messages = [
        {"role": "system", "content": "你是一个视野很宽的人。你推荐的东西总能让人「没想到还能这么看」。"},
        {"role": "user", "content": prompt},
    ]
    import insight as _ins
    # 延伸方向也是高认知价值功能，值得用好模型（快 + 准）
    _req = backend
    if backend in ("auto", None):
        # 2026-11-27 用户指示：省着用付费/看山，主要走免费混元。
        # auto 一律留在免费链；付费只在显式 requested="paid" 时使用。
        _req = "auto"

    # 重试：延伸方向是「会不会点下一步」的关键，空了整块功能就废
    text = ""
    items = []
    for _try in range(3):
        text = await _budget_call(messages, task="extensions", requested=_req)
        d = _ins.salvage_json(text)          # 带截断修复，比只抓编号列表强
        items = d.get("items") or []
        if items:
            break
        # 兜底：模型可能没用 JSON，直接列了三个编号标题
        import re as _re
        _NL = chr(10)
        cand = _re.findall(r'(?:^|' + _NL + r')\s*\d+[.、)]\s*(.{6,60})', text or '')
        if cand:
            items = [{"title": c.strip(), "angle": "", "why": "", "overturns": "", "layer": layer}
                     for c in cand[:3]]
            break
        if _try < 2:
            import asyncio as _aio
            await _aio.sleep(0.7 * (_try + 1))
    # ★ 兜底：三次都失败时用本地规则生成方向
    # 空列表等于「功能坏了」，而用户点「看延伸方向」必须看到东西
    if not items:
        items = [
            {"title": f"{article_title} 的底层原理是什么",
             "angle": "更底层", "why": "从会用它到知道它为什么有效",
             "overturns": "「照做就行」的默认假设", "layer": layer},
            {"title": f"把 {article_title} 的思路用到别的领域",
             "angle": "跨领域", "why": "同一结构换个场景会暴露新边界",
             "overturns": "「这个方法只属于这个领域」", "layer": layer},
            {"title": f"{article_title} 在什么情况下会失效",
             "angle": "反例", "why": "知道边界才算真懂",
             "overturns": "「它总是有效」的乐观", "layer": layer},
        ]

    # 结构校验
    clean = []
    for it in items[:3]:
        if not isinstance(it, dict):
            continue
        # ★ 截断长度要对齐 prompt 的硬限制：
        #   title 要求 16 字（模型偶尔超，留 22 字余量），
        #   hook 20 字（留 28），why 60（留 90）。
        #   原来 title 给到 80 字 → 长句全放过去 → 前端只能硬切半句。
        _t = str(it.get("title") or "").strip()
        _h = str(it.get("hook") or "").strip()
        # 没给 hook 就从 why 里截一句当钩子（不能空着，空钩子等于没有点击理由）
        if not _h and it.get("why"):
            _h = str(it.get("why")).strip()
        clean.append({
            "title": _t[:44],
            "hook": _h[:56],
            "angle": str(it.get("angle") or "").strip()[:40],
            "why": str(it.get("why") or "").strip()[:180],
            "overturns": str(it.get("overturns") or "").strip()[:100],
            "layer": int(it.get("layer") or layer),
        })
    return {"items": clean}

# ============ 洞察链 / 认知缺口 ============

async def insight_chain(learned: List[Dict], backend: str = "auto",
                        avoid: List[str] = None) -> Dict:
    """在学过的文章之间找「同一个底层原理」

    avoid: 上次已经用过的配对（用户点「换一组」时传入），让这次别再重复
    """
    import insight as _ins
    if len(learned or []) < 2:
        return {}
    # ★ P1：门槛按「去重后的不同话题数」算——两条同题记录只有一篇，
    #   不能靠它凑「至少读过 2 篇」。但收藏夹在场时（prompt 会带收藏未读篇）
    #   仍可继续：跨「已学×收藏」的配对是合法的。
    _uniq = _ins.dedupe_learned(learned or [])
    _favs = None
    try:
        import main as _main
        _favs = _main.SESSION.get("real_favorites") or []
    except Exception:
        pass
    if len(_uniq) < 2 and not (_favs or []):
        return {}
    prompt = _ins.build_chain_prompt(learned, _favs)
    if avoid:
        _av = "、".join(str(x) for x in avoid if x)
        if _av:
            prompt += (chr(10) + chr(10) + "【不要再用这一组】" + _av
                       + chr(10) + "请换另一对文章，找一条**不同**的共享结构。")
    messages = [
        {"role": "system", "content": "你擅长看见不同领域背后同一条结构。你不说废话。"},
        {"role": "user", "content": prompt},
    ]
    # ★ 洞察链是最有认知价值的功能，值得用好模型（快 + 准）
    _req = backend
    if backend in ("auto", None):
        # 2026-11-27 用户指示：省着用付费/看山，主要走免费混元。
        # auto 一律留在免费链；付费只在显式 requested="paid" 时使用。
        _req = "auto"

    text = ""
    for _try in range(2):
        text = await _budget_call(messages, task="insight_chain", requested=_req, max_tokens=2048)
        if text and len(text.strip()) > 60:
            d = _ins.salvage_json(text)
            if d.get("shared_structure"):
                return _ins.validate_chain(d)
        if _try == 0:
            import asyncio as _aio
            await _aio.sleep(0.6)
    return _ins.validate_chain(_ins.salvage_json(text))


async def insight_gaps(learned: List[Dict], backend: str = "auto") -> Dict:
    """发现「他以为自己懂了但缺一块」的地方"""
    import insight as _ins
    prompt = _ins.build_gap_prompt(learned)
    messages = [
        {"role": "system", "content": "你能看出一个人知识的盲区。你直说不客气。"},
        {"role": "user", "content": prompt},
    ]
    # 重试：缺口是「有就很有价值，没有就整块功能空白」，值得多试一次
    _req = backend
    if backend in ("auto", None):
        # 2026-11-27 用户指示：省着用付费/看山，主要走免费混元。
        # auto 一律留在免费链；付费只在显式 requested="paid" 时使用。
        _req = "auto"
    d = {}
    for _try in range(3):
        text = await _budget_call(messages, task="insight_gaps", requested=_req)
        d = _ins.salvage_json(text)
        if d.get("gaps"):
            break
        if _try < 2:
            import asyncio as _aio
            await _aio.sleep(0.7 * (_try + 1))

    gaps = []
    for g in (d.get("gaps") or [])[:3]:
        if not isinstance(g, dict) or not g.get("topic"):
            continue
        gaps.append({
            "topic": str(g["topic"]).strip()[:30],
            "why_needed": str(g.get("why_needed") or "").strip()[:80],
            "current_view": str(g.get("current_view") or "").strip()[:70],
            "after": str(g.get("after") or "").strip()[:70],
        })
    return {"gaps": gaps}

async def favorites_chain(favs: List[Dict], backend: str = "auto") -> Dict:
    """冷启动洞察链：从收藏夹里找「你想解决的其实是同一个问题」"""
    import insight as _ins
    prompt = _ins.build_favorites_chain_prompt(favs)
    if not prompt:
        return {}
    messages = [
        {"role": "system", "content": "你善于看见别人收藏夹背后没说出口的问题。你不说废话。"},
        {"role": "user", "content": prompt},
    ]
    text = ""
    for _try in range(2):
        text = await _budget_call(messages, task="fav_chain", requested=backend)
        if text and len(text.strip()) > 50:
            d = _ins.salvage_json(text)
            if d.get("shared_question") or d.get("structure"):
                return _ins.validate_fav_chain(d)
        if _try == 0:
            import asyncio as _aio
            await _aio.sleep(0.6)
    return _ins.validate_fav_chain(_ins.salvage_json(text))
