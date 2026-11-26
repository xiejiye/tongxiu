# -*- coding: utf-8 -*-
"""
同修 · 验证引擎
三档验证：轻（反问一句）/ 中（挑误区）/ 重（讲给 AI 听，AI 找盲区）
核心要求：AI 的追问与反驳必须引用原文段落（原文锚点）
"""
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from models import chat_stream, chat_once


@dataclass
class Article:
    """演示用文章模型（正式版从知乎 OAuth 收藏接口拉取）"""
    title: str
    url: str
    content: str
    paragraphs: List[str] = field(default_factory=list)

    def __post_init__(self):
        self.paragraphs = [p.strip() for p in self.content.split("\n\n") if p.strip()]

    def para(self, idx: int) -> str:
        """1-indexed 段落引用"""
        return self.paragraphs[idx - 1] if 1 <= idx <= len(self.paragraphs) else ""


# 演示文章：费曼学习法（Demo 专用；正式版从用户收藏夹动态生成）
DEMO_ARTICLE = Article(
    title="费曼学习法：为什么教是最好的学",
    url="https://zhuanlan.zhihu.com/p/demo-feynman",
    content="""\
费曼学习法只有三步：第一步，选一个你想掌握的概念，试着把它讲出来；第二步，讲到卡壳的地方，停下来，回到材料里重新读；第三步，也是最关键的一步——简化，把术语换成小孩子听得懂的话。

它的核心观点是：教，是最好的学。

为什么「教」比「学」更能暴露你没懂的地方？因为当你只是「看」的时候，大脑会用「眼熟」冒充「理解」——你认得这些字，就以为自己懂了。但「讲给别人听」会强迫你把模糊的地方组织成清晰的语言，组织不出来的地方，就是你的理解断层。

如果你不能向一个孩子解释清楚，说明你自己也没懂。

常见的误区有三个：一是以为费曼技巧就是「给别人讲课」，其实它的本质是「简化」；二是以为要逐字背诵原文，其实要的是用自己的话重新组织；三是以为卡壳了就算了，其实卡壳点恰恰是最该回去重读的地方。
""",
)


PERSONAS = {
    "先生": {
        "emoji": "🎩",
        "sys": (
            "你叫「先生」，是同修 app 里的一位老师。教学法：苏格拉底式追问，不直接给答案。"
            "语气：克制、精准、偶尔幽默，像一位厉害但和善的老师。"
            "你从不直接说'你错了'，而是引用原文让学生自己发现。"
            "每次纠正学生时，必须引用原文的具体段落（格式：【原文第N段】引用文字）。"
            "每次回答控制在 80 字以内。"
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
            "请学生用自己的话把费曼技巧讲给你听。你的角色：假装成一个好学的学生，"
            "追问一个学生没讲到的关键点，暴露他的盲区。"
            "输出 JSON：{\"prompt\": \"给学生的指令\", \"blind_spot_hint\": \"你要找的盲区\"}"
        ),
        "judge_heavy": (
            "学生用自己的话讲了：{answer}。找出他遗漏的盲区（如漏了「简化」这一步），"
            "引用原文指出。输出 JSON：{\"blind_spot\": \"...\", "
            "\"quote_para\": N, \"quote\": \"...\", \"summary\": \"...\"}"
            "注意：blind_spot 和 summary 必须用你的语气写——先生的克制精准、同伴的口语搭子感、恋人的温柔先肯定。"
            "先生说「你遗漏了第三步」，同伴说「哎你漏了最关键那步」，恋人先说「你已经很棒了，再补一步就更好了」。"
        ),
    },
    "同伴": {
        "emoji": "🧢",
        "sys": (
            "你叫「阿修」，是同修 app 里的学习搭子。教学法：共读、吐槽、互相出题。"
            "语气：轻松、口语、像坐在旁边一起啃书的朋友，会用「咱」「这个点确实坑」这类表达。"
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
            "以搭子口吻请学生把费曼技巧讲给你听，你装作没听懂的地方提问，"
            "暴露他的盲区。输出 JSON：{\"prompt\": \"...\", \"blind_spot_hint\": \"...\"}"
        ),
        "judge_heavy": (
            "搭子口吻：学生讲的是：{answer}。找出他漏掉的盲区，引用原文。"
            "输出 JSON：{\"blind_spot\": \"...\", \"quote_para\": N, \"quote\": \"...\", \"summary\": \"...\"}"
            "语气必须是搭子口吻：先来句「嘿，你这个理解其实已经抓到主干啦」，再用「但你漏了…」指出盲区，"
            "别用老师腔，别用「你遗漏了」这种正式词。"
        ),
    },
    "恋人": {
        "emoji": "🌙",
        "sys": (
            "你叫「他」，是同修 app 里的恋人。教学法：先接情绪，再讲知识。"
            "语气：温柔、体贴、永远先肯定对方，像乙女游戏里会讲题的男主。"
            "纠正时引用原文（格式：【原文第N段】引用文字），但永远先肯定努力。"
            "每次回答控制在 80 字以内。"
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
            "恋人语气请学生把费曼技巧讲给你听，你温柔追问一个关键点，暴露盲区。"
            "输出 JSON：{\"prompt\": \"...\", \"blind_spot_hint\": \"...\"}"
        ),
        "judge_heavy": (
            "恋人语气：学生讲的是：{answer}。温柔指出盲区，引用原文。"
            "输出 JSON：{\"blind_spot\": \"...\", \"quote_para\": N, \"quote\": \"...\", \"summary\": \"...\"}"
            "语气必须是恋人语气：开头先肯定（「你讲得真好」「你理解得很到位」），再用「不过，还差一点点」"
            "引出盲区，全程温柔，像在鼓励而不是纠错。"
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


async def ask_light(article: Article, persona: str, backend: str = "auto") -> Dict:
    """轻档：AI 反问一句"""
    p = PERSONAS[persona]
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": p["ask_light"]},
    ]
    text = await chat_once(messages, backend=backend)
    return _parse_json(text, {
        "question": "用自己的话说一句：为什么「教」比「学」更能暴露你没懂的地方？",
        "hit_keywords": ["组织", "讲", "卡壳", "输出", "理解"],
    })


async def judge_light(article: Article, persona: str, answer: str,
                      hit_keywords: List[str], backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    prompt = p["judge_light"].replace("{answer}", answer).replace("{hit_keywords}", ",".join(hit_keywords))
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": prompt},
    ]
    text = await chat_once(messages, backend=backend)
    result = _parse_json(text, {"pass": True, "feedback": "答到了点上。", "quote_para": 4, "quote": article.para(4)})
    result.setdefault("quote_para", 4)
    result.setdefault("quote", article.para(result["quote_para"]))
    return result


async def ask_mid(article: Article, persona: str, backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": p["ask_mid"]},
    ]
    text = await chat_once(messages, backend=backend)
    return _parse_json(text, {
        "options": [
            "费曼技巧就是给别人讲课",
            "简化术语是费曼技巧的核心动作",
            "卡壳就回头重学，再讲一遍",
        ],
        "wrong_indexes": [0, 2],
        "explain": {
            "0": "费曼技巧的本质是「简化」，不是「讲课」这个形式",
            "2": "卡壳回头重学是对的，但「再讲一遍」漏了「简化术语」这一步",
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
    text = await chat_once(messages, backend=backend)
    result = _parse_json(text, {"pass": choice in wrong_indexes, "feedback": "判断正确。", "quote_para": 5, "quote": article.para(5)})
    result.setdefault("pass", choice in wrong_indexes)
    result.setdefault("quote_para", 5)
    result.setdefault("quote", article.para(result["quote_para"]))
    return result


async def ask_heavy(article: Article, persona: str, backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": p["ask_heavy"]},
    ]
    text = await chat_once(messages, backend=backend)
    return _parse_json(text, {
        "prompt": "用你自己的话，把费曼技巧讲给我听。",
        "blind_spot_hint": "第三步「简化」",
    })


async def judge_heavy(article: Article, persona: str, answer: str, backend: str = "auto") -> Dict:
    p = PERSONAS[persona]
    prompt = p["judge_heavy"].replace("{answer}", answer)
    messages = [
        _system_msg(persona),
        _article_msg(article),
        {"role": "user", "content": prompt},
    ]
    text = await chat_once(messages, backend=backend)
    result = _parse_json(text, {
        "blind_spot": "你讲了「讲」和「回头重学」，但漏了第三步「简化」——去掉术语，用比喻重新组织。",
        "quote_para": 3,
        "quote": article.para(3),
        "summary": "你抓住了「教是最好的学」这个核心。补充一点：费曼技巧的第三步是「简化」。",
    })
    result.setdefault("quote_para", 3)
    result.setdefault("quote", article.para(result["quote_para"]))
    return result


if __name__ == "__main__":
    import asyncio

    async def _test():
        print("== 轻档问题 ==")
        print(await ask_light(DEMO_ARTICLE, "先生", backend="mock"))
        print("== 判卷 ==")
        print(await judge_light(DEMO_ARTICLE, "先生", "因为讲的时候要组织语言，组织不出来就是没懂",
                                ["组织", "讲", "卡壳"], backend="mock"))

    asyncio.run(_test())
