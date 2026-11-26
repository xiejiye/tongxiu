# -*- coding: utf-8 -*-
"""同修 —— 产品说明计划书（正式提交 Word 版）"""
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

doc = Document()
sec = doc.sections[0]
sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
sec.top_margin = sec.bottom_margin = Cm(2.54)
sec.left_margin = sec.right_margin = Cm(3.0)


def sf(run, size=12, bold=False, color=RGBColor(0, 0, 0), cn='宋体', en='Times New Roman'):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    run.font.name = en
    rPr = run._element.get_or_add_rPr()
    rf = OxmlElement('w:rFonts')
    rf.set(qn('w:eastAsia'), cn)
    rf.set(qn('w:ascii'), en)
    rf.set(qn('w:hAnsi'), en)
    rPr.append(rf)


def P(text, size=12, bold=False, align=None, indent=0.85, before=0, after=6):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.5
    if align:
        par.alignment = align
    if indent:
        pf.first_line_indent = Cm(indent)
    sf(par.add_run(text), size, bold)
    return par


def H(text, size=16, before=18, after=8):
    par = doc.add_paragraph()
    par.paragraph_format.space_before = Pt(before)
    par.paragraph_format.space_after = Pt(after)
    par.paragraph_format.keep_with_next = True
    sf(par.add_run(text), size, True, cn='黑体')


# 标题
ti = doc.add_paragraph()
ti.alignment = WD_ALIGN_PARAGRAPH.CENTER
ti.paragraph_format.space_before = Pt(24)
ti.paragraph_format.space_after = Pt(4)
sf(ti.add_run("同修 —— 产品说明计划书"), 20, True, cn='黑体')

st = doc.add_paragraph()
st.alignment = WD_ALIGN_PARAGRAPH.CENTER
st.paragraph_format.space_after = Pt(20)
sf(st.add_run("知乎黑客松 S3 · 湾区共创季 · AI × 知识与探索赛道"), 12, False)

# 正文
H("一、项目概述", before=0)
P("同修（Tongxiu）：把知乎收藏夹变成可验证、可累积、可展示的技能资产。")
P("一句话：收藏夹是坟场，技能树是资产。", bold=True)
P("知乎每天发生几百万次收藏，绝大多数再也不会被打开。用户以为「收藏了就是学会了」，实际上什么都没得到——这是全社区规模最大的知识幻觉。同修把每一次「读完并验证」变成一张技能卡，技能卡聚合成技能树，技能树带来等级与可分享的能力证明。知乎第一次能向用户交付「成长」。")

H("二、核心创作思路与真实痛点")
P("痛点一：收藏即知识幻觉。用户收藏 = 假装学会，平台无法交付成长。", bold=True)
P("痛点二：AI 时代知乎最贵的资产「多元观点」没有被产品化——一个问题的 200 个高赞回答，用户只看前 3 个。")
P("痛点三：知乎需要供给。官方定位「从讨论 AI 的地方变成让 AI 作品跑起来的地方」，需要能立刻上架、有人用的应用。")

H("三、核心体验")
P("1. 开场三十秒：AI 找出用户 187 天前收藏的文章，第一句话是「讲完，我问你一个问题？」", indent=0.85)
P("2. 三档验证（全部带原文锚点）：轻档 AI 反问一句；中档三个说法挑误区；重档用自己的话讲给 AI，AI 找盲区并引用原文反驳。", indent=0.85)
P("3. 验证通过：技能卡（原文锚点 + 你的理解 + AI 指出的盲区）→ 技能树点亮 → 经验升级 → 会员与皮肤。", indent=0.85)
P("4. 三种人格：先生（苏格拉底式追问）/ 同伴（搭子共读）/ 恋人（乙游陪伴 + 语音 + 男女双选立绘）。", indent=0.85)
P("5. 知乎热榜学习：真实热榜 → 全网搜索（真实来源）→ AI 拆对立立场 → 用户选立场 → 被苏格拉底式追问。", indent=0.85)

H("四、整体技术实现方案")
P("模型层：看山工作台 zh-hackathon-model-1（快档出题，约 20 秒）/ zh-hackathon-model-2（100 万上下文深度判卷）；三后端抽象（看山 / OpenAI 兼容 / Mock 兜底），额度耗尽自动降级不白屏。", indent=0.85)
P("数据层：知乎真实热榜 API + 看山工作台 MCP 全网搜索（火山引擎格式，来源可溯源）；知乎 OAuth 模块已就绪（App ID/Key 由赛事页面发放后即插即用）。", indent=0.85)
P("前端：单页 H5，玻璃拟态 + 光效设计系统，移动端优先（触控目标 44px+、安全区适配），localStorage 持久化。", indent=0.85)
P("工程严谨性：缓存去重（热榜 5 分钟 / 拆解 30 分钟）、错误降级提示、AI 与规则双通道判定。", indent=0.85)

H("五、与知乎社区生态的契合度")
P("使用知乎独有资产：收藏夹数据、热榜、站内搜索、多元观点——换任何平台做不了。", indent=0.85)
P("与官方战略对齐：把知乎从「讨论 AI 的地方」变成「让 AI 作品跑起来的地方」，同修产出的是「可复用的知识资产」（技能卡、能力证明），正是官方要的供给侧。", indent=0.85)
P("落地路径明确：若在站内上线，预期把「收藏回流率」从现在的接近零提升到可运营水平；「次周留存」因技能树成长机制获得结构性提升；「能力证明」的分享为知乎个人主页带来新互动场景。", indent=0.85)

H("六、场景价值")
P("对用户：收藏不再吃灰，每次阅读都有可验证的成长和即时反馈。", indent=0.85)
P("对知乎：收藏夹从坟场变资产池，激活 10 亿条存量内容的新消费方式。", indent=0.85)
P("对生态：能力证明可挂知乎主页，反哺创作者与社区互动。", indent=0.85)

H("七、后续落地设想")
P("1. 接入知乎 OAuth 真实收藏夹（凭证已就绪）", indent=0.85)
P("2. 接入知乎直答 API 做站内观点检索增强", indent=0.85)
P("3. 恋人模式 TTS 音色细化、技能卡生成分享海报", indent=0.85)
P("4. 能力证明上线知乎个人主页", indent=0.85)

H("八、创作过程说明")
P("项目于 2026 年 11 月 25 日启动调研（评分表拆解、评委画像、往届冠军分析），11 月 26 日立项迭代，当前为 v1.7（GitHub 仓库 19 次提交）。开发日志、AI 交互记录与设计底稿均已留存备查。关键突破包括：逆向看山工作台官方 MCP 搜索通道（真实全网数据）、发现双档模型（model-1 快档 / model-2 深档）、双文章动态出题引擎。")

import os
out = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                   "..", "outputs", "同修-计划书-正式版.docx"))
doc.save(out)
print("SAVED:", out)
