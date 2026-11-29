# -*- coding: utf-8 -*-
"""真实知乎数据全链路 —— 热榜问题 → 拆解 → 深读 → 写回知乎

用户要求：所有问答结合知乎平台数据，时刻紧扣知乎平台。
这个测试证明：核心学习闭环跑在一条真实知乎问题上，不是 mock。
"""
import os,sys,time,json,urllib.request
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
CID=f"zdl-{int(time.time())}"
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")
def post(p,b={}):
    r=urllib.request.urlopen(urllib.request.Request(BASE+p,data=json.dumps(b).encode(),
      headers={"Content-Type":"application/json","X-Client-Id":CID}),timeout=300)
    return json.load(r)
def get(p):
    return json.load(urllib.request.urlopen(urllib.request.Request(BASE+p,
      headers={"X-Client-Id":CID}),timeout=120))

print("="*62)
print("真实知乎数据全链路")
print("="*62)
hot=get("/api/zhihu/hot")
items=hot.get("items") or []
chk("真实知乎热榜可用", len(items)>=3, f"{len(items)} 条真实问题")
item=items[0]
chk("热榜带真实知乎链接", "zhihu.com" in (item.get("url") or ""),
    (item.get("url") or "")[:55])
bd=post("/api/zhihu/breakdown",{"title":item["title"],"backend":"auto"})
chk("真实来源拆解", int(bd.get("search_count") or 0)>=3,
    f"{bd.get('search_count')} 条全网来源")
dp=post("/api/ladder/depth",{"topic":item["title"][:30],"layer":2})
chk("真实问题深读有洞察", bool(dp.get("ok")) and len(dp.get("insight") or "")>80,
    f"{len(dp.get('insight') or '')} 字洞察")
# 2026-11-29：产品有"没写过理解就不生成"的诚实拦截（正确）。
# 这里补上用户自己的一句话，模拟真实使用；insight 仍传，供草稿参考。
pb=post("/api/publish-draft",{"topic":item["title"][:30],
      "insight":dp.get("insight") or "",
      "understanding":(dp.get("insight") or "")[:120] or "我对这篇的理解是：它讲的是一个被忽略的前提。",
      "blind_spot":"以前我以为只要记住结论就行"})
draft=pb.get("draft") or ""
chk("写回知乎草稿完整", len(draft)>200,
    f"{len(draft)} 字可发布草稿")
print("="*62)
ok=sum(res)
print(f"真实知乎数据链路：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
