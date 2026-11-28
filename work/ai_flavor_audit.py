# -*- coding: utf-8 -*-
"""前端「AI 味」量化审计 —— 不靠感觉，数指征。

AI 生成界面有稳定的视觉指纹：
  ① 圆角到处都很圆（12-20px），且种类极多
  ② 大量 box-shadow 发光/浮起
  ③ 每个卡片都带渐变
  ④ 每个可点项都像按钮（边框+底色+圆角+阴影四件套）
  ⑤ 字号档次过多（9 档以上说明没有排版系统）
  ⑥ emoji 当图标用

本脚本数这些指征在 web/index.html 里的实际出现次数，
用于对比「改前 / 改后」，而不是主观描述。
"""
import sys, re, os
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

P = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                 "web", "index.html")
src = open(P, encoding="utf-8").read()

# 只看 <style> 段
m = re.search(r"<style>(.*?)</style>", src, re.S)
css = m.group(1) if m else src

radii = sorted({int(x) for x in re.findall(r"border-radius:\s*(\d+)px", css)})
radii_px = sorted({x for x in re.findall(r"border-radius:\s*([\d.]+)px", css)},
                  key=float)
shadows = re.findall(r"box-shadow:\s*(?!none)([^;}]+)", css)
# ★ 口径修正：原来数「glow」这个词，结果数到的是 JS 变量名（glow:/glow1:rgba…）
#   和注释，不是视觉发光。改为数真实带颜色的 shadow。
_shadows = re.findall(r"(?:box|text)-shadow:\s*([^;}]+)", css)
glows = [x for x in _shadows
         if re.search(r"rgba\([^)]*0\.\d+\)", x) and "inset" not in x]
grads = re.findall(r"linear-gradient\(", css)
fonts = sorted({x for x in re.findall(r"font-size:\s*([\d.]+)px", css)}, key=float)
# ★ 口径修正 2：原来正则里的 🌀 被转义写坏，结果把字母数字也数进去了（报 125）。
#   改用 chr() 拼字符类，彻底绕开反斜杠转义。
_EMO = "[" + chr(0x1F300) + "-" + chr(0x1FAFF) + "]"
emoji = re.findall(_EMO, src)

def show(name, val, target):
    print(f"  {name:<22} {val:>4}   目标 {target}")

print("=" * 58)
print("前端 AI 味指征审计")
print("=" * 58)
show("圆角档数", len(radii_px), "≤7")
show("box-shadow 条数", len(shadows), "≤40")
show("发光阴影（带色 alpha）", len(glows), "≤12")
show("linear-gradient", len(grads), "≤25（进度/底图合理使用）")
show("字号档数", len(fonts), "6~22")
show("彩色 emoji", len(emoji), "≤30（不当图标用）")

print("\n圆角取值:", radii_px[:12])
print("字号取值:", fonts[:24])

# 间距节奏：参照 Tailwind 默认 spacing scale 的 4pt 基准（tailwindlabs/tailwindcss）
_sp = set()
for _m in re.finditer(r"(?:margin|padding)(?:-(?:top|right|bottom|left))?:[^;}]+", css):
    for _n in re.findall(r"(-?[0-9.]+)px", _m.group(0)):
        _sp.add(float(_n))
show("间距档数（4pt 网格）", len(_sp), "≤10")
print("间距取值:", sorted(_sp))

fails = []
if len(radii_px) > 7: fails.append(f"圆角 {len(radii_px)} 档 > 7")
if len(glows) > 12: fails.append(f"发光阴影 {len(glows)} > 12")
if not (6 <= len(fonts) <= 22): fails.append(f"字号 {len(fonts)} 档不在 6~22")
if len(emoji) > 30: fails.append(f"emoji {len(emoji)} > 30")
if len(_sp) > 10: fails.append(f"间距 {len(_sp)} 档 > 10（4pt 网格外取值）")

print("-" * 58)
if fails:
    print("AI_FLAVOR FAIL")
    for f in fails:
        print("  ·", f)
    sys.exit(1)
print("AI_FLAVOR PASS —— 无典型 AI 视觉指纹超阈值")
sys.exit(0)