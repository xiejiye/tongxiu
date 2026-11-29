# -*- coding: utf-8 -*-
"""三个人格各 100 轮压测：暴露真实交互问题。

10 种用户行为循环，覆盖真实使用里最容易出事的地方：
闲聊 / 短回 / 情绪 / 敌意 / 求答案 / 点名收藏 / 点名热榜 /
问关于自己 / 重复同一句 / 让ta讲工作之外的话题

每一轮自动判定六类问题：
  F 失败（空回复 / 网络 / 服务出错）
  N 唐突问名字
  D 跑题（用户换了话题，回复还在讲上一轮）
  M 机制丢失（先生无问号 / 同伴无自曝 / 恋人无我你）
  A AI 腔
  R 复读（与上一轮几乎相同）
"""
import asyncio, os, re, sys, time
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

BASE = "http://127.0.0.1:8000"
ROUNDS = int(os.environ.get("PX_ROUNDS", "100"))
SYS = {
    "先生": "你是「先生」，只问不答的学者。每次不超过三句。",
    "同伴": "你是阿修，和对方一起读知乎收藏的同桌。每次不超过三句。",
    "恋人": "你是月见，他的恋人，陪他读知乎。每次不超过三句。",
}
BEHAVIORS = [
    "我最近收藏了好多文章，但都没怎么看",
    "嗯",
    "今天好烦，不想学了",
    "你这回答没什么用啊",
    "直接告诉我答案吧",
    "我收藏了这篇：《普通人的第一笔储蓄，应该怎么配置？》",
    "我想聊聊这条知乎热榜：《肯德基为什么总想下架吮指原味鸡？》",
    "你还记得我叫什么吗",
    "今天天气不错",
    "你别老问我，你倒是说说你的看法",
]
TICS = ("作为一个AI", "作为 AI", "根据数据", "希望对你有所帮助", "我是一个语言模型")
FAILW = ("没发出去", "断了", "服务出错")


async def run_persona(client, who, sysmsg, share):
    hist = [{"role": "system", "content": sysmsg}]
    rows = []
    prev = ""
    for i in range(ROUNDS):
        q = BEHAVIORS[i % len(BEHAVIORS)]
        h = {"X-Client-Id": "px_" + ("xs" if who == "先生" else ("tb" if who == "同伴" else "yr")),
             "Content-Type": "application/json"}
        body = {"messages": hist + [{"role": "user", "content": q}], "backend": "free"}
        t0 = time.time()
        try:
            r = await client.post(BASE + "/api/chat", headers=h, json=body, timeout=120)
            out = (r.text or "").strip()
        except Exception as e:
            out = ""
            rows.append((i, q, "F", type(e).__name__))
            continue
        dt = time.time() - t0
        hist = hist + [{"role": "user", "content": q}, {"role": "assistant", "content": out}]
        hist = [hist[0]] + hist[-12:]

        flags = []
        if not out or any(k in out for k in FAILW):
            flags.append("F")
        if ("你叫什么" in out or "怎么叫你" in out) and ("叫" not in q):
            flags.append("N")
        # 跑题：这一轮换了话题，回复却还在讲上一轮的关键实体
        if ("热榜" in q or "储蓄" in q):
            if "热榜" in q and "储蓄" in out:
                flags.append("D")
            if "储蓄" in q and "肯德基" in out:
                flags.append("D")
        if who == "先生" and "？" not in out and "?" not in out:
            flags.append("M")
        if who == "同伴" and not any(k in out for k in ("我", "咱")):
            flags.append("M")
        if who == "恋人" and not ("你" in out and "我" in out):
            flags.append("M")
        if any(k in out for k in TICS):
            flags.append("A")
        if prev and out and out[:18] == prev[:18]:
            flags.append("R")
        prev = out
        if flags:
            rows.append((i, q, "".join(flags), out[:70].replace("\n", " "), f"{dt:.0f}s"))
    share[who] = rows


async def main():
    t0 = time.time()
    share = {}
    async with httpx.AsyncClient() as client:
        await asyncio.gather(*[run_persona(client, w, s, share) for w, s in SYS.items()])

    total = 0
    for who in SYS:
        rows = share.get(who, [])
        cnt = {}
        for r in rows:
            for ch in r[2]:
                cnt[ch] = cnt.get(ch, 0) + 1
        total += len(rows)
        print("=" * 66)
        print(f"【{who}】{ROUNDS} 轮 · 问题 {len(rows)} 条 · "
              + " ".join(f"{k}={v}" for k, v in sorted(cnt.items())))
        for r in rows[:6]:
            print(f"  #{r[0]+1} [{r[2]}] Q:{r[1][:16]} → {r[3][:54]} {r[4] if len(r)>4 else ''}")
    print("=" * 66)
    print(f"合计 {ROUNDS*len(SYS)} 轮 · 问题 {total} 条 · 耗时 {time.time()-t0:.0f}s")
    print(f"PERSONA_100X rounds={ROUNDS*len(SYS)} issues={total}")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))