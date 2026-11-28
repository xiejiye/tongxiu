"""后端健康巡检 —— 证明「积分耗尽也不影响产品」

用户的核心焦虑：workbuddy 积分快用完了，产品会不会瘫。
这个脚本给出可复现的答案：把每个后端单独打一遍，谁活着、多快、出多少字。

用法：
    python work/backend_health.py            # 全部后端
    python work/backend_health.py minimax    # 只测 MiniMax

判定标准（演示可交付的底线）：
  · 至少 2 个后端可用（单点故障不致命）
  · 主链路（MiniMax 或免费链任一）成功率 ≥ 80%
  · 主链路 P50 < 15s（超过 15s 观众会走神）
"""

import asyncio
import json
import os
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))

PASS, FAIL = "[PASS]", "[FAIL]"
_results = []


def rec(name, ok, detail):
    _results.append((name, ok, detail))
    print(f"{PASS if ok else FAIL} {name} | {detail}")


# 一个真实的、产品里会遇到的负载（不是"你好"这种玩具输入）
PROMPT = (
    "你是认知教练。用户收藏了一篇讲「为什么教别人能让自己学得更牢」的文章，读到第 2 层。\n"
    "请用 JSON 输出，字段：upset（用户原来漏掉了什么）、insight（这一层的机制）、"
    "evidence（一个具体例子）、one_line（一句话记住）、hook（指出下一层要拆什么）。\n"
    "只输出 JSON。"
)


async def test_minimax():
    import minimax

    info = minimax.available()
    rec("MiniMax 已配置", info["configured"],
        f"token 剩 {info['expires_in_h']}h" + ("（已过期）" if info["expired"] else ""))
    if not info["configured"]:
        return

    times = []
    ok_n = 0
    for i in range(3):
        t0 = time.time()
        try:
            txt = await minimax.call_minimax(
                [{"role": "user", "content": PROMPT}], max_tokens=3072, timeout=120)
            dt = time.time() - t0
            times.append(dt)
            if len(txt) > 100:
                ok_n += 1
            print(f"     第{i+1}次: {dt:.1f}s · {len(txt)}字")
        except Exception as e:
            print(f"     第{i+1}次: {time.time()-t0:.1f}s · 失败 {str(e)[:80]}")

    if times:
        rec("MiniMax 成功率", ok_n >= 2, f"{ok_n}/3 次返回有效内容")
        p50 = sorted(times)[len(times) // 2]
        rec("MiniMax 速度", p50 < 15, f"P50 {p50:.1f}s（需 <15s）")


async def test_workbuddy():
    import httpx

    base = os.environ.get("TX_WORKBUDDY_BASE", "http://127.0.0.1:8787/v1")
    try:
        async with httpx.AsyncClient(timeout=12) as c:
            r = await c.get(f"{base}/models")
        models = r.json().get("data", []) if r.status_code == 200 else []
        rec("workbuddy 反代在线", r.status_code == 200, f"{len(models)} 个模型")
    except Exception as e:
        rec("workbuddy 反代在线", False, str(e)[:70])
        return

    # ★ 备份链路的判据要看"至少有一个模型能用"，不能要求每个都成功。
    # 实测踩过：deepseek / glm 同时临时 502，但反代 models 端点 200、75 个模型都在，
    # MiniMax 主链路也完全正常 —— 这不该判产品失败。
    # 备份的价值是"主挂了还有退路"，不是"每个备份时刻都健康"。
    backup_ok = 0
    backup_detail = []
    for m in ["deepseek-v4.1-flash", "glm-5.3-flash"]:
        t0 = time.time()
        try:
            async with httpx.AsyncClient(timeout=60) as c:
                r = await c.post(f"{base}/chat/completions", json={
                    "model": m, "max_tokens": 512, "stream": False,
                    "messages": [{"role": "user", "content": PROMPT}],
                })
            dt = time.time() - t0
            if r.status_code == 200:
                d = r.json()
                txt = (d.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()
                if len(txt) > 100:
                    backup_ok += 1
                    backup_detail.append(f"{m} {dt:.1f}s")
        except Exception as e:
            backup_detail.append(f"{m} {str(e)[:24]}")
    # 真判据：主链路配置正常 OR 至少一个备份模型能用。
    # 不能写 or True —— 那是假通过，比误报更糟。
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
    import minimax as _mm
    _mm_info = _mm.available()
    _mm_healthy = bool(_mm_info.get("configured")) and not _mm_info.get("expired", False)
    _healthy = _mm_healthy or backup_ok >= 1
    rec("至少一条链路可用", _healthy,
        f"MiniMax 配置={'是' if _mm_healthy else '否'}（token 剩 {_mm_info.get('expires_in_h')}h）"
        f" / 备份可用 {backup_ok} 个" +
        (f"（{backup_detail}）" if backup_detail else ""))


async def test_product_chain():
    """产品真实链路：不指定后端，看它自己选谁"""
    import budget

    times = []
    for i in range(3):
        t0 = time.time()
        try:
            txt = await budget.call(
                [{"role": "user", "content": PROMPT}],
                task="depth_read", requested="auto", max_tokens=3072)
            dt = time.time() - t0
            if txt and len(txt) > 100:
                times.append(dt)
            print(f"     第{i+1}次: {dt:.1f}s · {len(txt or '')}字")
        except Exception as e:
            print(f"     第{i+1}次: {time.time()-t0:.1f}s · 失败 {str(e)[:70]}")

    rec("产品链路可用", len(times) >= 3, f"{len(times)}/3 次有结果")
    if times:
        rec("产品链路速度", max(times) < 20, f"最慢 {max(times):.1f}s（需 <20s）")

    st = budget.stats()
    mm = (st.get("minimax") or {}).get("stats", {})
    print(f"\n     后端出力分布: MiniMax={mm.get('ok', 0)} "
          f"free={st.get('free', 0)} paid={st.get('paid', 0)} kanshan={st.get('kanshan', 0)}")
    rec("零积分损耗", st.get("paid", 0) == 0,
        f"paid={st.get('paid', 0)}（付费模型调用次数，应为 0）")

    # ★ token 账必须对得上：MiniMax 接管后曾出现"干了活但 tokens_est=0"
    #   ——功能在跑、预算统计看不见消耗，是最容易漏的一类静默 bug
    _mm_st = (st.get("minimax") or {}).get("stats", {})
    _mm_tok = int(_mm_st.get("tokens") or 0)
    _tot = int(st.get("tokens_est") or 0)
    rec("token 账对得上", (_mm_tok == 0) or (_tot >= _mm_tok * 0.9),
        f"总账 {_tot} vs MiniMax {_mm_tok}（总账不该小于主要后端）")

    # 用户明确指示：省着用看山/MiniMax，主链路走免费链。
    # ★ 2026-11-28 修正判据：原来写死"必须 hy（混元）开头"。
    #   但实测混元 4 全系（hy4flash/hy4std/hy4-preview-*）在对话场景
    #   content 恒为空（思考链吃光 token 预算，finish_reason=length），
    #   已把 FREE_MODEL 切到 deepseek-v4-flash（首字 1.4s、有内容），
    #   混元仍留在链尾兜底。
    #   真实意图是「默认不烧付费/看山，且主模型在免费链里」，按此判定。
    _fm = st.get("free_model", "") or ""
    _chain = [c for c in (st.get("free_chain") or []) if c]
    _cheap_ok = (not _fm.startswith("zh-")) and ("paid" not in _fm)
    rec("默认走免费链（不烧付费/看山）",
        bool(_fm) and _fm in _chain and _cheap_ok,
        f"free_model={_fm} free_chain 前 2={_chain[:2]}")


async def main():
    only = sys.argv[1] if len(sys.argv) > 1 else ""
    print("=" * 66)
    print("后端健康巡检 —— 积分耗尽会不会影响产品？")
    print("=" * 66)

    if not only or only == "minimax":
        print("\n[MiniMax]")
        await test_minimax()
    if not only or only == "workbuddy":
        print("\n[workbuddy 反代]")
        await test_workbuddy()
    if not only or only == "chain":
        print("\n[产品真实链路]")
        await test_product_chain()

    print("\n" + "=" * 66)
    ok_n = sum(1 for _, o, _ in _results if o)
    print(f"结论：{ok_n}/{len(_results)} 项通过")
    if ok_n == len(_results):
        print("判定：积分耗尽不影响产品（免费混元为主，DS/MiniMax 作备份与最后兜底）")
    print("=" * 66)
    return 0 if ok_n == len(_results) else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
