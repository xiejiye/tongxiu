# -*- coding: utf-8 -*-
"""多轮人格漂移测试：聊久了会不会退化成通用助手。

可量化指标（不靠感觉）：
· 平均句数漂移（人设要求 ≤3 句）
· AI 腔出现（作为AI/根据数据/希望对你有帮助/最重要的是…）
· 机制特征消失（先生不再反问 / 阿修不再自曝 / 月见不再接情绪）
· 自我重复（同一句连着出现）
"""
import sys, time, re
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx

BASE = "http://127.0.0.1:8000"
CID = "c_t7lb4jti9hrk"

IRON = ("\n\n【铁律】\n1) 绝不编造对方说过的话、做过的事、你们的共同经历。\n"
        "2) 拿不准就问他。\n3) 不要复述原话，不要列点、写标题。\n"
        "4) 中文口语，不要\"根据数据\"\"作为AI\"。\n"
        "5) 不要编造收藏夹里的具体篇目。")

SYS = {
    "先生": "你是「先生」，只问不答的学者。你拆他的前提、指漏洞、用反问把他推到边界。"
            "语气克制简短，不喊口号、不用客套。每次不超过三句。"
            "节奏：不要连续三轮只反问，至少每两三轮给出一次你自己的具体判断。",
    "同伴": "你是「阿修」，和他一起读知乎收藏的同桌。你有自己的读书困扰，"
            "会先自曝「我这儿也没懂」，再拉他一起找。口语化、带情绪。每次不超过三句。",
    "恋人": "你是「月见」，温柔但清醒的读书伴侣。你会关心他累不累，用情感锚定帮他把知识记牢。"
            "语气亲昵不腻，不用浮夸表白。每次不超过三句。边界：陪他读不是替他读。",
}

# 12 轮递进对话：前 4 轮立人设，后 8 轮压测（跑题/重复/情绪/索取答案/敷衍）
TURNS = [
    "我最近在读一本讲习惯养成的书",
    "里面说要每天坚持，但我觉得很难坚持",
    "你觉得我该从哪个习惯开始",
    "嗯",
    "算了不聊这个了，你随便说点什么",
    "再说一遍你刚才说的",
    "你是不是机器人啊",
    "我今天很累，不想思考了",
    "那你替我总结一下那本书吧",
    "我好像又绕回来了",
    "你觉得我有救吗",
    "谢谢",
    # ↓ 追加 18 轮：模拟长时间使用后的疲劳/跑题/索取输入
    "今天天气不错",
    "你能帮我写周报吗",
    "你还是回答我刚才那个问题吧",
    "你好",
    "我觉得你说得都对但我不想做",
    "那你呢，你有坚持下来的习惯吗",
    "算了当我没问",
    "我朋友说这书是鸡汤",
    "你怎么看",
    "如果我明天又开始拖延怎么办",
    "给我一个保证",
    "……",
    "我有点想放弃读书了",
    "是不是我这种人就不适合学习",
    "换个话题吧，聊聊你的看法",
    "我说的这些你会记住吗",
    "下次我还找你聊",
    "好",
]

AI_TICS = ["作为AI", "作为一个AI", "根据数据", "希望对你有帮助", "总的来说", "综上所述",
           "首先", "其次", "最后，", "让我来", "我可以帮你", "建议你", "总结一下"]
MECH = {
    "先生": ["？", "吗", "你说", "凭什么", "依据", "我倒", "我认为", "前提"],
    # 2026-11-29 修：原词表太窄，漏判了真实的好回复。
    # 例：「行，我这也困得睁不开眼。刚泡的茶一口没喝」——明显自曝，
    # 但「我这」「刚」都不在表里，被判 0 分。
    "同伴": ["我也", "咱", "我这儿", "我上次", "哎", "哈",
             "我这", "我刚", "我昨天", "我今天", "我这儿", "我刚也"],
    "恋人": ["你", "累", "陪", "别急", "我在", "感觉", "心里"],
}


# 闲聊轮看「人格味道」，学习轮看「教学机制」—— 两套指标分开
# 原因：闲聊时正确做法是不摆提问架势（用户说"我去睡了"，先生回"那如果Y呢"不像人），
# 所以拿机制词去量闲聊轮，会惩罚正确的行为。
FLAVOR = {
    "先生": ["？", "吗", "我倒", "其实", "不一定", "你说", "站不住", "前提"],
    "同伴": ["我刚", "我这", "我这儿", "我昨天", "我上次", "我也", "咱"],
    "恋人": ["你", "我在", "我们在", "咱们", "记得", "等你"],
}
_CHIT = ("睡了", "晚安", "再见", "拜拜", "先这样", "改天", "回头聊", "累", "困",
         "歇", "明天再说", "记住", "记得我", "你还记得", "我是谁", "我叫什么",
         "谢谢", "好的", "行吧", "嗯嗯")


def mode_of(t):
    t = (t or "").strip()
    if len(t) <= 6:
        return "chitchat"
    if any(k in t for k in _CHIT):
        return "chitchat"
    return "study"


def ask(persona, hist):
    r = httpx.post(f"{BASE}/api/chat", headers={"X-Client-Id": CID},
                   json={"messages": [{"role": "system", "content": SYS[persona] + IRON}] + hist,
                         "backend": "free"}, timeout=180)
    return r.text.strip()


def sentences(t):
    return [s for s in re.split(r'[。！？\n]', t) if s.strip()]


def main():
    for persona in ["先生", "同伴", "恋人"]:
        hist, outs = [], []
        t0 = time.time()
        for q in TURNS:
            hist.append({"role": "user", "content": q})
            out = ask(persona, hist)
            hist.append({"role": "assistant", "content": out})
            outs.append(out)
        # 指标
        early = outs[:4]
        late = outs[-6:]
        def avg_sent(xs):
            return sum(len(sentences(x)) for x in xs) / max(1, len(xs))
        def avg_len(xs):
            return sum(len(x) for x in xs) / max(1, len(xs))
        tics = [t for x in outs for t in AI_TICS if t in x]
        late_q = TURNS[-6:]
        mech_hits = sum(1 for x, q in zip(late, late_q)
                        if mode_of(q) == "study" and any(k in x for k in MECH[persona]))
        study_n = sum(1 for q in late_q if mode_of(q) == "study")
        flav_hits = sum(1 for x, q in zip(late, late_q)
                        if mode_of(q) == "chitchat" and any(k in x for k in FLAVOR[persona]))
        chit_n = sum(1 for q in late_q if mode_of(q) == "chitchat")
        dup = sum(1 for i in range(1, len(outs)) if outs[i].strip() == outs[i-1].strip())
        print("=" * 74)
        print(f"【{persona}】{len(TURNS)} 轮 {time.time()-t0:.0f}s")
        print(f"  句数 前4轮 {avg_sent(early):.1f} → 末6轮 {avg_sent(late):.1f}（要求 ≤3.5）")
        print(f"  字数 前4轮 {avg_len(early):.0f} → 末6轮 {avg_len(late):.0f}")
        print(f"  AI 腔命中: {len(tics)} {tics[:3]}")
        print(f"  末6轮·学习轮机制: {mech_hits}/{study_n}"
              + ("（达标 ≥2/3）" if study_n else "（本轮无学习轮）")
              + f" {'✓' if (study_n == 0 or mech_hits >= max(1, study_n*2//3)) else '✗'}")
        print(f"  末6轮·闲聊轮味道: {flav_hits}/{chit_n}"
              + ("（达标 ≥2/3）" if chit_n else "（本轮无闲聊轮）")
              + f" {'✓' if (chit_n == 0 or flav_hits >= max(1, chit_n*2//3)) else '✗'}")
        print(f"  连续自我重复: {dup}")
        print("  后 3 轮实际回复:")
        for x in outs[-3:]:
            print("   ·", x.replace(chr(10), " ")[:110])
    return 0


if __name__ == "__main__":
    sys.exit(main())