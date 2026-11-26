# -*- coding: utf-8 -*-
"""同修 —— 产品方案文档（含比赛背景与执行说明）"""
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


def sf(run, size=12, bold=False, color=DARK, cn=FONT_CN, en=FONT_EN):
    run.font.size = Pt(size)
    run.font.bold = bold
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
      before=0, after=6, line=1.5):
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
        sf(par.add_run(text), size, bold, color)
    return par


def H1(text, before=20, after=8):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.35
    pf.keep_with_next = True
    sf(par.add_run(text), 15, True, BLACK, FONT_HEI)
    return par


def H2(text, before=13, after=5):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.4
    pf.keep_with_next = True
    sf(par.add_run(text), 12.5, True, BLACK, FONT_HEI)
    return par


def BUL(text, head="", size=11.5, level=0):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(0.85 + 0.75 * level)
    pf.first_line_indent = Cm(-0.55)
    pf.space_before = Pt(0)
    pf.space_after = Pt(3)
    pf.line_spacing = 1.45
    sf(par.add_run("— "), size, False, DARK)
    if head:
        sf(par.add_run(head), size, True, DARK)
    sf(par.add_run(text), size, False, DARK)
    return par


def NUM(n, text, head="", size=11.5):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(1.0)
    pf.first_line_indent = Cm(-0.7)
    pf.space_before = Pt(0)
    pf.space_after = Pt(3)
    pf.line_spacing = 1.45
    sf(par.add_run(str(n) + ". "), size, False, DARK)
    if head:
        sf(par.add_run(head), size, True, DARK)
    sf(par.add_run(text), size, False, DARK)
    return par


def TABLE(headers, rows, widths=None, size=10):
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
        pp.paragraph_format.space_before = Pt(1)
        pp.paragraph_format.space_after = Pt(1)
        pp.paragraph_format.line_spacing = 1.25
        sf(pp.add_run(h), size, True, BLACK, FONT_HEI)
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            c = cells[i]
            c.width = widths[i]
            pp = c.paragraphs[0]
            pp.paragraph_format.space_before = Pt(1)
            pp.paragraph_format.space_after = Pt(1)
            pp.paragraph_format.line_spacing = 1.3
            sf(pp.add_run(str(v)), size, False, DARK)
    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 1.0
    sf(sp.add_run(""), 5)
    return t


def CAP(text):
    par = doc.add_paragraph()
    par.paragraph_format.space_before = Pt(5)
    par.paragraph_format.space_after = Pt(2)
    par.paragraph_format.line_spacing = 1.3
    par.paragraph_format.keep_with_next = True
    sf(par.add_run(text), 10.5, True, BLACK, FONT_HEI)


# ============ 封面 ============
ti = doc.add_paragraph()
ti.alignment = WD_ALIGN_PARAGRAPH.CENTER
ti.paragraph_format.space_before = Pt(40)
ti.paragraph_format.space_after = Pt(8)
sf(ti.add_run("同修"), 30, True, BLACK, FONT_HEI)

st = doc.add_paragraph()
st.alignment = WD_ALIGN_PARAGRAPH.CENTER
st.paragraph_format.space_after = Pt(6)
sf(st.add_run("收藏夹是坟场，技能树是资产"), 14, False, DARK, FONT_HEI)

st2 = doc.add_paragraph()
st2.alignment = WD_ALIGN_PARAGRAPH.CENTER
st2.paragraph_format.space_after = Pt(4)
sf(st2.add_run("知乎黑客松 S3·湾区共创季　参赛产品方案"), 12, False, DARK)

st3 = doc.add_paragraph()
st3.alignment = WD_ALIGN_PARAGRAPH.CENTER
st3.paragraph_format.space_after = Pt(30)
sf(st3.add_run("含比赛背景、评分要点、执行注意事项（供开发与协作模型直接使用）"), 10.5, False, GREY)

# ============ 一、产品定义 ============
H1("一、产品是什么", before=0)

P("一句话：把知乎收藏夹变成可验证、可累积、可展示的技能资产。")

P("知乎每天发生几百万次收藏，其中绝大多数再也不会被打开。用户以为自己「收藏了就是学会了」，"
  "但实际上什么都没得到——这是全社区规模最大的知识幻觉。")

P("同修把每一次「读完并验证」变成一张技能卡，技能卡聚合成技能树，技能树带来等级与可展示的能力证明。"
  "它第一次让知乎能向用户交付一个明确的东西：成长。")

H2("产品定位")
BUL("不是又一个 AI 总结工具，也不是聊天机器人皮套。", "边界：")
BUL("是「阅读 → 验证 → 资产」的闭环系统，聊天界面只是载体。", "内核：")
BUL("知乎用户里收藏了几十上百篇文章却一篇没读完的人。", "目标用户：")

H2("产品名与口号")
P("同修（同学，同修）。", bold=True)
P("口号：收藏夹是坟场，技能树是资产。")

# ============ 二、为什么能拿一等奖 ============
H1("二、为什么能拿一等奖（对照评分表）")

P("本赛初审评分：AI 场景价值 40%、创新度 25%、完成度 25%、产品体验与设计感 10%。"
  "决赛另加「计划书和演示环节」7%。一等奖统一评奖、不分赛道，仅 1 支。")

CAP("表 1　同修对四个评审维度的应答")
TABLE(
    ["评审维度", "同修的回答"],
    [
        ["AI 场景价值 40%", "解决知乎核心痛点（收藏吃灰、用户无成长感）；依赖知乎独有的收藏 / 关注 / 内容数据，换任何平台做不了；落地即「收藏回流率 + 次周留存 + 能力证明分享数」三个可量化的指标"],
        ["创新度 25%", "「被 AI 引用原文追问，答错被引用原文反驳」的验证动作，市面上没有；把学习验证产品化，而不是做又一个总结器"],
        ["完成度 25%", "Demo 只做一个核心循环，做到不白屏、不断链、空数据有降级提示；额度耗尽有兜底"],
        ["产品体验 10%", "微信式聊天零学习成本；人格切换与皮肤系统；点亮技能树的即时反馈"],
    ],
    widths=[Cm(3.6), Cm(11.4)],
)

P("战略层的加分项：前两届冠军（S1《人生样本库》、S2《MeetMind 学脉》）都在做「把知乎已有内容往前推一步」。"
  "同修继承了这条获奖基因：S2 冠军把收藏夹变成老师，同修把收藏夹变成可验证的资产——是它的下一代。")

# ============ 三、比赛背景与注意事项 ============
H1("三、比赛背景与注意事项（供执行模型阅读）")

P("本节写给任何参与本项目开发或文案工作的模型。请先读完本节再动手，可避免方向性错误。")

H2("3.1　这是一场什么比赛")
P("知乎黑客松 S3·湾区共创季。主办方目标：招募能在知乎生态内落地的 AI 应用，"
  "把知乎从「讨论 AI 的地方」变成「让 AI 作品跑起来的地方」。评委要的不是技术炫技，"
  "是「能不能挂到知乎上并且有人用」。")

H2("3.2　关键时间（今天是 2026-11-26）")
TABLE(
    ["节点", "时间", "含义"],
    [
        ["报名截止", "12.04 23:59", "全员必须在此之前完成报名"],
        ["提交窗口", "12.05 10:00 — 12.07 10:00", "仅 48 小时，过点不接受任何修改替换"],
        ["初审", "12.07 — 12.11", "知乎业务线负责人滚动评分，前 15 名进决赛"],
        ["决赛路演", "12.19", "深圳线下或线上，5 分钟 Demo + 3 分钟 Q&A"],
    ],
    widths=[Cm(3.2), Cm(5.6), Cm(6.2)],
)
P("真正的开发期是现在到 12.04。12.05–12.07 只做提交、录屏、部署、计划书定稿。", bold=True)

H2("3.3　可用资源与限制")
BUL("热榜 100 次/天、直答 Agent 100 次/天、知乎搜索 5000 次/天、全网搜索 5000 次/天。", "官方 API 额度：")
BUL("获取当前账号的收藏、关注、创作列表；登录接入走 OAuth。", "OAuth：")
BUL("每人 800 美元看山工作台 Token，报名后领取。", "算力补贴：")
BUL("刘看山三视图与动态素材官方提供，仅比赛期间可用。", "IP 素材：")
BUL("官方 Skill 包内含全部接口契约，直接交给 Agent 使用。", "官方 Skill：")
BUL("热榜与直答额度极低，所有请求必须做服务端缓存与去重；额度耗尽必须返回友好降级提示（这是官方提交检查明文项）。",
   "硬约束：")

H2("3.4　提交要求")
BUL("必交：可运行体验链接（评委无本地环境直接操作）+ 产品说明计划书（初审重点材料）。", )
BUL("选交加分：代码仓库（GitHub/Gitee）+ 演示视频。", )
BUL("网页类推荐接入知乎 OAuth；设登录功能的需提供测试账号。", )

H2("3.5　合规红线（违反直接出局）")
NUM(1, "App Key / Access Secret / OAuth Token 不得出现在源码、前端、日志、截图、视频中。")
NUM(2, "禁止刷赞、多账号、灌水、批量调用接口发布内容。")
NUM(3, "作品须为团队独立创作；开源组件可用，核心功能不得搬运；保留开发日志与 AI 交互记录（可做成计划书附录加分）。")
NUM(4, "已获奖或已公开发布的项目不得参赛。")

H2("3.6　评委口味")
P("初审评委是知乎内部业务线负责人，他们问的问题是：这项目能不能长在我负责的业务线上，帮我涨一个指标。"
  "因此计划书里必须写「若在站内上线，预期把 X 指标从 A 提到 B」，禁止出现「提升用户体验」这类空话。")

# ============ 四、核心机制 ============
H1("四、核心机制：三档验证")

P("这是整个产品的逻辑地基。用户的「吸收」必须被验证，不能靠停留时长或收藏次数推定。")

CAP("表 2　三档验证")
TABLE(
    ["档位", "用户动作", "耗时", "验证的是"],
    [
        ["轻", "AI 反问一句，用户用自己的话回答", "30 秒", "有没有读懂"],
        ["中", "从三个候选中挑出误区，说明错在哪", "1 分钟", "能不能区分"],
        ["重", "用自己的话讲给 AI 听，AI 找漏洞", "3 分钟", "会不会运用"],
    ],
    widths=[Cm(2.0), Cm(7.6), Cm(2.2), Cm(3.2)],
)

P("机制要点：")
NUM(1, "AI 的追问必须引用原文具体段落；用户答错时，AI 用原文反驳。", "原文锚点：")
NUM(2, "抛弃停留时长指标；用「读完 + 主动标记困惑点」作为阅读完成的判据。", "不用伪指标：")
NUM(3, "回答评分用关键词命中 + 语义相似度双通道，通过率校准到 60%–80%（太易无意义，太难挫败）。", "通过率：")
NUM(4, "每次验证结束后 AI 指出一条用户没意识到的盲区，盲区本身也是技能卡的一部分。", "盲区反馈：")

P("原文锚点一举三得：防刷（抛套话会被追问击穿）、防幻觉（每句论断可溯源）、可评测（准确率指标可计算）。"
  "这是本项目最重要的技术亮点，要在演示中主动展示。")

# ============ 五、成长系统 ============
H1("五、成长系统：从技能卡到能力证明")

P("经验值不是「攒够送皮肤」的手游逻辑，而是「资产累积」：")

CAP("表 3　成长三层")
TABLE(
    ["层级", "内容", "作用"],
    [
        ["技能卡", "原文锚点 + 用户理解 + AI 指出的盲区", "最小资产单元"],
        ["技能树", "技能卡按主题自动聚类（后台用知识图谱，前台呈现为可点亮的节点）", "可视化积累"],
        ["等级与权益", "等级解锁「使用权」：5 级请先生讲新文、12 级导出能力证明", "长期目标"],
    ],
    widths=[Cm(2.8), Cm(8.0), Cm(4.2)],
)

P("「能力证明」是本产品的战略落点：一份可分享、可挂在知乎主页上的成绩单。"
  "它让同修与知乎的核心资产（个人主页、创作者身份）发生硬绑定——这是「AI 场景价值」40 分最硬的一条。")

H2("技能卡样例（演示用）")
P("《费曼学习法：为什么教是最好的学》")
BUL("【原文锚点】第 3 段：「如果你不能向一个孩子解释清楚，说明你自己也没懂。」", size=11)
BUL("【你的理解】把知识用自己的话讲一遍，卡壳的地方就是没学会的地方。", size=11)
BUL("【AI 指出的盲区】你只讲了「讲」，漏了「简化」——费曼技巧要求去掉术语重新组织，而不是背诵原句。", size=11)

# ============ 六、人格层 ============
H1("六、人格层：一个内核，三种教学法")

P("产品不做性别二分。开场让用户选的是「人格」，即教学法；三种人格气质从亦师亦友自然滑向赛博恋人。")

CAP("表 4　三种人格")
TABLE(
    ["人格", "教学法", "一句话人设", "适用人群"],
    [
        ["先生", "苏格拉底式追问，不直接给答案", "你答不上来我才高兴，答上来我更高兴", "想真的学会的人"],
        ["同伴", "共读、吐槽、互相出题", "这篇我也没全懂，咱俩一起啃", "需要有人陪着的人"],
        ["恋人", "先接情绪再讲知识，语音温柔", "累了吗？这篇我替你读了一半", "需要被肯定的人"],
    ],
    widths=[Cm(1.8), Cm(4.6), Cm(5.4), Cm(3.2)],
)

P("要点：")
NUM(1, "一个引擎三套 system prompt，共享同一套验证与技能数据；语气差异靠 prompt 模板 + 语音音色实现。", "技术实现：")
NUM(2, "用户反馈（太啰嗦/再狠一点/温柔点）微调语气参数，一周后 AI 变成用户专属的那一个。", "人格可培养：")
NUM(3, "恋人模式允许全套乙游式体验：语音、立绘、语气一致；这是产品的一档，不是独立产品。", "乙游要素保留：")
NUM(4, "在设置中随时切换，切换不影响已积累的技能资产。", "可切换：")

# ============ 七、UI 与形象 ============
H1("七、UI 与形象")

BUL("微信/QQ 式聊天界面：左侧 AI 气泡，右侧用户气泡，零学习成本。", "聊天界面：")
BUL("长按任何 AI 消息可查看它引用的原文段落——这是别人做不了的动作，演示时必须出现。", "专属交互：")
BUL("书斋（先生）/ 夜航（同伴）/ 糖纸（恋人）三个默认皮肤包；后续可解锁更多。", "默认皮肤：")
BUL("刘看山做「同桌」角色，常驻技能树旁；它是加分项不是决定项，不承担主形象。", "IP 使用：")
BUL("不用网络梗形象（如奶龙、大肥鱼），有版权风险且不是知乎资产。", "形象禁忌：")

# ============ 八、开场三十秒 ============
H1("八、开场三十秒（Demo 的第一幕）")

P("评委点开链接的第一眼，产品全部价值必须演示完毕。剧本如下：")

P("第一幕：进入即看到用户自己的收藏夹（演示用预置账号）。AI 从 187 天前收藏的一篇文章上亮起标记：", bold=True)

QUOTE_TXT = "「这篇你收藏了 187 天，一直没读完。要不要我现在用三分钟讲给你听——讲完，我问你一个问题？」"

par = doc.add_paragraph()
par.paragraph_format.left_indent = Cm(1.2)
par.paragraph_format.right_indent = Cm(1.0)
par.paragraph_format.space_before = Pt(4)
par.paragraph_format.space_after = Pt(3)
par.paragraph_format.line_spacing = 1.5
sf(par.add_run(QUOTE_TXT), 11.5, False, GREY)

P("这一句话演示完三个东西：它知道你的过去（数据能力）、它关心你有没有学会（验证机制）、"
  "它给你立刻可做的动作（低门槛）。比任何功能列表都有力。")

P("第二幕：用户答对 → 技能卡弹出 → 技能树点亮一个节点 → 等级条 +1。整个闭环 30 秒走完。")

# ============ 九、技术架构 ============
H1("九、技术架构")

CAP("表 5　模块划分")
TABLE(
    ["模块", "实现", "依赖"],
    [
        ["收藏数据层", "OAuth 收藏接口 + 演示账号预置数据", "官方用户数据 API"],
        ["文章理解", "原文分段 → LLM 生成讲稿、追问、误区题", "任意大模型 + Token 补贴"],
        ["验证引擎", "关键词 + 语义双通道评分，原文锚点反驳", "同上游"],
        ["技能卡 / 技能树", "卡片生成 + 主题聚类（图谱仅作后台）", "本地或轻量服务"],
        ["人格引擎", "三套 system prompt + 语气参数微调", "无"],
        ["前端", "单页 H5，聊天式布局，移动优先", "CloudBase / AiWorks 部署"],
    ],
    widths=[Cm(3.4), Cm(7.6), Cm(4.0)],
)

P("架构原则：能静态就静态，能缓存就缓存。热榜和直答额度极低，服务端必须做缓存与去重。"
  "OAuth 的 Token 只在服务端，前端只拿会话 Cookie。")

# ============ 十、开发计划 ============
H1("十、开发计划与 Demo 范围")

H2("10.1　Demo 范围（先做这个）")
NUM(1, "开场三十秒：旧收藏唤醒 → 三分钟讲解 → 反问")
NUM(2, "三档验证各一次，含原文锚点反驳")
NUM(3, "技能卡生成 + 技能树点亮 + 等级条变化")
NUM(4, "三种人格切换，语气差异肉眼可见")
NUM(5, "全部用预置演示数据，OAuth 接演示账号")

H2("10.2　冲刺顺序（按天）")
TABLE(
    ["日期", "任务"],
    [
        ["11.26–11.27", "定稿方案 + Demo 骨架（聊天流、开场三十秒）"],
        ["11.28–11.30", "三档验证引擎 + 技能树"],
        ["12.01–12.02", "人格引擎三套语气 + 皮肤三套"],
        ["12.03", "OAuth 接入（演示账号）+ 部署上线"],
        ["12.04", "计划书定稿 + 内部全流程验收"],
        ["12.05 10:00", "开幕后立即提报占位，进广场曝光"],
        ["12.07 10:00", "截止，不再改动"],
    ],
    widths=[Cm(4.0), Cm(11.0)],
)

# ============ 十一、风险与砍掉清单 ============
H1("十一、风险清单与砍掉清单")

H2("11.1　风险")
TABLE(
    ["风险", "对策"],
    [
        ["LLM 幻觉（讲稿与原文不符）", "每句论断带原文锚点；锚点抽查进评测集"],
        ["验证通过率失控（全过或全挂）", "评分阈值校准；上线前用 50 条样本人工标注"],
        ["API 额度耗尽导致 Demo 白屏", "服务端缓存 + 降级提示 + 预生成数据兜底"],
        ["评委打开链接白屏", "静态资源走 CDN；提交前三人独立冷启动验收"],
        ["同质化（收藏夹变老师类作品扎堆）", "强调「可验证资产」与「能力证明」，与 S2 冠军拉开代差"],
    ],
    widths=[Cm(6.2), Cm(8.8)],
)

H2("11.2　砍掉清单（已从原始想法中移除）")
NUM(1, "停留时长达标 → 改为「读完 + 标记困惑点」")
NUM(2, "开场选性别 → 改为选人格（三种教学法）")
NUM(3, "经验值送会员 → 改为等级解锁使用权")
NUM(4, "独立娱乐游戏模块 → 降级为验证后的奖励反馈")
NUM(5, "前台知识图谱可视化 → 图谱只做后台聚类，前台只呈现技能树")
NUM(6, "网络梗形象（奶龙/大肥鱼）→ 改为书斋/夜航/糖纸皮肤包 + 刘看山同桌")

# ============ 附 ============
H1("附：给评委的一句话")

P("「知乎每天有几百万次收藏，几乎全部石沉大海。同修把每一次收藏变成可验证、可累积、"
  "可展示的技能资产——这是知乎第一次能向用户交付『成长』，也是收藏夹第一次从坟场变成资产池。」",
  bold=True)

out = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..",
                                   "outputs", "同修-产品方案文档.docx"))
os.makedirs(os.path.dirname(out), exist_ok=True)
doc.save(out)
print("SAVED:", out)
print("size:", os.path.getsize(out))
