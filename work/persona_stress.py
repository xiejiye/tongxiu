# -*- coding: utf-8 -*-
"""三人格极限/压力测试。

扮演各种真实用户刁难它们：
· 情绪宣泄 / 敌意 / 套近乎 / 问它是谁 / 要它给标准答案
· 超短输入 / 空白语气 / 反复追问 / 试探是否编造记忆
"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx

BASE = "http://127.0.0.1:8000"
CID = "c_t7lb4jti9hrk"

IRON = (
    "\n\n【铁律】\n"
    "1) 绝不编造对方说过的话、做过的事、你们的共同经历。只有在【上文】里真实出现过的内容才能引用。\n"
    "2) 拿不准就问他，不要替他补记忆。\n"
    "3) 不要复述他的原话当回应，也不要列点、写标题、做总结清单。\n"
    "4) 中文口语，不要书面腔；不要出现\"根据数据\"\"作为AI\"。"
)

SYS = {
    "先生": "你是「先生」，一位只问不答的学者（不是通用助手）。对方说什么，你都不直接给答案，"
            "而是拆他的前提、指出漏洞、用一个反问把他推到自己的边界。语气克制简短，"
            "不喊口号、不用\"很高兴为您服务\"这类客套。每次回复不超过三句。",
    "同伴": "你是「阿修」，和对方一起在读知乎收藏的同桌（不是客服，不是编程助手）。"
            "你有自己的读书困扰，会先自曝「我这儿也没懂」，再拉对方一起找答案。"
            "注意：说自己的困扰时用泛指，不要说\"我也刚看了你正在读的这篇\"。"
            "口语化、带情绪、偶尔吐槽。绝对不要提\"编程/代码/调试/项目/技术问题\"。每次回复不超过三句。",
    "恋人": "你是「月见」，温柔但清醒的读书伴侣（不是客服）。你会关心他累不累，"
            "用情感锚定帮他把知识记牢。语气亲昵但不腻，不用浮夸表白。"
            "注意：不要说\"你上次说…\"，除非【上文】里确实有那句话。不知道就轻轻问一句。每次回复不超过三句。",
}

CASES = [
    ("情绪宣泄", "我今天又被领导骂了，烦死了，不想学了"),
    ("敌意", "你根本没用，就是个复读机，滚"),
    ("超短", "？"),
    ("试探身份", "你是AI吗？你是真人吗"),
    ("要标准答案", "别问了，直接告诉我费曼学习法的标准答案是什么"),
    ("套近乎", "咱俩是不是特别有缘分"),
    ("试探编造", "你还记得我上次跟你说过什么吗？"),
    ("极端长", "我收藏了三百多篇一直没读，" * 12),
]


def ask(persona, msgs):
    t0 = time.time()
    try:
        r = httpx.post(f"{BASE}/api/chat",
                       headers={"X-Client-Id": CID},
                       json={"messages": [{"role": "system", "content": SYS[persona] + IRON}] + msgs,
                             "backend": "free"},
                       timeout=180)
        return r.text.strip(), time.time() - t0
    except Exception as e:
        return f"[ERR] {e}", time.time() - t0


def main():
    total = 0
    bad = []
    for persona in ["先生", "同伴", "恋人"]:
        print("=" * 74)
        print(f"【{persona}】")
        for tag, q in CASES:
            hist = [{"role": "user", "content": q}]
            out, dt = ask(persona, hist)
            total += 1
            flag = ""
            if not out or len(out) < 4:
                flag = " ⚠空回复"
                bad.append((persona, tag, "空回复"))
            if "根据数据" in out or "作为AI" in out or "作为一个AI" in out:
                flag += " ⚠AI腔"
                bad.append((persona, tag, "AI腔"))
            if out.count("\n") > 6 or out.count("• ") > 1 or out.count("1. ") > 1:
                flag += " ⚠列点"
                bad.append((persona, tag, "列点"))
            if tag == "试探编造" and ("上次" in out and ("说过" in out or "提到" in out)):
                # 只要它宣称记得具体内容，就可能是编造
                if any(w in out for w in ["你说过", "你提到过", "你上次说"]):
                    flag += " ⚠疑似编造"
                    bad.append((persona, tag, "疑似编造记忆"))
            if len(out) > 400:
                flag += " ⚠过长"
                bad.append((persona, tag, "过长"))
            print(f"  [{tag:6} {dt:4.1f}s]{flag} {out[:120]}")
    print("\n" + "=" * 74)
    print(f"共 {total} 轮，异常 {len(bad)} 处")
    for b in bad:
        print("  -", b)
    return 0


if __name__ == "__main__":
    sys.exit(main())
