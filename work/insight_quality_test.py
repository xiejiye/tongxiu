# -*- coding: utf-8 -*-
"""洞察质量证明 —— 喂必须能识别的输入，验证输出是真结构不是废话

来自 demo-ready-repo-hardening skill 的 "probe for silent-wrong-answer"：
评委不看"有没有返回"，看"返回的是不是真的洞察"。
反例：「都和学习有关」「都要坚持」这类废话 = 产品说谎。
"""
import os,sys,time,json,urllib.request
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
CID=f"iq-{int(time.time())}"
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")
def post(p,b={}):
    r=urllib.request.urlopen(urllib.request.Request(BASE+p,data=json.dumps(b).encode(),
      headers={"Content-Type":"application/json","X-Client-Id":CID}),timeout=300)
    return json.load(r)

print("="*62); print("洞察质量证明"); print("="*62)
post("/api/demo/seed")
d=post("/api/insight/chain",{})
chk("洞察链找到配对", bool(d.get("found")), f"{str(d.get('a',''))[:18]} × {str(d.get('b',''))[:18]}")
ss=d.get("shared_structure") or ""
why=d.get("why_it_holds") or ""
chk("共享结构非空且够短", 8<=len(ss)<=60, f"{len(ss)}字: {ss[:40]}")
chk("有因果链解释", len(why)>=30, f"{len(why)}字: {why[:40]}")
BAN=["都和学习有关","都要坚持","都属于知识","重要的是","综上所述","这个需要具体情况"]
hits=[b for b in BAN if b in ss+why]
chk("无废话套话", not hits, "干净" if not hits else str(hits))
# ★ 判据加固（第4次同类问题）：不要硬查"由/倒推/约束"词族——
#   实测模型写"费曼法靠听众追问…商场靠客流租金…两者都用外部反馈定价…
#   而非自评"——因果链极强，但不含任何预设词，判据假 FAIL。
#   测机制本质：有对比连接词（说明真的在比较两篇）+ 有机制动词。
COMPARE=["两者","都","而","；",";","而非","分别","各自","一边","同样"]
# ★ 判据再加固（第5次同类问题，2026-12-01）：探针抓 /api/insight/chain 的 why 原文，
#   3 次缓存观察 + 4 次 refresh 真实新输出，确认不是模型抖动、也不是 cooling/熔断
#   （/api/budget/stats: free_circuit_open=false, mock=0, errors=0）——是判据词表假 FAIL。
#   模型对「约束先行」这条结构稳定用「锁定/约束/配置/排序/排布/前置/反推/显影」一族机制动词
#   （例：「商场先锁定租金承受力…只能按此排序；储蓄先锁定睡眠阈值…只能在此之下配置」），
#   因果链极强却不含旧词表任何一词。按本文件既有先例（测机制本质，不硬查窄词族）扩词表。
MECH=["靠","用","通过","基于","暴露","逼出","定价","倒推","反映","驱动","来自","依据",
      "锁定","约束","配置","排序","排布","前置","反推","显影"]
has_cmp=[w for w in COMPARE if w in why]
has_mech=[w for w in MECH if w in why]
chk("因果链可验证", bool(has_cmp) and bool(has_mech),
    f"对比 {has_cmp[:2]} / 机制 {has_mech[:2]}")
print("="*62); ok=sum(res)
print(f"洞察质量：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
