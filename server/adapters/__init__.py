# -*- coding: utf-8 -*-
"""
修炼系统 · 适配器层（adapters）—— 架构 Sprint-1 地基

plan §4.1 分层图里「★ 知乎接入只换这一层 ★」的那一层。
本轮（ARCH-1 地基）只收「收藏读取」一条链：

    data_source_adapter.py  把 zhihu_cli（本人账号）/ zhihu_auth
                            （OAuth 访客）/ mock（演示）三态以薄封装
                            闭合到统一入口，内部只是转发现有函数。

边界（与 plan §4.7 ARCH-1 范围一致）：
    · 不碰 content/persona/review/write 域；
    · main.py 零改动 —— 现有路由仍走旧 import 路径，本包是
      「先立统一入口、后切换路由」的第一步（切换归 Sprint-2）；
    · 适配器无状态：不写 SESSION、不触发 auto_sync、不落盘，
      重复调用幂等（纯只读转发）。

换官方服务时改哪个函数 → 见本目录 README.md 映射表。
"""
from . import data_source_adapter  # noqa: F401  （统一入口，薄封装）