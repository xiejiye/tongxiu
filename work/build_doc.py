# -*- coding: utf-8 -*-
"""生成《知乎黑客松 S3 参赛作战手册》Word 文档"""
import os
from docx import Document
from docx.shared import Pt, Cm, RGBColor, Emu
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING, WD_BREAK
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from docx.enum.text import WD_COLOR_INDEX

# ---------- 配色 ----------
NAVY = RGBColor(0x0B, 0x1E, 0x35)
ZHIHU_BLUE = RGBColor(0x00, 0x6F, 0xD9)
ACCENT = RGBColor(0xE8, 0x6A, 0x2B)      # 橙，强调
GREY = RGBColor(0x6B, 0x73, 0x80)
LIGHT_GREY = RGBColor(0x9A, 0xA2, 0xAE)
INK = RGBColor(0x1F, 0x27, 0x33)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)

FONT_CN = "微软雅黑"
FONT_CN_SERIF = "微软雅黑"
FONT_EN = "Segoe UI"

doc = Document()

# ---------- 页面设置 ----------
sec = doc.sections[0]
sec.page_width = Cm(21.0)
sec.page_height = Cm(29.7)
sec.top_margin = Cm(2.4)
sec.bottom_margin = Cm(2.2)
sec.left_margin = Cm(2.6)
sec.right_margin = Cm(2.6)

CONTENT_W = Cm(21.0 - 2.6 * 2)


def set_font(run, size=None, bold=None, color=None, cn=FONT_CN, en=FONT_EN, italic=None):
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.font.bold = bold
    if color is not None:
        run.font.color.rgb = color
    if italic is not None:
        run.font.italic = italic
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


def shade(el, hexcolor):
    """给段落或单元格加底纹"""
    pr = el._element.get_or_add_pPr() if hasattr(el, 'paragraph_format') else el._element.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), hexcolor)
    pr.append(shd)


def para_border(p, side='left', color='006FD9', size=18, space=10):
    pPr = p._element.get_or_add_pPr()
    pbdr = pPr.find(qn('w:pBdr'))
    if pbdr is None:
        pbdr = OxmlElement('w:pBdr')
        pPr.append(pbdr)
    b = OxmlElement(f'w:{side}')
    b.set(qn('w:val'), 'single')
    b.set(qn('w:sz'), str(size))
    b.set(qn('w:space'), str(space))
    b.set(qn('w:color'), color)
    pbdr.append(b)


def p(text="", size=10.5, bold=False, color=INK, align=None, space_before=0,
      space_after=6, line=1.45, cn=FONT_CN, en=FONT_EN, italic=False, indent=None):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    pf.line_spacing = line
    if align is not None:
        par.alignment = align
    if indent is not None:
        pf.left_indent = Cm(indent)
    if text:
        r = par.add_run(text)
        set_font(r, size, bold, color, cn, en, italic)
    return par


def rich(segments, size=10.5, align=None, space_before=0, space_after=6,
         line=1.45, indent=None):
    """segments: list of (text, bold, color)"""
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    pf.line_spacing = line
    if align is not None:
        par.alignment = align
    if indent is not None:
        pf.left_indent = Cm(indent)
    for seg in segments:
        text, bold, color = (seg + (None, None))[:3] if len(seg) < 3 else seg
        r = par.add_run(text)
        set_font(r, size, bold, color if color is not None else INK)
    return par


def h1(num, title, en_label=""):
    doc.add_paragraph()
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(2)
    pf.space_after = Pt(2)
    pf.line_spacing = 1.0
    r = par.add_run(num)
    set_font(r, 30, True, ZHIHU_BLUE)
    r2 = par.add_run("  ")
    set_font(r2, 14)
    r3 = par.add_run(title)
    set_font(r3, 16.5, True, NAVY)
    pf.keep_with_next = True
    para_border(par, 'bottom', 'DFE4EA', 6, 6)
    if en_label:
        pe = doc.add_paragraph()
        pe.paragraph_format.space_before = Pt(3)
        pe.paragraph_format.space_after = Pt(10)
        pe.paragraph_format.line_spacing = 1.0
        pe.paragraph_format.keep_with_next = True
        rr = pe.add_run(en_label)
        set_font(rr, 7.5, False, LIGHT_GREY, FONT_EN, FONT_EN)
    return par


def h2(title, color=NAVY, size=12):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(11)
    pf.space_after = Pt(4)
    pf.line_spacing = 1.3
    pf.keep_with_next = True
    r = par.add_run(title)
    set_font(r, size, True, color)
    return par


def h3(title, color=ZHIHU_BLUE):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(8)
    pf.space_after = Pt(2)
    pf.line_spacing = 1.3
    pf.keep_with_next = True
    r = par.add_run(title)
    set_font(r, 11, True, color)
    return par


def bullet(text, bold_head=None, size=10.5, indent=0.0, space_after=4, color_mark=ZHIHU_BLUE):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(0.62 + indent)
    pf.first_line_indent = Cm(-0.62)
    pf.space_before = Pt(0)
    pf.space_after = Pt(space_after)
    pf.line_spacing = 1.45
    r = par.add_run("▪  ")
    set_font(r, size - 1, True, color_mark)
    if bold_head:
        rb = par.add_run(bold_head)
        set_font(rb, size, True, NAVY)
    r2 = par.add_run(text)
    set_font(r2, size, False, INK)
    return par


def numbered(n, text, bold_head=None, size=10.5):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.left_indent = Cm(0.78)
    pf.first_line_indent = Cm(-0.78)
    pf.space_before = Pt(0)
    pf.space_after = Pt(5)
    pf.line_spacing = 1.45
    r = par.add_run(f"{n}. ")
    set_font(r, size, True, ACCENT)
    if bold_head:
        rb = par.add_run(bold_head)
        set_font(rb, size, True, NAVY)
    r2 = par.add_run(text)
    set_font(r2, size, False, INK)
    return par



# CT_PPr 子元素正确顺序（Word schema）
_PPR_ORDER = ['pStyle','keepNext','keepLines','pageBreakBefore','framePr','widowControl',
    'numPr','suppressLineNumbers','pBdr','shd','tabs','suppressAutoHyphens','kinsoku',
    'wordWrap','overflowPunct','topLinePunct','autoSpaceDE','autoSpaceDN','bidi',
    'adjustRightInd','snapToGrid','spacing','ind','contextualSpacing','mirrorIndents',
    'suppressOverlap','jc','textDirection','textAlignment','textboxTightWrap',
    'outlineLvl','divId','cnfStyle','rPr','sectPr','pPrChange']


def _ppr_put(pPr, element):
    """按 schema 顺序放置 pPr 子元素，替换同名的旧元素"""
    tag = element.tag.split('}')[1]
    for old in pPr.findall(qn('w:' + tag)):
        pPr.remove(old)
    idx = _PPR_ORDER.index(tag)
    pos = len(pPr)
    for i, child in enumerate(pPr):
        ctag = child.tag.split('}')[1]
        if ctag in _PPR_ORDER and _PPR_ORDER.index(ctag) > idx:
            pos = i
            break
    pPr.insert(pos, element)


def _para_shade(par, hexcolor):
    pPr = par._element.get_or_add_pPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), hexcolor)
    pPr.append(shd)


def _para_box(par, bar, fill, indent_cm=0.0):
    """段落级提示框：左粗边 + 底纹（按 Word schema 顺序写入，可跨页）"""
    pPr = par._element.get_or_add_pPr()
    # 底纹
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), fill)
    _ppr_put(pPr, shd)
    # 边框：左粗，其余为同底色（视觉隐形）；相邻同色段落会自动合并成一个框
    pbdr = OxmlElement('w:pBdr')
    for side, sz, col in [('top', 6, fill), ('left', 24, bar),
                          ('bottom', 6, fill), ('right', 6, fill)]:
        e = OxmlElement(f'w:{side}')
        e.set(qn('w:val'), 'single')
        e.set(qn('w:sz'), str(sz))
        e.set(qn('w:space'), '4')
        e.set(qn('w:color'), col)
        pbdr.append(e)
    _ppr_put(pPr, pbdr)
    return par


def callout(title, body_lines, fill="F2F7FD", bar="006FD9", title_color=ZHIHU_BLUE):
    """提示框：段落实现（可跨页，左色条连续贯通）"""
    IND = 0.26
    RGT = 0.16

    def mk(text_runs, space_after, keep_next, size=10, gap_before=0):
        pp = doc.add_paragraph()
        ppf = pp.paragraph_format
        ppf.left_indent = Cm(IND)
        ppf.right_indent = Cm(RGT)
        ppf.space_before = Pt(gap_before)
        ppf.space_after = Pt(space_after)
        ppf.line_spacing = 1.42
        ppf.keep_with_next = keep_next
        ppf.keep_together = True
        _para_box(pp, bar, fill)
        for txt, bold, color, sz in text_runs:
            r = pp.add_run(txt)
            set_font(r, sz, bold, color)
        return pp

    # 顶部内边距（空行也带框，保证色条连续）
    mk([("", False, INK, 5)], 0, True)
    # 标题
    mk([(title, True, title_color, 10.5)], 3, True, gap_before=0)
    # 正文
    n = len(body_lines)
    for i, ln in enumerate(body_lines):
        keep = i < n - 1
        sa = 3 if keep else 4
        if isinstance(ln, tuple):
            head, rest = ln
            mk([(head, True, NAVY, 10), (rest, False, INK, 10)], sa, keep)
        else:
            mk([(ln, False, INK, 10)], sa, keep)
    # 底部内边距
    mk([("", False, INK, 5)], 2, False)

    # 段后间距（无框）
    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 1.0
    set_font(sp.add_run(""), 6)


def make_table(headers, rows, widths=None, header_fill="0B1E35", font_size=9.5,
               first_col_bold=True, zebra="F7F9FB"):
    t = doc.add_table(rows=1, cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    t.autofit = False
    # 去掉默认样式边框后自绘
    tbl = t._tbl
    tblPr = tbl.tblPr
    borders = OxmlElement('w:tblBorders')
    for side in ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']:
        e = OxmlElement(f'w:{side}')
        e.set(qn('w:val'), 'single')
        e.set(qn('w:sz'), '4')
        e.set(qn('w:space'), '0')
        e.set(qn('w:color'), 'E3E8EF')
        borders.append(e)
    tblPr.append(borders)

    if widths is None:
        widths = [CONTENT_W / len(headers)] * len(headers)

    hdr = t.rows[0]
    # 表头跨页重复
    trPr = hdr._tr.get_or_add_trPr()
    tblHeader = OxmlElement('w:tblHeader')
    tblHeader.set(qn('w:val'), 'true')
    trPr.append(tblHeader)
    cantSplit = OxmlElement('w:cantSplit')
    trPr.append(cantSplit)
    for i, htxt in enumerate(headers):
        c = hdr.cells[i]
        c.width = widths[i]
        shade(c, header_fill)
        mar = OxmlElement('w:tcMar')
        for side, v in [('top', 100), ('bottom', 100), ('left', 130), ('right', 110)]:
            e = OxmlElement(f'w:{side}')
            e.set(qn('w:w'), str(v))
            e.set(qn('w:type'), 'dxa')
            mar.append(e)
        c._tc.get_or_add_tcPr().append(mar)
        pp = c.paragraphs[0]
        pp.paragraph_format.space_before = Pt(0)
        pp.paragraph_format.space_after = Pt(0)
        pp.paragraph_format.line_spacing = 1.25
        r = pp.add_run(htxt)
        set_font(r, font_size, True, WHITE)

    for ri, row in enumerate(rows):
        cells = t.add_row().cells
        _trPr = cells[0]._tc.getparent().get_or_add_trPr()
        _cs = OxmlElement('w:cantSplit')
        _trPr.append(_cs)
        for ci, val in enumerate(row):
            c = cells[ci]
            c.width = widths[ci]
            if zebra and ri % 2 == 1:
                shade(c, zebra)
            mar = OxmlElement('w:tcMar')
            for side, v in [('top', 72), ('bottom', 72), ('left', 130), ('right', 110)]:
                e = OxmlElement(f'w:{side}')
                e.set(qn('w:w'), str(v))
                e.set(qn('w:type'), 'dxa')
                mar.append(e)
            c._tc.get_or_add_tcPr().append(mar)
            pp = c.paragraphs[0]
            pp.paragraph_format.space_before = Pt(0)
            pp.paragraph_format.space_after = Pt(0)
            pp.paragraph_format.line_spacing = 1.28
            bold = first_col_bold and ci == 0
            r = pp.add_run(str(val))
            set_font(r, font_size, bold, NAVY if bold else INK)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 1.0
    r = sp.add_run("")
    set_font(r, 7)
    return t


def page_break():
    doc.add_page_break()


def chapter_break():
    """章节之间：视觉留白 + 不强制分页，避免溢出一行就空掉整页"""
    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 1.0
    set_font(sp.add_run(""), 20)


# ============================================================
# 封面
# ============================================================
# 顶部细线
top = doc.add_paragraph()
top.paragraph_format.space_before = Pt(0)
top.paragraph_format.space_after = Pt(0)
top.paragraph_format.line_spacing = 1.0
r = top.add_run("")
set_font(r, 2)
para_border(top, 'bottom', 'E86A2B', 18, 1)

for _ in range(5):
    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 1.0
    set_font(sp.add_run(""), 12)

# 标签
lab = doc.add_paragraph()
lab.paragraph_format.space_after = Pt(6)
lab.paragraph_format.line_spacing = 1.0
r = lab.add_run("ZHIHU HACKATHON · SEASON 03")
set_font(r, 9, True, ZHIHU_BLUE, FONT_EN, FONT_EN)

# 主标题
t1 = doc.add_paragraph()
t1.paragraph_format.space_after = Pt(2)
t1.paragraph_format.line_spacing = 1.12
r = t1.add_run("知乎黑客松 S3")
set_font(r, 40, True, NAVY)

t2 = doc.add_paragraph()
t2.paragraph_format.space_after = Pt(14)
t2.paragraph_format.line_spacing = 1.12
r = t2.add_run("湾区共创季")
set_font(r, 40, True, NAVY)
r = t2.add_run("  参赛作战手册")
set_font(r, 22, True, ACCENT)

# 分隔线
ln = doc.add_paragraph()
ln.paragraph_format.space_before = Pt(4)
ln.paragraph_format.space_after = Pt(14)
ln.paragraph_format.line_spacing = 1.0
r = ln.add_run("")
set_font(r, 2)
para_border(ln, 'bottom', 'D8DEE7', 6, 1)

# 副标题
sub = doc.add_paragraph()
sub.paragraph_format.space_after = Pt(4)
sub.paragraph_format.line_spacing = 1.5
r = sub.add_run("从赛制拆解到决赛路演：一支队伍冲刺一等奖的完整策略")
set_font(r, 13, False, GREY)

sub2 = doc.add_paragraph()
sub2.paragraph_format.space_after = Pt(30)
sub2.paragraph_format.line_spacing = 1.5
r = sub2.add_run("含 3 个成型选题 · 10 天倒排计划 · 48 小时交付清单 · 官方 API 额度速查")
set_font(r, 10.5, False, LIGHT_GREY)

# 关键日期卡片
GAP = Cm(0.34)
card_w = Cm((21.0 - 2.6 * 2 - 0.34 * 3) / 4)

cards = [
    ("报名截止", "12.04", "23:59"),
    ("提交窗口", "12.05", "10:00 开"),
    ("提交截止", "12.07", "10:00 关"),
    ("深圳决赛", "12.19", "现场路演"),
]
ct = doc.add_table(rows=1, cols=4)
ct.alignment = WD_TABLE_ALIGNMENT.LEFT
ct.autofit = False
for i, (k, d, note) in enumerate(cards):
    c = ct.rows[0].cells[i]
    c.width = card_w
    tcPr = c._tc.get_or_add_tcPr()
    shade(c, "F2F6FB")
    borders = OxmlElement('w:tcBorders')
    for side, sz, col in [('top', 20, '006FD9'), ('left', 2, 'F2F6FB'),
                          ('bottom', 2, 'F2F6FB'), ('right', 2, 'F2F6FB')]:
        e = OxmlElement(f'w:{side}')
        e.set(qn('w:val'), 'single')
        e.set(qn('w:sz'), str(sz))
        e.set(qn('w:space'), '0')
        e.set(qn('w:color'), col)
        borders.append(e)
    tcPr.append(borders)
    mar = OxmlElement('w:tcMar')
    for side, v in [('top', 150), ('bottom', 150), ('left', 140), ('right', 100)]:
        e = OxmlElement(f'w:{side}')
        e.set(qn('w:w'), str(v))
        e.set(qn('w:type'), 'dxa')
        mar.append(e)
    tcPr.append(mar)
    p0 = c.paragraphs[0]
    p0.paragraph_format.space_after = Pt(1)
    p0.paragraph_format.line_spacing = 1.0
    r = p0.add_run(k)
    set_font(r, 8, False, GREY)
    p1 = c.add_paragraph()
    p1.paragraph_format.space_after = Pt(0)
    p1.paragraph_format.line_spacing = 1.0
    r = p1.add_run(d)
    set_font(r, 17, True, NAVY)
    p2 = c.add_paragraph()
    p2.paragraph_format.space_after = Pt(0)
    p2.paragraph_format.line_spacing = 1.2
    r = p2.add_run(note)
    set_font(r, 7.5, False, LIGHT_GREY)

# 封底信息
for _ in range(7):
    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 1.0
    set_font(sp.add_run(""), 12)

info = doc.add_paragraph()
info.paragraph_format.space_after = Pt(2)
info.paragraph_format.line_spacing = 1.5
r = info.add_run("编制日期　2026 年 11 月 25 日")
set_font(r, 9, False, GREY)

info2 = doc.add_paragraph()
info2.paragraph_format.space_after = Pt(2)
info2.paragraph_format.line_spacing = 1.5
r = info2.add_run("适用对象　参赛队伍全体成员（技术 / 产品 / 设计）")
set_font(r, 9, False, GREY)

info3 = doc.add_paragraph()
info3.paragraph_format.space_after = Pt(0)
info3.paragraph_format.line_spacing = 1.5
r = info3.add_run("信息来源　赛事官方页面公开数据 · 知乎官方开发者 Skill 文档")
set_font(r, 9, False, GREY)

page_break()

# ============================================================
# 核心结论速览
# ============================================================
h1("00", "核心结论速览", "EXECUTIVE SUMMARY")

p("如果只有 3 分钟，读这一页。", 10.5, False, GREY, space_after=10)

callout("最重要的一件事", [
    ("这不是一场 48 小时的现场开发赛。", ""),
    "官方真正的节奏是：11 天开发期 + 48 小时交付期。",
    "技术指南、API、Token、刘看山素材，现在就可以拿。那 48 小时只用来提交、录屏、写计划书。",
    "胜负在 12.04 之前就定了 80%。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

h2("五个判断")

numbered(1, "，统一评奖、不分赛道。所以「选冷门赛道降低竞争」是无效策略，赛道只决定评委用什么语境理解你。", "一等奖只有 1 支队伍")
numbered(2, "。初审评委是知乎内部各业务线负责人，他们只问一句话：「这东西能不能长在我负责的业务线上，帮我涨一个指标？」", "40% 的权重压在「AI 场景价值」上")
numbered(3, "，同质化最严重。要冲一等奖，必须做出 ChatGPT 结构上做不到的事——而「多元观点」是知乎唯一的护城河。", "「知识与探索」赛道最卷")
numbered(4, "，直答 100 次/天，知乎搜索与全网搜索各 5000 次/天。不做缓存和请求去重，评审当天额度耗尽，Demo 直接白屏。", "热榜只有 100 次/天")
numbered(5, "。15 支决赛队里只有 1 个一等奖，决定名次的往往不是功能多少，而是评委能不能一眼复述你。", "决赛拼的是「记忆点」而不是功能数量")

h2("推荐打法一句话")
callout("主线方案", [
    "主线做「观点对撞机 / 分歧地图」——不给答案，回答「为什么聪明人对这件事看法相反」。",
    "它直接命中 40 分场景价值：把知乎最贵、却最没被产品化的资产（多元观点），做成一个可交互的界面。",
    "备选方向「知识债务清算」写进计划书作为落地纵深；决赛 Demo 里放 20 秒刘看山彩蛋，兼顾单项奖。",
])

chapter_break()

# ============================================================
# 一、赛制真相
# ============================================================
h1("01", "赛制真相：这不是 48 小时现场赛", "THE RULES, DECODED")

p("很多人会以为「12.05 才开始做」，那是错的。这个误读足以让一支强队直接出局。", 10.5, False, INK, space_after=10)

h2("真实时间轴")

make_table(
    ["阶段", "时间", "关键动作"],
    [
        ["报名开放", "11.05 起", "官网报名问卷，知乎账号登录"],
        ["报名截止", "12.04 23:59", "过点无法参赛；Token 仅报名选手可领"],
        ["组队截止", "12.07 10:00", "每队 1–5 人，每人仅可加入 1 队"],
        ["提交窗口", "12.05 10:00 — 12.07 10:00", "仅 48 小时；同时开放项目广场曝光"],
        ["初审", "12.07 — 12.11", "知乎内部业务线负责人滚动评分"],
        ["入围公布", "12.11 上午", "前 15 名进入决赛"],
        ["决赛路演", "12.19", "深圳线下 / 腾讯会议连线，视频号直播"],
    ],
    widths=[Cm(3.0), Cm(5.6), Cm(7.2)],
)

callout("读法", [
    ("真正的开发期是从今天到 12.04，共 10 天。", ""),
    "12.05–12.07 那 48 小时，只做四件事：提报占位、部署上线、录制视频、定稿计划书。",
    "任何需要「边写代码边想产品」的团队，都会在 12.07 10:00 前崩掉。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

h2("距离关键节点（以 11.25 计）")
make_table(
    ["节点", "剩余时间", "紧急度"],
    [
        ["报名截止 12.04", "9 天", "高 — 今天就要全员报名"],
        ["提交开启 12.05", "10 天", "高"],
        ["提交截止 12.07", "12 天", "极高 — 过点不接受任何替换"],
        ["决赛 12.19", "24 天", "中"],
    ],
    widths=[Cm(5.2), Cm(3.4), Cm(7.2)],
)

h2("一个容易被忽略的加分位")

bullet("官方明确写了「项目广场 12.05 开始站内曝光」，并建议尽早提报。早期占位不代表合格，但会先拿到浏览量和人气积累。", "人气奖是纯流量游戏：")
bullet("最佳社区人气奖评的是 12.05–12.19 的点赞 + 使用量 + 评论量。这意味着 12.05 一开窗就提报、并在社群里做扩散的队伍，天然多拿两周曝光。", "所以：")

chapter_break()

# ============================================================
# 二、拆解评分
# ============================================================
h1("02", "拆解 40%：什么才算「AI 场景价值」", "SCORING RUBRIC")

h2("评分权重对照")

make_table(
    ["评分维度", "初审", "决赛", "评委真正在问什么"],
    [
        ["AI 场景价值", "40%", "35%", "能不能长在我负责的业务线上"],
        ["创新度", "25%", "25%", "这个玩法我是不是第一次见"],
        ["完成度", "25%", "25%", "评委自己点得动吗，会不会白屏"],
        ["产品体验与设计感", "10%", "8%", "第一眼像不像个正经产品"],
        ["计划书与演示", "—", "7%", "讲得清不清楚，有没有感染力"],
    ],
    widths=[Cm(3.6), Cm(1.9), Cm(1.9), Cm(8.4)],
)

h2("评委是谁，决定了他关心什么")

p("初审评委团由知乎内部各业务线负责人组成——不是投资人，不是教授。他们脑子里只有一个问题：", 10.5, False, INK, space_after=6)

rich([("「这东西能不能长在我负责的那条业务线上，帮我涨一个指标？」", True, ACCENT)],
     size=11.5, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=6, space_after=10)

p("所以 40% 不是「场景听起来有没有意义」，而是「你有没有说中知乎自己正在痛的一件事」。", 10.5, False, INK, space_after=8)

h3("知乎在 AI 时代最痛的三件事")
numbered(1, "，直接去问 AI 了。知乎做「直答 Agent」就是在自救。", "用户不再来站内搜索")
numbered(2, "，但它在产品上只被当成了「内容量」。一个问题的 200 个高赞回答，用户只看前 3 个就走。", "知乎最贵的资产是「多元观点」")
numbered(3, "。用户收藏了几百篇长文，一篇没读完。", "收藏夹是坟场")

callout("落地话术模板", [
    "写计划书时，必须出现一句这种句式，否则评委不会给分：",
    ("「若在站内上线，预期把 XX 指标从 A 提到 B。」", ""),
    "要有具体指标名和方向。别写「提升用户体验」——那句话在评委眼里等于没写。",
], fill="F2F7FD")

p("换句话说：你的项目挂在上面三条里任意一条上，40 分就能拿到 32+；挂不上，创新度和完成度拉满也只有 60 分。",
  10.5, False, INK, space_before=4, space_after=6)

chapter_break()

# ============================================================
# 三、赛道选择
# ============================================================
h1("03", "赛道选择：一道陷阱题", "TRACK STRATEGY")

callout("先记住这个事实", [
    "一等奖统一评奖、不分赛道（1 支队伍，¥30,000）。",
    "所以「选冷门赛道降低竞争」是无效策略。选赛道唯一的作用是：让评委用正确的语境理解你。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

h2("三条赛道的真实竞争度")

make_table(
    ["赛道", "竞争度", "适合什么队", "建议"],
    [
        ["AI × 知识与探索", "最卷", "有内容 / 搜索工程能力", "冲一等奖就选它，但必须极度差异化"],
        ["AI × 陪伴与交互", "中，同质化最重", "设计 / 前端强的队", "易拿「最佳交互陪伴奖」，一等奖难"],
        ["AI × 出海", "最不卷", "有外贸 / 跨境真实资源", "冲「最佳跨域创新奖」性价比最高"],
    ],
    widths=[Cm(4.0), Cm(2.5), Cm(4.6), Cm(4.7)],
)

p("「知识与探索」之所以最卷，是因为热榜、搜索、直答三条 API 都落在这个语境里，几乎人人都想做知识工具。但它也是唯一能同时吃满「场景价值 + 生态契合」的赛道。",
  10.5, False, INK, space_before=6, space_after=8)

h2("单项奖与主奖的关系")

make_table(
    ["奖项", "名额", "金额", "说明"],
    [
        ["一等奖", "1 队", "¥30,000", "统一评奖，不分赛道"],
        ["二等奖", "2 队", "¥10,000 / 队", "统一评奖"],
        ["三等奖", "3 队", "¥5,000 / 队", "统一评奖"],
        ["优秀奖", "9 队", "¥1,000 / 队", "统一评奖"],
        ["最佳知识洞察奖", "1 队", "¥2,000", "AI × 知识与探索"],
        ["最佳交互陪伴奖", "1 队", "¥2,000", "AI × 陪伴与交互"],
        ["最佳跨域创新奖", "1 队", "¥2,000", "AI × 出海"],
        ["最佳社区人气奖", "2 队", "¥2,000 / 队", "点赞 + 使用量 + 评论互动"],
    ],
    widths=[Cm(4.4), Cm(2.2), Cm(3.0), Cm(6.2)],
)

p("总奖金池 ¥120,000，另设 ¥36,000 合作院校奖池（单校有效作品满 25 份方可解锁，需与主奖叠加）。",
  9.5, False, GREY, space_before=2, space_after=6)

chapter_break()

# ============================================================
# 四、三个选题
# ============================================================
h1("04", "三个成型选题", "THREE DIRECTIONS")

p("下面三个选题，按「冲一等奖的性价比」排序。每个都写清了为什么能得分、以及会被扣分的地方。",
  10.5, False, INK, space_after=10)

# 选题 A
h2("选题 A（首推）｜观点对撞机 · 分歧地图", ZHIHU_BLUE, 13)

callout("一句话定位", [
    "它不给答案，它回答「为什么聪明人对这件事看法相反」。",
], fill="F2F7FD")

h3("它做什么")
numbered(1, "输入一个问题")
numbered(2, "抓取知乎 Top 20 高赞回答")
numbered(3, "抽取每个回答的〔隐含前提 / 立场 / 证据类型 / 推理链〕")
numbered(4, "聚成 2–4 个「思想阵营」")
numbered(5, "生成一张分歧地图：哪些事实上其实一致、哪些在「定义」上分裂、哪些是价值判断根本不可调和")
p("每条论断都带原文引用锚点，点开直接跳知乎原答案。", 10, False, GREY, indent=0.78, space_after=8)

h3("为什么它能拿一等奖")
bullet("这是 ChatGPT 在结构上做不到的事——它只有一个声音。而「多元观点」是知乎唯一的护城河。你等于把知乎最贵但最没被产品化的资产，做成了交互界面。", "40 分 · 场景价值：")
bullet("它不是「又一个总结工具」，是「认知结构的可视化」。评委看一天项目，只有这个不是搜索 + 摘要。", "25 分 · 创新度：")
bullet("直答给你答案，「对撞」给你判断力。——这句话本身就能当 slogan。", "产品定位一句话说得清：")
bullet("能和直答做成对偶产品，能挂盐选 / 职业教育。", "落地路径真实：")

h3("风险点")
callout("必须提前处理", [
    "信息抽取的稳定性。这是这类产品的命门。",
    "必须做幻觉兜底：每一条结论都要能点回原文。",
    "── 反过来利用：把「引用可溯源」做成显性的技术亮点，而不是藏起来的补丁。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

chapter_break()

# 选题 B
h2("选题 B｜知识债务清算 · 收藏夹复活", ZHIHU_BLUE, 13)

callout("一句话定位", [
    "「你收藏了 300 篇，一篇没读完。」——把收藏夹坟场变成一张账单。",
], fill="F2F7FD")

h3("它做什么")
p("接入 OAuth，读取收藏夹（favlists / 收藏夹内容 / 近期收藏）+ 关注列表 + 本人创作，找出「你两年前收藏但没读完的 N 篇」，再结合站内这段时间新增的高赞回答，生成一份「你的知识债务账单」：", 10.5, False, INK, space_after=6)
bullet("哪些问题已经成为共识了")
bullet("哪些观点已经被推翻了")
bullet("哪些值得现在补，以及从哪一篇开始")

h3("优势与风险")
bullet("必须用 OAuth + favlists / followees / contents 三个接口——这是只有知乎能做的，契合度天然满分。", "优势：")
bullet("收藏 = 知识幻觉，几乎人人都中招。", "痛点极真：")
bullet("评委用自己的号登录，收藏夹空的很尴尬。必须准备「演示账号 + 冷启动兜底内容」。", "风险：")
bullet("官方提交检查第 7 条明确要求「接口失败、额度耗尽和空数据有真实的错误或降级提示」——这条要专门做。", "必须处理：")

# 选题 C
h2("选题 C｜刘看山知识导游（陪伴赛道）", ZHIHU_BLUE, 13)

h3("它做什么")
p("不是聊天机器人，是带路的人：你问一个问题，刘看山带你走进这个话题的「观点街区」，边走边讲。", 10.5, False, INK, space_after=6)

h3("优势与劣势")
bullet("IP 加成、演示极好看、情绪分高，冲「最佳交互陪伴奖」（¥2,000）很稳。", "优势：")
bullet("容易被判为「皮套 chatbot」，40 分场景价值难拉满。", "劣势：")

callout("最终推荐打法", [
    "A 做主线，把 B 写进计划书的「下一步」作为落地纵深，决赛 Demo 里放 20 秒刘看山彩蛋。",
    "这样主奖、单项奖、生态契合度一起拿。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

chapter_break()

# ============================================================
# 五、记忆点
# ============================================================
h1("05", "你需要一个「评委记忆点」", "THE MEMORY HOOK")

p("15 支决赛队里只有 1 个一等奖。决定第一名的往往不是功能多少，是「评委能不能一眼复述你」。",
  10.5, False, INK, space_after=10)

p("你需要三样东西：", 10.5, True, NAVY, space_after=8)

make_table(
    ["要素", "要求", "反例 / 正例"],
    [
        ["一个能一句话传播的名字", "能当动词用、记得住", "✗ 智汇知识引擎平台　✓ 对撞 / 分歧地图"],
        ["一个视觉锤", "3 秒内让人「哦」一声", "✗ 又一个聊天气泡　✓ 一张分裂成两半的观点地图"],
        ["一个只有你能讲的故事", "为什么是你们队做这个", "✗ 我们技术很强　✓ 我们就是这个问题的受害者"],
    ],
    widths=[Cm(4.2), Cm(4.8), Cm(6.6)],
)

p("评委在初审阶段是「滚动评分」，意味着他一天要看几十个项目。你能被记住的窗口只有前 10 秒。",
  10.5, False, INK, space_before=6, space_after=6)

callout("自查", [
    "把项目名发给一个不看比赛的朋友，10 分钟后问他「刚才那个项目叫什么、做什么」。",
    "答不出来，说明名字和定位有一个是错的。",
])

chapter_break()

# ============================================================
# 六、48 小时
# ============================================================
h1("06", "那 48 小时怎么打", "THE 48-HOUR SPRINT")

callout("官方原话", [
    "「建议尽早提报项目、积累人气，12 月 5 日项目广场开始站内曝光。」",
    "早期提报或占位不代表已经满足有效作品要求，最终作品仍须在截止前满足交付清单。",
], fill="F2F7FD")

h2("逐小时排布")

make_table(
    ["时间", "动作", "负责人"],
    [
        ["12.05 10:00", "全员听开幕式 + API 讲解（必须听，会讲真实用法和坑）", "全员"],
        ["12.05 11:00", "立刻提报占位项目，拿到广场曝光位", "队长"],
        ["12.05 下午", "部署正式版，跑一遍评委视角全流程（无痕模式、无本地环境）", "技术"],
        ["12.05 晚", "修复全流程中暴露的所有阻断性问题", "技术"],
        ["12.06 全天", "录 3 分钟演示视频、计划书定稿、仓库整理", "设计 + 产品"],
        ["12.06 晚", "内部验收：三个人独立从零走完一遍，不许有人在旁边指导", "全员"],
        ["12.07 08:00", "正式提交，留 2 小时 buffer", "队长"],
    ],
    widths=[Cm(3.4), Cm(9.6), Cm(2.6)],
)

h2("两个硬约束（很多队会在这里翻车）")

make_table(
    ["能力", "日额度", "风险与对策"],
    [
        ["热榜 hot_list", "100 次 / 用户 / 天", "极易耗尽。必须做服务端缓存 + 请求去重"],
        ["直答 Agent", "100 次 / 用户 / 天", "演示当天最多跑几十次。准备预生成结果兜底"],
        ["知乎搜索", "5000 次 / 用户 / 天", "相对宽裕，但批量抓取仍要做队列与限速"],
        ["全网搜索", "5000 次 / 用户 / 天", "同上"],
    ],
    widths=[Cm(3.6), Cm(4.4), Cm(7.6)],
)

p("频率、并发限制和日额度耗尽都会返回 30001（rate limit exceeded）。官方提交检查第 7 条明确要查「额度耗尽是否有真实的错误或降级提示」——这不是可选项，是评分点。",
  10, False, INK, space_before=4, space_after=8)

callout("交付原则", [
    ("宁可少一个功能，不可多一个白屏。", ""),
    "评委在初审阶段只会点开你的链接一次。那一次白屏，就是 100% 的出局。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

chapter_break()

# ============================================================
# 七、决赛路演
# ============================================================
h1("07", "决赛路演：5 分钟 + 3 分钟 Q&A", "THE FINALS")

p("决赛评委由知乎高管、高校专家、AI 行业从业者、创始人与科技媒体组成。评分权重中「计划书和演示环节」占 7%，加上 AI 场景价值 35%、创新度 25%、完成度 25%、设计 8%。",
  10.5, False, INK, space_after=10)

h2("三个必答题，现在就要准备答案")

h3("Q1　这东西知乎为什么不自己做？")
callout("差的答案", ["「他们没时间」——这句话会让评委立刻把你归到「不懂业务」那一类。"],
        fill="FDF4EE", bar="E86A2B", title_color=ACCENT)
callout("好的答案", [
    "「知乎有数据和模型，但直答的 KPI 是回答率，组织里没有人为『让用户理解分歧』负责。我们做的是把最贵但最没被产品化的资产变成界面。」",
])

h3("Q2　用户凭什么用它而不是直接问 ChatGPT？")
callout("好的答案", [
    "「因为 ChatGPT 只会给你一个自信的答案，而你需要知道聪明人为什么吵。」",
])

h3("Q3　怎么赚钱 / 怎么落地？")
p("给一条具体路径。别说「先做用户再想商业化」——这句话在决赛场合等于承认没想过。", 10.5, False, INK, space_after=6)

h2("Demo 零失败原则")

make_table(
    ["兜底层", "做法"],
    [
        ["预录屏兜底", "核心流程录屏，现场出问题立刻切视频，不冷场"],
        ["断网兜底", "所有关键数据本地预缓存，断网也能走完主流程"],
        ["数据兜底", "演示账号预置真实数据，防止评委号登录后一片空白"],
        ["话术兜底", "每个环节准备一句「如果 X 失败，我们就展示 Y」"],
    ],
    widths=[Cm(3.6), Cm(12.0)],
)

p("5 分钟内至少要有一次「现场真操作」的惊喜时刻。全程放视频，评委的完成度分会打折。",
  10.5, True, ACCENT, space_before=6, space_after=6)

chapter_break()

# ============================================================
# 八、团队配置
# ============================================================
h1("08", "团队配置与分工", "TEAM")

callout("最常见的死法", [
    "5 个工程师做出一个没人想用的东西。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

h2("5 人满编")

make_table(
    ["角色", "职责", "决定哪一项得分"],
    [
        ["场景负责人 ×1", "那 40 分。必须能跟真实知乎用户聊天，量化痛点", "AI 场景价值 40%"],
        ["全栈 ×2", "独立部署、处理 API 异常、保证不白屏", "完成度 25%"],
        ["AI / 评测工程 ×1", "让模型输出稳定、可复现、可评测", "完成度隐形杀手"],
        ["设计 + 视频 ×1", "视觉锤、演示视频、路演 PPT", "设计感 10% + 演示 7%"],
    ],
    widths=[Cm(4.0), Cm(7.4), Cm(4.2)],
)

h2("如果只有 3 个人")
callout("原则", [
    "砍功能，不要砍角色。",
    "宁可做一个只跑通一件事的产品，也不要做一个每件事都半成品的产品。",
    "3 人配置：1 场景 + 1 全栈 + 1 设计（AI 工程能力由全栈兼任，但要提前把评测集做好）。",
])

h2("一个被低估的准备动作")
p("官方建议「留存 AI 交互记录、设计底稿和开发日志」。大多数队伍把它当成负担——反过来利用它：做成计划书的「创作过程」附录，反而是原创性加分素材，也是最便宜的抗质疑手段。",
  10.5, False, INK, space_after=6)

chapter_break()

# ============================================================
# 九、合规雷区
# ============================================================
h1("09", "合规雷区（真的会取消资格）", "COMPLIANCE")

p("以下是官方明文规定，原样提醒。每年都有人栽在这几条上。", 10.5, False, GREY, space_after=10)

items = [
    ("禁止刷赞 / 多账号 / 灌水", "接口滥用会直接收回 app_key 并封号，保留追究法律责任的权利。人气奖是纯流量游戏，但作弊的代价是取消资格。"),
    ("密钥绝不能出现在源码、前端、日志、截图、视频里", "App Key / Access Secret / OAuth Token 全部留在服务端。这是提交前检查第 6 条。"),
    ("保留创作佐证材料", "AI 交互记录、设计底稿、开发日志。建议主动做成附录，转成加分项。"),
    ("已获奖或已公开发布的项目不得参赛", "开源组件可合规使用，公开创意方向可参考，但核心功能与主要创新必须由团队独立形成，并如实披露引用情况。"),
    ("代码仓库是选交但是加分项", "要 commit 历史正常，别一次性 push 全部代码——那看起来像是搬运的。"),
    ("刘看山形象仅限比赛期间使用", "赛后商用需联系知乎取得正式授权。"),
    ("禁止外包代做与一稿多投", "作品须为团队独立创作。"),
]
for i, (t, d) in enumerate(items, 1):
    numbered(i, f"　{d}", t + "：")

chapter_break()

# ============================================================
# 十、倒排时间表
# ============================================================
h1("10", "倒排时间表", "COUNTDOWN")

make_table(
    ["日期", "里程碑", "交付物"],
    [
        ["11.25–11.26", "全员完成报名，确定赛道方向", "报名截图 + 选题一句话"],
        ["11.25–11.28", "湾区队伍去宣讲会，进官方社群", "评委口味笔记"],
        ["11.27–11.28", "定题冻结；访谈 3 个真实知乎重度用户", "痛点原话 3 条"],
        ["11.29–12.03", "v0 开发：只做一个核心动作，跑通端到端", "可用 Demo"],
        ["12.04", "计划书初稿、OAuth 接入、部署上线、内部冻结选题", "计划书 v1"],
        ["12.05–12.07", "交付冲刺（见第 06 节）", "全部提交材料"],
        ["12.07–12.11", "等结果，同时写决赛脚本", "5 分钟脚本 v1"],
        ["12.11–12.19", "Demo 排练 20 遍，Q&A 模拟 3 轮", "路演定稿"],
    ],
    widths=[Cm(3.2), Cm(8.6), Cm(3.8)],
)

h2("校园宣讲剩余场次")
make_table(
    ["日期", "院校", "状态"],
    [
        ["11.27", "清华大学深圳国际研究生院", "校园宣讲"],
        ["11.28", "华南理工大学", "校园宣讲"],
        ["11.26", "香港大学", "校园宣讲"],
        ["11.26", "北京大学深圳研究生院", "计划中"],
        ["11.25（今天）", "澳门城市大学", "校园宣讲"],
    ],
    widths=[Cm(4.0), Cm(8.4), Cm(3.2)],
)

p("宣讲会是问出评委口味的最佳窗口，也是最容易拿到官方社群内部信息的场合。湾区队伍不要浪费。",
  10, False, INK, space_before=4, space_after=6)

chapter_break()

# ============================================================
# 十一、24 小时行动
# ============================================================
h1("11", "24 小时内该做的三件事", "NEXT 24 HOURS")

def big_step(n, title, detail):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(10)
    pf.space_after = Pt(2)
    pf.line_spacing = 1.3
    r = par.add_run(f"0{n}　")
    set_font(r, 16, True, ACCENT)
    r2 = par.add_run(title)
    set_font(r2, 12.5, True, NAVY)
    pp = doc.add_paragraph()
    pp.paragraph_format.left_indent = Cm(1.15)
    pp.paragraph_format.space_after = Pt(4)
    pp.paragraph_format.line_spacing = 1.55
    rr = pp.add_run(detail)
    set_font(rr, 10.5, False, INK)


big_step(1, "全员去报名，然后领 Token",
         "报名地址：zhihu.com/hackathon/register?activity_code=zhihu_hackathon_2026_p3\n"
         "每人可领 800 美元看山工作台 Token 补贴，仅报名选手可领。今晚就做。")

big_step(2, "下载知乎官方 Skill 交给你的 Agent",
         "地址：developer-cdn.zhihu.com/zhihu-cli/releases/stable/skill/zhihu-cli-skill.zip\n"
         "里面有 OAuth、四类开放接口的完整契约、额度规则、提交清单。能省你两天踩坑时间。")

big_step(3, "开一次 2 小时定题会",
         "只回答一个问题：「我们让知乎的哪个指标涨了？」\n"
         "答不出来就换题。这一句话决定了 40 分。")

callout("最后一句真心话", [
    "这个赛的评分表非常「产品导向」，技术在其次。",
    "别做平台，做一个能让人当场「哦」一声的窄动作。",
], fill="FDF4EE", bar="E86A2B", title_color=ACCENT)

chapter_break()

# ============================================================
# 附录
# ============================================================
h1("A", "附录：官方开放能力速查", "APPENDIX")

h2("四类开放能力")

make_table(
    ["能力", "调用方式", "日额度", "适合做什么"],
    [
        ["知乎热榜", "zhihu-cli Skill", "100 次 / 用户 / 天", "热点地图、趋势看板、话题发现"],
        ["知乎搜索", "zhihu-cli Skill", "5000 次 / 用户 / 天", "检索站内回答与文章，取摘要与权威度"],
        ["全网搜索", "zhihu-cli Skill", "5000 次 / 用户 / 天", "新闻、官网、行业媒体的外部证据"],
        ["直答 Agent", "zhihu-cli Skill", "100 次 / 用户 / 天", "先检索再生成有依据、可追溯的回答"],
    ],
    widths=[Cm(3.0), Cm(3.4), Cm(4.2), Cm(5.0)],
)

h2("OAuth 与用户数据")

make_table(
    ["能力", "接口", "鉴权"],
    [
        ["登录后基础信息", "GET openapi.zhihu.com/user", "Bearer OAuth access_token"],
        ["创作列表与摘要 / 关注 / 收藏", "developer.zhihu.com/api/v1/user/...", "Access Secret + X-OAuth-Token + 时间戳"],
        ["本人全文 / 评论 / 统计", "同上（仅本人）", "仅 Access Secret 所属账号，不可切换身份"],
    ],
    widths=[Cm(5.0), Cm(5.6), Cm(5.0)],
)

p("App ID 与 App Key 在项目创建后由赛事页面分配，需在服务端换取 Token。具体领取时机以赛事页面为准。",
  9.5, False, GREY, space_before=4, space_after=8)

h2("提交材料清单")

make_table(
    ["材料", "要求", "性质"],
    [
        ["可运行体验链接", "评委可直接操作，无本地环境也能打开", "必交"],
        ["产品说明计划书", "初审核心材料：思路、技术、生态契合、场景价值", "必交"],
        ["代码仓库链接", "GitHub / Gitee，展示结构与工程规范", "选交加分"],
        ["项目演示视频", "公网视频链接，展示核心功能与真实场景", "选交加分"],
    ],
    widths=[Cm(4.0), Cm(8.8), Cm(2.8)],
)

h2("材料来源")
p("本文档数据来自赛事官方页面公开接口（hackathon-s3.event.zhihu.com/api/content，更新于 2026-11-22）"
  "与知乎官方开发者 Skill 文档（v0.7.5）。具体时间、名额与技术要求以官方最新通知为准。",
  9.5, False, GREY, space_after=4)

# 底部署名
end = doc.add_paragraph()
end.paragraph_format.space_before = Pt(22)
end.paragraph_format.line_spacing = 1.0
set_font(end.add_run(""), 2)
para_border(end, 'bottom', 'E86A2B', 12, 1)

sig = doc.add_paragraph()
sig.paragraph_format.space_before = Pt(6)
sig.alignment = WD_ALIGN_PARAGRAPH.RIGHT
r = sig.add_run("代码连接城市　创意点亮湾区")
set_font(r, 9, False, LIGHT_GREY)

sig2 = doc.add_paragraph()
sig2.alignment = WD_ALIGN_PARAGRAPH.RIGHT
r = sig2.add_run("ZHIHU HACKATHON S3 · 2026")
set_font(r, 8, False, RGBColor(0xC5, 0xCB, 0xD4), FONT_EN, FONT_EN)


# ---------- 页脚 ----------
def add_page_footer(section):
    footer = section.footer
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fp.paragraph_format.space_before = Pt(0)
    r = fp.add_run("知乎黑客松 S3 · 湾区共创季　参赛作战手册　—　")
    set_font(r, 8, False, LIGHT_GREY)
    # PAGE 域
    fldChar = OxmlElement('w:fldChar')
    fldChar.set(qn('w:fldCharType'), 'begin')
    instrText = OxmlElement('w:instrText')
    instrText.set(qn('xml:space'), 'preserve')
    instrText.text = " PAGE "
    fldChar2 = OxmlElement('w:fldChar')
    fldChar2.set(qn('w:fldCharType'), 'end')
    run = fp.add_run()
    set_font(run, 8, False, LIGHT_GREY)
    run._r.append(fldChar)
    run._r.append(instrText)
    run._r.append(fldChar2)


add_page_footer(sec)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "outputs",
                   "知乎黑客松S3-参赛作战手册.docx")
out = os.path.abspath(out)
os.makedirs(os.path.dirname(out), exist_ok=True)
doc.save(out)
print("SAVED:", out)
print("size:", os.path.getsize(out), "bytes")
