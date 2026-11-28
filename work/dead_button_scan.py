# -*- coding: utf-8 -*-
"""全站「死按钮」扫描：逐个点，看有没有点了完全没反应的。

判定「有反应」：点击后 1.2s 内出现以下任一变化
  · 弹出任意 overlay（.show）
  · 新增消息（.msg 数变多）
  · 页面可见文本变化（长度或内容变了）
既不报错也没变化 = 死按钮（最容易骗过接口测试的一类问题）。

跳过：会清空状态的（重来一遍 / 退出登录）、需要外部条件的（OAuth）。
"""
import sys, time
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"

# 候选按钮：id → 期望点完后有意义
CANDIDATES = [
    ("btnConsole", "演示控制台"),
    ("btnRoute", "3 分钟路线"),
    ("btnTour", "演示导览"),
    ("btnImmersion", "沉浸式回顾"),
    ("btnStarMap", "认知星图"),
    ("btnArch", "收藏夹考古"),
    ("btnCard", "认知名片"),
    ("btnGifts", "升级礼物"),
    ("ctHot", "热榜引用"),
    ("ctFav", "收藏引用"),
    ("fsStar", "首屏星图"),
    ("fsFav", "首屏收藏"),
    ("voiceToggle", "语音开关"),
    ("sysDot", "系统状态"),
]
SKIP = {"restartDemo", "btnRestart"}


def snapshot(pg):
    return pg.evaluate("""(()=>{
      const ovs=[...document.querySelectorAll('.overlay.show,.console-layer.show,.arch-overlay.show,.route-layer.show,.imp-overlay.show,.tl-overlay.show,.sm-root.show,.imp-overlay.show')].length;
      return {
        ov: ovs,
        msgs: document.querySelectorAll('.msgs .msg').length,
        txtLen: (document.body.innerText||'').length,
        txt: (document.body.innerText||'').slice(0,200)
      };
    })()""")


def main():
    dead, ok = [], []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True,
                              executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:120]))
        pg.add_init_script(
            "localStorage.setItem('tx_guided','1'); localStorage.setItem('tx_cid','c_t7lb4jti9hrk');")
        pg.goto(BASE + "/")
        pg.wait_for_timeout(9000)

        for bid, label in CANDIDATES:
            if bid in SKIP:
                continue
            exists = pg.evaluate(f"!!document.getElementById('{bid}')")
            if not exists:
                dead.append((bid, label, "元素不存在"))
                print(f"[NO-EL] {label}(#{bid})")
                continue
            before = snapshot(pg)
            nerr0 = len(errs)
            try:
                pg.evaluate(f"document.getElementById('{bid}').click()")
            except Exception as e:
                dead.append((bid, label, f"点击异常 {type(e).__name__}"))
                print(f"[ERR  ] {label} 点击异常")
                continue
            pg.wait_for_timeout(1500)
            after = snapshot(pg)
            changed = (after["ov"] != before["ov"]
                       or after["msgs"] != before["msgs"]
                       or after["txtLen"] != before["txtLen"]
                       or after["txt"] != before["txt"])
            newerr = len(errs) > nerr0
            if changed and not newerr:
                ok.append((bid, label))
                print(f"[OK   ] {label} 有反应")
            else:
                why = "点了没反应" if not changed else "点了报错"
                dead.append((bid, label, why))
                print(f"[DEAD ] {label} → {why}")
                if newerr:
                    print(f"        {errs[-1]}")
            # 复位：关掉所有浮层
            pg.evaluate("""(()=>{
              document.querySelectorAll('.overlay.show,.console-layer.show,.arch-overlay.show,.route-layer.show,.imp-overlay.show,.tl-overlay.show,.sm-root.show,.imp-overlay.show').forEach(e=>e.classList.remove('show'));
            })()""")
            pg.wait_for_timeout(400)

        ctx.close(); b.close()

    print("\n" + "=" * 62)
    print(f"死按钮扫描：{len(ok)} 个有反应 / {len(dead)} 个异常（共 {len(ok)+len(dead)}）")
    print(f"DEAD_BUTTON_RESULT {len(ok)}/{len(ok)+len(dead)}")
    for bid, label, why in dead:
        print(f"  异常: {label}(#{bid}) — {why}")
    return 0 if not dead else 1

if __name__ == "__main__":
    sys.exit(main())
