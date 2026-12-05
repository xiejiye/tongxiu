# -*- coding: utf-8 -*-
"""
Markdown → Word（提交版排版）

支持：一级/二级/三级标题、正文段落（首行缩进）、无序列表、引用块、表格（含表头）、
行内 **粗体** 与 `代码`。

用法：
    python work/md_to_docx.py <input.md> <output.docx>
"""
import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ACCENT = RGBColor(0x0B, 0x66, 0xC4)   # 知乎蓝
GRAY = RGBColor(0x5A, 0x5A, 0x5A)


def set_font(run, size=12, bold=False, color=RGBColor(0, 0, 0),
             cn="宋体", en="Times New Roman"):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    run.font.name = en
    rPr = run._element.get_or_add_rPr()
    rf = OxmlElement("w:rFonts")
    rf.set(qn("w:eastAsia"), cn)
    rf.set(qn("w:ascii"), en)
    rf.set(qn("w:hAnsi"), en)
    rPr.append(rf)


INLINE = re.compile(r"(\*\*.+?\*\*|`.+?`)")


def add_rich_text(par, text, size=12, color=RGBColor(0, 0, 0), cn="宋体"):
    """把 **粗体** / `代码` 渲染成多个 run"""
    for piece in INLINE.split(text):
        if not piece:
            continue
        if piece.startswith("**") and piece.endswith("**"):
            set_font(par.add_run(piece[2:-2]), size, bold=True, color=color, cn=cn)
        elif piece.startswith("`") and piece.endswith("`"):
            r = par.add_run(piece[1:-1])
            set_font(r, size - 1, color=RGBColor(0x8B, 0x2E, 0x5A), cn="Consolas", en="Consolas")
        else:
            set_font(par.add_run(piece), size, color=color, cn=cn)


def para(doc, text, size=12, indent=0.85, before=0, after=6, align=None, color=RGBColor(0, 0, 0)):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.5
    if indent:
        pf.first_line_indent = Cm(indent)
    if align:
        p.alignment = align
    add_rich_text(p, text, size, color)
    return p


def heading(doc, text, level):
    cfg = {1: (19, "黑体", WD_ALIGN_PARAGRAPH.CENTER, 18, 10),
           2: (15, "黑体", WD_ALIGN_PARAGRAPH.LEFT, 14, 6),
           3: (12.5, "黑体", WD_ALIGN_PARAGRAPH.LEFT, 10, 4)}[level]
    size, cn, align, before, after = cfg
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.3
    p.alignment = align
    set_font(p.add_run(text), size, bold=True, color=ACCENT if level > 1 else RGBColor(0, 0, 0), cn=cn)
    return p


def bullet(doc, text):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.left_indent = Cm(1.1)
    pf.first_line_indent = Cm(-0.45)
    pf.space_before = Pt(0)
    pf.space_after = Pt(4)
    pf.line_spacing = 1.45
    set_font(p.add_run("· "), 12, color=ACCENT)
    add_rich_text(p, text, 12)
    return p


def quote(doc, text):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.left_indent = Cm(0.9)
    pf.space_before = Pt(2)
    pf.space_after = Pt(6)
    pf.line_spacing = 1.4
    add_rich_text(p, text, 10.5, color=GRAY, cn="楷体")
    return p


def strip_md(s: str) -> str:
    """表格/标题里去掉行内标记"""
    return re.sub(r"\*\*(.+?)\*\*", r"\1", s.replace("`", "")).strip()


def add_table(doc, rows):
    header, body = rows[0], rows[1:]
    ncol = len(header)
    t = doc.add_table(rows=1 + len(body), cols=ncol)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for j, cell_text in enumerate(header):
        cell = t.rows[0].cells[j]
        cell.text = ""
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        set_font(p.add_run(strip_md(cell_text)), 10.5, bold=True, cn="黑体")
        shade(cell, "EAF3FE")
    for i, row in enumerate(body, start=1):
        for j in range(ncol):
            cell = t.rows[i].cells[j]
            cell.text = ""
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(2)
            txt = strip_md(row[j]) if j < len(row) else ""
            set_font(p.add_run(txt), 10.5)
    # 表后留白
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t


def shade(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hexcolor)
    tcPr.append(shd)


def parse_table_row(line: str):
    cells = [c.strip() for c in line.strip().strip("|").split("|")]
    return cells


def convert(md_path: Path, docx_path: Path):
    lines = md_path.read_text(encoding="utf-8").splitlines()

    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.top_margin = sec.bottom_margin = Cm(2.4)
    sec.left_margin = sec.right_margin = Cm(2.8)

    # 正文默认样式
    normal = doc.styles["Normal"]
    normal.font.size = Pt(12)
    normal.font.name = "Times New Roman"
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")

    i = 0
    n = len(lines)
    while i < n:
        raw = lines[i]
        line = raw.rstrip()
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # 分隔线
        if re.fullmatch(r"-{3,}|\*{3,}", stripped):
            i += 1
            continue

        # 表格
        if stripped.startswith("|") and i + 1 < n and re.match(r"^\s*\|[\s:|\-]+\|\s*$", lines[i + 1]):
            rows = []
            while i < n and lines[i].strip().startswith("|"):
                cur = lines[i].strip()
                if not re.match(r"^\|[\s:|\-]+\|$", cur):
                    rows.append(parse_table_row(cur))
                i += 1
            if rows:
                add_table(doc, rows)
            continue

        # 标题
        m = re.match(r"^(#{1,3})\s+(.*)$", stripped)
        if m:
            heading(doc, strip_md(m.group(2)), len(m.group(1)))
            i += 1
            continue

        # 引用块：连续的 > 行合成一段；只有 ">" 的空行视为分段
        if stripped.startswith(">"):
            while i < n and lines[i].strip().startswith(">"):
                buf = []
                while i < n and lines[i].strip().startswith(">"):
                    body = lines[i].strip().lstrip(">").strip()
                    if not body:            # 空 ">" → 结束本段
                        i += 1
                        break
                    buf.append(body)
                    i += 1
                if buf:
                    quote(doc, " ".join(buf))
                # 若下一个仍不是 ">" 或已到末尾，退出
                if i >= n or not lines[i].strip().startswith(">"):
                    break
            continue

        # 列表
        if re.match(r"^[-*+]\s+", stripped):
            bullet(doc, re.sub(r"^[-*+]\s+", "", stripped))
            i += 1
            continue

        # 有序列表
        m = re.match(r"^(\d+)\.\s+(.*)$", stripped)
        if m:
            p = doc.add_paragraph()
            pf = p.paragraph_format
            pf.left_indent = Cm(1.1)
            pf.first_line_indent = Cm(-0.45)
            pf.space_after = Pt(4)
            pf.line_spacing = 1.45
            set_font(p.add_run(f"{m.group(1)}. "), 12, bold=True, color=ACCENT)
            add_rich_text(p, m.group(2), 12)
            i += 1
            continue

        # 正文
        para(doc, stripped)
        i += 1

    docx_path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(docx_path))
    return docx_path


if __name__ == "__main__":
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    out = convert(src, dst)
    size = out.stat().st_size
    print(f"OK -> {out}  {size/1024:.1f} KB")
