# -*- coding: utf-8 -*-
"""认知阶梯引擎 —— 让人「颅内高潮一直看下去」的机制

## 设计立场

抖音/红果那套靠的是「不确定奖励 + 无限下滑」：
多巴胺在「下一条马上来」时分泌，代价是看完什么都不剩，产生负罪感。

我们不做这个。我们做的是**认知阶梯**：

  每一篇都让你觉得「我原来想得那么浅」
  而且你能清楚看到自己爬了多高
  停下时带走的是「我懂了」，不是「我又刷了两小时」

## 三个心理引擎（都有学术依据）

### 1. 认知失调 → 升级快感（Festinger, 1957）
旧理解被推翻的瞬间，大脑会强制重建更完整的模型。
重建完成时产生的「啊，原来是这样」就是颅内高潮的生理来源。
→ 实现：每篇文章都必须给出「你之前的理解漏了什么」

### 2. 最近发展区（Vygotsky）→ 永远够得着
太难会放弃，太简单会无聊。最佳难度是「跳一跳够得到」。
→ 实现：难度动态调整，基于用户当前等级 + 该领域已掌握技能数

### 3. 蔡格尼克效应（Zeigarnik, 1927）→ 未完成牵引
人对「未完成的事」记忆强度是已完成的两倍。
→ 实现：每次只露一个「钩子」——下一层的一个悬念，不剧透

## 四层深度模型

任何话题都能拆成四层，这是「认知升级」的骨架：

  L1 现象层：发生了什么（大多数收藏文章停在这）
  L2 机制层：为什么会这样（需要一点结构思维）
  L3 结构层：这在更大的系统里处于什么位置（需要跨领域）
  L4 范式层：如果这条成立，什么旧认知必须被推翻（需要哲学感）

「颅内高潮」发生在 L2→L3 和 L3→L4 的跨越——因为那是**模型重建**，
不是**信息增加**。信息增加只会累，模型重建才会爽。

## 为什么这能吸引不同人群

不是所有人都在同一层。工人看 L2 就爽，学者看 L4 才爽。
但四层结构对所有人都成立——系统只负责把你送到「你的下一层」。
"""
import json
import os
import time
from typing import Dict, List, Optional

# ============ 四层深度模型 ============

DEPTH_LAYERS = {
    1: {
        "key": "phenomenon",
        "name": "现象层",
        "desc": "发生了什么——具体是哪个动作在起作用",
        "focus": ("描述层面。只回答「到底哪个动作带来了差别」。"
                  "不要解释机制，不要谈系统，不要谈前提。"
                  "要让读者说：哦，原来起作用的是这个动作。"),
        "hook": "大多数人停在这里",
    },
    2: {
        "key": "mechanism",
        "name": "机制层",
        "desc": "为什么会这样——这个动作通过什么通道生效",
        "focus": ("因果层面。回答「为什么这个动作会有效，中间发生了什么」。"
                  "要给出可命名的通道/环节/链条。"
                  "禁止再描述动作本身，禁止谈社会结构。"
                  "要让读者说：原来如此。"),
        "hook": "往下挖一层，就能看见别人看不见的东西",
    },
    3: {
        "key": "structure",
        "name": "结构层",
        "desc": "它在更大的系统里处于什么位置——谁因此获得或失去什么",
        "focus": ("位置层面。回答「这件事嵌在什么系统里，这个位置带来什么"
                  "权力、代价、筛选或关系变化」。要谈到人与人之间的关系、"
                  "标准由谁定、谁被排除。"
                  "禁止再讲因果链条，禁止讲抽象前提。"
                  "要让读者说：串起来了，原来它不只是个技巧。"),
        "hook": "这一层开始，你会开始用不同的眼光看别的领域",
    },
    4: {
        "key": "paradigm",
        "name": "范式层",
        "desc": "如果这条成立，什么旧认知必须被推翻——你原来信的前提错在哪",
        "focus": ("前提层面。**必须**做到这三件事，缺一不可："
                  "① 用「你原来以为……」原样引出一个**具体的旧前提**"
                  "（不是「想得太浅」这种空话，要具体到能反驳）；"
                  "② 说明这个前提**为什么是错的**——给一个能证伪它的具体情形；"
                  "③ 换掉这个前提之后，同一件事看起来有什么不同（一句就够）。"
                  "★ 硬禁令：不要重复上一层的机制（比如上一层的「停留/导流/反馈链」）"
                  "——那说明你写的是 L3 不是 L4。"
                  "这一层唯一要做的事是：让读者说出「我原来的整个理解方式错了」。"),
        "hook": "到这里四层读完了——回头看你会发现原来的理解方式已经换了",
    },
}

# 每层对应的「爽点类型」——不同人有不同的爽点
PLEASURE_TYPES = {
    1: {"type": "clear", "label": "说清楚了", "note": "把模糊的感觉说清楚了"},
    2: {"type": "aha", "label": "原来如此", "note": "机制被拆开，第一次看懂"},
    3: {"type": "connect", "label": "串起来了", "note": "两个不相干的领域突然连上了"},
    4: {"type": "overturn", "label": "被推翻了", "note": "旧认知碎了，新模型立起来"},
}


def depth_of(level: int, skills_in_domain: int = 0, streak: int = 0) -> int:
    """计算「这个用户此刻应该看第几层」

    目标：永远落在最近发展区——跳一跳够得到。

    Args:
        level: 用户等级（3 起步）
        skills_in_domain: 该领域已掌握技能数（越熟越能往深走）
        streak: 连续学习天数（连续性强的人耐受度更高）

    Returns:
        1-4 的深度层
    """
    # 基础深度由等级决定（每 3 级加一层）
    base = 1 + max(0, (level - 3) // 3)
    # 领域熟悉度加成
    if skills_in_domain >= 3:
        base += 1
    elif skills_in_domain >= 1:
        base += 0.5
    # 连续性加成（能坚持的人，说明他在爬）
    if streak >= 7:
        base += 0.5

    return int(max(1, min(4, round(base))))


# ============ 认知失调检测 ============

def build_depth_prompt(topic: str, layer: int, prior_knowledge: List[str] = None) -> str:
    """构造「制造认知失调」的 prompt

    关键：不能只是「讲深一点」，必须明确「你之前的理解漏了什么」。
    没有失调就没有重建，没有重建就没有爽感。
    """
    lay = DEPTH_LAYERS[layer]
    prior = ""
    if prior_knowledge:
        _lines = []
        for p in prior_knowledge[:5]:
            p = str(p or "").strip()
            if not p:
                continue
            # 带「第N层已讲过」标记的是上层实际内容，要显式禁止重复
            if p.startswith("第") and "层已讲过" in p:
                _lines.append("· " + p)
            else:
                _lines.append("· 读者已掌握：" + p)
        if _lines:
            prior = (chr(10) + chr(10) + "【已经讲过的内容 —— 不要再讲一遍】" + chr(10)
                     + chr(10).join(_lines) + chr(10)
                     + "★ 这一层必须比上面更深，不能换句话重复上面的机制。"
                     + "如果这一层讲的东西，读者读完上面几层已经能推出来，说明你写浅了。")

    # ★ 钩子必须诚实：L4 是最后一层，不能承诺"下一层"（那是空头支票，
    #   用户点下去发现没有了，比没有钩子更伤）
    if layer >= 4:
        _hook_rule = ("这里已经是最后一层，**不要再写「下一层」**——没有下一层了。"
                      "改成指一个「换个领域还能用这条结构」的延伸方向，"
                      "让读者想拿它去看别的文章。")
    else:
        _hook_rule = "暗示下一层会推翻什么，但不剧透答案"

    _hon = HONESTY_RULES.get(layer, ("", ""))
    _hon_txt = ""
    if _hon[0]:
        _hon_txt = (chr(10) + chr(10) + "【诚实性硬要求】" + chr(10)
                    + "· " + _hon[0] + chr(10) + "· " + _hon[1])

    return f"""你要为话题「{topic}」写第 {layer} 层解读：{lay['name']}——{lay['desc']}。

【这一层只负责这一个维度】
{lay.get('focus','')}{prior}{_hon_txt}

【硬性要求】
1. 开头必须指出「只看到上一层的人，会漏掉什么」——这是认知失调的触发器
2. 不要堆信息，要给「模型」：一条能解释很多现象的结构
3. 结尾的钩子：{_hook_rule}
4. 300-450 字，中文，不用「首先其次最后」这种作文腔
5. 禁止：空洞的排比、励志口号、AI 腔的「让我们来看看」
6. ★ 人称：全程对「你」说话（第二人称）。不要出现「他/她/用户/读者」
   —— 这篇是写给正在读的人本人，不是写给第三方看的分析报告。
   反例：「他会把费曼法看成…」（错，像在评价别人）
   正例：「你会把费曼法看成…」（对）

【这一层的爽点】
{lay['hook']}

只输出 JSON：
{{"upset":"上一层漏掉了什么（一句话，要具体，不能是'不够深入'这种空话）",
"insight":"这一层的核心结构（150-250字，要能当一句话记住）",
"evidence":"一个具体例子或反例（60-100字）",
"hook":"下一层的悬念（一句话，不能剧透）",
"one_line":"把这一层浓缩成一句能复述的话",
"confidence":"high|medium|low —— 这条结构有多少实证支撑？",
"basis":"grounded|inferred —— grounded=有具体研究/案例/数据支撑；inferred=这是推演，未被验证",
"caveat":"这条结构可能在什么情况下不成立（20字内，没有就说'未评估'）"}}"""


# ★ 诚实性约束：越深的层越容易变成武断断言
HONESTY_RULES = {
    3: ("这一层涉及跨系统结构，允许推演，但必须标出边界。",
        "禁止把推演说成定论。如果这条结构只在某些条件下成立，必须写进 caveat。"),
    4: ("这一层要推翻旧认知，是最容易变成武断断言的地方。",
        "硬性要求：① 必须明确这是「一种解释框架」而非真理；"
        "② basis 只能是 inferred（范式级洞察几乎不可能有直接实证）；"
        "③ caveat 必须写出反例或适用边界，不能写「未评估」；"
        "④ 不许使用「本质是」「真相是」「无非是」这类断言句式。"),
}


def validate_depth_result(d: Dict) -> Dict:
    """校验模型返回的结构，缺字段就补，别让前端崩"""
    out = {
        "upset": str(d.get("upset") or "").strip(),
        "insight": str(d.get("insight") or "").strip(),
        "evidence": str(d.get("evidence") or "").strip(),
        "hook": str(d.get("hook") or "").strip(),
        "one_line": str(d.get("one_line") or "").strip(),
    }
    # upset 是核心：没有它就没有失调，必须兜底
    if not out["upset"]:
        out["upset"] = "只看表面的话，你会以为这件事很简单。"

    # hook 是沉迷回路：缺了它「下一层」的牵引就断了，必须兜底。
    # 兜底不是编造——用层级定义本身生成一个真实的未完成。
    if not out["hook"]:
        out["hook"] = ("再往上一层，你会发现这条结构本身也有前提；"
                       "那个前提才是它什么时候会失效的答案。")

    # ★ 诚实性：范式层几乎不可能有直接实证，不许它冒充定论
    lv = d.get("layer")
    try:
        lv = int(lv)
    except (TypeError, ValueError):
        lv = 1
    out["confidence"] = (d.get("confidence") or "").strip().lower()
    out["basis"] = (d.get("basis") or "").strip().lower()
    out["caveat"] = (d.get("caveat") or "").strip()

    if lv >= 4:
        # L4 强制：这是解释框架，不是真理
        if out["basis"] != "inferred":
            out["basis"] = "inferred"
        if out["confidence"] == "high":
            out["confidence"] = "medium"
        if not out["caveat"] or out["caveat"] in ("未评估", "无"):
            out["caveat"] = "这是推演框架，未被直接验证；具体到个人可能不成立"
    if not out["basis"]:
        out["basis"] = "inferred"
    if not out["confidence"]:
        out["confidence"] = "medium"

    # 断言句式过滤：把「本质是」类的绝对化表述降级
    ABSOLUTE = ("本质是", "真相是", "无非是", "说到底就是", "其实就是个")
    if any(a in out["insight"] for a in ABSOLUTE):
        out["insight"] = out["insight"].replace("本质是", "可以理解为")
        out["insight"] = out["insight"].replace("真相是", "一种解释是")
        out["insight"] = out["insight"].replace("无非是", "可以看成")
        out["insight"] = out["insight"].replace("说到底就是", "在这个框架下是")
        out["insight"] = out["insight"].replace("其实就是个", "可以看作")
    return out


# ============ 延伸阅读：从「同一层」到「下一层」 ============

def build_extension_prompt(article_title: str, mastered_skills: List[str],
                          current_layer: int) -> str:
    """推荐延伸阅读——但必须跨维度，不能是同温层

    抖音的推荐是「你喜欢的更多」，那是同温层。
    我们要的是「你没想到的角度」——这才是认知升级。
    """
    return f"""读者刚读完《{article_title}》，已经掌握：{'、'.join(mastered_skills[:6]) or '（刚开始）'}
他目前在第 {current_layer} 层（{DEPTH_LAYERS[current_layer]['name']}）。

推荐 3 个延伸方向，要求：
1. **第一个**：同一话题但完全不同的视角（不是同一观点的补充，是反驳或另一套解释）
2. **第二个**：跨领域迁移——把这个结构用到读者可能没想过的领域
3. **第三个**：再往下一层——如果他要继续深挖，该看什么

每个方向给四个字段，**字数有硬限制**：
· title：**16 字以内的短标题**（像知乎问题，要能一眼扫完。超了就是失败）
· hook：**一句话钩子，20 字以内**——点进这个方向最先爽到的是什么
· why：40-60 字，说清「为什么这对现在的你特别值」
· overturns：20 字以内，「它会推翻你的哪个想法」

反例（不要这样写）：
  title = "从教育心理学与认知科学反驳费曼式学习：教学流畅、表达熟练不等于真正掌握，主动回忆…"
  ↑ 这是描述，不是标题。用户扫一眼看不完，等于没有标题。

★ 层间去重（实测抓到的真问题）：
  下面这些是**低层已经推过的角度**，你现在在第 {current_layer} 层，
  **绝对不要再推它们**——用户会看到「翻来覆去就这点」，毁掉持续升级感：
  · L2/L3 推过：「讲得流畅，为什么还是不会？」「流畅的表达反而是掌握的假象」
  · L3 推过：「用费曼法拆解一场吵架」（这个在 L3/L4 都出现过，禁止再用）
  · L2 推过：「费曼技巧是伪学习吗？」
  第 4 层该换**框架**不是换措辞：问"谁定义了这套方法有效的标准"、
  问"换一个文明它还成立吗"、问"这套语言本身在掩盖什么"。
  ★ 不要直接写"知识存在哪里"这类元问题——它会在 L3/L4 都被照抄。

各层正例（只看你当前层的，别抄别的层；正例是**结构示范**不是可直接使用的标题）：
  L2 正例：title="费曼技巧是伪学习吗？"
  L3 正例：title="为什么你总讲给错的人听？"
  L4 正例：title="谁规定了这叫'学会了'？"
           hook ="标准不是天然的，是有人定的"

只输出 JSON：
{{"items":[{{"title":"","hook":"","angle":"","why":"","overturns":"","layer":2}}]}}"""


# ============ 阶梯进度：让「爬了多高」可见 ============

def ladder_state(learned: List[Dict]) -> Dict:
    """从已学记录算出「认知阶梯」状态

    这是「成就感」的载体：用户要能看见自己在往上爬。
    """
    if not learned:
        return {
            "total": 0, "layers": {str(i): 0 for i in range(1, 5)},
            "highest": 0, "next": 1, "peak_topics": [],
        }

    layers = {str(i): 0 for i in range(1, 5)}
    for it in learned:
        lay = it.get("layer") or 1
        try:
            lay = int(lay)
        except (TypeError, ValueError):
            lay = 1
        lay = max(1, min(4, lay))
        layers[str(lay)] += 1

    highest = max([int(k) for k, v in layers.items() if v > 0] or [0])
    # 下一层：如果最高层已经有一定积累，就往下一层推
    next_layer = min(4, highest + 1) if layers.get(str(highest), 0) >= 2 else max(1, highest)

    # 爬到最高层的主题（这些是「他的高地」）
    peaks = []
    for it in learned:
        try:
            lay = int(it.get("layer") or 1)
        except (TypeError, ValueError):
            lay = 1
        if lay == highest and it.get("topic") and it["topic"] not in peaks:
            peaks.append(it["topic"])

    return {
        "total": len(learned),
        "layers": layers,
        "highest": highest,
        "next": next_layer,
        "peak_topics": peaks[:5],
    }


def free_chat_anchor_layer(learned: List[Dict], topic: str):
    """P1.4：自由对话新锚点该记在第几层（复用四层定义，不另起一套）。

    规则（对应方案 C2.4「两个 L1 → 推他去 L2」与 F3「产出 2 个同话题
    锚点，确认触发层级提升」——计数含即将写入的新锚点）：
    - 该话题还没有锚点 → 新锚点记 L1
    - 已有锚点 → 新锚点升一层（封顶 L4）：同话题站住两次，就往下一层推
    - 每次只升一层，不跳级

    Returns:
        (layer, same_topic_count_before, promoted)
    """
    tp = (topic or "").strip()
    same = [it for it in (learned or [])
            if (it.get("topic") or "").strip() == tp]
    if not same:
        return 1, 0, False
    mx = 1
    for it in same:
        try:
            lay = int(it.get("layer") or 1)
        except (TypeError, ValueError):
            lay = 1
        mx = max(mx, min(4, max(1, lay)))
    if mx < 4:
        return mx + 1, len(same), True
    return mx, len(same), False


# ============ 沉迷度度量（可验证，不吹） ============

def engagement_signals(session: Dict) -> Dict:
    """衡量「是否真的让人想继续」

    不用「时长」这种虚荣指标——刷得久不代表学到了。
    用「深度推进」和「主动回来」才是真的。
    """
    learned = session.get("learned") or []
    st = ladder_state(learned)

    # 1. 深度推进率：有多少次真的往深走了一层
    depth_progress = 0
    prev = None
    for it in learned:
        try:
            cur = int(it.get("layer") or 1)
        except (TypeError, ValueError):
            cur = 1
        if prev is not None and cur > prev:
            depth_progress += 1
        prev = cur

    # 2. 跨领域宽度
    domains = set()
    for it in learned:
        for d in (it.get("domains") or []):
            domains.add(d)

    # 3. 复述率（用一句话说清楚 = 真懂了）
    restated = sum(1 for it in learned if it.get("one_line"))

    return {
        "articles": len(learned),
        "highest_layer": st["highest"],
        "depth_progress": depth_progress,
        "domains_touched": len(domains),
        "restated": restated,
        # 综合「沉迷质量分」：深度推进权重最高
        "quality_score": depth_progress * 3 + len(domains) * 2 + restated,
    }

# ============ 认知权限：等级真正解锁能力 ============

# 每一级解锁什么「能力」，不是解锁「优惠」
LEVEL_PERMISSIONS = [
    (1,  "能读第一层", "看懂了发生了什么"),
    (3,  "能读第二层", "知道为什么有效"),
    (6,  "能读第三层", "看见它在系统里的位置"),
    (10, "能读第四层", "敢推翻自己原来的理解"),
    (15, "能设置深读目标", "自己决定要钻到哪一层"),
    (20, "能导出认知档案", "你的思想史可以带走"),
]


def permissions_for(level: int) -> Dict:
    """等级决定「你能读到第几层」——这是真实能力，不是装饰

    为什么这样设计：如果等级只给皮肤，用户很快就不在乎了。
    但如果等级决定「你能不能读懂 L4」，那就变成了真需求。
    """
    try:
        lv = max(1, int(level))
    except (TypeError, ValueError):
        lv = 1

    unlocked = []
    locked = []
    for need_lv, name, desc in LEVEL_PERMISSIONS:
        item = {"level": need_lv, "name": name, "desc": desc}
        if lv >= need_lv:
            unlocked.append(item)
        else:
            item["gap"] = need_lv - lv
            locked.append(item)

    # 能读到第几层：前 4 条权限依次对应 L1~L4
    # Lv1→L1, Lv3→L2, Lv6→L3, Lv10→L4
    LAYER_GATES = [1, 3, 6, 10]
    max_layer = 1
    for idx, need_lv in enumerate(LAYER_GATES):
        if lv >= need_lv:
            max_layer = idx + 1
    max_layer = min(4, max(1, max_layer))

    return {
        "level": lv,
        "unlocked": unlocked,
        "locked": locked[:2],
        "max_layer": max(1, max_layer),
    }
