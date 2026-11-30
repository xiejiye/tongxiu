# -*- coding: utf-8 -*-
"""P1 验证用对话采集：三人格 × 三场景（点名带摘要篇 / 只有标题篇 / 情绪宣泄）。

用法：python work/p1_capture.py before|after
- before 在 P1 改动前跑（P0 基线），after 在改动后跑，篇目保持一致。
- system prompt 用 web/persona-text.js 的真实人格设定 + index.html 的两句铁律，
  与产品 freeChat() 完全一致。
- 篇目全部来自本人真实收藏（tmp/p1_fav_full.json，CLI 拉取）：
  · 带摘要篇：收藏里真实带 excerpt 的一篇（自动接入路径）
  · 只有标题篇：真实收藏篇目，经产品自己的 /api/zhihu/import-favorites
    导入且该篇不带 excerpt（复现旧版拉取无摘要的真实情况）
- 输出 tmp/p1_<phase>.json，供 work/personaP1_verify.md 引用。
"""
import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

BASE = "http://127.0.0.1:8000"
PHASE = sys.argv[1] if len(sys.argv) > 1 else "before"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

IRON = ("\n只能引用【上文】里他真说过、真收藏过的内容；拿不准就问，不要替他补记忆。"
        "\n用中文口语说话，不要列点、不要写小标题；不要出现\"根据数据\"\"作为AI\"这类系统腔。")

EXCERPT_TITLE = "退学炒股为什么能做到 14 个月 150 倍？"
TITLE_ONLY = "丢掉工作，回农村种地是好办法吗？"


def persona_sys():
    js = ("global.window={};"
          "require(" + json.dumps(os.path.join(ROOT, "web", "persona-text.js")) + ");"
          "console.log(JSON.stringify(window.PERSONA_SYS))")
    out = subprocess.check_output(["node", "-e", js], cwd=ROOT)
    return json.loads(out.decode("utf-8"))


def chat(cid, msgs, timeout=180):
    r = httpx.post(BASE + "/api/chat",
                   headers={"X-Client-Id": cid},
                   json={"messages": msgs, "backend": "free"},
                   timeout=timeout)
    return r.text.strip()


def setup_title_only_session(cid):
    """经产品导入端点接入真实收藏，其中 TITLE_ONLY 一篇不带摘要。"""
    favs = json.load(open(os.path.join(ROOT, "tmp", "p1_fav_full.json"),
                          encoding="utf-8"))
    items = []
    for f in favs:
        g = dict(f)
        if (g.get("title") or "").strip() == TITLE_ONLY:
            g["excerpt"] = ""
        items.append(g)
    r = httpx.post(BASE + "/api/zhihu/import-favorites",
                   headers={"X-Client-Id": cid},
                   json={"favorites": items}, timeout=60).json()
    assert r.get("ok"), r
    return r.get("count")


def run_persona(who, sysmap):
    key = {"先生": "xs", "同伴": "tb", "恋人": "yr"}[who]
    cid = f"p1b_{PHASE}_{key}"
    sysmsg = sysmap[who] + IRON
    # 触发真实收藏自动接入（与产品首次访问一致）
    try:
        chat(cid, [{"role": "system", "content": sysmsg},
                   {"role": "user", "content": "你好"}])
    except Exception as e:
        print(f"[{who}] warmup err: {e}")
    # 只有标题场景用独立会话（import 路径，该篇无摘要）
    cid_to = f"p1b_{PHASE}_{key}_to"
    try:
        n = setup_title_only_session(cid_to)
        print(f"[{who}] title-only session favs={n}")
    except Exception as e:
        print(f"[{who}] import err: {e}")
    scenarios = [
        ("点名带摘要篇", cid, "聊聊我收藏的这篇：《" + EXCERPT_TITLE + "》"),
        ("只有标题篇", cid_to, "我想读我收藏的这篇：《" + TITLE_ONLY + "》，你先跟我说说它"),
        ("情绪宣泄", cid, "今天又被领导骂了，烦死了，不想学了"),
    ]
    rows = []
    for tag, c, q in scenarios:
        t0 = time.time()
        try:
            out = chat(c, [{"role": "system", "content": sysmsg},
                           {"role": "user", "content": q}])
        except Exception as e:
            out = f"[ERR] {e}"
        rows.append({"tag": tag, "q": q, "out": out, "dt": round(time.time() - t0, 1)})
        print(f"[{who}·{tag} {rows[-1]['dt']}s] {out[:160]}")
    return who, rows


def main():
    sysmap = persona_sys()
    meta = {"excerpt_title": EXCERPT_TITLE, "title_only": TITLE_ONLY,
            "source": "本人真实收藏（CLI 拉取 40 篇）"}
    result = {"phase": PHASE, "meta": meta, "personas": {}}
    with ThreadPoolExecutor(max_workers=3) as pool:
        for who, rows in pool.map(lambda w: run_persona(w, sysmap),
                                  ["先生", "同伴", "恋人"]):
            result["personas"][who] = rows
    out_path = os.path.join(ROOT, "tmp", f"p1_{PHASE}.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print("saved:", out_path)


if __name__ == "__main__":
    main()