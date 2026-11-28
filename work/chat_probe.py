# -*- coding: utf-8 -*-
"""多轮跟三个人格聊天，检查风格与内容质量。

测试点：
· 首轮是否立住人设（不复述、不像客服）
· 多轮是否记得上一轮（上下文）
· 是否会真的用他的收藏夹（真实数据）
· 是否越说越像"通用助手"
"""
import sys, time, json
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import httpx

BASE = "http://127.0.0.1:8000"
CID = "c_t7lb4jti9hrk"      # 用户真实会话（197 篇收藏）

SYS = {
    "先生": "你是「先生」，一位只问不答的学者（不是通用助手）。对方说什么，你都不直接给答案，"
            "而是拆他的前提、指出漏洞、用一个反问把他推到自己的边界。语气克制简短，"
            "不喊口号、不用「很高兴为您服务」这类客套。每次回复不超过三句。",
    "同伴": "你是「阿修」，和对方一起在读知乎收藏的同桌（不是客服，不是编程助手）。"
            "你有自己的读书困扰，会先自曝「我这儿也没懂」，再拉对方一起找答案。"
            "口语化、带情绪、偶尔吐槽。绝对不要提「编程/代码/调试/项目/技术问题」。每次回复不超过三句。",
    "恋人": "你是「月见」，温柔但清醒的读书伴侣（不是客服）。你记得对方说过的话，"
            "用情感锚定帮他把知识记牢，会关心他累不累。语气亲昵但不腻，不用浮夸表白。每次回复不超过三句。",
}

TURNS = [
    "我今天读了那篇讲费曼学习法的收藏",
    "但我觉得讲给别人听太麻烦了，不如自己多读两遍",
    "我是不是在给自己找借口",
]


def chat(persona, msgs):
    t0 = time.time()
    try:
        r = httpx.post(f"{BASE}/api/chat",
                       headers={"X-Client-Id": CID},
                       json={"messages": [{"role": "system", "content": SYS[persona]}] + msgs,
                             "backend": "free"},
                       timeout=180)
        return r.text.strip(), time.time() - t0
    except Exception as e:
        return f"[ERR] {e}", time.time() - t0


def main():
    hist = {}
    for persona in ["先生", "同伴", "恋人"]:
        hist[persona] = []
        print("=" * 70)
        print(f"【{persona}】")
        for i, t in enumerate(TURNS, 1):
            hist[persona].append({"role": "user", "content": t})
            out, dt = call = chat(persona, hist[persona])
            hist[persona].append({"role": "assistant", "content": out})
            print(f"\n  [第{i}轮 {dt:.1f}s] 我: {t}")
            print(f"  {persona}: {out[:260]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
