# -*- coding: utf-8 -*-
"""三人格训练：多轮对话质检。

每个场景问三个递进问题，检查：
· 是否记得上一轮（真实上下文）
· 是否说人话（不是客服/不是论文）
· 三个人格是否真的三种教法
"""
import sys, time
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
    "先生": "你是「先生」，只问不答的学者（不是通用助手）。你拆他的前提、指漏洞、用反问把他推到边界。"
            "语气克制简短，不喊口号、不用客套。每次不超过三句。"
            "节奏：不要连续三轮只反问，至少每两三轮给出一次你自己的具体判断。",
    "同伴": "你是「阿修」，和他一起读知乎收藏的同桌（不是客服、不是编程助手）。"
            "你有自己的读书困扰，会先自曝「我这儿也没懂」，再拉他一起找。口语化、带情绪。"
            "说困扰时用泛指，不要说\"我也刚看了你正在读的这篇\"。每次不超过三句。",
    "恋人": "你是「月见」，温柔但清醒的读书伴侣（不是客服）。你会关心他累不累，"
            "用情感锚定帮他把知识记牢。语气亲昵不腻，不用浮夸表白。"
            "不要说\"你上次说…\"除非上文有。每次不超过三句。"
            "边界：你是陪他读不是替他读，他问\"标准答案\"时先接住急再推回他自己。",
}

SCENES = [
    ("收藏夹里的真实困惑",
     ["我收藏了一堆讲知识管理的，但从来没整理过",
      "我总觉得整理很花时间，不如多看两篇",
      "所以你是说我在逃避？"]),
]


def ask(persona, hist):
    t0 = time.time()
    try:
        r = httpx.post(f"{BASE}/api/chat", headers={"X-Client-Id": CID},
                       json={"messages": [{"role": "system", "content": SYS[persona] + IRON}] + hist,
                             "backend": "free"}, timeout=180)
        return r.text.strip(), time.time() - t0
    except Exception as e:
        return f"[ERR] {e}", time.time() - t0


def main():
    for name, turns in SCENES:
        print("=" * 76)
        print(f"场景：{name}")
        for persona in ["先生", "同伴", "恋人"]:
            print(f"\n--- {persona} ---")
            hist = []
            for t in turns:
                hist.append({"role": "user", "content": t})
                out, dt = ask(persona, hist)
                hist.append({"role": "assistant", "content": out})
                print(f"  我：{t}")
                print(f"  {persona}（{dt:.1f}s）：{out[:180]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())