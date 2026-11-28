# -*- coding: utf-8 -*-
"""洞察链个性化 —— 不同知乎收藏夹，不同的"其实是同一件事"

用户要求：每个用户收藏夹不一样，所有问答紧扣知乎平台。
验证：洞察链 prompt 纳入收藏夹未读文章，两个用户的 prompt 不同。
"""
import sys, os
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
sys.path.insert(0, os.path.join(os.path.dirname(__file__),"..","server"))
import insight
res=[]
def chk(n,ok,d):
    res.append(ok); print(f"{'[PASS]' if ok else '[FAIL]'} {n} | {d}")
learned=[{"topic":"费曼学习法","skill":"以教促学","tags":["学习策略"],"one_line":"讲出来才算懂"}]
favA=[{"title":"如何做知识管理","tags":["知识管理"]},{"title":"认知偏差入门","tags":["认知科学"]}]
favB=[{"title":"商场一楼为什么卖化妆品","tags":["商业运营"]},{"title":"储蓄配置指南","tags":["财务规划"]}]
pa=insight.build_chain_prompt(learned,favA)
pb=insight.build_chain_prompt(learned,favB)
chk("洞察链纳入收藏夹未读", "收藏未读" in pa and "收藏未读" in pb, "两用户都有未读段")
chk("用户A偏好进入prompt", "知识管理" in pa and "认知科学" in pa, "A=知识管理/认知科学")
chk("用户B偏好进入prompt", "商业运营" in pb and "财务规划" in pb, "B=商业运营/财务规划")
chk("两用户洞察prompt不同", pa!=pb, "不同收藏夹 → 不同洞察输入")
chk("prompt强调收藏夹唯一性", "独一无二" in pa, "明确告知模型这是私有收藏夹")
print("="*62); ok=sum(res)
print(f"洞察链个性化：{ok}/{len(res)} 通过")
sys.exit(0 if ok==len(res) else 1)
