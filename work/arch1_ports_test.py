# -*- coding: utf-8 -*-
"""架构 Sprint-1 地基真跑验证（scratch，验毕即删）"""
import ast
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
import ports  # noqa: E402
import adapters.data_source_adapter as dsa  # noqa: E402

res = []


def chk(name, ok, detail=""):
    res.append(ok)
    print(f"{'[PASS]' if ok else '[FAIL]'} {name} | {detail}")


# 1) 五能力 + 登记函数名可列出
d = ports.describe()
chk("五能力齐全", list(d) == ["favorites_read", "content_understand",
                             "persona_chat", "review_schedule", "write_back"],
    str(list(d)))

# 2) 非 main 登记项：registry.resolve 真解析到 callable
non_main = [(c, m, i) for c, e in d.items() for m, refs in e["methods"].items()
            for i, r in enumerate(refs) if not r.startswith("main:")]
bad = []
for c, m, i in non_main:
    try:
        f = ports.registry.resolve(c, m, i)
        assert callable(f)
    except Exception as ex:
        bad.append((c, m, i, str(ex)))
chk(f"非main登记项懒解析 {len(non_main)} 个", not bad, str(bad[:3]))

# 3) main 登记项：AST 核对函数名真实存在（不 import 装配层，零副作用）
src = open(os.path.join(os.path.dirname(__file__), "..", "server", "main.py"),
           encoding="utf-8").read()
tree = ast.parse(src)
defined = {n.name for n in ast.walk(tree)
           if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
main_refs = [r for e in d.values() for refs in e["methods"].values()
             for r in refs if r.startswith("main:")]
missing = [r for r in main_refs if r.split(":", 1)[1] not in defined]
chk(f"main登记项AST核对 {len(main_refs)} 个", not missing, str(missing))

# 4) Protocol 结构检查：适配器模块满足 FavoritesReadPort
chk("适配器满足FavoritesReadPort协议", isinstance(dsa, ports.FavoritesReadPort),
    "runtime_checkable isinstance")


async def smoke():
    # 5) mock 态
    r = await dsa.list_favorites("mock")
    chk("mock态统一结构", r["ok"] and r["source"] == "demo" and r["count"] == 5
        and all({"title", "url", "type", "excerpt", "days_ago", "read_pct"}
                <= set(x) for x in r["items"]), f"count={r['count']}")
    # 6) 幂等：重复调用结果一致
    r2 = await dsa.list_favorites("mock")
    chk("幂等（重复调用一致）", r == r2, "mock x2")
    # 7) mock 副本防误改
    r["items"][0]["title"] = "MUTATED"
    r3 = await dsa.list_favorites("mock")
    chk("副本隔离（下游改不动源）", r3["items"][0]["title"] != "MUTATED", "")
    # 8) 未知 source 诚实报错
    r4 = await dsa.list_favorites("nope")
    chk("未知source诚实失败", not r4["ok"] and "未知数据源" in r4["error"], "")
    # 9) oauth 未配置诚实失败（本环境无 OAuth 凭证）
    r5 = await dsa.list_favorites("oauth", oauth_token="dummy")
    chk("oauth未配置诚实失败", not r5["ok"] and bool(r5.get("error")),
        str(r5.get("error"))[:60])
    # 10) 会话态：create_mock_session → session_favorites 只读快照
    import zhihu_auth
    ms = zhihu_auth.create_mock_session()
    snap = dsa.session_favorites(ms["session_token"])
    chk("会话态只读快照", snap is not None and snap["mock"]
        and len(snap["favorites"]) == 5, "")
    chk("无会话返回None", dsa.session_favorites("no-such-sid") is None, "")
    # 11) auto 态（本 shell 无 secret → 探测后落 mock 或 cli，诚实即可）
    r6 = await dsa.list_favorites("auto")
    chk("auto态三态闭合", r6["ok"] and r6["source"] in
        ("cli_self_account", "oauth", "demo"), f"source={r6['source']}")
    # 12) cli 态直连（无 secret 时允许诚实失败；有 secret 应真拉）
    r7 = await dsa.list_favorites("cli", limit=5)
    if r7["ok"]:
        chk("cli态真拉", r7["count"] > 0 and r7["source"] == "cli_self_account",
            f"count={r7['count']}")
    else:
        chk("cli态诚实失败（无凭证环境）", bool(r7.get("error")),
            str(r7.get("error"))[:60])
    # 13) auth_status 只报配没配，不回传密钥
    st = dsa.auth_status()
    leak = any("secret" in str(v).lower() and len(str(v)) > 40
               for v in st.values())
    chk("auth_status不回传密钥", "auth_configured" in st and not leak,
        f"configured={st.get('auth_configured')}")


asyncio.run(smoke())
print(f"\nARCH1_CHECK {sum(res)}/{len(res)}")
sys.exit(0 if all(res) else 1)