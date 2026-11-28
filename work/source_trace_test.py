# -*- coding: utf-8 -*-
"""权威答主溯源 —— 每个人格的答案都能追到知乎原文

用户要求：「不管哪个人格给出的答案都要有权威答主的来源，
并且给予用户溯源的选项」

验证：
1. 三种人格的 judge/heavy 都带 source（作者/标题/链接/段落锚点）
2. 演示数据诚实标注，真实 OAuth 时自动替换
3. 前端渲染溯源按钮
"""
import os,sys,time,json,urllib.request
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
BASE=os.environ.get("TX_BASE","http://127.0.0.1:8000")
CID=f"src-{int(time.time())}"
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")
def post(p,b={}):
    r=urllib.request.urlopen(urllib.request.Request(BASE+p,data=json.dumps(b).encode(),
      headers={"Content-Type":"application/json","X-Client-Id":CID}),timeout=300)
    return json.load(r)

print("="*62); print("权威答主溯源"); print("="*62)
post("/api/demo/seed")
sources={}
for who in ["先生","同伴","恋人"]:
    d=post("/api/judge/heavy",{"persona":who,"answer":"讲给别人听能发现没懂的地方"})
    s=d.get("source") or {}
    sources[who]=s
    chk(f"{who}带答主来源", bool(s.get("available")) and bool(s.get("author")),
        (s.get("author") or "")[:28])
    chk(f"{who}带知乎溯源链接", "zhihu.com" in (s.get("trace_url") or ""),
        (s.get("trace_url") or "")[:52])
# 段落锚点
chk("溯源链接带段落锚点", all("#p-" in (s.get("trace_url") or "") for s in sources.values()),
    "点击直达引用段落")
chk("演示数据诚实标注", all(s.get("demo") is True for s in sources.values()),
    "标注演示 · OAuth 后替换真实答主")
# ★ 所有 AI 输出都要有来源（不只是 judge/heavy）
for name, body, key in [
    ("insight/chain", {}, "sources"),
    ("insight/gaps", {}, "source"),
    ("ladder/extensions", {"title":"费曼学习法","layer":2}, "source"),
]:
    d = post("/api/"+name, body)
    chk(f"{name}带来源", bool(d.get(key)),
        f"{key}={str(d.get(key))[:44]}")

# 前端按钮
# ★ 真实 OAuth 答主替换链路（stub，不依赖凭证）
sys.path.insert(0, os.path.join(os.path.dirname(__file__),"..","server"))
import source as _src
_real = [
  {"title":"费曼学习法","url":"https://zhuanlan.zhihu.com/p/12345",
   "author":"李永乐 · 科普话题优秀答主","author_url":"https://www.zhihu.com/people/liyongle"},
  {"title":"商场一楼为什么卖化妆品","url":"https://www.zhihu.com/question/67890",
   "author":"王的经济学笔记 · 商业话题答主","author_url":"https://www.zhihu.com/people/wang"},
]
_m = _src.from_favorites(_real)
_pair = _src.pair_sources(_m, "费曼学习法", "商场一楼为什么卖化妆品")
chk("真实答主自动替换", "李永乐" in _pair["a"]["author"] and "王的经济学" in _pair["b"]["author"],
    f"A:{_pair['a']['author'][:12]} / B:{_pair['b']['author'][:12]}")
chk("真实来源无演示标注", _pair["a"].get("demo") is False,
    "demo=False · 凭证到位即无缝切换")
# 洞察链两篇都要有可点的知乎 URL（标题带注解时模糊匹配也不能丢）
_chain_s = (post("/api/insight/chain", {}).get("sources") or {})
chk("洞察链两篇可溯源",
    bool((_chain_s.get("a") or {}).get("url")) and bool((_chain_s.get("b") or {}).get("url")),
    f"A:{(_chain_s.get('a') or {}).get('url','')[:34]} B:{(_chain_s.get('b') or {}).get('url','')[:34]}")

from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br=pw.chromium.launch(headless=True,
        executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    pg=br.new_page(viewport={"width":1440,"height":900})
    pg.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{CID}ui');")
    pg.goto(BASE+"/"); pg.wait_for_timeout(11000)
    pg.evaluate("""(()=>{const b=document.createElement('div');
      document.getElementById('msgs').appendChild(b);
      quoteInto(b,3,'测试引用',{available:true,author:'知乎答主 · 测试',demo:true,
        trace_url:'https://zhuanlan.zhihu.com/p/demo#p-3',
        author_url:'https://www.zhihu.com/people/test'});})()""")
    pg.wait_for_timeout(300)
    n=pg.locator(".sb-btn").count()
    chk("前端有溯源选项", n>=1, f"{n} 个按钮")
    labels=[pg.locator(".sb-btn").nth(i).inner_text() for i in range(n)]
    chk("可查看知乎原文", any("知乎原文" in x for x in labels), str(labels))
    # 答主证据抽屉：点开展示答主身份 + 完整引用 + 复制
    pg.evaluate("""(()=>{const b=document.createElement('div');
      document.getElementById('msgs').appendChild(b);
      quoteInto(b,3,'如果你不能向一个孩子解释清楚，说明你自己也没懂。',
        {available:true,author:'知乎答主 · 认知科学优秀回答者',demo:true,
         title:'费曼学习法',url:'https://zhuanlan.zhihu.com/p/demo-feynman',
         trace_url:'https://zhuanlan.zhihu.com/p/demo-feynman#p-3',
         author_url:'https://www.zhihu.com/people/demo',note:'演示'});})()""")
    pg.wait_for_timeout(300)
    pg.locator(".sb-expand").last.click(); pg.wait_for_timeout(300)
    opened=pg.locator(".source-drawer").last.evaluate("e=>e.classList.contains('show')")
    author=pg.locator(".sd-author").last.inner_text()
    chk("答主证据抽屉可展开", opened and "知乎答主" in author, f"展开={opened} {author[:20]}")
    # 复制引用在 clipboard API 不可用时仍要成功（HTTP 公网/手机场景）
    pg.evaluate("Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})")
    pg.locator(".sd-copy").last.click(); pg.wait_for_timeout(400)
    chk("复制引用有降级路径", "已复制" in pg.locator(".sd-copy").last.inner_text(),
        "clipboard 不可用时 execCommand 兜底")
    # ★ 真实用户路径：提交答案 → 轻档判卷失败 → 溯源条必须出现
    pg2=br.new_page(viewport={"width":1440,"height":900})
    cid2=f"{CID}-real"
    pg2.add_init_script(f"localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','{cid2}');")
    pg2.goto(BASE+"/"); pg2.wait_for_timeout(11000)
    pg2.evaluate(f"""fetch('/api/demo/seed',{{method:'POST',
      headers:{{'Content-Type':'application/json','X-Client-Id':'{cid2}'}},body:'{{}}'}})""")
    pg2.wait_for_timeout(1500); pg2.evaluate("restoreFromServer()"); pg2.wait_for_timeout(1500)
    pg2.evaluate("submitLight('随便说点什么')")
    pg2.wait_for_timeout(3500)
    chk("真实判卷路径带溯源", pg2.locator(".source-bar").count()>=1,
        f"提交答案后 {pg2.locator('.source-bar').count()} 条溯源")
    br.close()
print("="*62); ok=sum(res)
print(f"权威答主溯源：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
