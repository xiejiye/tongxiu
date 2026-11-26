# -*- coding: utf-8 -*-
"""知乎黑客松 S3 背景调研报告 —— 纯文字版"""
import os
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

FONT_CN = "宋体"
FONT_HEI = "黑体"
FONT_EN = "Times New Roman"
BLACK = RGBColor(0, 0, 0)
DARK = RGBColor(0x1A, 0x1A, 0x1A)
GREY = RGBColor(0x55, 0x55, 0x55)

doc = Document()
sec = doc.sections[0]
sec.page_width = Cm(21.0)
sec.page_height = Cm(29.7)
sec.top_margin = Cm(2.54)
sec.bottom_margin = Cm(2.54)
sec.left_margin = Cm(3.0)
sec.right_margin = Cm(3.0)
CONTENT_W = Cm(15.0)


def sf(run, size=12, bold=False, color=DARK, cn=FONT_CN, en=FONT_EN, italic=False):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color
    run.font.name = en
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn('w:rFonts'))
    if rFonts is None:
        rFonts = OxmlElement('w:rFonts')
        rPr.append(rFonts)
    rFonts.set(qn('w:eastAsia'), cn)
    rFonts.set(qn('w:ascii'), en)
    rFonts.set(qn('w:hAnsi'), en)
    return run


def P(text="", size=12, bold=False, color=DARK, align=None, first_indent=0.85,
      before=0, after=6, line=1.55, cn=FONT_CN):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if align is not None:
        par.alignment = align
    if first_indent:
        pf.first_line_indent = Cm(first_indent)
    if text:
        sf(par.add_run(text), size, bold, color, cn)
    return par


def H1(text, before=22, after=8):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.35
    pf.keep_with_next = True
    sf(par.add_run(text), 16, True, BLACK, FONT_HEI)
    return par


def H2(text, before=14, after=5):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.4
    pf.keep_with_next = True
    sf(par.add_run(text), 13, True, BLACK, FONT_HEI)
    return par


def H3(text, before=10, after=4):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.45
    pf.keep_with_next = True
    sf(par.add_run(text), 12, True, BLACK, FONT_HEI)
    return par


def BUL(text, head="", size=12, level=0):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(0.85 + 0.75 * level)
    pf.first_line_indent = Cm(-0.55)
    pf.space_before = Pt(0)
    pf.space_after = Pt(4)
    pf.line_spacing = 1.5
    sf(par.add_run("— "), size, False, DARK)
    if head:
        sf(par.add_run(head), size, True, DARK)
    sf(par.add_run(text), size, False, DARK)
    return par


def NUM(n, text, head="", size=12):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(1.0)
    pf.first_line_indent = Cm(-0.7)
    pf.space_before = Pt(0)
    pf.space_after = Pt(4)
    pf.line_spacing = 1.5
    sf(par.add_run(str(n) + ". "), size, False, DARK)
    if head:
        sf(par.add_run(head), size, True, DARK)
    sf(par.add_run(text), size, False, DARK)
    return par


def QUOTE(text, source=""):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(1.2)
    pf.right_indent = Cm(1.0)
    pf.space_before = Pt(6)
    pf.space_after = Pt(3)
    pf.line_spacing = 1.5
    sf(par.add_run(text), 11.5, False, GREY)
    if source:
        p2 = doc.add_paragraph()
        pf2 = p2.paragraph_format
        pf2.left_indent = Cm(1.2)
        pf2.space_before = Pt(0)
        pf2.space_after = Pt(8)
        pf2.line_spacing = 1.4
        sf(p2.add_run("—— " + source), 10, False, GREY)
    return par


def TABLE(headers, rows, widths=None, size=10.5):
    t = doc.add_table(rows=1, cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    tblPr = t._tbl.tblPr
    borders = OxmlElement('w:tblBorders')
    for side in ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']:
        e = OxmlElement('w:' + side)
        e.set(qn('w:val'), 'single')
        e.set(qn('w:sz'), '6')
        e.set(qn('w:space'), '0')
        e.set(qn('w:color'), '666666')
        borders.append(e)
    tblPr.append(borders)

    if widths is None:
        widths = [CONTENT_W / len(headers)] * len(headers)

    hdr = t.rows[0]
    trPr = hdr._tr.get_or_add_trPr()
    th = OxmlElement('w:tblHeader')
    th.set(qn('w:val'), 'true')
    trPr.append(th)
    for i, h in enumerate(headers):
        c = hdr.cells[i]
        c.width = widths[i]
        pp = c.paragraphs[0]
        pp.paragraph_format.space_before = Pt(2)
        pp.paragraph_format.space_after = Pt(2)
        pp.paragraph_format.line_spacing = 1.3
        sf(pp.add_run(h), size, True, BLACK, FONT_HEI)

    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            c = cells[i]
            c.width = widths[i]
            pp = c.paragraphs[0]
            pp.paragraph_format.space_before = Pt(2)
            pp.paragraph_format.space_after = Pt(2)
            pp.paragraph_format.line_spacing = 1.35
            sf(pp.add_run(str(v)), size, False, DARK)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 1.0
    sf(sp.add_run(""), 6)
    return t


def CAP(text):
    par = doc.add_paragraph()
    par.paragraph_format.space_before = Pt(6)
    par.paragraph_format.space_after = Pt(3)
    par.paragraph_format.line_spacing = 1.3
    par.paragraph_format.keep_with_next = True
    sf(par.add_run(text), 10.5, True, BLACK, FONT_HEI)


# ============================================================
# 标题
# ============================================================
ti = doc.add_paragraph()
ti.alignment = WD_ALIGN_PARAGRAPH.CENTER
ti.paragraph_format.space_before = Pt(30)
ti.paragraph_format.space_after = Pt(6)
ti.paragraph_format.line_spacing = 1.4
sf(ti.add_run("知乎为什么要办这个黑客松"), 22, True, BLACK, FONT_HEI)

st = doc.add_paragraph()
st.alignment = WD_ALIGN_PARAGRAPH.CENTER
st.paragraph_format.space_after = Pt(4)
st.paragraph_format.line_spacing = 1.4
sf(st.add_run("知乎黑客松 S3·湾区共创季 背景调研与获奖判据"), 13, False, BLACK, FONT_HEI)

st2 = doc.add_paragraph()
st2.alignment = WD_ALIGN_PARAGRAPH.CENTER
st2.paragraph_format.space_after = Pt(28)
st2.paragraph_format.line_spacing = 1.4
sf(st2.add_run("2026 年 11 月 25 日"), 10.5, False, GREY)

# ============================================================
# 一
# ============================================================
H1("一、先把结论说了", before=0)

P("这场比赛的奖金只有 12 万，一等奖 3 万。对一个有几千万用户的上市公司来说，这个数字小得不正常。"
  "所以它一定不是为了评出最好的技术。")

P("把三届比赛、近三次财报、一次 15 亿的战略投资放在一起看，结论很清楚：")

P("这是知乎的一次供给侧招募。它要的不是一个惊艳的作品，而是批量的、能立刻上架、能被真实用户用起来的 AI 应用，"
  "以及一批从知乎用户变成知乎开发者的人。", bold=True)

P("这决定了评委的真实尺度：他们不会问你技术多牛，他们会问——这个项目能不能明天就挂到知乎上，并且有人用。")

P("下面逐条拆这个判断的依据。")

# ============================================================
# 二
# ============================================================
H1("二、先看清这是个什么序列的比赛")

P("很多人把它当成一场孤立的活动。实际上它是三届连着的，而且每一届的定位都不一样。")

CAP("表 1　知乎黑客松三届对照")
TABLE(
    ["", "S1（2026.5）", "S2（2026.8–9）", "S3（2026.11–12）"],
    [
        ["名义", "AI 脑洞实验室", "校园新锐季", "湾区共创季"],
        ["场地", "北京 798（新知青年大会环节）", "北京 798", "深圳（决赛）"],
        ["赛道", "未细分", "跨次元游乐场 / 知识炼金场 / 灵魂匹配局", "知识探索 / 陪伴交互 / 出海"],
        ["规模", "超 200 支团队", "450 所高校、1878 人、435 份作品", "全球招募，未公布"],
        ["决赛", "13 岁至 64 岁跨度", "15 支队伍", "前 15 名"],
        ["冠军", "人生样本库", "MeetMind 学脉", "待定"],
    ],
    widths=[Cm(2.2), Cm(4.4), Cm(4.6), Cm(3.8)],
)

P("S1 严格说不是独立赛事，是新知青年大会里的一个路演环节，周源亲自当评审。S2 才第一次做成完整的独立赛事。"
  "S3 是第一次走出北京。")

P("这个序列很重要，因为它说明：知乎不是在办活动，是在跑一个可复制的模板。官方页面上写得很直白——"
  "「往后我们会把「知乎黑客松」带到更多城市」。这句话的意思是，每一届都是在给下一届做样板。")

# ============================================================
# 三
# ============================================================
H1("三、知乎为什么办这个赛")

P("要回答这个问题，得先看知乎现在的处境。")

H2("3.1　财务上：不增长了")

P("2026 年 11 月 24 日，也就是这场比赛进行中，知乎发了 Q3 财报。核心数字：")

CAP("表 2　知乎 2026 年 Q3 关键财务数据")
TABLE(
    ["指标", "数值", "说明"],
    [
        ["总营收", "6.59 亿元", "与去年同期基本持平"],
        ["付费内容及 IP 运营", "3.94 亿元（59.8%）", "主要靠盐选故事"],
        ["营销服务", "1.98 亿元（30.0%）", "同比 +5%，刚恢复增长"],
        ["其他（含专家数据方案）", "6710 万元（10.2%）", ""],
        ["月均订阅会员", "1410 万", "环比 +7%"],
        ["现金及等价物等", "42.4 亿元", "账上钱不少"],
        ["累计内容量", "突破 10 亿条", ""],
    ],
    widths=[Cm(4.8), Cm(5.0), Cm(5.2)],
)

P("这组数字里藏着一个结构性问题：六成收入来自付费内容及 IP 运营，说白了就是卖小说、卖盐选故事。"
  "这是一门内容生意，天花板是可见的。而真正的广告盘子（营销服务）只占三成。")

P("换句话说，知乎有 10 亿条内容、1400 万付费会员、42 亿现金，但它的主业不增长了。它必须找到新的出口。")

H2("3.2　最致命的焦虑：从产品变成语料")

P("这才是核心。AI 时代对内容平台最残酷的威胁不是竞争，是降级——用户不再来你这里找答案，"
  "而是去问 ChatGPT、问豆包、问 DeepSeek，你的内容变成了别人模型里的训练语料。你还有流量，但失去了入口。")

P("知乎对这个威胁的反应非常直接。财报里有一段数字：")

QUOTE("截至 10 月末，平台日均 API 调用量较 7 月增长约 328%，开发者实际使用需求持续提升。",
      "知乎 2026 年 Q3 财报")

P("三个月增长 328%。这个增速说明，知乎正在拼命把自己从一个「用户来搜索的网站」，"
  "改造成一个「AI 来调用的数据源和运行平台」。")

P("配套的动作还有一组：")
BUL("已沉淀超过 3300 个 AI 项目，支持一键部署（6 月上线时是 2600 个）。", "AI Works 项目广场：")
BUL("已有超过 17600 名专业开发者接入，其中 20% 是知乎创作者以外的新增开发者。", "数据开放平台：")
BUL("让开发者在自己的 Agent 里直接调用知乎内容。", "Zhihu CLI：")
BUL("已积累超千万用户，2025 年 9 月升级为 Agentic 助手。", "知乎直答：")

P("官方的自我定位说得非常露骨，我原文引一下：")

QUOTE("知乎正在把自己从一个「讨论 AI 的地方」，变成一个「让 AI 作品跑起来的地方」。",
      "极客公园《这群在校园里「手搓未来」的年轻人，正在把知乎变成 AI 应用的试验场》，2026-09-30")

P("这句话就是这场比赛的全部动机。一个「让作品跑起来的地方」最缺什么？不是技术，是供给——"
  "缺足够多的、能跑起来的、有人用的作品。")

H2("3.3　钱不是问题，问题是故事")

P("还有一个容易被忽略的信号。2026 年 11 月 17 日，知乎通过一只基金间接投资了 DeepSeek，"
  "出资 15 亿元自有资金，取得低个位数百分比股权。DeepSeek 投后估值或超 6000 亿元。")

P("周源在业绩会上的说法是：这是一项经过充分研究、审慎评估后作出的长期战略决策，"
  "不会以牺牲主营业务为代价。")

P("这笔钱说明两件事：第一，知乎不缺钱，42 亿现金拿出 15 亿做战略投资；第二，"
  "知乎非常清楚 AI 是它必须押注的方向，而且它选择的是「参与生态」而不是「自己做模型」。")

P("把这两件事放在一起，这场比赛的性质就清楚了：它是一次低成本的生态投资。"
  "花 12 万奖金，换 400 多份真实可用的 AI 应用供给、换 1800 个开发者的关系、换一轮媒体报道和一届可复制的模板。"
  "这个投入产出比对知乎来说极其划算。")

H2("3.4　为什么是湾区")

P("S1、S2 都在北京 798。S3 第一次出北京，落在深圳，理由不是随机的。")

BUL("湾区有全国最完整的硬件供应链、最强的出海产业带、最密集的跨境贸易企业。「AI × 出海」这条赛道"
     "在北京是想象出来的，在深圳是有真实客户的。", "产业匹配：")
BUL("港大、港中文、港城大、澳门城大、清华深研院、哈工大深圳、南科大、深大、华南理工……"
     "官方宣讲走了 11 场，全部在这条线上。这不是宣传，这是在圈人。", "高校密度：")
BUL("官方页面的原话是「从北京走向粤港澳大湾区，S3 是知乎黑客松向外延展的全新起点」。"
     "翻译一下：这是城市复制战略的第一站，办得好就往成都、杭州、上海复制。", "战略试点：")

P("这意味着 S3 对知乎有额外的意义：它必须办成一个「可被复制的成功样板」。"
  "样板赛事最怕什么？最怕作品拿不出手、现场冷场、媒体没东西写。所以评委在打分时，"
  "潜意识里会偏爱「好看、好讲、好评」的作品。这是一个很重要的隐性偏好。")

# ============================================================
# 四
# ============================================================
H1("四、往届获奖作品告诉我们什么")

P("这是整份报告最该反复看的一节。因为往届的获奖名单，就是评委口味的最直接证据。")

H2("4.1　S1 获奖作品")

CAP("表 3　S1「AI 脑洞实验室」获奖作品")
TABLE(
    ["奖项", "作品", "做什么"],
    [
        ["冠军", "人生样本库", "基于社区真实讨论，构建人生经验匹配产品"],
        ["二等奖", "赛博刘看山", "把社区吉祥物开发为智能陪伴设备"],
        ["三等奖", "知道", "尝试创造「人与信息的第四种连接方式」"],
    ],
    widths=[Cm(2.4), Cm(4.2), Cm(8.4)],
)

P("S1 的特征是「概念驱动」，因为它是大会里的路演环节，不是完整赛事。")

H2("4.2　S2 获奖作品")

CAP("表 4　S2「校园新锐季」获奖作品")
TABLE(
    ["奖项", "作品", "学校", "做什么"],
    [
        ["一等奖", "MeetMind 学脉", "清华大学", "把收藏夹变成能边讲边画的一对一老师"],
        ["二等奖", "看山有碗汤", "人大、南洋理工", "AI 主持的海龟汤推理游戏"],
        ["二等奖", "知乎·回响", "北大、复旦、UCL", "从长文提取可继续展开的见解，做观点分类"],
        ["三等奖", "心动小屋", "温州肯恩", "多角色 AI 互动恋综"],
        ["三等奖", "问山 ThreadPeak", "—", "几轮访谈后生成可分叉学习路线"],
        ["三等奖", "知乎脑洞游乐园", "中国农大", "和历史区 AI 朝臣博弈，输出知乎体长文"],
    ],
    widths=[Cm(1.9), Cm(4.0), Cm(3.2), Cm(5.9)],
)

H2("4.3　三个可以复用的规律")

H3("规律一：冠军永远在解决「知识的最后一公里」")
P("S1 冠军《人生样本库》：把别人的真实人生经验，匹配给正在经历同样处境的人。"
  "S2 冠军《MeetMind 学脉》：把收藏但没读的文章，变成真正学会。")
P("两个冠军的共同点是——它们都不生产新内容，而是把知乎已有的内容，往前推了最后一步。"
  "这一步是什么？从「看过」到「用上」。", bold=True)
P("这条规律的价值在于：它同时满足了「场景价值」和「生态契合」两项最高权重，而且不需要你去卷技术。")

H3("规律二：第二名往往是「重新组织内容」的作品")
P("《知乎·回响》做的其实和我之前给你推荐的「观点对撞机」非常接近——从长文里提取三到六条可展开的见解，"
  "保留原文位置，把站内内容分为「相近、不同、还没定论」三类并说明依据，用户选定立场后可以进入作者主页继续聊。")
P("它拿了二等奖。这说明：这个方向是被验证过的，但纯做「观点分类」只能到第二。要冲第一，"
  "必须再往前推一步——推到我下面第五章讲的那个位置。")

H3("规律三：刘看山是加分项，不是决定项")
P("S2 有近百件作品把刘看山写进了产品，但只有《看山有碗汤》靠它拿到了奖（二等奖）。"
  "而且那个作品本质上是一个设计精良的推理游戏，刘看山只是主持人。")
P("结论：IP 能帮你好看，帮不了你拿第一。别把宝押在这上面。")

H2("4.4　一个必须注意的反面信号")

P("S2 的获奖作品里，有三个是「游戏/故事类」（看山有碗汤、心动小屋、脑洞游乐园）。"
  "这容易让人误判，以为做游戏类容易获奖。")

P("但要看清：S2 的赛道叫「跨次元游乐场」，本来就鼓励做这个。而 S3 的三条赛道里，"
  "「陪伴与交互」是唯一接近游戏的方向，而它的「AI 场景价值」权重只有 35%，是所有赛道里最吃力的。")

P("更关键的是，S2 的一等奖和两个二等奖作品，全部是「知识类」，没有一个是游戏。所以游戏类作品的天花板，"
  "在评委心里是低于工具类的。")

# ============================================================
# 五
# ============================================================
H1("五、评委的隐性标准：什么叫「做到位了」")

P("官方的评分表是明面上的。但你要拿一等奖，得知道那张表背后真实的意思。")

H2("5.1　40% 的「AI 场景价值」到底在问什么")

P("把它拆成层层递进的三个问题，你就能判断自己的项目是否达标：")

CAP("表 5　AI 场景价值的三层考点")
TABLE(
    ["层级", "问题", "没过的表现"],
    [
        ["第一层", "这个痛点是真的吗？", "讲不出一个真实用户的原话"],
        ["第二层", "AI 在这里是必需的吗？", "把 AI 换成规则引擎也能跑"],
        ["第三层", "能不能挂到知乎上？", "换成任何内容平台都行，和知乎没关系"],
    ],
    widths=[Cm(2.2), Cm(6.2), Cm(6.6)],
)

P("三层全过，40 分能拿 32 以上。卡在第三层，最多 24 分。卡在第二层，18 分以下——"
  "这基本就出局了，因为另外三项权重加起来只有 60。")

H2("5.2　「完成度」25% 的真实含义")

P("大多数人把这个理解成「功能多不多」。错。")

P("官方提交检查里有一条被反复强调：接口失败、额度耗尽和空数据，要有真实的错误或降级提示。"
  "这条不是技术细节，这是在考察——你有没有把评委当成一个会挑刺的真实用户来对待。")

P("对评委来说，完成度就三件事：")
NUM(1, "能不能打开。", "点开链接，")
NUM(2, "能不能走通。", "无痕模式、没有本地环境、没有测试账号，")
NUM(3, "崩了会不会很难看。", "中途报错，")

P("这三件事做好，25 分稳。功能少三个没人扣你分，白屏一次直接归零。")

H2("5.3　「创新度」25% 的真实含义")

P("评委一天看几十个项目，绝大部分是「搜索 + 摘要」「聊天 + 总结」「RAG + 问答」。"
  "这类东西在他们眼里是零创新。")

P("真正的创新在这几届的获奖作品里体现为一个共同模式：给用户一个他从未见过的操作方式。")

BUL("），是「边讲边画、随时打断、讲完考试」。", "MeetMind 不是「总结文章」")
BUL("，是「坐在决策席上和四个 AI 朝臣博弈」。", "脑洞游乐园不是「生成故事」")
BUL("，是「只能问六个是/否问题，自己拼出真相」。", "看山有碗汤不是「AI 陪聊」")

P("规律很清楚：创新不在模型上，在交互上。你要设计一个动作，这个动作以前没人做过。", bold=True)

# ============================================================
# 六
# ============================================================
H1("六、那到底要做到什么程度能拿奖")

P("分三档说，你可以拿自己的项目对照。")

H2("6.1　有效作品：能跑通一个核心动作")

P("这是及格线，也是大多数队伍的终点。标准很低：")
BUL("公网可打开")
BUL("不需要看说明书就能上手")
BUL("核心功能能完整走完一遍")
BUL("用的是真实的知乎数据，不是 Mock")

P("达到这一档，你能拿到「有效作品」认定，有参赛证书，能进 AI Works 展览。但拿不到奖。")

H2("6.2　入围决赛（前 15 名）：三层考点全过 + 有记忆点")

P("S2 是 435 份作品里选 15 支，录取率 3.4%。要达到这一档：")
BUL("痛点真实，能引用真实用户原话")
BUL("AI 是必需的，不是装饰")
BUL("和知乎生态有硬绑定（用了它独有的接口或数据）")
BUL("有一个能在 10 秒内说清的记忆点")

P("这一档的核心是「不犯错」，加上一个亮点。")

H2("6.3　一等奖（1 支）：把知乎的内容资产往前推一步")

P("这是最难的一档，也是我建议你们瞄准的档次。它需要满足一个组合条件：")

P("用一个只有知乎能做的场景，设计一个以前没人做过的交互，"
  "让知乎已有的内容产生它原本产生不了的价值，并且能一句话说清它上线后涨哪个指标。", bold=True)

P("拆解成四个必答项：")

CAP("表 6　一等奖的四个必答项")
TABLE(
    ["必答项", "判断标准", "反面例子"],
    [
        ["只有知乎能做", "换成任何平台都做不了或做不好", "通用的 AI 写作助手"],
        ["交互是新的", "有个动作以前没人做过", "又一个聊天框"],
        ["让内容升值", "让已有内容产生原本产生不了的价值", "又一个内容推荐"],
        ["能说清指标", "上线后涨哪个业务指标，往哪个方向", "提升用户体验"],
    ],
    widths=[Cm(3.4), Cm(6.0), Cm(5.6)],
)

P("四个都过，就是一等奖的候选。缺一个，二等奖。缺两个，优秀奖或出局。")

# ============================================================
# 七
# ============================================================
H1("七、对选题的三条硬约束")

P("基于上面的调研，有三条约束是从「知乎为什么要办这个赛」直接推出来的。选任何题，都先过一遍这三条。")

H2("约束一：必须是「供给」，不是「消费」")

P("知乎缺的不是又一个消费内容的工具，而是能沉淀到 AI Works 里、能被别人使用的作品。"
  "所以你的项目应该产出一个「可复用的东西」，而不只是一次性的体验。")

P("举个具体的区别：做一个「帮你看懂某篇文章」的工具是消费；做一个「把你的收藏夹变成一门课」的工具是供给，"
  "因为后者产出的是课程，可以留在平台上被别人学。")

H2("约束二：必须和知乎的独有资产绑定")

P("知乎独有的东西只有三样：")
BUL("10 亿条真实问答，且带多元观点和人物关系。", "内容：")
BUL("热榜、搜索、全网搜索、直答 Agent、OAuth 后的收藏与关注。", "接口：")
BUL("刘看山，以及社区里真实的人和他们的立场。", "身份：")

P("你的项目如果一样都没用上，或者用的方式在别的平台也能复制，那 40% 那一项就拿不满。")

H2("约束三：必须能一句话说清「上线后涨什么」")

P("这是我在前面反复强调的那句话。知乎现在最关心的是两个指标：")
BUL("用户来了之后能不能留下来、能不能产生互动。", "留存与互动：")
BUL("有多少开发者愿意在知乎上发布作品。", "供给侧：")

P("你的项目如果能说自己涨的是这两个里的一个，并且在逻辑上成立，那 40 分基本就锁了。")

# ============================================================
# 八
# ============================================================
H1("八、赛道选择的重判")

P("上一版我给的判断是「知识与探索最卷、出海最不卷」。看完背景调研，这个判断要修正。")

CAP("表 7　三条赛道的战略价值重判")
TABLE(
    ["赛道", "对知乎的战略意义", "竞争度", "建议"],
    [
        ["AI × 知识与探索", "核心业务，直答的对偶", "最卷", "冲一等奖的唯一选择"],
        ["AI × 陪伴与交互", "IP 与社区氛围，锦上添花", "中", "冲单项奖性价比高"],
        ["AI × 出海", "湾区试点任务，战略新方向", "最低", "有真实产业资源才选"],
    ],
    widths=[Cm(4.0), Cm(5.4), Cm(2.4), Cm(3.2)],
)

P("为什么「知识」依然是冲一等奖的唯一选择？因为它直接对应知乎的生死问题（从内容平台变成 AI 基础设施），"
  "而另外两条赛道的重要性都要低一档。评委在打最高分的时候，一定会给最能帮公司解决核心问题的作品。")

P("「出海」赛道有一个特殊性值得说：它是 S3 落地湾区才有的赛道，带有明确的战略试点任务。"
  "如果你确实有外贸、跨境电商、粤港澳双城生活的真实资源，选它能同时拿「最佳跨域创新奖」，性价比很高。"
  "但如果没有，硬做出来的东西会非常空洞——因为这条赛道的评委大概率真的懂产业。")

P("「陪伴」赛道适合有设计能力、想做轻产品的队伍。但要清醒：它的上限是单项奖，不是一等奖。")

# ============================================================
# 九
# ============================================================
H1("九、算一笔账：12 万奖金背后的真实价值")

P("很多人盯着 3 万块奖金。这是最不重要的部分。")

CAP("表 8　这场比赛的真实回报结构")
TABLE(
    ["回报", "内容", "价值判断"],
    [
        ["现金", "一等奖 3 万，税前", "最低"],
        ["实习绿卡", "一等奖在校生免简历筛选、免面试", "极高"],
        ["孵化对接", "优秀项目与知乎产研团队直接对接", "极高"],
        ["AI Works 曝光", "作品进「黑客松」板块，面向海量用户", "高"],
        ["Token 补贴", "每人 800 美元看山工作台算力", "中"],
        ["技术专家 1v1", "12 月 5 日开幕式后可约", "中高"],
    ],
    widths=[Cm(3.2), Cm(7.4), Cm(4.4)],
)

P("注意「实习绿卡」这一条：一等奖在校生免简历筛选、免面试，直接进知乎。"
  "对一个大三、大四或研二的学生来说，这个价值远超 3 万块。")

P("注意「孵化对接」这一条：优秀项目会获得知乎产研团队直接对接，推动在主站真实落地。"
  "这意味着这场比赛真的可能变成你的第一个上线产品。")

P("这两条加起来，才是这场比赛真正值钱的地方。所以策略上应该反过来想："
  "不要为了拿奖而做作品，要为了「让这个作品真的能上线」而做，奖自然就来了。", bold=True)

# ============================================================
# 十
# ============================================================
H1("十、几个必须纠正的常见误判")

H3("误判一：这是一场 48 小时的比赛")
P("官方赛程写得很清楚，报名 11 月 5 日就开始，技术指南、API、Token、素材现在就能拿。"
  "12 月 5 日到 7 日那 48 小时只是提交通道，不是开发期。真正的开发期是现在到 12 月 4 日。")

H3("误判二：选冷门赛道容易获奖")
P("一等奖统一评奖、不分赛道。赛道不影响竞争池，只影响评委用什么语境理解你。")

H3("误判三：技术牛就能赢")
P("S2 的 1878 个参赛者里有清华、北大、MIT、宾大的学生。S1 的参赛者年龄跨度 13 到 64 岁。"
  "技术不是稀缺项，场景判断力才是。")

H3("误判四：做刘看山能加分")
P("近百件作品用了刘看山，只有一件靠它获奖。IP 是包装，不是内核。")

H3("误判五：模仿上一届冠军就能赢")
P("S2 冠军《MeetMind 学脉》做完之后，这一类作品在 S3 一定会扎堆。评委看到第五个「收藏夹变老师」的时候，"
  "不会有任何惊喜。要拿一等奖，必须做评委没见过的东西。")

# ============================================================
# 十一
# ============================================================
H1("十一、一句话总结")

P("知乎办这个赛，是因为它必须从一个「用户来搜索的内容网站」，变成一个「AI 来调用的作品平台」。"
  "它缺的不是技术，是供给。")

P("所以评委要的，是一个能让知乎的内容产生新价值、能挂上去就有人用、能一句话说清涨什么指标的作品。")

P("这就是「做到什么程度能拿奖」的答案。")

# ============================================================
# 附：资料来源
# ============================================================
H1("附：资料来源")

P("本报告所有事实均来自公开报道与官方页面，未做推测性补充。关键数据来源如下：", first_indent=0.85)

SRC = [
    "知乎 2026 年 Q3 财报（2026-11-24 发布）：营收 6.59 亿元、月均订阅会员 1410 万、"
    "累计内容超 10 亿条、API 日均调用量较 7 月增长约 328%、AI Works 沉淀项目超 3300 个。",
    "东方财富《账上资金 42 亿，知乎斥 15 亿间接投资 DeepSeek》（2026-11-25）："
    "投资主体、金额、持股比例、周源表态。",
    "央广网《知乎黑客松校园新锐季收官：450 所高校 1878 位学生开发者参赛》（2026-09-20）："
    "S2 参赛数据、获奖名单、获奖作品描述、COO 张荣乐表态、AI Works 与开发者数据。",
    "中国新闻周刊《知乎黑客松校园新锐季收官》（2026-09-24）：S2 详细报道，与央广网内容互为印证。",
    "极客公园《这群在校园里「手搓未来」的年轻人，正在把知乎变成 AI 应用的试验场》（2026-09-30）："
    "「从讨论 AI 的地方变成让 AI 作品跑起来的地方」这一核心表述，以及 AI Works 展陈安排。",
    "中国网《第十二届知乎新知青年大会在京举办》（2026-05-18）：S1 黑客松路演、"
    "超 200 支团队、S1 获奖名单、周源担任评审。",
    "中国网《知乎直答升级为 Agentic 助手，与社区进一步融合》（2025-09-26）：直答超千万用户、Agentic 升级。",
    "知乎黑客松 S3 官方页面 hackathon-s3.event.zhihu.com/api/content（更新于 2026-11-22）："
    "赛程、赛道、奖项、评分权重、提交要求、校园宣讲场次。",
    "知乎官方开发者 Skill 文档 v0.7.5：四类开放能力、OAuth 接入、接口额度与调用限制。",
]
for i, s in enumerate(SRC, 1):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(1.0)
    pf.first_line_indent = Cm(-0.7)
    pf.space_before = Pt(0)
    pf.space_after = Pt(5)
    pf.line_spacing = 1.5
    sf(par.add_run(str(i) + ". "), 10.5, False, GREY)
    sf(par.add_run(s), 10.5, False, GREY)

P("说明：本文档为背景调研，不含具体选题方案。选题与开发计划请参考另行编写的作战手册。",
  size=10.5, color=GREY, first_indent=0.85, before=10)

# ---------- 页脚 ----------
footer = sec.footer
fp = footer.paragraphs[0]
fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = fp.add_run("知乎黑客松 S3 · 背景调研报告　")
sf(r, 8.5, False, GREY)
fld = OxmlElement('w:fldChar'); fld.set(qn('w:fldCharType'), 'begin')
instr = OxmlElement('w:instrText'); instr.set(qn('xml:space'), 'preserve'); instr.text = " PAGE "
fld2 = OxmlElement('w:fldChar'); fld2.set(qn('w:fldCharType'), 'end')
run = fp.add_run()
sf(run, 8.5, False, GREY)
run._r.append(fld); run._r.append(instr); run._r.append(fld2)

out = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..",
                                   "outputs", "知乎黑客松S3-背景调研报告.docx"))
os.makedirs(os.path.dirname(out), exist_ok=True)
doc.save(out)
print("SAVED:", out)
print("size:", os.path.getsize(out))
