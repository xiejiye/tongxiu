#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""验证全新会话首屏正确：optFav/optHot存在，无脏消息"""
import asyncio
import time
import sys
from playwright.async_api import async_playwright

# Fix Windows console encoding
if sys.platform == 'win32':
    sys.stdout.reconfigure(encoding='utf-8')

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False)
        context = await browser.new_context()
        
        # 清空 localStorage，模拟全新会话
        page = await context.new_page()
        await page.goto('http://127.0.0.1:8000/')
        await page.evaluate('localStorage.clear(); sessionStorage.clear();')
        
        # 设置新的 tx_cid
        fresh_cid = f"fresh-{int(time.time() * 1000)}"
        await page.evaluate(f'localStorage.setItem("tx_cid", "{fresh_cid}");')
        
        print(f"[OK] Prepared fresh session: {fresh_cid}")
        
        # 重新加载，使用全新的 cid
        await page.goto('http://127.0.0.1:8000/')
        
        # 等待 splash 消失
        await page.wait_for_selector('.splash.gone', timeout=10000)
        print("[OK] Splash dismissed")
        
        # 等待足够长时间让 primeInsightTeaser 有机会运行
        await page.wait_for_timeout(9000)
        
        # 检查消息面板
        msgs_box = await page.query_selector('#msgs-先生')
        if not msgs_box:
            print("[FAIL] Message panel not found")
            await browser.close()
            return False
        
        # 统计消息数量
        all_msgs = await msgs_box.query_selector_all('.msg')
        msg_count = len(all_msgs)
        print(f"Message count: {msg_count}")
        
        # 检查是否有脏消息
        has_dirty = False
        for msg in all_msgs:
            text = await msg.inner_text()
            if '你收藏的两篇' in text or '其实是同一个问题' in text:
                print(f"[FAIL] Found dirty message: {text[:50]}...")
                has_dirty = True
                break
        
        if not has_dirty:
            print("[OK] No dirty messages")
        
        # 检查 optFav 和 optHot 是否存在
        opt_fav = await page.query_selector('#optFav')
        opt_hot = await page.query_selector('#optHot')
        
        if opt_fav:
            is_visible = await opt_fav.is_visible()
            print(f"[OK] optFav exists and visible: {is_visible}")
        else:
            print("[FAIL] optFav does not exist")
        
        if opt_hot:
            is_visible = await opt_hot.is_visible()
            print(f"[OK] optHot exists and visible: {is_visible}")
        else:
            print("[FAIL] optHot does not exist")
        
        # 检查开场气泡（至少应该有 2-3 条）
        if msg_count >= 2:
            print(f"[OK] Opening bubbles exist ({msg_count} messages)")
        else:
            print(f"[FAIL] Opening bubbles may be missing (only {msg_count} messages)")
        
        # 总结
        success = (not has_dirty) and opt_fav and opt_hot and msg_count >= 2
        
        if success:
            print("\n[SUCCESS] Fresh session first screen is correct!")
        else:
            print("\n[FAILURE] Fresh session first screen has issues")
        
        await browser.close()
        return success

if __name__ == '__main__':
    result = asyncio.run(main())
    exit(0 if result else 1)
