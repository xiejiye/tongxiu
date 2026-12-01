# -*- coding: utf-8 -*-
"""知乎原生化 · 大事② UI 知乎化真跑验证（zhihu_native_plan §3）

验什么（全部 computed style / 真实像素，非揣测）：
  A 新访客默认知乎皮肤生效（--p1 知乎蓝 / 顶栏白底 / 主按钮深蓝白字）
  B 主按钮白字对比度达 WCAG AA
  C 关键文本对对比度可查证（正文/次级/弱文本/链接/语义色）
  D 六区域逐个迁移到位（顶栏/卡片/对话/侧栏/chips/overlay）
  E 触控高度不降（chip/徽标/人格 tab ≥36px）+ 390 无横向溢出
  F 老皮肤切回可用（皮肤选择 UI 不破，纸墨/夜航切回无白屏）
  G 识别度：brand-mark 仍是「修」，无知乎 logo/吉祥物；全程零 JS 错误

输出：tmp/zhihu_default_1440.png / tmp/zhihu_mobile_390.png /
      tmp/zhihu_paper_switchback.png + 三区域对比图（顶栏/卡片/对话）。
"""
import os
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
TMP = "tmp"
ROWS = []


def check(n, ok, d=""):
    ROWS.append((n, ok, d))
    print(f"[{'PASS' if ok else 'FAIL'}] {n} | {d}")


# 对比度（WCAG 相对亮度），与 visual_audit 同口径
LUM_JS = """
function lum(c){const m=c.match(/[0-9.]+/g);if(!m)return 0;
  const [r,g,b]=m.slice(0,3).map(x=>{const v=parseFloat(x)/255;
    return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});
  return 0.2126*r+0.7152*g+0.0722*b;}
function ratio(fg,bg){const a=lum(fg),b=lum(bg);
  return Math.round(((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05))*100)/100;}
"""


def main():
    os.makedirs(TMP, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        ctx = b.new_context(viewport={"width": 1440, "height": 950})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        cid = f"znui-{int(time.time())}"
        pg.add_init_script(
            f"localStorage.setItem('tx_guided','1');localStorage.setItem('tx_cid','{cid}');")
        pg.goto(BASE)
        pg.wait_for_timeout(9000)

        def var(name):
            return pg.evaluate(
                f"getComputedStyle(document.documentElement).getPropertyValue('{name}').trim()")

        def css(sel, prop):
            return pg.evaluate(
                f"(()=>{{const e=document.querySelector('{sel}');return e?getComputedStyle(e).{prop}:null}})()")

        def ratio(fg, bg):
            return pg.evaluate("(()=>{" + LUM_JS + f"return ratio('{fg}','{bg}');}})()")

        # ---------- A 默认主题生效 ----------
        check("A1 默认皮肤=知乎",
              pg.evaluate("document.documentElement.dataset.skin") == "知乎",
              pg.evaluate("document.documentElement.dataset.skin"))
        check("A2 主色=知乎蓝", var("--p1") == "#0084ff", var("--p1"))
        check("A3 深蓝=0066db", var("--p2") == "#0066db", var("--p2"))
        check("A4 页面底=f6f6f6", css("body", "backgroundColor") == "rgb(246, 246, 246)",
              str(css("body", "backgroundColor")))
        check("A5 顶栏白底", css(".header", "backgroundColor") == "rgb(255, 255, 255)",
              str(css(".header", "backgroundColor")))
        check("A6 链接色=175199", var("--link") == "#175199", var("--link"))
        check("A7 弱文本=647085(AA)", var("--faint") == "#647085", var("--faint"))
        bm = pg.evaluate("(()=>{const e=document.getElementById('brandMark');"
                         "return {t:e.textContent.trim(),bg:getComputedStyle(e).backgroundColor}})()")
        check("A8 识别度·修字仍在", bm["t"] == "修", bm["t"])
        check("A9 顶栏深藏青方角", bm["bg"] == "rgb(25, 34, 51)", bm["bg"])

        # ---------- B 主按钮 AA ----------
        sb = pg.evaluate("(()=>{const e=document.getElementById('send');"
                         "const c=getComputedStyle(e);return {bg:c.backgroundColor,fg:c.color}})()")
        check("B1 发送键深蓝底", sb["bg"] == "rgb(0, 102, 219)", sb["bg"])
        r = ratio(sb['fg'], sb['bg'])
        check("B2 主按钮白字≥4.5", r >= 4.5, f"{r}:1")
        ds = pg.evaluate("(()=>{const e=document.getElementById('dataSrc');"
                         "const c=getComputedStyle(e);return {bg:c.backgroundColor,fg:c.color}})()")
        r2 = ratio(ds['fg'], ds['bg'])
        check("B3 登录徽标白字≥4.5", r2 >= 4.5, f"{ds['bg']} {r2}:1")

        # ---------- C 对比度可查证 ----------
        bg = css("body", "backgroundColor")
        pairs = [("--text", "正文"), ("--dim", "次级"), ("--faint", "弱文本"),
                 ("--green", "成功"), ("--amber", "强调")]
        for v, n in pairs:
            # 用变量实际渲染色：造一个探针元素读 computed color
            fg = pg.evaluate(
                f"(()=>{{const e=document.createElement('span');e.style.color='var({v})';"
                f"document.body.appendChild(e);const c=getComputedStyle(e).color;e.remove();return c}})()")
            rr = ratio(fg, bg)
            check(f"C {n}对底≥4.5", rr >= 4.5, f"{v}={fg} {rr}:1")
        # 链接/白字对纯白卡底
        white = "rgb(255, 255, 255)"
        for v, n in [("--link", "链接"), ("--p2", "主按钮底")]:
            fg = pg.evaluate(
                f"(()=>{{const e=document.createElement('span');e.style.color='var({v})';"
                f"document.body.appendChild(e);const c=getComputedStyle(e).color;e.remove();return c}})()")
            rr = ratio(fg, white)
            check(f"C {n}对白≥4.5", rr >= 4.5, f"{v}={fg} {rr}:1")

        # ---------- D 六区域 ----------
        # 区域1 顶栏
        on = pg.evaluate("(()=>{const e=document.querySelector('.persona.on');const c=getComputedStyle(e);"
                         "return {color:c.color,bb:c.borderBottomColor}})()")
        check("D1 人格tab蓝下划线",
              on["color"] == "rgb(0, 132, 255)" and on["bb"] == "rgb(0, 132, 255)", str(on))
        check("D1 次按钮描边白底", css(".console-btn", "backgroundColor") == "rgb(255, 255, 255)",
              str(css(".console-btn", "backgroundColor")))
        # 区域2 卡片基型（造探针元素量皮肤 CSS，不依赖流程态）
        card = pg.evaluate("""(()=>{
          const c=document.createElement('div');c.className='favcard';
          c.innerHTML='<div class="fav-info"><div class="fav-title">标题</div></div>';
          document.body.appendChild(c);
          const cs=getComputedStyle(c);const t=getComputedStyle(c.querySelector('.fav-title'));
          const out={bg:cs.backgroundColor,br:cs.borderRadius,clamp:t.webkitLineClamp};
          c.remove();return out;})()""")
        check("D2 收藏卡白底6px", card["bg"] == "rgb(255, 255, 255)" and card["br"] == "6px", str(card))
        check("D2 标题两行截断", str(card["clamp"]) == "2", f"line-clamp={card['clamp']}")
        # 区域3 对话流
        pg.evaluate("userSay('知乎化验证用户消息')")
        pg.wait_for_timeout(300)
        bub = pg.evaluate("""(()=>{
          const ai=[...document.querySelectorAll('.msg.ai .bubble')].pop();
          const us=[...document.querySelectorAll('.msg.user .bubble')].pop();
          return {aiBg:ai?getComputedStyle(ai).backgroundImage:'',
                  usBg:us?getComputedStyle(us).backgroundColor:''};})()""")
        check("D3 助手气泡白底", "255, 255, 255" in bub["aiBg"], bub["aiBg"][:40])
        check("D3 用户消息浅蓝底", bub["usBg"] == "rgb(234, 243, 255)", bub["usBg"])
        # 区域4 侧栏
        check("D4 侧栏白底", css(".side", "backgroundColor") == "rgb(255, 255, 255)",
              str(css(".side", "backgroundColor")))
        at = pg.evaluate("(()=>{const e=document.querySelector('.asset-tab.on');"
                         "return e?getComputedStyle(e).borderBottomColor:null})()")
        check("D4 资产tab蓝下划线", at == "rgb(0, 132, 255)", str(at))
        # 区域5 chips
        check("D5 chip白底", css(".ct-chip", "backgroundColor") == "rgb(255, 255, 255)",
              str(css(".ct-chip", "backgroundColor")))
        check("D5 输入框白底", css(".input-box", "backgroundColor") == "rgb(255, 255, 255)",
              str(css(".input-box", "backgroundColor")))
        # 区域6 overlay（登录弹窗白底卡片）
        pg.evaluate("openLoginOverlay()")
        pg.wait_for_timeout(1200)
        ov = pg.evaluate("(()=>{const e=document.querySelector('#loginOverlay .imp-card');"
                         "return e?getComputedStyle(e).backgroundColor:null})()")
        check("D6 登录overlay白底", ov == "rgb(255, 255, 255)", str(ov))
        pg.evaluate("(()=>{const o=document.getElementById('loginOverlay');if(o)o.classList.remove('show')})()")
        pg.wait_for_timeout(300)

        # ---------- E 触控不降 ----------
        for sel, n in [(".ct-chip", "chip"), ("#dataSrc", "徽标"), (".persona", "人格tab")]:
            h = pg.evaluate(f"(()=>{{const e=document.querySelector('{sel}');return e?e.offsetHeight:0}})()")
            check(f"E {n}≥36px", h >= 36, f"{h}px")
        pg.screenshot(path=f"{TMP}/zhihu_default_1440.png")
        # 三区域对比图
        for sel, nm in [(".header", "header"), (".side", "side")]:
            try:
                pg.locator(sel).first.screenshot(path=f"{TMP}/zhihu_region_{nm}.png")
            except Exception:
                pass
        # 移动端
        pg.set_viewport_size({"width": 390, "height": 844})
        pg.wait_for_timeout(1200)
        ovf = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check("E 390无横向溢出", ovf <= 2, f"溢出{ovf}px")
        small = pg.evaluate("""(()=>{
          return [...document.querySelectorAll('button,.chip,.mm-btn')]
            .filter(e=>e.offsetHeight>0 && e.offsetHeight<36)
            .filter(e=>!(e.tagName!=='BUTTON' && !e.onclick)).length;})()""")
        check("E 390触控小件≤2", small <= 2, f"{small}个<36px")
        pg.screenshot(path=f"{TMP}/zhihu_mobile_390.png")
        pg.set_viewport_size({"width": 1440, "height": 950})
        pg.wait_for_timeout(600)

        # ---------- F 老皮肤切回 ----------
        pg.evaluate("toggleSkinPop()")
        pg.wait_for_timeout(400)
        items = pg.evaluate("[...document.querySelectorAll('#skinPop .skin-nm')].map(e=>e.textContent)")
        check("F1 皮肤UI含知乎", "知乎" in items, str(items))
        check("F1 皮肤UI含八套老皮肤",
              all(k in items for k in ["纸墨", "晨雾", "书斋", "夜航", "糖纸", "极光", "机甲", "熔岩", "鎏金"]),
              str(items))
        pg.evaluate("toggleSkinPop()")
        pg.wait_for_timeout(200)
        pg.evaluate("setSkin('纸墨')")
        pg.wait_for_timeout(500)
        check("F2 切回纸墨生效", var("--bg") == "#f4f0e6" and var("--p1") != "#0084ff",
              f"bg={var('--bg')} p1={var('--p1')}")
        pg.screenshot(path=f"{TMP}/zhihu_paper_switchback.png")
        # 解锁夜航再切（验证深色皮肤无白屏）
        pg.evaluate("skinUnlocked['夜航']=true; setSkin('夜航')")
        pg.wait_for_timeout(500)
        check("F3 切夜航深色生效", var("--bg") == "#06110e", var("--bg"))
        pg.evaluate("setSkin('知乎')")
        pg.wait_for_timeout(500)
        check("F4 切回知乎生效", var("--p1") == "#0084ff", var("--p1"))

        # ---------- G 零 JS 错误 ----------
        check("G 全程零JS错误", len(errs) == 0, f"{len(errs)}个 {errs[:2]}")
        b.close()

    print("=" * 64)
    ok = sum(1 for _, o, _ in ROWS if o)
    print(f"UI 知乎化验证：{ok}/{len(ROWS)} 通过")
    for n, o, d in ROWS:
        if not o:
            print(f"  失败: {n} — {d}")
    return 0 if ok == len(ROWS) else 1


if __name__ == "__main__":
    sys.exit(main())