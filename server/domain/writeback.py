# -*- coding: utf-8 -*-
"""回写判据 —— 架构 Sprint-2（ARCH-2）自 main.py 原样搬入。

_publish_gate 是回写判据的**单一事实来源**：没写下自己的理解/依据，
就不生成草稿。/api/publish-draft 与玩法③ /api/stance/commit 共用这一处
（只复用、绝不绕开）。本轮纯搬家：判据字节级不动，语义一字未改。

知乎接入后：若官方开放写 API，替换为真实 post，本判据不动。
零顶层 import、零副作用。
"""


# ★ 2026-11-29 修：什么都没学时也会生成 608 字"我的亲身经历"，
#   里面有"有次同事问我…"这种凭空细节。署用户的名发出去就是编造，
#   官方规则明确要求原创、不得编造。没有原料就不生产。
# ★ play4 Sprint2：判据抽成 _publish_gate —— /api/publish-draft 与
#   玩法③ /api/stance/commit 共用这一处（立场对撞只复用、绝不绕开）：
#   没写下自己的理解 / 依据，就不生成草稿。
def _publish_gate(my_understanding, blind_spot):
    """回写判据（原判据一字未改）：返回 None = 放行，返回 dict = 拒绝生产。"""
    if not (my_understanding or "").strip() and not (blind_spot or "").strip():
        return {"ok": False, "need": "understanding",
                "error": "先读一层、写下你自己的一句话，我再帮你写成回答。",
                "hint": "不是替你编一篇，是把你真说过的话写成能发出去的样子。"}
    return None
