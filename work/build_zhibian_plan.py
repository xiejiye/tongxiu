# -*- coding: utf-8 -*-
"""生成《知辩（ZhiBian）· 产品说明计划书》旗舰正式 Word 版（知乎黑客松 S3 · 赛道一）"""
import tempfile
from pathlib import Path
from PIL import Image
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT = Path(__file__).resolve().parent.parent
OUT_DOCX = ROOT / "outputs" / "知辩-计划书.docx"
ICON_PNG = ROOT / "outputs" / "提交素材" / "知辩-ICON-1024.png"
ICON_WEBP = ROOT / "web" / "assets" / "icons" / "zhibian_prism.webp"
COVER_PNG = ROOT / "outputs" / "提交素材" / "知辩-封面-1920x1080.png"

EVIDENCE_DIR = Path(
    r"C:\Users\HP\.gemini\antigravity\brain\c8e60841-6fdc-44d1-b5a5-5c5b517574d9"
    r"\browser_evidence\ab80e91b-5d8f-4510-93d4-f14549e28cb4"
)
SHOT_FEED = EVIDENCE_DIR / "final_step_258.png"
SHOT_RT = EVIDENCE_DIR / "final_step_268.png"
SHOT_MOB = EVIDENCE_DIR / "final_step_248.png"

NAVY = RGBColor(0x0F, 0x17, 0x2A)
ZHIHU_BLUE = RGBColor(0x00, 0x66, 0xDB)
INK = RGBColor(0x1E, 0x29, 0x3B)
MUTED = RGBColor(0x47, 0x55, 0x69)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
FONT_CN = "微软雅黑"
FONT_EN = "Segoe UI"

doc = Document()
sec = doc.sections[0]
sec.page_width = Cm(21.0)
sec.page_height = Cm(29.7)
sec.top_margin = Cm(2.0)
sec.bottom_margin = Cm(2.0)
sec.left_margin = Cm(2.2)
sec.right_margin = Cm(2.2)
CONTENT_W = Cm(16.6)

sec.different_first_page_header_footer = True
hdr = sec.header.paragraphs[0]
hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
r_hdr = hdr.add_run("知辩（ZhiBian）· 产品说明计划书 ｜ 知乎黑客松 S3 · AI × 知识与探索")
r_hdr.font.size = Pt(8.5)
r_hdr.font.color.rgb = MUTED
r_hdr.font.name = FONT_CN

ftr = sec.footer.paragraphs[0]
ftr.alignment = WD_ALIGN_PARAGRAPH.CENTER
r_ftr = ftr.add_run("刷知乎真知 · 辩底层逻辑 ｜ 打造 AI 时代知乎高认知留存与电子生命生态")
r_ftr.font.size = Pt(8.5)
r_ftr.font.color.rgb = MUTED
r_ftr.font.name = FONT_CN


def sf(run, size=10.5, bold=False, color=INK, cn=FONT_CN, en=FONT_EN):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    run.font.name = en
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.append(rFonts)
    rFonts.set(qn("w:eastAsia"), cn)
    rFonts.set(qn("w:ascii"), en)
    rFonts.set(qn("w:hAnsi"), en)
    return run


def shade(el, hexcolor):
    pr = el._element.get_or_add_pPr() if hasattr(el, "paragraph_format") else el._element.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hexcolor)
    pr.append(shd)


def left_bar(par, color="0066DB", sz="24", space="10"):
    pPr = par._element.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    b = OxmlElement("w:left")
    b.set(qn("w:val"), "single")
    b.set(qn("w:sz"), sz)
    b.set(qn("w:space"), space)
    b.set(qn("w:color"), color)
    pbdr.append(b)
    pPr.append(pbdr)


def P(text="", size=10.2, bold=False, color=INK, align=None, before=0, after=5, line=1.46):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if align is not None:
        par.alignment = align
    if text:
        sf(par.add_run(text), size, bold, color)
    return par


def CALLOUT(title, text, bg="EFF6FF", border="0066DB"):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(6)
    pf.space_after = Pt(8)
    pf.left_indent = Cm(0.35)
    pf.right_indent = Cm(0.25)
    pf.line_spacing = 1.46
    shade(par, bg)
    left_bar(par, color=border, sz="24", space="10")
    if title:
        sf(par.add_run(title + "\n"), 10.5, True, ZHIHU_BLUE)
    sf(par.add_run(text), 9.8, False, INK)
    return par


def H1(text, before=15, after=6):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.keep_with_next = True
    left_bar(par, color="0066DB", sz="24", space="8")
    sf(par.add_run(text), 13.8, True, NAVY)
    return par


def H2(text, before=10, after=4):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.keep_with_next = True
    sf(par.add_run(text), 11.2, True, ZHIHU_BLUE)
    return par


def BUL(head, text):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(0.65)
    pf.first_line_indent = Cm(-0.42)
    pf.space_before = Pt(0)
    pf.space_after = Pt(4)
    pf.line_spacing = 1.45
    sf(par.add_run("▸ "), 10.2, True, ZHIHU_BLUE)
    if head:
        sf(par.add_run(head), 10.2, True, NAVY)
    sf(par.add_run(text), 10.2, False, INK)
    return par


def TABLE(headers, rows, col_widths=None, size=9.2):
    t = doc.add_table(rows=1, cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    tblPr = t._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{side}")
        e.set(qn("w:val"), "single")
        e.set(qn("w:sz"), "4")
        e.set(qn("w:space"), "0")
        e.set(qn("w:color"), "CBD5E1")
        borders.append(e)
    tblPr.append(borders)
    if col_widths is None:
        col_widths = [CONTENT_W / len(headers)] * len(headers)

    hdr_row = t.rows[0]
    trPr = hdr_row._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trPr.append(th)
    for i, h in enumerate(headers):
        cell = hdr_row.cells[i]
        cell.width = col_widths[i]
        shade(cell, "0066DB")
        pp = cell.paragraphs[0]
        pp.paragraph_format.space_before = Pt(4)
        pp.paragraph_format.space_after = Pt(4)
        pp.paragraph_format.line_spacing = 1.25
        sf(pp.add_run(h), size, True, WHITE)

    for ridx, row in enumerate(rows):
        cells = t.add_row().cells
        bg = "F8FAFC" if ridx % 2 == 1 else "FFFFFF"
        for i, val in enumerate(row):
            cell = cells[i]
            cell.width = col_widths[i]
            shade(cell, bg)
            pp = cell.paragraphs[0]
            pp.paragraph_format.space_before = Pt(3.5)
            pp.paragraph_format.space_after = Pt(3.5)
            pp.paragraph_format.line_spacing = 1.32
            sf(pp.add_run(str(val)), size, i == 0, NAVY if i == 0 else INK)

    P("", after=3)
    return t


def ADD_IMG(img_path, width_cm, caption):
    if not img_path.exists():
        return
    par = doc.add_paragraph()
    par.alignment = WD_ALIGN_PARAGRAPH.CENTER
    par.paragraph_format.space_before = Pt(6)
    par.paragraph_format.space_after = Pt(2)
    par.paragraph_format.keep_with_next = True
    par.add_run().add_picture(str(img_path), width=Cm(width_cm))
    if caption:
        cap = doc.add_paragraph()
        cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cap.paragraph_format.space_before = Pt(0)
        cap.paragraph_format.space_after = Pt(7)
        sf(cap.add_run(caption), 8.8, False, MUTED)


# ==================== 封面 ====================
tmp_icon_png = None
icon_src = ICON_PNG if ICON_PNG.exists() else ICON_WEBP
if icon_src.exists():
    if icon_src.suffix.lower() == ".webp":
        tmp_icon_png = Path(tempfile.gettempdir()) / "zhibian_prism_cover.png"
        Image.open(icon_src).convert("RGBA").save(tmp_icon_png, "PNG")
        icon_use = tmp_icon_png
    else:
        icon_use = icon_src
    ip = doc.add_paragraph()
    ip.alignment = WD_ALIGN_PARAGRAPH.CENTER
    ip.paragraph_format.space_before = Pt(8)
    ip.paragraph_format.space_after = Pt(4)
    ip.add_run().add_picture(str(icon_use), width=Cm(2.1))

P("知辩（ZhiBian）", size=26, bold=True, color=NAVY, align=WD_ALIGN_PARAGRAPH.CENTER, before=2, after=2)
P("刷知乎真知 · 辩底层逻辑", size=13.5, bold=True, color=ZHIHU_BLUE, align=WD_ALIGN_PARAGRAPH.CENTER, before=0, after=4)
P("用抖音级认知多巴胺引擎与电子生命生态，重塑知乎在 AI 时代的高认知护城河", size=10.8, bold=False, color=MUTED, align=WD_ALIGN_PARAGRAPH.CENTER, before=0, after=8)

if COVER_PNG.exists():
    ADD_IMG(COVER_PNG, 15.8, "")

TABLE(
    ["项目维度", "核心信息"],
    [
        ["参赛赛事与赛道", "知乎黑客松 S3 · 湾区共创季 ｜ 赛道一「AI × 知识与探索」"],
        ["一句话定位", "「抖音级 0ms 刷知乎认知流 + 1v1 评论实战 + 导播式 10+N 看山圆桌 + UGC 电子生命工坊」动态思辨引擎"],
        ["线上体验地址", "https://unconscious-barnacle-d0a0b6a8693-1551525248.tcloudbaseapp.com/tongxiu-web/"],
        ["开源代码仓库", "https://github.com/xiejiye/cognitive-cultivation"],
        ["真实能力接入", "知乎 OAuth 登录（App ID 1227，端到端实测通过）｜知乎站内搜索（5000次/天）｜实时热榜｜本人真实收藏｜知乎直答容灾链路"],
        ["战略与架构价值", "为知乎探索 AI 时代「高认知人群留存 + 电子生命生态」新范式；底层 8-Port 零耦合架构可供知乎官方直接吸收"],
    ],
    col_widths=[Cm(3.6), Cm(13.0)],
    size=9.2,
)

CALLOUT(
    "致评委：为什么「知辩」虽是 48 小时稚嫩原型，却直指知乎未来十年的战略护城河？",
    "1. 像 B 站凭借二次元与中长视频文化生态在 AI 时代屹立不倒一样，知乎的终极护城河是「高认知群体交互与思辨生态」；\n"
    "2. AI 认知提纯带宽已远超人类单次阅读速度——「刷知乎」首次用抖音级算法上瘾机制服务高认知成长，把低频“收藏吃灰”变成高频“认知多巴胺”；\n"
    "3. 电子生命（AI Persona）必成 AI 时代主流——从当前 10 位看山透镜 + 10 秒捏出《十日终焉》齐夏，延伸出「知乎官方人格 × 高赞答主数字分身 × 用户自造电子生命广场」的三层生态蓝图。",
)

doc.add_page_break()

# ==================== 一、破题与 B 站护城河类比 ====================
H1("一、破题：为什么 B 站在 AI 时代屹立不倒，知乎同样可以？", before=0)
P("我们首先保持坦诚：作为黑客松短周期内诞生的作品，「知辩」当下的界面细节、算法规模与交互打磨仍显稚嫩与拙劣。但这款原型背后验证的底层思路，回答的是知乎在生成式 AI 时代最核心的战略命题——当通用 AI 把「静态标准答案」彻底免费化之后，知乎凭什么持续增长并牢牢锁住高价值用户？")

CALLOUT(
    "核心战略类比：B 站的二次元/中长视频生态 vs 知乎的高认知思辨生态",
    "大模型和短视频没有摧毁 B 站，反而凸显了 B 站的不可替代性——因为 B 站沉淀的不是冷冰冰的“知识点”，而是强认同的 UP 主人格、弹幕共鸣与文化圈层。\n"
    "知乎同样如此！通用 AI 搜索可以秒给一段正确却无聊的标准答案，却永远无法替代「在多元真实思想的激烈碰撞中，突然看穿底层逻辑的智力快感」。知乎在 AI 时代绝不该沦为大模型的免费语料库，而应借助 AI 成为中国互联网不可替代的「高认知群体交互与留存生态」。",
)

H2("当下知乎高认知生态的三重结构性损耗")
BUL("消费门槛损耗（长文反人性，收藏成墓地）：", "短视频的 3 秒即时反馈拉高了阅读长文的心理成本。高认知用户在知乎遇到干货随手点「收藏」却永不打开（实测本人 35 篇真实收藏最久沉睡 178 天），缺少“打开 1 分钟就能爽到”的高频入口。")
BUL("互动质量损耗（评论区情绪化，理性者沉默）：", "面对评论区的偷换概念与情绪抬杠，普通用户“想反驳却懒得写长文、吵一轮就心累退出”，优质思辨供给持续流失。")
BUL("关系沉淀损耗（看完即走，缺少电子生命陪伴）：", "传统问答是“人找文章”的静态消费；进入 AI 时代，若不能把沉淀十年的高质量文字激活为有观点、有性格、可长期陪伴的「电子生命」，社区高频留存仍将受限。")

# ==================== 二、战略支柱一：刷知乎 ====================
H1("二、核心战略支柱一：「刷知乎」—— 用抖音级算法，让用户对「认知升级」上瘾")
P("市面上大量 AI 知识工具仍在做「丢进一篇文章总结大纲」的静态苦差事，而「知辩」将「🔥 刷知乎（0ms 极速思辨流）」放在全站最核心的战略位置——用现代推荐算法最强的成瘾机制，反哺知乎最高价值的高认知内容消费。")

H2("2.1 底层洞察：AI 认知带宽已远超人类，把“啃长文”变成“认知多巴胺”")
P("用户不是讨厌思考，而是厌恶「付出了 10 分钟枯燥阅读，却换不来一次洞见刺激」的漫长延迟。今天 AI 的观点提纯、逻辑拆解与反常识重构能力，在单次信息密度上已经远超人类自然阅读带宽。「知辩」的「刷知乎」模块正是抓住这一点，完成三大机制突破：")
BUL("1. 杂志级原文精读为主，争议按需展开：", "以大字号（16px）呈现「📖 原文在讲什么（120–210 字结构化精读 + 3 条核心要点）」与「⚡ AI 锐评金句」；将「💬 多方争议透视」收进评论区式折叠抽屉（按 C 或点击展开），阅读聚焦不杂乱。")
BUL("2. 抖音级 0ms 秒切 + 全套快捷键体验：", "首创「前端预载队列（<3ms 出卡）+ 后台 LLM 异步精炼」双阶段架构，右侧竖排互动图标下方直接标出快捷键角标（Space 下一篇 / F 爽到了 / L 点赞 / C 争议 / D 去辩论 / R 圆桌），丝滑沉浸不打扰。")
BUL("3. 工业界混合在线推荐引擎（静默后台运行）：", "参考 GitHub 开源范式（contextualbandits / MMR），实装「折扣 Beta-Thompson Sampling + LinUCB 多维上下文打分 + MMR（λ=0.72）多样性重排 + 抖音级停留时长隐式反馈（>8s 读完切走记正反馈、<2.5s 秒划记负反馈）」，后台静默优化，绝不向普通用户暴露杂乱算法面板。")

ADD_IMG(SHOT_FEED, 15.2, "图 1：「刷知乎」0ms 极速思辨流公网实机截图（真实原文溯源 + AI 锐评 + 多方争议透视 + 抖音式竖排互动栏）")

H2("2.2 「刷知乎」的未来宏大演进：知乎高认知人群留存的核心引擎")
TABLE(
    ["演进维度", "当前「知辩」0.1 原型（已上线）", "未来知乎官方级演进愿景", "对知乎的长期业务价值"],
    [
        ["推荐算法", "在线 UCB1 Bandit（70% 利用 + 30% 探索）+ L1–L4 标签", "「认知最近发展区（ZPD）」推荐引擎：融合停留时长、划走速率、爽到了、辩论胜率与圆桌点名偏好，只推“比当前认知刚好高半阶、点破即爽”的内容", "打破“越刷越蠢”的短视频陷阱，让知友每天收获可感知的智力愉悦，大幅拉升 DAU 与高认知人群 30 日留存"],
        ["呈现形态", "三段式文字思辨卡片流", "多模态认知流：万字神贴自动转为 3 秒反常识金句卡、动态逻辑脉络图、双视角滑卡，以及通勤语音听辩流（90 秒听完多方激辩）", "击穿知乎长文阅读门槛，将低频“搜索/吃灰”消费改造成早晚通勤、睡前高频打开的习惯性认知娱乐"],
        ["生态反哺", "零伪造数据；右上角直达知乎原文与评论区", "轻刷导流 + 深度闭环：30 秒刷出兴趣 → 一键展开知乎完整回答/盐选专栏 → 顺手关注答主或带论据回评论区参与讨论", "不仅不截流，反而成为知乎专业答主、长回答与盐选会员的超级转化漏斗"],
    ],
    col_widths=[Cm(2.3), Cm(3.9), Cm(5.6), Cm(4.8)],
    size=8.9,
)

# ==================== 三、战略支柱二：电子生命生态 ====================
H1("三、核心战略支柱二：人格矩阵 → 「电子生命（Digital Life）」宏大愿景")
P("如果说「刷知乎」解决的是高频打开与认知爽感，那么「知辩」的另一大原创支柱——「🪑 10+N 人格看山圆桌」与「✨ UGC 自定义人格工坊」——则直接押注 AI 时代最确定的终极浪潮：电子生命（AI Persona / Digital Life）必将成为未来互联网的主流内容与社交形态。")

H2("3.1 当前已跑通的 0.1 火种：导播式 10+N 圆桌 + 10 秒造出「齐夏」")
BUL("导播式 10+N 人格看山圆桌：", "原创 10 位差异化认知透镜，按知识探索逻辑分为上排「🔬 理性拆解透镜」（文言先生/纪沉/陆铮/苏瑾/阿修）与下排「⚡ 大众破壁透镜」（贴吧老哥/串子齐乐/绵绵/林屿/月见）。用户化身主持人，点击任意人格头顶实时冒出的「💭 想法气泡」请其发言，发言结束瞬间全场其余人格立刻针对刚才观点刷新反击想法，变被动阅读为全场连锁导播！")
BUL("UGC 自定义人格工坊（10 秒锻造任意灵魂）：", "开发者永远做不完所有人格。用户只需输入喜欢的角色（如《十日终焉》齐夏、鲁迅、查理·芒格）或粘贴 2–5 句台词 / 知乎高赞答主段落，AI 10 秒提炼其思维模型与声线，一键入席圆桌特邀席位、进辩论场帮你出招、进人格共读 1v1 深聊。")

ADD_IMG(SHOT_RT, 15.2, "图 2：「10+N 看山圆桌」+ UGC 现场锻造《十日终焉》齐夏入席发言公网实机截图（一屏全览 + 全场连锁气泡）")

H2("3.2 面向未来的「知乎三层电子生命生态」蓝图")
CALLOUT(
    "第一层 · 知乎官方专属人格 IP 矩阵（平台级文化图腾）",
    "在现有 10 位认知透镜之上，知乎可结合刘看山与十余年社区梗文化，孵化官方标志性思辨电子生命家族（如知乎首席逻辑官、硬核科技官、人文史官、人间清醒嘴替），成为类似 B 站官方虚拟文化符号般的知乎独有精神名片。",
)
CALLOUT(
    "第二层 · 知乎高赞答主的「官方授权认知分身」（创作者新基建与新变现）",
    "知乎手握中文互联网最珍贵的领域专家与高赞答主语料资产。未来经答主授权，可基于其历史回答与专栏一键铸造专属「认知数字分身」：答主休息时，其电子生命 7×24 小时在圆桌与评论区陪读者辩论、拆解热点，并在每次发言挂载答主真实主页、精选回答与盐选专栏——让好思想永不停歇，开创答主涨粉与付费思辨陪练的全新商业化通路！",
    bg="F0FDF4", border="16A34A",
)
CALLOUT(
    "第三层 · 用户自造 UGC 电子生命工坊 & 「知乎人格广场（Persona Hub）」",
    "人人皆可用喜爱的文学角色（如齐夏）、历史思想家，乃至自己多年收藏的知乎回答与读书笔记，喂养出拥有长期记忆的「私人终身认知伴侣」。进一步开放知乎人格广场后，知友可分享人格卡、一键组局跨次元圆桌（如“齐夏 × 查理·芒格 × 鲁迅 × 半导体大 V 分身共辩 AI 泡沫”），生长出其他平台抄不走的思想级电子生命社区！",
    bg="FFFBEB", border="D97706",
)

# ==================== 四、四大模式全链路与演进 ====================
H1("四、四大核心模式无缝闭环与全功能大胆演进蓝图")
P("「知辩」坚持「从知乎来 → 在知辩炼 → 回知乎去」的生态闭环，四大模式当下均已公网可测，并各自对应清晰的未来大版本演进方向：")

TABLE(
    ["核心模式", "当前已实装体验（公网可测）", "未来大胆演进路线（赋能知乎生态）"],
    [
        ["① 🔥 刷知乎\n（认知多巴胺流）", "三源切换（智能推荐/知乎新文/唤醒收藏）；<3ms 瞬时出卡 + 异步精炼；原文溯源 + AI 锐评 + 多方争议透视；UCB1 Bandit 反茧房；争议点直挂「⚔️ 1v1开辩」与「🪑 圆桌辩」。", "ZPD 认知梯度引擎 + 多模态瞬时卡 + 通勤语音听辩流：把低频阅读变高频智力享受，重塑知乎日活与高认知用户留存。"],
        ["② ⚔️ 知友辩论场\n（1v1 实战外挂）", "收藏/点赞/热榜一键开辩；默认「⚖️ 客观公正」，可切「🎭 10+N 人格玩法」或「🤡 串子整活」；逻辑 CT + 4 维雷达；内置「💬 真人评论区连续陪辩」无限轮续打；一键复制去知乎 / 导出 PNG 战报。", "知乎评论区原生思辨副驾 + 逻辑段位天梯 + 谬误体检报告：让「沉默大多数」进化为有理有据的高质量发声者，净化并繁荣知乎评论区。"],
        ["③ 🪑 10+N 圆桌\n（导播思辨剧场）", "5 理性拆解 + 5 大众破壁双排透镜 + ✨ 特邀自建席位；点气泡触发连锁反应；主持人插话 + ⚡ 导播接力 + localStorage 持久化；一键捏新人格、复制纪要与整理知乎回答。", "多声线实时语音辩论厅 + 真人×电子生命混战剧场：随时听 10 个电子生命为你的真实困惑吵架，支持真人抢麦入局与观众弹幕投票。"],
        ["④ 🎭 人格共读\n（个人第二大脑）", "10 内置 + 自建人格单格深读；保留「30 秒看懂兴趣偏好」「我的知识地图（认知星图）」「最常看的话题」「帮我写知乎回答」。", "终身个人认知 OS：按遗忘曲线主动唤醒沉睡收藏，由用户自养电子生命导师定期出具《个人认知跃迁月报》，形成极高迁移成本。"],
    ],
    col_widths=[Cm(2.7), Cm(6.8), Cm(7.1)],
    size=8.9,
)

ADD_IMG(SHOT_MOB, 5.4, "图 3：移动端 390×844 原生底部标签栏与横滑圆桌席位实机截图（零横向溢出）")

# ==================== 五、差异化对标 ====================
H1("五、跳出往届冠军范式：S3 赛道一 270+ 项目的代差突围")
P("我们系统复盘了知乎黑客松往届获奖作品（S2 冠军《MeetMind 学脉》、二等奖《看山有碗汤》《知乎·回响》）并调研了 S3 赛道一 270+ 参赛项目（超 70% 集中在静态观点表、单文核查与静态学习树），确立了「知辩」的四重代差优势：")

TABLE(
    ["对比维度", "往届 S2 冠军《MeetMind 学脉》", "S3 赛道一同质化项目", "知辩（ZhiBian）独创破局"],
    [
        ["战略高度", "聚焦旧收藏夹的静态学习路径整理", "单篇文本工具 / 静态正反观点表", "瞄准 AI 时代知乎高认知人群留存 + 电子生命生态新范式"],
        ["核心体验", "1v1 静态老师讲授", "被动阅读 AI 总结清单", "抖音级 0ms 刷认知流 + 1v1 评论陪辩 + 导播式 10+N 连锁圆桌"],
        ["人格生态", "固定角色", "无角色或 2–3 个固定模板", "10 原创透镜 + 10 秒 UGC 造人（齐夏/鲁迅/答主分身）"],
        ["数据与红线", "聚焦历史收藏夹", "手动粘贴，部分易脑补假评论", "四源合一（5000次/天搜索+热榜+收藏+点赞）；零假数据、100% 跳转知乎原文"],
    ],
    col_widths=[Cm(2.4), Cm(3.9), Cm(3.9), Cm(6.4)],
    size=8.9,
)

# ==================== 六、8-Port 架构与高并发加固 ====================
H1("六、可被知乎直接吸收的 8-Port 工程架构与路演高并发加固")
P("愿景宏大，底座必须务实。为确保「知辩」可被知乎研发团队低成本直接吸收，系统严格遵循六边形 8-Port 零耦合架构，并针对黑客松路演并发场景完成了专项云端加固：")

CALLOUT(
    "系统分层架构（8-Port 零耦合 · 适配器可热替换）",
    "前端零构建单页（CloudBase CDN：登录优先 → 开场页 → 四模式｜桌面 1280×680 & 移动 390×844 全适配）\n"
    "   ↓ HTTPS + CORS\n"
    "FastAPI 装配层（腾讯云 Web SCF 1024MB · Python 3.13：main.py + routers/arena_router.py 15 条核心路由）\n"
    "   ↓ 8-Port 能力契约（server/ports.py）：FavoritesRead / ContentUnderstand / PersonaChat / ReviewSchedule / WriteBack / CognitiveFeed / DebateCoach / RoundtablePort\n"
    "   ├─ server/domain/*（100% 纯 Python 领域层：UCB1 Bandit、CT 扫描、圆桌连锁气泡、UGC 锻造）\n"
    "   └─ server/adapters & 云端容灾（官方 OAuth 1227、zhihu-cli、Singleflight 10 分钟收藏缓存、15s 主+6s 直答兜底硬预算）",
    bg="F8FAFC", border="334155",
)

BUL("1. 零耦合可吸收：", "domain 纯领域层不依赖 FastAPI、特定数据库或单一模型厂商；知乎官方吸收时只需替换适配器层直连内部推荐池与模型网关，核心思辨与圆桌逻辑零改动。")
BUL("2. 双阶段 0ms 响应 + 并发加固：", "刷知乎采用 /api/feed/batch（<3ms 出卡）+ /api/feed/enrich（后台异步精炼）；后端已升级 1024MB SCF 实例，落地进程级 Singleflight 10 分钟收藏共享缓存（防多评委并发刷爆子进程）与双通道 21s LLM 硬预算（主通道 15s + 知乎直答兜底 6s + 规则兜底）。")
BUL("3. 极致清爽界面 + 顶栏图文《使用手册》：", "首开即进清爽知乎蓝登录页（OAuth 1227 一键登录 + 本人收藏直登 + 游客免登）→ 登录后弹开场页 → 叉掉即用；主界面大幅精简冗余小字并隐藏算法面板，顶栏常驻带实景截图的「📖 使用手册」按需查阅。")
BUL("4. 密钥隔离与轻量化：", "全部密钥通过 .gitignore 与云端环境变量注入，绝不进 Git 仓库；图标与 10 位看山头像全部 WebP 轻量化，完整云端后端包仅 12.9 MB。")

# ==================== 七、端到端验收与诚实边界 ====================
H1("七、真实端到端验收证据与诚实边界声明")
TABLE(
    ["验收项目", "实测方式与环境", "实测结论"],
    [
        ["知乎 OAuth 真实登录", "真实账号（小看山zdETP）公网端到端授权跳转", "✅ App ID 1227 确认授权 → SCF 换票 → 302 回跳开场页 → 同步 35 篇真实收藏，0 报错"],
        ["桌面 1280×680 全链路", "真实浏览器遍历登录、开场、刷知乎、辩论场、圆桌、共读", "✅ 0 控制台报错、0 HTTP 4xx/5xx；圆桌 10 席位+10 气泡一屏全览（621.1px <= 680px）"],
        ["移动 390×844 适配", "模拟 iPhone 视口遍历核心链路", "✅ 零横向溢出（375.6px <= 390px）；底部原生标签栏与横滑圆桌席位流畅无遮挡"],
        ["UGC 锻造「齐夏」", "现场一键锻造《十日终焉》齐夏并点击入席发言", "✅ 返回「十日终焉·极智布局者」，特邀席位触发贴合人设的发言并刷新全场 10 个气泡"],
        ["诚实溯源与架构自检", "自动化单测 + 线上断言", "✅ 0 条伪造赞数与假热评；8-Port 全注册；前端资源 100% HTTP 200"],
    ],
    col_widths=[Cm(3.5), Cm(5.5), Cm(7.6)],
    size=8.9,
)

H2("诚实边界声明（知乎严谨底线）")
BUL("只读不代发：", "严格遵循知乎开放平台规范，服务端绝不代发任何回答或评论，全部产出由用户确认后手动复制回知乎发布。")
BUL("不伪造社区数据：", "真实原文摘录显式标「✓ 知乎可溯源原文摘录」，AI 分歧拆解如实标注，真实评论区均引导跳转回知乎原站。")
BUL("视觉素材透明：", "登录页、开场页与圆桌导播台采用知乎黑客松官方提供的「看山」吉祥物担任产品引导员；A1 双弧真知眼图标与 10 位认知透镜头像均为本次参赛 AI 原创生成，版权边界清晰。")
BUL("原型谦逊认知：", "当前原型仍处于 48 小时黑客松概念验证期，在长期记忆、全站召回与语音交互上仍有巨大演进空间；但它跑通了「抖音级认知多巴胺留存 + 知乎电子生命生态」的完整闭环，期待成为知乎在 AI 时代持续领跑的一粒火种。")

OUT_DOCX.parent.mkdir(parents=True, exist_ok=True)
doc.save(str(OUT_DOCX))
if tmp_icon_png and tmp_icon_png.exists():
    try:
        tmp_icon_png.unlink()
    except Exception:
        pass
print(f"[OK] Saved {OUT_DOCX} ({OUT_DOCX.stat().st_size / 1024:.1f} KB)")
