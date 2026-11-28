# -*- coding: utf-8 -*-
"""五层验收：一条命令看到全貌。

不需要记 53 个套件名。按「评委能感知到的层次」跑四层：

  L1 接口层 —— API 返回数据正确（拿全量回归里的核心几套）
  L2 活性层 —— 14 个入口点了都有反应（死按钮扫描）
  L3 结果层 —— 8 个入口点完内容必须对（等级/节点/屏数/排序）
  L4 差异层 —— 两个收藏夹不同的用户，界面必须不同

每层独立判定；任一层红即整体红。
"""
import sys, os, re, subprocess, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

LAYERS = [
    ("L1 接口层", [
        ("后端健康", "backend_health.py", r"(\d+)/(\d+)"),
        ("收藏夹导入", "import_favorites_test.py", r"(\d+)/(\d+)"),
        ("真实知乎链路", "zhihu_data_loop_test.py", r"(\d+)/(\d+)"),
    ]),
    ("L2 活性层", [
        ("死按钮扫描", "dead_button_scan.py", r"DEAD_BUTTON_RESULT (\d+)/(\d+)"),
    ]),
    ("L3 结果层", [
        ("入口结果正确性", "entry_result_test.py", r"(\d+)/(\d+) 通过"),
    ]),
    ("L4 差异层", [
        ("界面差异化", "ui_per_user_test.py", r"(\d+)/(\d+) 通过"),
        ("并发隔离", "concurrent_isolation_test.py", r"CONCURRENT_RESULT (\d+)/(\d+) leak=0"),
    ]),
    ("L5 审美层", [
        # 数 AI 味的视觉指纹：圆角档数/字号档数/发光阴影/emoji
        ("AI 味审计", "ai_flavor_audit.py", r"AI_FLAVOR (?:PASS|FAIL)"),
    ]),
]


def run_one(script, pat):
    path = os.path.join(HERE, script)
    if not os.path.exists(path):
        return 0, 0, "脚本不存在"
    t0 = time.time()
    try:
        rr = subprocess.run([sys.executable, "-u", path], cwd=ROOT,
                            capture_output=True, text=True, encoding="utf-8",
                            errors="replace", timeout=900)
        out = (rr.stdout or "") + (rr.stderr or "")
        m = None
        for x in re.finditer(pat, out):
            m = x
        if not m:
            tail = out.strip().split(chr(10))[-1:] or [""]
            return 0, 0, f"无匹配 · {tail[0][:50]}"
        # 形如 "AI_FLAVOR PASS" 的布尔型套件：没有分数，PASS 记 1/1
        if m.re.groups == 0:
            okk = "PASS" in m.group(0)
            return (1 if okk else 0), 1, f"{time.time()-t0:.0f}s"
        return int(m.group(1)), int(m.group(2)), f"{time.time()-t0:.0f}s"
    except subprocess.TimeoutExpired:
        return 0, 0, "超时"
    except Exception as e:
        return 0, 0, type(e).__name__


def main():
    print("=" * 66)
    print("五层验收（评委可感知的层次）")
    print("=" * 66)
    all_ok = True
    total_p = total_a = 0
    for layer, items in LAYERS:
        print(f"\n{layer}")
        layer_ok = True
        for name, script, pat in items:
            p_, a_, cost = run_one(script, pat)
            ok = (p_ == a_ and a_ > 0)
            layer_ok = layer_ok and ok
            total_p += p_
            total_a += a_
            print(f"  {'✓' if ok else '✗'} {name:<12} {p_:>3}/{a_:<3} {cost}")
        print(f"  → {layer} {'通过' if layer_ok else '未通过'}")
        all_ok = all_ok and layer_ok

    print("\n" + "=" * 66)
    print(f"合计 {total_p}/{total_a}")
    print(f"结论：{'五层全部通过' if all_ok else '有层未通过（见上）'}")
    print(f"LAYERS_RESULT {'PASS' if all_ok else 'FAIL'} {total_p}/{total_a}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())