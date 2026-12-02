# -*- coding: utf-8 -*-
"""洞察链 + 问题队列 —— 沉迷机制的深层引擎

## 为什么需要这两样

v5.0 的认知阶梯解决了「单篇文章的深度」，
但真正的成瘾结构是**跨文章的未闭合回路**：

  读完 A，你以为懂了 → 读到 B，发现 A 和 B 是同一件事 → 
  「原来我一直只看到了表面」→ 这个震动会驱使你继续找 C

这是抖音永远做不到的：它每一刷都是独立的一次性刺激，
没有累积，没有结构，所以只能靠不断加大剂量。
而认知的「同一件事」一旦被看见，**你无法假装没看见**。

## 两个机制

### 1. 洞察链（Insight Chain）
系统在用户学过的文章之间，主动发现「其实是同一个底层原理」。
用户自己没意识到，系统替他看见——这是最强的 Aha 时刻。

关键：必须是**真实的结构共性**，不能是「都跟学习有关」这种废话。
判据：能说出「如果抽掉表层，它们的骨架是同一条」。

### 2. 问题队列（Open Loops）
每一层深度解读都会留下一个「他答不上来的问题」。
这些问题被收集起来，形成「你有 N 个还没想通的问题」。

Zeigarnik 效应在小尺度上是「一个钩子」，
在时间尺度上是「一堆积压的未完成」——后者驱动力强得多。
"""
import json
import re
from typing import Dict, List


# ============ 洞察链 ============

def _norm_title(s: str) -> str:
    """标题归一化：去空白/书名号/标点后比对——「费曼学习法」和《费曼学习法》算同一题"""
    return re.sub(r'[\s《》「」『』"\'·。・,，.!?？!：:；;()（）\[\]—\-_/\\]', '',
                  str(s or "")).lower()


def dedupe_learned(learned: List[Dict]) -> List[Dict]:
    """★ P1（评委报告实测）：同题记录去重后再喂给洞察链。

    复现路径：做完三连 + 三师会审，learned 里两条都叫「费曼学习法」
    （一次 triple 一次 verdict，同一篇不同层）。原样进 prompt 后，
    模型把这两条同题记录配成 a≈b 的「跨文章联系」——评委一眼看出是凑数。

    合并规则：同题只留一条——层级取最高，one_line 取最长的
    （更晚、更深的那次理解），verified 只要有一条就算。保留原顺序
    （首现位置），这样 prompt 里的话题顺序和用户实际阅读顺序一致。
    """
    out = []
    seen = {}
    for it in (learned or []):
        topic = (it.get("topic") or it.get("article") or "").strip()
        if not topic:
            out.append(it)
            continue
        key = _norm_title(topic)
        if key not in seen:
            seen[key] = len(out)
            out.append(dict(it))
            continue
        idx = seen[key]
        keep = out[idx]
        try:
            if int(it.get("layer") or 1) > int(keep.get("layer") or 1):
                keep["layer"] = it.get("layer")
        except (TypeError, ValueError):
            pass
        if len(str(it.get("one_line") or "")) > len(str(keep.get("one_line") or "")):
            keep["one_line"] = it.get("one_line")
        if it.get("verified"):
            keep["verified"] = True
        if not keep.get("skill") and it.get("skill"):
            keep["skill"] = it.get("skill")
        if not keep.get("tags") and it.get("tags"):
            keep["tags"] = it.get("tags")
    return out


def build_chain_prompt(learned: List[Dict], favorites: List[Dict] = None) -> str:
    """在学过的文章 + 知乎收藏夹之间找「同一个底层原理」

    要求模型给出的是结构共性，不是主题相似。
    ★ 用户强调"每个用户收藏夹不一样"——把收藏夹里未读的文章也纳入，
      洞察才能发现"你收藏的这两篇其实是同一件事"，哪怕还没读。
    ★ P1：learned 先过 dedupe_learned——同题多条只算一篇，
      否则模型会把同一篇的不同层配成「跨文章」（凑数观感）。
    """
    learned = dedupe_learned(learned or [])
    lines = []
    for i, it in enumerate(learned[:8]):
        topic = it.get("topic") or it.get("article") or ""
        skill = it.get("skill") or ""
        tags = "、".join(it.get("tags") or []) if it.get("tags") else ""
        one = it.get("one_line") or ""
        seg = f"{i+1}. 《{topic}》"
        if skill:
            seg += f" → 提炼出「{skill}」"
        if tags:
            seg += f"（领域：{tags}）"
        if one:
            seg += f"\n   他的总结：{one}"
        lines.append(seg)

    # ★ 收藏夹里"还没读"的文章——这是每个用户独有的，最能体现差异
    fav_lines = []
    read_set = {(it.get("topic") or it.get("article") or "") for it in (learned or [])}
    for f in (favorites or []):
        t = f.get("title") or ""
        if not t or t in read_set:
            continue
        tg = "、".join(f.get("tags") or [])
        seg = f"- 收藏未读：《{t}》"
        if tg: seg += f"（领域：{tg}）"
        fav_lines.append(seg)
    fav_block = ""
    if fav_lines:
        fav_block = (chr(10) + chr(10)
                     + "这个读者还收藏了这些**没读过**的文章（这是他独有的收藏夹）：" + chr(10)
                     + chr(10).join(fav_lines[:8])
                     + chr(10) + chr(10)
                     + "如果你能在「学过的」和「收藏未读的」之间发现同一条结构，那最有价值——"
                       "告诉他：你收藏的那篇，其实和你学过的这篇是同一回事。")

    return f"""这个读者的知乎收藏夹里，他学过这些：

{chr(10).join(lines)}{fav_block}

请找出其中**两篇之间最非显然的结构共性**——不是主题像，而是抽掉表层后骨架是同一条。
注意：这个读者的收藏夹是独一无二的——别人收藏的是别的东西，
所以你要找的是**他这两篇之间的那条线**，不是通用道理。

【严格要求】
- 不能是「都和学习有关」「都要坚持」这类废话
- 要说出那条共通的**结构**，以及它为什么成立
- 要指出「看见这条共性后，他对两篇的理解各自都升级了」
- **a 和 b 必须是两个不同的标题**——同一篇的不同读法/不同层不是「两篇」，
  拿它配对等于没找到；实在找不到就别硬凑

只输出 JSON，不要任何解释文字：
{{"a":"标题A","b":"标题B","shared_structure":"35字内，像定理不像口号",
"why_it_holds":"70字内，要有因果链","upgrade":"70字内","next_question":"25字内"}}"""


def build_gap_prompt(learned: List[Dict]) -> str:
    """发现用户的「认知缺口」——他不知道但应该知道的

    缺口引力：空白的比已填的更吸引人（完形心理）。
    """
    topics = [it.get("topic") or it.get("article") or "" for it in learned[:8]]
    skills = [it.get("skill") for it in learned if it.get("skill")][:8]
    return f"""这个读者学过：{'、'.join(t for t in topics if t)}
掌握的技能：{'、'.join(s for s in skills if s) or '（还很少）'}

请指出 3 个他**以为自己懂了但其实缺一块**的地方。要求：
- 每个缺口都紧贴他学过的东西（不能是凭空的大话题）
- 说清「他现在会怎么想」和「补上这块之后会怎么想」的区别

只输出 JSON，不要任何解释文字。每条控制在字数内——写超了会被截断：
{{"gaps":[{{"topic":"12字内","why_needed":"30字内","current_view":"25字内","after":"25字内"}}]}}"""


def anchor_chain_candidates(learned: List[Dict]) -> List[str]:
    """P2.2：自由对话锚点里，哪些话题已经够格连成一条洞察链。

    判据保守（宁缺毋滥，同 validate_chain 的哲学）：
    - 只数验证通过的锚点（verified=True）——没复述过的不算站住脚
    - 话题非空、非「通用认知」占位
    - ≥2 个**不同话题**才返回（跨篇洞察，不是同篇重复）

    Returns:
        按出现顺序去重的话题列表；不足两个话题时返回 []。
    """
    seen = []
    for it in (learned or []):
        if not it.get("verified"):
            continue
        tp = (it.get("topic") or "").strip()
        if not tp or tp == "通用认知" or tp in seen:
            continue
        seen.append(tp)
    return seen if len(seen) >= 2 else []


# ============ 问题队列 ============

def parse_questions(text: str) -> List[str]:
    """从深度解读的 hook 里抽出「可追踪的未完成」

    注意：钩子不一定是疑问句。实测模型常写成
    「下一层要推翻的，正是我们对『蠢』这个词的信任。」
    这也是一个未闭合回路——没有问号，但有「还没到」的张力。

    所以判据是「有未完短语」，不是「有问号」。
    """
    if not text:
        return []
    t = text.strip()

    out = []
    # 1. 优先抽真正的问句
    for q in re.findall(r'[^。！？\n]{6,80}[？?]', t):
        out.append(q.strip())

    # 2. 没有问号但有「未完成标记」——改写成可追踪的问句
    if not out:
        UNRESOLVED = ("要推翻", "下一层", "还没", "接下来", "但真正", "问题是", "却")
        if any(m in t for m in UNRESOLVED) and len(t) >= 8:
            frag = t.strip().rstrip('。.')
            for lead in ("下一层要推翻的，正是", "下一层要动到的，可能不是",
                         "下一层要推翻的，是", "但下一层会让你怀疑：",
                         "下一层会推翻", "下一层要推翻", "下一层会动到",
                         "下一层", "要推翻的", "会推翻"):
                frag = frag.replace(lead, "")
            frag = frag.strip('，,。 ：:')
            # 残句补主语（「会推翻X」→「X 会不会被推翻」）
            if frag.startswith(("会", "要", "将", "可能")):
                frag = frag.lstrip("会要将可能")
                frag = frag.strip('，,。 ')
                if len(frag) >= 6:
                    frag = frag + " 会不会被推翻？"
                    out.append(frag[:90])
            elif len(frag) >= 6:
                out.append(f"真的是这样吗？——{frag}"[:90])
    return out[:2]


def queue_add(queue: List[Dict], question: str, source: str, layer: int = 1) -> List[Dict]:
    """把问题加入队列（去重 + 上限）"""
    q = (question or "").strip()
    if len(q) < 6:
        return queue
    # 去重：去掉标点后比较，避免「一样的问法不同标点」重复
    def norm(x):
        return re.sub(r'[^\w\u4e00-\u9fa5]', '', x or '')
    nq = norm(q)
    for it in queue:
        if norm(it.get("q", "")) == nq:
            return queue
    import time
    queue.append({"q": q, "from": source, "layer": layer, "at": int(time.time()),
                  "solved": False})
    return queue[-30:]


def queue_stats(queue: List[Dict]) -> Dict:
    """未解之问的统计——这是 Ziegarnik 张力的量化"""
    open_q = [x for x in queue if not x.get("solved")]
    return {
        "total": len(queue),
        "open": len(open_q),
        "solved": len(queue) - len(open_q),
        "items": open_q[-6:],
    }


# ============ 容错解析 ============

def salvage_json(text: str) -> Dict:
    """同 ladder_salvage 的思路：模型不给 JSON 也要能抽出东西"""
    if not text or not text.strip():
        return {}
    t = text.strip()
    # 直接解析
    for pat in (r'```(?:json)?\s*(\{.*?\})\s*```', r'(\{.*\})'):
        m = re.search(pat, t, re.S)
        if not m:
            continue
        try:
            d = json.loads(m.group(1))
            if isinstance(d, dict) and d:
                return d
        except (json.JSONDecodeError, TypeError):
            continue
    # 截断修复：从后往前砍到「最后一个完整的对象」再补齐
    start = t.find("{")
    if start >= 0:
        body = t[start:]
        # 先按「最后一个 } 结束的完整对象」切开（截断常在数组中间）
        for cut in range(len(body), 0, -1):
            if body[cut - 1] != "}":
                continue
            frag = body[:cut]
            # 逐个尝试补全组合：截断点可能缺引号/缺括号/都缺
            # 按「先补引号，再按需补 ] 和 }」的顺序，试到能解析为止
            cands = [frag]
            if frag.count('"') % 2 == 1:
                cands.append(frag + '"')
            for base in list(cands):
                for extra in ("]", "]}", "}]}", "]]}", "]}}", "}}"):
                    cands.append(base + extra)
            for c in cands:
                try:
                    d = json.loads(c)
                    if isinstance(d, dict) and d.get("gaps"):
                        return d
                except (json.JSONDecodeError, TypeError):
                    continue
    return {}


def validate_chain(d: Dict) -> Dict:
    """校验洞察链：没有「结构」就等于没有洞察，必须诚实标空"""
    if not isinstance(d, dict):
        return {}
    shared = str(d.get("shared_structure") or "").strip()
    if not shared or len(shared) < 8:
        return {}
    # 过滤掉「都是学习方法」这种废话
    EMPTY_PHRASES = ("都是有关系", "都很重要", "都需要坚持", "都跟学习有关", "都是知识")
    if any(p in shared for p in EMPTY_PHRASES):
        return {}
    a = str(d.get("a") or "").strip()[:60]
    b = str(d.get("b") or "").strip()[:60]
    # ★ P1（评委报告实测）：同题退化配对——两条都叫「费曼学习法」被配成
    #   「跨文章联系」(a≈b)。这不是跨文章，是同一篇的不同层，硬凑不如不凑。
    #   判据：标题归一化后相同（或一方为空而另一方非空视为没给出配对）→ 拒收。
    if _norm_title(a) and _norm_title(a) == _norm_title(b):
        return {}
    return {
        "found": True,
        "a": a,
        "b": b,
        "shared_structure": shared[:80],
        "why_it_holds": str(d.get("why_it_holds") or "").strip()[:160],
        "upgrade": str(d.get("upgrade") or "").strip()[:160],
        "next_question": str(d.get("next_question") or "").strip()[:60],
    }

# ============ 冷启动：从收藏夹里找联系 ============

def build_favorites_chain_prompt(favs: List[Dict]) -> str:
    """新用户还没学过任何文章时，用收藏夹内容找联系

    为什么这是冷启动的关键：
    标题说「你收藏了 47 篇，读懂了几层」——新用户被这句话戳中才进来的。
    如果他一进来发现所有功能都要先学两篇才能用，就走了。
    但如果立刻告诉他「你收藏的这两篇其实是同一件事」，
    他会立刻意识到：这个产品能看见我看不见的东西。
    """
    lines = []
    _seen_titles = set()
    for i, f in enumerate(favs[:16]):
        title = (f.get("title") or "").strip()
        if not title:
            continue
        # ★ P1：同题收藏只列一次——两篇同名收藏配成「跨文章」同样是凑数
        _k = _norm_title(title)
        if _k in _seen_titles:
            continue
        _seen_titles.add(_k)
        seg = f"{i+1}. 《{title}》"
        excerpt = (f.get("excerpt") or f.get("summary") or "").strip()
        if excerpt:
            seg += chr(10) + "   摘要：" + excerpt[:120]
        lines.append(seg)
        if len(lines) >= 8:
            break
    if len(lines) < 2:
        return ""

    return f"""这个人的知乎收藏夹里有这些文章（他收藏了但大多没读完）：

{chr(10).join(lines)}

请找出其中**两篇之间最非显然的共同点**——不是主题相似，而是「他想解决的其实是同一个问题」。

【严格要求】
- 不能是「都跟成长有关」「都是干货」这类废话
- 要指出这两篇背后那个**他可能自己没意识到的问题**
- 要给出「看见这一层之后，他读这两篇的方式会怎么变」

只输出 JSON，不要解释文字：
{{"a":"标题A","b":"标题B","shared_question":"他真正想解决的问题(30字内)",
"structure":"两篇背后同一条结构(35字内)","why":"为什么这么说(70字内)",
"shift":"看见后他的读法会怎么变(60字内)"}}"""


def validate_fav_chain(d: Dict) -> Dict:
    """校验收藏夹洞察链"""
    if not isinstance(d, dict):
        return {}
    sq = str(d.get("shared_question") or "").strip()
    st = str(d.get("structure") or "").strip()
    if len(sq) < 6 and len(st) < 8:
        return {}
    EMPTY = ("都跟成长有关", "都是干货", "都有帮助", "都很重要", "都是知识")
    if any(e in sq + st for e in EMPTY):
        return {}
    _fa = str(d.get("a") or "").strip()[:60]
    _fb = str(d.get("b") or "").strip()[:60]
    # ★ P1：同题退化配对同判——收藏夹里两篇同名不是「跨文章」，拒收
    if _norm_title(_fa) and _norm_title(_fa) == _norm_title(_fb):
        return {}
    return {
        "found": True,
        "source": "favorites",
        "a": _fa,
        "b": _fb,
        "shared_question": sq[:70],
        "shared_structure": st[:80],
        "why_it_holds": str(d.get("why") or "").strip()[:160],
        "upgrade": str(d.get("shift") or "").strip()[:140],
    }
