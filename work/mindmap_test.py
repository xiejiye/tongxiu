"""思维导图：节点必须能一眼扫完

实测发现的真问题：
叶子节点是「选择想掌握的概念，试着把它讲出来」（17 字），
前端每行 9 字、两行 18 字上限 —— 虽然勉强放得下，
但再长一个字就被省略号截断，用户看到的是「…」。

导图不是文章，节点是"路标"——必须短到一眼扫完。
这个测试锁住节点长度，防止模型又写成长句。
"""
import os, sys, time, json, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"mm-{int(time.time())}"
P, F = "[PASS]", "[FAIL]"
res = []

def chk(n, ok, d):
    res.append(ok)
    print(f"{P if ok else F} {n} | {d}")

def post(p, b=None):
    d = json.dumps(b or {}).encode()
    r = urllib.request.Request(BASE + p, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=300))

post("/api/demo/seed")
t0 = time.time()
d = post("/api/mindmap", {"mode": "article"})
dt = time.time() - t0
mm = d.get("mindmap") or {}
children = mm.get("children") or []

chk("导图有分支", 3 <= len(children) <= 6, f"{len(children)} 个分支")

bad_names = [(c.get("name") or "") for c in children if len(c.get("name") or "") > 14]
chk("分支名能一眼扫完", not bad_names,
    f"最长 {max((len(c.get('name') or '') for c in children), default=0)} 字" +
    (f" 超长：{bad_names[0][:20]}" if bad_names else ""))

leaves = [leaf for c in children for leaf in (c.get("children") or [])]
bad_leaves = [x for x in leaves if len(str(x)) > 18]
chk("叶子节点不超前端两行", not bad_leaves,
    f"最长 {max((len(str(x)) for x in leaves), default=0)} 字（前端两行 18 字）" +
    (f" 超长：{bad_leaves[0][:20]}" if bad_leaves else ""))

chk("每个分支都有子节点", all((c.get("children") or []) for c in children),
    f"最少 {min((len(c.get('children') or []) for c in children), default=0)} 个子节点")

# 结构完整：根节点有值
chk("根节点有值", bool(mm.get("root")), str(mm.get("root") or "")[:30])

# 时效性
chk("生成速度可接受", dt < 25, f"{dt:.1f}s")

print("=" * 60)
print(f"根节点：{mm.get('root')}")
for c in children[:3]:
    print(f"  · {c.get('name')} → {(c.get('children') or [])[:2]}")
print("=" * 60)
ok = sum(res)
print(f"思维导图：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
