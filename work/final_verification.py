#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""精确验证：全新会话首页应有开场三气泡 + optFav/optHot 按钮"""
import asyncio
from playwright.async_api import async_playwright

async def main():
    print("=" * 60)
    print("精确验证首页状态")
    print("=" * 60)
    
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context()
        
        # 注入 fresh cid
        fresh_cid = f"final-test-{int(asyncio.get_event_loop().time() * 1000)}"
        await context.add_init_script(f"""
            localStorage.setItem('tx_cid', '{fresh_cid}');
        """)
        
        page = await context.new_page()
        print(f"\n注入的 cid: {fresh_cid}\n")
        
        # 加载首页
        await page.goto("http://127.0.0.1:8000/")
        await page.wait_for_timeout(7000)
        
        # 检查开场按钮
        opt_fav = await page.query_selector("#optFav")
        opt_hot = await page.query_selector("#optHot")
        print(f"开场按钮:")
        print(f"  #optFav 存在: {opt_fav is not None}")
        print(f"  #optHot 存在: {opt_hot is not None}")
        
        # 检查气泡数量
        bubbles = await page.query_selector_all(".bubble")
        print(f"\n气泡数量: {len(bubbles)}")
        
        # 逐个检查气泡内容
        bubble_texts = []
        for i, b in enumerate(bubbles, 1):
            text = await b.inner_text()
            bubble_texts.append(text)
            print(f"\n气泡 {i}:")
            print(f"  {text[:100].replace(chr(10), ' ')}...")
        
        # 检查是否有 insight teaser（第 3 条旧消息的特征）
        has_insight_teaser = any("你收藏的两篇，其实是同一个问题" in t for t in bubble_texts)
        
        # 检查是否有"学生党无力支付"等具体旧标题
        has_specific_old_title = any(
            ("学生党无力支付" in t or "通了第一个" in t) 
            for t in bubble_texts
        )
        
        print(f"\n检测结果:")
        print(f"  有 insight teaser（第3条旧消息）: {has_insight_teaser}")
        print(f"  有具体旧标题: {has_specific_old_title}")
        
        await browser.close()
        
        # 判定标准：
        # - 应该有 optFav 和 optHot
        # - 气泡数量应该是 2-3（开场白）
        # - 不应该有 insight teaser
        success = (
            opt_fav is not None 
            and opt_hot is not None 
            and 2 <= len(bubbles) <= 3
            and not has_insight_teaser
            and not has_specific_old_title
        )
        
        print(f"\n{'[SUCCESS]' if success else '[FAILED]'} 修复验证")
        return success

if __name__ == "__main__":
    success = asyncio.run(main())
    exit(0 if success else 1)
