# -*- coding: utf-8 -*-
"""
修炼系统 · 领域层（domain）—— 架构 Sprint-2（ARCH-2）抽域

plan §4.1 分层图里「知乎接入后基本不动」的那一层。
本轮（ARCH-2）只搬 main.py 里**无副作用的纯函数**，按域归位：

    learning.py   认知 loop：锚点提取 / 复述判据 / 纠偏切句 / 补句命中
                  （PersonaChatPort 锚点机制 + ReviewSchedulePort 重述判据共用）
    persona.py    人格上下文：文本清洗 / 事实抽取 / 立场文案 / 收束 / 降级草稿
                  （PersonaChatPort 声线侧 + WriteBackPort 立场语境）
    writeback.py  回写判据 _publish_gate（单一事实来源，只复用、绝不绕开）

边界（与 plan §4.7 ARCH-2 范围一致）：
    · **纯搬家**：函数体字节级不动，只挪位置（证据：work/arch2_domain_test.py
      逐函数与 arch-2-before tag 的原源码比对 + 同输入同输出真跑）；
    · 本包零顶层 import、零副作用：不 import main/adapter/模型，
      不写 SESSION、不落盘、不打网络 —— import domain.* 随时安全；
    · 写 SESSION / 调模型 / 注册路由的函数仍留 main.py（装配层），
      哪些已搬哪些没搬，见 docs/ARCHITECTURE.md §2 现状诚实清单。

红线：auto_sync 三态 / demo 优先 / 护栏 / 回写判据 / 玩法机制语义，一字未动。
"""