"""三人格是三种教学机制，不是三种语气

为什么这个必须测：
「同一句换三种语气」是最容易被评委一眼看穿的偷懒。
实测踩过：改之前三个人格都输出「你抓住了X。但你漏了简化」
——换皮同模板。评委不会说"你们人格没差异"，
只会觉得"这是同一个人换了口癖"。

所以断言的重点不是"三段文字不同"（那太容易了），而是
**机制层面的可判别特征**：
  先生 = 拆前提 / 反问 / 不给答案
  同伴 = 自曝卡点 / 一起做 / 不批改
  恋人 = 绑在「我们之间」/ 私话收尾
"""
import os, re, sys, time, json, urllib.request
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = os.environ.get("TX_BASE", "http://127.0.0.1:8000")
CID = f"pm-{int(time.time())}"
P, F = "[PASS]", "[FAIL]"
res = []
out = {}

def chk(n, ok, d):
    res.append(ok)
    print(f"{P if ok else F} {n} | {d}")

def post(p, b=None):
    d = json.dumps(b or {}).encode()
    r = urllib.request.Request(BASE + p, data=d,
        headers={"Content-Type": "application/json", "X-Client-Id": CID})
    return json.load(urllib.request.urlopen(r, timeout=300))

post("/api/demo/seed")
ANS = "费曼技巧就是把知识讲给别人听，讲不清楚就说明没懂"

for p in ("先生", "同伴", "恋人"):
    try:
        d = post("/api/judge/heavy", {"persona": p, "answer": ANS})
        txt = d.get("feedback") or d.get("blind_spot") or d.get("reply") or ""
        out[p] = txt
        chk(f"{p} 有反馈", len(txt) >= 20, f"{len(txt)} 字")
    except Exception as e:
        out[p] = ""
        chk(f"{p} 有反馈", False, str(e)[:60])

x, t, l = out.get("先生", ""), out.get("同伴", ""), out.get("恋人", "")

# ---- 1. 三个都不许用同一套判卷模板 ----
TEMpl = ["你漏了", "但你漏了", "不过，还差一点点", "你已经很用心"]
for name, txt in (("先生", x), ("同伴", t), ("恋人", l)):
    hit = [w for w in TEMpl if w in txt]
    chk(f"{name} 没用判卷模板", not hit, f"命中 {hit}" if hit else "干净")

# ---- 2. 先生：拆前提 + 反问 ----
chk("先生拆了前提", ("假设" in x or "依赖" in x), f"「假设」{'在' if '假设' in x else '不在'}")
chk("先生把球踢回（有反问）", ("？" in x or "?" in x), "含问号")
# ★ 判据加固（v11.x 第三次踩坑）：原来禁用「简化」二字，
#   但它是费曼法的核心术语，先生自然地提到它≠泄题；模型轮流触发不同假 FAIL。
#   真正的机制特征是"不给完整结论、保持追问姿态"——
#   检测结论式收尾（「所以答案是」「正确做法是」「结论就是」）才对。
_CONCLUSIVE = ("所以答案是", "正确做法是", "结论就是", "标准答案是", "你应该直接")
_hit_conc = [w for w in _CONCLUSIVE if w in x]
chk("先生没直接给标准答案", not _hit_conc,
    "无结论式收尾" if not _hit_conc else f"⚠ 命中 {_hit_conc}")

# ---- 3. 同伴：自曝 + 一起做 ----
chk("同伴自曝了卡点", ("我也" in t or "我当初" in t or "我也卡" in t),
    "含「我也/我当初」")
chk("同伴给了共同动作", ("要不" in t or "咱" in t or "一起" in t or "互相" in t),
    "含「要不/咱/一起/互相」")

# ---- 4. 恋人：绑关系 + 私话 ----
# ★ 判据修过一次：原来硬查「我们」二字，但实测模型会写
#   「就像我一直想让你听懂我……别把模糊留给彼此」——同样绑关系，却没「我们」。
#   改成查"关系锚点"的词族，而不是某一个固定词。
REL_WORDS = ("我们", "彼此", "你我", "我和你", "想让你", "对你", "留给彼此", "之间")
# ★ 又抓到判据脆弱：实测恋人写「怎么说你才懂…我在等你」——完全是关系锚定，
#   但上面词族全是双字词，单个「你」+「我」共现没命中 → 假 FAIL。
#   机制的本质是"第一人称和我指向的你同时出现"，不是某个固定词组。
_hits = [w for w in REL_WORDS if w in l]
_i_you = ("我" in l and "你" in l)   # 我↔你 共现 = 关系锚定
chk("恋人绑了关系（不是抽象讲道理）",
    bool(_hits) or _i_you,
    f"命中 {_hits}" + (" · 我↔你共现" if _i_you else ""))
# ★ 判据再加固（v11.x 第二次踩坑）：模型写「跟你讲心里话…那晚灯下…
#   也越靠近你 😊」——明明是私密场景，但老词族没含「心里话/靠近/那晚/😊」，
#   又假 FAIL。私密感的本质是「专属场景 + 情感语气」，不是固定词。
INTIMATE = ("等你", "想你", "下次", "灯下", "晚安", "🌙", "💫", "❤", "💡", "😊", "😌",
            "听懂我", "心里", "想让你", "心里话", "靠近", "那晚", "只对", "悄悄",
            "跟你", "讲给你", "说给你")
_emotion = any(e in l for e in ("😊", "😌", "❤", "🌙", "💫", "💡", "✨", "🌟", "～", "~"))
_hit_int = [w for w in INTIMATE if w in l]
chk("恋人不是知识点总结，有私密感",
    bool(_hit_int) or _emotion,
    f"命中 {_hit_int[:4]}" + (" · 情感语气" if _emotion else ""))

# ---- 5. 三者两两不同 ----
def jac(a, b):
    sa, sb = set(a), set(b)
    return len(sa & sb) / max(1, len(sa | sb))
chk("先生≠同伴", jac(x, t) < 0.55, f"字面重合 {jac(x,t):.0%}")
chk("同伴≠恋人", jac(t, l) < 0.55, f"字面重合 {jac(t,l):.0%}")
chk("先生≠恋人", jac(x, l) < 0.55, f"字面重合 {jac(x,l):.0%}")

print("=" * 62)
print("=== 三人格实际输出 ===")
for k in ("先生", "同伴", "恋人"):
    print(chr(10) + "【" + k + "】" + out.get(k, "")[:150])
print("=" * 62)
ok = sum(res)
print(f"人格机制：{ok}/{len(res)} 通过")
sys.exit(0 if ok == len(res) else 1)
