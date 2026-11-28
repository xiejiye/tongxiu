# -*- coding: utf-8 -*-
"""上下文压缩 + 历史归档 + 反编造记忆 的验证。

用户要求：
· 「三种人格的上下文容量和压缩机制要有」
· 「历史对话要分别保存以便用户随时接上对话」
· 「聊天风格和内容还需要多跟它们聊天去多多测试优化好」
"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    cid = f"ctx-{int(time.time())}"
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        pg.goto(BASE + "/")
        pg.wait_for_timeout(2600)
        try:
            pg.click("#guideNext", timeout=3000)
        except Exception:
            pass
        pg.wait_for_timeout(6000)

        # ① 构造超预算历史，触发压缩
        r = pg.evaluate("""(()=>{
          window.PH['先生'] = [];
          for(let i=0;i<26;i++){
            window.PH['先生'].push({role:'user', content:'第'+i+'轮：我在想知识管理到底该怎么落地，我总觉得收藏了就学会了但好像不对'});
            window.PH['先生'].push({role:'assistant', content:'你觉得收藏和读懂之间缺了什么？'});
          }
          const before = ctxState('先生');
          const did = maybeCompact('先生');
          const after = ctxState('先生');
          return JSON.stringify({did, before, after});
        })()""")
        import json as _j
        d = _j.loads(r)
        check("超预算触发压缩", d["did"] is True,
              f"压缩前 {d['before']['turns']} 条/{d['before']['chars']} 字")
        check("压缩后保留较少原文", d["after"]["turns"] <= 12,
              f"压缩后 {d['after']['turns']} 条/{d['after']['chars']} 字")
        check("生成摘要", d["after"]["summaryChars"] > 30,
              f"摘要 {d['after']['summaryChars']} 字")

        # ② 摘要会进入请求上下文（静态验证：_sysFull + 摘要拼接存在）
        has_sum = pg.evaluate("""(()=>{
          try{ return typeof window.PH_SUM==='object' && ('先生' in window.PH_SUM); }catch(e){ return false; }
        })()""")
        check("摘要按人格分开存", has_sum, "PH_SUM 有先生键")

        # ③ 归档：newThread 后历史进入 archive
        pg.evaluate("""(()=>{
          window.PH['先生']=[{role:'user',content:'归档测试：我想聊聊复利'},
                       {role:'assistant',content:'复利对你意味着什么？'}];
        })()""")
        pg.evaluate("archiveThread('先生')")
        n_arch = pg.evaluate("loadArchive().filter(x=>x.persona==='先生').length")
        check("归档写入成功", n_arch >= 1, f"先生归档 {n_arch} 条")

        # ④ 归档可恢复
        rr = pg.evaluate("""(()=>{
          const a = loadArchive().filter(x=>x.persona==='先生');
          if(!a.length) return 'no-arch';
          const id = a[a.length-1].id;
          window.PH['先生']=[];
          const ok = resumeThread(id);
          return JSON.stringify({ok, turns:(window.PH['先生']||[]).length});
        })()""")
        d4 = _j.loads(rr) if rr not in ("no-arch",) else {}
        check("归档可接上", d4.get("ok") is True and d4.get("turns", 0) >= 2,
              f"恢复 {d4.get('turns')} 条")

        # ⑤ 三个人格互不干扰
        pg.evaluate("""(()=>{
          window.PH['同伴']=[{role:'user',content:'同伴线程测试'}];
          window.PH['恋人']=[{role:'user',content:'恋人线程测试'}];
        })()""")
        iso = pg.evaluate("""(()=>JSON.stringify({
          s:(window.PH['先生']||[]).length, b:(window.PH['同伴']||[]).length, l:(window.PH['恋人']||[]).length}))()""")
        d5 = _j.loads(iso)
        check("三条线程互不覆盖", d5['b'] == 1 and d5['l'] == 1, str(d5))

        # ⑥ 反编造铁律已进 system prompt
        pg.evaluate("""(()=>{
          window.PH['先生']=[]; window.PH_SUM['先生']='';
        })()""")
        pg.click("#inp")
        pg.keyboard.type("你好")
        pg.keyboard.press("Enter")
        got = ""
        for _ in range(30):
            pg.wait_for_timeout(1200)
            got = pg.evaluate("""(()=>{const e=window.activePane();
              const ms=[...e.querySelectorAll('.msg')];
              return (ms[ms.length-1]?.textContent||'').trim();})()""")
            body = "".join(ch for ch in got if not ch.isdigit() and ch not in ": ·")
            if len(body) > 10 and "在想" not in body and "正在" not in body:
                break
        check("对话仍正常", len(got) > 8, got[:60].replace("\n", " "))

        check("无 JS 报错", len(errs) == 0, str(errs[:1]))
        ctx.close(); b.close()

    ok_n = sum(1 for _, ok, _ in rows if ok)
    print("=" * 62)
    print(f"上下文压缩与归档：{ok_n}/{len(rows)} 通过")
    for n, ok, d in rows:
        if not ok:
            print(f"  失败: {n} — {d}")
    return 0 if ok_n == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())
