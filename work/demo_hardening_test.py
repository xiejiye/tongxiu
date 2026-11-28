# -*- coding: utf-8 -*-
"""Demo-ready hardening —— 评委现场最可能翻车的边界

来自 demo-ready-repo-hardening skill 的方法：
"目标不是加功能，而是确保台上没有尴尬、每个声明都能辩护"

检查：
1. 无硬编码本机绝对路径（换环境就崩）
2. 无假 100%/保证 类声明（评委一问就穿帮）
3. 极端输入不崩（空/超长/特殊字符）
"""
import os,sys,re,json,time,urllib.request,urllib.error
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CID=f"hard-{int(time.time())}"
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")

print("="*62); print("Demo-ready hardening"); print("="*62)

# 1. 硬编码本机路径
bad=[]
for fn in ["server/main.py","web/index.html","server/models.py","server/engine.py"]:
    p=os.path.join(ROOT,fn)
    if not os.path.exists(p): continue
    for i,l in enumerate(open(p,encoding="utf-8",errors="replace").read().splitlines(),1):
        if ('C:'+chr(92)+'Users'+chr(92)+'HP') in l or 'C:/Users/HP' in l: bad.append(f"{fn}:{i}")
chk("无硬编码本机路径", not bad, "干净" if not bad else str(bad[:3]))

# 2. 假承诺声明（排除代码注释和合法 CSS 100%）
fake=[]
for fn in ["server/main.py","web/index.html"]:
    p=os.path.join(ROOT,fn)
    for i,l in enumerate(open(p,encoding="utf-8",errors="replace").read().splitlines(),1):
        s=l.strip()
        if s.startswith(("#","//","*","<!--")): continue
        if re.search(r'保证.{0,6}(一等奖|拿奖|必过)|100%.{0,4}(一等奖|获奖)',s): fake.append(f"{fn}:{i}")
chk("无假获奖承诺", not fake, "干净" if not fake else str(fake[:3]))

# 3. 极端输入不崩
def post(b):
    try:
        r=urllib.request.urlopen(urllib.request.Request(BASE+"/api/judge/heavy",
          data=json.dumps(b).encode(),
          headers={"Content-Type":"application/json","X-Client-Id":CID}),timeout=180)
        return r.status
    except urllib.error.HTTPError as e: return e.code
    except Exception: return 0
for label,payload in [("空输入",{"answer":"","persona":"先生"}),
                      ("超长输入",{"answer":"认知 "*5000,"persona":"先生"}),
                      ("注入字符",{"answer":"<script>alert(1)</script>","persona":"先生"})]:
    code=post(payload)
    chk(f"{label}不崩", code==200, f"HTTP {code}")
print("="*62); ok=sum(res)
print(f"Demo hardening：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
