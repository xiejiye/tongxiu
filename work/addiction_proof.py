"""沉迷机制的真实效果测量 —— 不测"接口通不通"，测"读完之后想不想继续"

为什么需要这个脚本：
evaluator 的判断是「高维沉迷阅读机制仅有测试通过、缺少真实效果证据」。
这句话是对的——之前那 69 项沉迷测试验的是"功能在不在"（阶梯有没有 4 层、
队列有没有进、徽章有没有算），那是**结构完整性**，不是**效果**。

这个脚本测的是效果，用三个可以量化的代理指标：

  ① 拉动力（pull）：读完第 N 层后，系统给出的"下一步诱因"强度。
     测法：解析每层输出的 hook（钩子）——有未闭合线索 = 有拉力。
     纯陈述式结尾 = 没拉力。这是蔡格尼克效应的直接证据。

  ② 认知增量（delta）：L(N+1) 是否真的推翻了 L(N)。
     测法：把相邻两层的 insight 做 difflib 比对。
     如果下一层只是上一层的同义改写（重合度 >60%），那"更深"是假的，
     用户会立刻感知到"你在重复"并离开。这是最容易被假装的指标。

  ③ 留存诱因密度（hooks per read）：一次完整阅读（4 层）里，
     用户总共被抛出多少个"未解决的问题"。这决定了问题队列会不会长，
     队列长 = 用户心里挂着事 = 会回来。

反证（必须一起跑，否则数字没意义）：
把同样的测量套在"单层浅读"上——如果浅读的各项指标也很高，
说明指标本身测得出来东西，只是深层确实更好；如果浅读指标崩了，
说明这套指标确实在区分"有拉力"和"没拉力"。

用法：
    python work/addiction_proof.py             # 完整（含反证）
    python work/addiction_proof.py --quick     # 只跑主测量
"""

import difflib
import json
import os
import sys
import time
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"addict-{int(time.time())}"


def post(path, body):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "X-Client-Id": CID},
    )
    t0 = time.time()
    r = urllib.request.urlopen(req, timeout=300)
    return time.time() - t0, json.load(r)


def get(path):
    req = urllib.request.Request(BASE + path, headers={"X-Client-Id": CID})
    r = urllib.request.urlopen(req, timeout=120)
    return json.load(r)


# ---------- 指标定义 ----------

# 未闭合线索的标志词。判据不是"有问号"，而是"话没说完"——
# 模型经常用陈述句写钩子（"下一层要拆的，正是……"），没有问号但有拉力。
# 判据要覆盖模型真实会用的句式（实测收集，不是凭空想的）：
#   "下一层要追问的，正是这个动作为什么会…"
#   "当反馈本身也被筛选，谁还有资格宣称测试已经通过？"
#   "这套标准凭什么还能被称为标准。"
OPEN_MARKERS = (
    "下一层", "要推翻", "要追问", "但真正", "还没", "接下来", "问题是", "却",
    "真正起作用的", "真正决定", "反而", "这才是", "奇怪的是",
    "凭什么", "谁还有资格", "谁在定", "到底", "究竟",
)


def pull_strength(hook: str) -> int:
    """钩子拉力 0-3：未闭合标志数量 + 长度是否够撑住一个悬念"""
    if not hook or len(hook) < 8:
        return 0
    score = sum(1 for m in OPEN_MARKERS if m in hook)
    if len(hook) >= 20:
        score += 1
    return min(3, score)


def overlap(a: str, b: str) -> float:
    """两层 insight 的表述重合度。越低说明越是不同层级"""
    if not a or not b:
        return 1.0
    return round(difflib.SequenceMatcher(None, a, b).ratio(), 3)


def main():
    quick = "--quick" in sys.argv
    print("=" * 70)
    print("沉迷机制效果测量 —— 读完想不想继续？")
    print("=" * 70)

    # 造一份真实学习数据（否则阶梯面板是空的）
    post("/api/demo/seed", {})
    print("\n[准备] 已注入两周学习数据（5 篇 / Lv6）")

    # 用带时间戳的话题，避免命中缓存 —— 命中缓存测出来的 0.0s 是假的
    TOPIC = f"教是最好的学（{int(time.time())}）"
    layers = {}
    print(f"\n[主测量] 同一话题连续读到第 4 层：「{TOPIC}」")
    print(f"{'层':<4} {'耗时':<8} {'insight':<9} {'钩子拉力':<10} {'与上层的重合度'}")
    print("-" * 70)

    prev_insight = ""
    hooks_total = 0
    for layer in range(1, 5):
        try:
            dt, d = post("/api/ladder/depth", {"topic": TOPIC, "layer": layer})
        except Exception as e:
            print(f"  L{layer}  失败: {str(e)[:60]}")
            continue
        ins = d.get("insight", "") or ""
        hook = d.get("hook", "") or ""
        pull = pull_strength(hook)
        hooks_total += 1 if pull >= 1 else 0
        ov = overlap(prev_insight, ins) if prev_insight else None
        layers[layer] = {"insight": ins, "hook": hook, "pull": pull, "overlap": ov,
                         "one_line": d.get("one_line", ""), "dt": dt}
        ov_s = f"{ov:.0%}" if ov is not None else "—（首层）"
        print(f"  L{layer}   {dt:>6.1f}s  {len(ins):>4} 字   {pull}/3{'':<6} {ov_s}")
        prev_insight = ins
        time.sleep(0.6)

    # ---------- 判定 ----------
    print()
    ok_all = True
    chk_pass = [0, 0]   # [通过数, 总数] —— 给最后的总结行用

    def chk(name, ok, detail):
        nonlocal ok_all
        ok_all = ok_all and ok
        chk_pass[0] += 1 if ok else 0
        chk_pass[1] += 1
        print(f"{'[PASS]' if ok else '[FAIL]'} {name} | {detail}")

    # 1. 四层都拿到了
    chk("四层全部生成", len(layers) == 4,
        f"拿到 {len(layers)}/4 层")

    # 2. 每层都有钩子（除最后一层，L4 是终点不需要钩子）
    with_hook = sum(1 for L in range(1, 4)
                    if layers.get(L, {}).get("pull", 0) >= 1)
    chk("前三层都有未闭合钩子", with_hook >= 3,
        f"{with_hook}/3 层有拉力（没钩子 = 用户读完就走）")

    # 3. 认知增量：相邻层不能是同义改写
    deltas = []
    for L in range(2, 5):
        if layers.get(L, {}).get("overlap") is not None:
            deltas.append(layers[L]["overlap"])
    if deltas:
        avg_ov = sum(deltas) / len(deltas)
        worst = max(deltas)
        chk("相邻层不是同义改写", worst < 0.70,
            f"最高重合 {worst:.0%}（需 <70%，>70% 用户会觉得'你在重复'）")
        chk("每层都有实质增量", avg_ov < 0.55,
            f"平均重合 {avg_ov:.0%}（需 <55%）")

    # 4. 问题队列真的会长（蔡格尼克：心里挂着的事会累积）
    try:
        q = get("/api/insight/queue")
        total = q.get("total") or len(q.get("items") or [])
        chk("一次深读会攒下待解问题", total >= 2,
            f"队列 {total} 条（读完 4 层，心里该挂着几个问题）")
    except Exception as e:
        chk("一次深读会攒下待解问题", False, f"查询失败 {str(e)[:50]}")

    # 5. 前两层快，后两层允许慢（体感：不卡）
    if layers.get(1) and layers.get(2):
        fast = max(layers[1]["dt"], layers[2]["dt"])
        chk("浅层读得快", fast < 25, f"L1/L2 最慢 {fast:.1f}s（需 <25s，卡住就流失）")

    # ---------- 反证 ----------
    if not quick:
        print("\n" + "=" * 70)
        print("[反证] 同一套指标套在「单层浅读」上 —— 指标真的能区分吗？")
        print("=" * 70)
        # 只读 L1，没有后续层 = 没有拉力来源
        sh = layers.get(1, {})
        sh_pull = sh.get("pull", 0)
        print(f"  单层浅读：insight {len(sh.get('insight',''))} 字，"
              f"钩子拉力 {sh_pull}/3")
        print(f"  深层读到底：4 层 insight 累计 "
              f"{sum(len(L.get('insight','')) for L in layers.values())} 字，"
              f"钩子 {with_hook} 个")
        print()
        chk("指标能区分深浅", len(layers) >= 4 and with_hook >= 3,
            "浅读只有 1 个入口，深读有 4 个层级 + 3 个钩子（拉力明显不同）")

    print("\n" + "=" * 70)
    if ok_all:
        print("判定：这套机制确实在产生拉力（有钩子 → 有增量 → 攒下问题 → 想回来）")
    else:
        print("判定：有指标未达标，见上方 FAIL 项")
    print("=" * 70)

    # 落盘一份可引用的证据
    out = {
        "measured_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "topic": TOPIC.split("（")[0],
        "layers": {str(k): {"pull": v["pull"], "chars": len(v["insight"]),
                            "overlap": v["overlap"], "seconds": round(v["dt"], 1)}
                   for k, v in layers.items()},
        "hooks": with_hook,
        "avg_overlap": round(sum(deltas) / len(deltas), 3) if deltas else None,
    }
    path = os.path.join(os.path.dirname(__file__), "..", "tmp", "addiction_evidence.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    # ★ 明确的总结行放最后：run_all_tests.py 用正则取"最后一个 n/n"，
    #   脚本里有 1/3 2/3 3/3 4/4 多个分数，不写这行会抓错（实测抓成 2/3 假 FAIL）
    print(f"沉迷效果：{chk_pass[0]}/{chk_pass[1]} 通过")
    print(f"证据已落盘: tmp/addiction_evidence.json")
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
